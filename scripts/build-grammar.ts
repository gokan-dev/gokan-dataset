import fs from 'fs';
import path from 'path';
import kuromoji from 'kuromoji';
import type { GrammarContrastLesson, GrammarContrastIndex, GrammarExample, GrammarExampleHost, GrammarExampleWord, GrammarFamilyIndex, GrammarJlptIndex, GrammarPoint } from '../src/models/grammar.model';
import type { SearchIndex } from '../src/models/index.model';
import type { Label, LanguageTag, Rendering, TextByLanguage } from '../src/models/text.model';
import { grammarSlots, neutralTitle } from '../src/text/grammarSlots';
import { contrastCaseId, grammarExampleId, grammarLabel, grammarProse, grammarTranslation, stepField, type GrammarTextSource } from '../src/text/grammarText';
import { jmdictSenses } from '../src/text/jmdict';
import { addRenderings, sharedFrom } from '../src/text/renderings';
import { locatePattern } from './grammar-pattern-matcher';
import type { MarkerInflector } from './grammar-pattern-matcher';
import { classify, conjugate, FORM_LABELS } from '../src/utils/conjugator';
import { createFormFinder, formTokens, type FoundForm } from '../src/utils/inflectedForms';
import { POINT_FORMS } from './build-conjugations';
import type { ConjugationForm } from '../src/utils/conjugator';
import { toMorphToken } from '../src/utils/formationMiner';
import { demandsHostForm, hostHead } from '../src/utils/hostWord';
import { buildingBlockProblems, builtOnOf, type BuildingBlockEntry } from '../src/utils/buildingBlocks';
import { kuromojiClassifier } from '../src/utils/formationCheck';
import { plainFormation } from '../src/utils/plainFormation';
import { compileSteps, formationText, type AuthoredLesson, type AuthoredLessonExample } from '../src/utils/lessonSteps';
import { correctedTokenizer, SentenceTokenizer } from '../src/utils/tokenizer';
import { occurrenceReading } from '../src/utils/sentenceReading';

/**
 * Compiles the vendored hanabira.org-japanese-content grammar snapshot
 * (data/raw/grammar/*.json) into compiled/grammar/, resolving each example
 * sentence's content words against the already-compiled vocab dataset
 * (compiled/index/search.json) so the gokan-srs app can decide, at review
 * time, which words the user already knows.
 *
 * Kept as a separate, targeted pass (own lightweight kuromoji instance, not
 * chained into build:data) rather than folded into the main corpus build -
 * it only tokenizes ~800 short example sentences, not the whole sentence
 * corpus, and only needs the vocab search index to already exist.
 * Source: https://github.com/tristcoil/hanabira.org-japanese-content
 * (Creative Commons, attribution required).
 *
 * Run: `bun run build:grammar` (requires `bun run build:data` to have been
 * run at least once, so compiled/index/search.json exists).
 */

export const RAW_DIR = './data/raw/grammar';
const SEARCH_INDEX_PATH = './build/assembled/index/search.json';
const VOCAB_DIR = './build/assembled/vocab';
const OUTPUT_DIR = './build/assembled/grammar';
const FORMALITY_PATH = './data/raw/grammar/formality.json';
const DUPLICATES_PATH = './data/raw/grammar/duplicates.json';
const KINDS_PATH = './data/raw/grammar/kinds.json';
const VARIANTS_PATH = './data/raw/grammar/variants.json';
export const OVERRIDES_PATH = './data/raw/grammar/overrides.json';
const CONTRASTS_PATH = './data/raw/grammar/contrasts.json';
export const LESSONS_PATH = './data/raw/grammar/lessons.json';
export const AUTHORED_POINTS_PATH = './data/raw/grammar/authored-points.json';
export const SAME_MEANING_PATH = './data/raw/grammar/same-meaning.json';
export const INFLECTION_POINTS_PATH = './data/raw/grammar/inflection-points.json';
export const BUILDING_BLOCKS_PATH = './data/raw/grammar/building-blocks.json';

/** The language hanabira's snapshot and Gokan's authored grammar files are written in. */
const SOURCE_LANG: LanguageTag = 'en';

export const LEVEL_FILES: Record<number, string> = {
    5: 'grammar_ja_N5_full_alphabetical_0001.json',
    4: 'grammar_ja_N4_full_alphabetical_0001.json',
    3: 'grammar_ja_N3_full_alphabetical_0001.json',
    2: 'grammar_ja_N2_full_alphabetical_0001.json',
    1: 'grammar_ja_N1_full_alphabetical_0001.json',
};

interface RawGrammarEntry {
    title: string;
    short_explanation: string;
    long_explanation: string;
    formation: string;
    examples: Array<{ jp: string; romaji: string; en: string }>;
}

/**
 * One entry of the hand-authored, reviewable formality.json mapping - see
 * docs/SCHEMA.md and the grammar-formality issue. `family` names the
 * near-synonym family this point belongs to (a stable slug + display name);
 * `relatedPoints` on the compiled GrammarPoint is DERIVED at build time from
 * every other entry sharing the same `family.id`, not hand-maintained per
 * point - a point only needs to know its own family, not enumerate every
 * sibling (which doesn't scale and drifts out of sync as siblings are added).
 */
interface FormalityEntry {
    formalityLevel?: GrammarPoint['formalityLevel'];
    usageNote?: string;
    family?: { id: string; name: string };
    /**
     * What this member adds over its family siblings, which is what decides
     * whether they may be taught together - see docs/SCHEMA.md and the
     * grammar-axis issue:
     *  - 'register'   differs ONLY by formality. No new structure, so these
     *                 group across JLPT levels (だが N2 belongs beside でも N5).
     *  - 'constraint' adds a semantic restriction the learner can get wrong
     *                 (おかげで is positive-only, ばかりに negative-only).
     *                 Stays level-gated.
     *  - 'variant'    no differentiator exists at all; the siblings are
     *                 interchangeable stylistic choices. Taught as one
     *                 recognition set, not as N independent points.
     */
    axis?: 'register' | 'constraint' | 'variant';
    /**
     * The syntactic slot this point's marker fills - the gate for whether one
     * family sibling can grammatically substitute for another (see GrammarPoint.slot
     * in the model). Only meaningful for family members that could be swapped;
     * absent elsewhere.
     */
    slot?: NonNullable<GrammarPoint['slot']>;
}
type FormalityMap = Record<string, FormalityEntry>;

/**
 * One entry of the hand-authored duplicates.json mapping: a point id that is
 * the same pattern as `canonical`, ingested twice from the upstream
 * alphabetical files (usually at two different JLPT levels). The duplicate is
 * NOT emitted to compiled/grammar/points/, and its id is published in
 * index/aliases.json so consumers holding stored progress against it can
 * migrate rather than stranding it.
 *
 * `canonical` is the member a learner meets FIRST - the easiest level, i.e.
 * the HIGHEST jlptLevel (5 = N5). Chains are resolved when the file is
 * authored, so no canonical is itself a duplicate; the build asserts that.
 *
 * `relation` says what the duplicate IS, because the two kinds need opposite
 * handling of the dropped point's examples:
 *
 *   'redundant' (the default) - the same pattern ingested twice. The examples
 *       are redundant too, so discarding them loses nothing.
 *
 *   'contrast' - NOT the same pattern. The pair differs in a real way (た vs る,
 *       affirmative vs negative, destination vs purpose) but the cloze quiz
 *       blanks a byte-identical string in both, so the difference is always
 *       GIVEN in the sentence and never tested. Two SRS items drilling one
 *       identical blank is the redundancy this file exists to remove - but the
 *       dropped side's examples are the only place the other setting appears,
 *       so they are ABSORBED onto the canonical rather than discarded. A
 *       'contrast' entry must carry `differentiator`, which is appended to the
 *       canonical's usageNote: collapsing the pair is only honest if the point
 *       then states outright what the two settings are.
 */
interface DuplicateEntry {
    canonical: string;
    note: string;
    relation?: 'redundant' | 'contrast';
    /** Required for `relation: 'contrast'`. Appended to the canonical's usageNote. */
    differentiator?: string;
}
type DuplicateMap = Record<string, DuplicateEntry>;

/**
 * One entry of the hand-authored overrides.json: a correction to the vendored
 * upstream snapshot, applied here rather than by editing
 * data/raw/grammar/grammar_ja_N*.json - the same discipline as duplicates.json.
 * See gokan-dev/gokan-dataset#24.
 *
 * `removeExamples` lists sentences VERBATIM rather than by index, and the build
 * throws when one no longer matches. Indices would silently shift if the
 * snapshot were ever refreshed; a text match turns that into a build failure.
 */
interface OverrideEntry {
    /**
     * Another raw entry whose teaching content (title, explanations, formation,
     * examples) replaces this point's upstream content. Everything keyed on the
     * id (family, formality, variants, curriculum placement, learner progress)
     * stays. The adopted entry must be a duplicate already folded into this
     * point, so its content has exactly one home. Used when the upstream text
     * of a point contradicts what the rest of the dataset says it teaches.
     */
    adopt?: string;
    /** Replaces the (upstream or adopted) title, e.g. to match sibling titles. */
    title?: string;
    /**
     * Replaces every upstream example with authored ones, for a point whose
     * upstream examples do not exercise the construction at all (a compound verb
     * point whose sentences use the bare verb). Mutually exclusive with
     * `removeExamples`. Each example is tokenized and pattern-located exactly like
     * an upstream one.
     */
    examples?: RawGrammarEntry['examples'];
    /** Replaces the upstream formation string. Must differ from it. */
    formation?: string;
    /**
     * Replace the upstream explanations, for a point whose explanation teaches something the
     * rest of the dataset says it does not (n4-063's "passive or potential", when the potential is
     * its own point). Each must differ from the upstream text.
     */
    shortExplanation?: string;
    longExplanation?: string;
    /** Example `jp` values to drop, matched exactly. */
    removeExamples?: string[];
    note: string;
}
type OverrideMap = Record<string, OverrideEntry>;

/** Below this a point serves the same handful of sentences forever. */
const MIN_EXAMPLES_PER_POINT = 2;

/**
 * One entry of the hand-authored kinds.json mapping. Only points that are NOT
 * plain constructions appear; everything absent defaults to 'construction'.
 *
 * The discriminating test is about the ANSWER KEY, not about the text - see
 * docs/SCHEMA.md. It cannot be detected mechanically: signals like "the located
 * pattern includes a conjugated word" fire on 386 of 788 points, because most
 * Japanese grammar attaches to a conjugated word. Presupposing a form is not the
 * same as teaching one.
 */
interface KindEntry {
    kind: 'construction' | 'inflection' | 'lexical';
    /** For 'inflection': which derivation this point teaches, e.g. "て-form". */
    derives?: string;
    note?: string;
}
type KindMap = Record<string, KindEntry>;

/**
 * One entry of the hand-authored variants.json mapping: a point that is the SAME
 * construction as `variantOf` with one slot filled differently, which the
 * upstream files enumerated as its own entry (どこにも / どこへも / どこも, each
 * crossed with ないです / ません - six entries for one rule).
 *
 * Distinct from duplicates.json. A duplicate is the same pattern written twice
 * and is dropped. A variant is a real, different surface form a learner should
 * recognise, so it is still emitted and browsable - it is only kept out of the
 * introduction order, because the canonical member teaches the rule and the quiz
 * rotates through the realizations against a single SRS entry.
 *
 * `relation` must NAME the operation. That is the safeguard against collapsing
 * lexical siblings: でも / しかし / けれども are different words with the same
 * function, no operation relates them, so they can never appear here. If no
 * operation can be named, the default is separate items - the pre-existing
 * behaviour.
 */
interface VariantEntry {
    variantOf: string;
    relation: string;
    note: string;
}
type VariantMap = Record<string, VariantEntry>;

// Content POS categories eligible to become a blank - particles, symbols, and
// auxiliary verbs are always shown literally (they carry the grammar
// construction itself, not a vocabulary item the user is being tested on).
const CONTENT_POS = new Set(['名詞', '動詞', '形容詞', '副詞']);

/**
 * A kanaRank worse than this is treated as "not actually written in kana".
 * 語呂 carries 223,348, meaning the corpus has seen ごろ somewhere - which is not
 * the same as ごろ being a spelling of 語呂. Everything the reading index
 * legitimately needs is far inside this: the rarest kana spelling still wanted
 * is 方々 かたがた at 31,997, then 寿司 すし at 27,587.
 *
 * The threshold does not have to separate 堂 どう (32,301) or 沿う そう (7,601)
 * from those, and deliberately does not try - frequency cannot, since 賩やか
 * (10,300, wanted) is rarer than 沿う. Ambiguity is what keeps どう and そう
 * unlinked, which is why it is measured BEFORE this filter runs.
 */
const KANA_RANK_LIMIT = 50000;

const KANA_ONLY = /^[ぁ-ゟ゠-ヿー]+$/;

/**
 * Glyphs banned from every user-facing value, with what replaces them.
 *
 * The em dash and the Unicode arrows render inconsistently across the app's
 * fonts and are banned project-wide. The upstream snapshot uses both freely
 * (57 occurrences across 37 fields as of this build: 19 em dashes, mostly
 * parenthetical asides in longExplanation, and 38 arrows, mostly derivations
 * like 書く → 書ける in formation), so this is a build-time transform rather than
 * an edit to the vendored files - the same discipline as duplicates.json.
 *
 * The arrow becomes ASCII `->` rather than a bare hyphen: it carries direction
 * in every place it appears, and 書く - 書ける would read as a pair rather than a
 * derivation. No Unicode glyph survives either way.
 */
const BANNED_GLYPHS: [RegExp, string][] = [
    [/\s*[→⇒]\s*/g, ' -> '],
    [/\s*[←↑↓]\s*/g, ' - '],
    [/\s*—\s*/g, ' - '],
];

/** Applied to every upstream string that reaches the UI. */
function sanitizeGlyphs(text: string): string {
    return BANNED_GLYPHS.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text)
        .replace(/ {2,}/g, ' ')
        .trim();
}

/**
 * The ids of vocab entries whose KANA spelling is a real written form of the
 * word, read from the full vocab records (`compiled/vocab/*.json`) because
 * `search.json` carries only w/r/m.
 *
 * This is the discriminator for the second homophone defect
 * (gokan-dev/gokan-dataset#22). The あります -> 蟻 fix blocked reading matches on
 * AMBIGUOUS readings, which cannot catch a reading claimed by exactly one kanji
 * entry that is a different word: さっき ("a moment ago", absent from the index)
 * resolved to 殺気 "bloodlust", なん to 難 "difficulty", ごろ to 語呂 "pun".
 * All three readings have exactly one claimant, so the ambiguity guard passes.
 *
 * Frequency is not the discriminator - 何時も (legitimate, rank 17,725) is rarer
 * than 殺気 (wrong, rank 3,677). Neither is `writtenForm.alternatives`, which
 * holds only other KANJI spellings (毆ど lists 毆んど / 幾ど; 何時も lists
 * nothing). Two fields do separate them cleanly:
 *
 *   - JMDict's `uk` misc tag, "usually written using kana alone": on 何時も,
 *     毆ど, 丸で, 有る, 居る - not on 殺気, 難, 語呂.
 *   - `frequency.kanaRank`, present only when the kana spelling has measurable
 *     corpus frequency: 時 has 215 (とき is a real spelling and `uk` is absent,
 *     so this arm is load-bearing), 殺気 and 難 have none at all.
 */
export function buildKanaWritableIds(searchIndex: SearchIndex, vocabDir = VOCAB_DIR): Set<string> {
    const ids = new Set<string>();
    for (const entry of searchIndex) {
        const file = path.join(vocabDir, `${entry.id}.json`);
        if (!fs.existsSync(file)) continue;
        const record = JSON.parse(fs.readFileSync(file, 'utf-8')) as {
            frequency?: { kanaRank?: number };
            text?: TextByLanguage;
        };
        const usuallyKana = jmdictSenses(record.text).some(sense => sense.misc.rawTags.includes('uk'));
        const kanaRank = record.frequency?.kanaRank;
        if (usuallyKana || (kanaRank != null && kanaRank <= KANA_RANK_LIMIT)) ids.add(entry.id);
    }
    return ids;
}

/**
 * `kanaWritableIds` gates the reading index - see buildKanaWritableIds. Required
 * rather than optional on purpose: an absent set would fail OPEN and silently
 * restore the さっき -> 殺気 class of link.
 */
export function buildVocabLookup(searchIndex: SearchIndex, kanaWritableIds: Set<string>) {
    const byWrittenForm = new Map<string, { id: string; r: string }>();
    const byReading = new Map<string, { id: string; r: string }>();
    // Readings claimed by more than one distinct written form. A reading match on
    // an ambiguous reading is a coin flip between homophones, and the index is
    // frequency-ordered, so "first wins" silently picks the commonest homophone -
    // which is how あり (the stem of ある) came to be linked to 蟻 "ant".
    const ambiguousReadings = new Set<string>();
    /** First entry seen per reading, for the ambiguity pass only. */
    const readingClaimants = new Map<string, string>();

    // Ambiguity is measured over EVERY entry, before the kana-spelling filter
    // below removes any. Measuring it over the survivors instead would let the
    // filter un-ambiguate a reading and mint links that had correctly been
    // refused: with 堂 the last entry standing on どう, 37 examples linked どう
    // to "temple", and 25 linked そう to 沿う "to run along". Frequency cannot
    // separate those from the ones worth keeping (賩やか, wanted, is rarer than
    // 沿う) - only the homophony that was already there can.
    for (const entry of searchIndex) {
        const claimant = readingClaimants.get(entry.r);
        if (claimant === undefined) readingClaimants.set(entry.r, entry.id);
        else if (claimant !== entry.id) ambiguousReadings.add(entry.r);
    }

    // A word learned in kana is not what its rare kanji spelling means in a sentence:
    // 彼 is かれ, not あれ, which since the dataset stopped merging あれ into 彼 is its
    // own entry written 彼. So those only claim a written form nobody else has.
    for (const entry of searchIndex) {
        if (!entry.u && !byWrittenForm.has(entry.w)) byWrittenForm.set(entry.w, { id: entry.id, r: entry.r });
    }
    for (const entry of searchIndex) {
        if (!byWrittenForm.has(entry.w)) byWrittenForm.set(entry.w, { id: entry.id, r: entry.r });
    }

    for (const entry of searchIndex) {
        // An entry only enters the reading index if its reading is a spelling
        // the word is actually written with - either because the written form IS
        // kana, or because the vocab record says the kana spelling is current.
        if (!KANA_ONLY.test(entry.w) && !kanaWritableIds.has(entry.id)) continue;

        if (!byReading.has(entry.r)) byReading.set(entry.r, { id: entry.id, r: entry.r });
    }

    return { byWrittenForm, byReading, ambiguousReadings };
}

function katakanaToHiragana(input: string): string {
    return input.replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

/**
 * Splits the upstream title (e.g. "～けど、～ (〜kedo、～)") into the Japanese/
 * pattern portion and a romaji transliteration pulled out of a trailing
 * parenthetical, so the app can choose where to show which instead of the
 * two being welded into one string. Handles the messier real cases found by
 * scanning all 828 titles: nested parens (finds the OUTERMOST trailing pair
 * via depth tracking, not a naive non-greedy match), and full-width （） vs
 * half-width () mismatches (a normalized copy is used only to locate the
 * matching bracket indices - same length as the original since it's a 1:1
 * character swap, so those indices apply directly to the original string).
 * Falls back to the full original string as `title` with no `romaji` when
 * there's no trailing parenthetical to split (no parens at all, or one that
 * sits mid-string rather than at the end) - about 1.3% of points (11/828 as
 * of the last build) - rather than guessing at an unparseable shape.
 */
/**
 * Top-level keys that appear more than once in a hand-authored JSON file.
 * JSON.parse keeps the LAST duplicate without a word, so a second entry for the
 * same point silently discards the first: an overrides.json correction was lost
 * exactly that way. Keys are read as the file's two-space-indented top level.
 */
export function duplicateTopLevelKeys(text: string): string[] {
    const counts = new Map<string, number>();
    for (const m of text.matchAll(/^ {2}"([^"]+)"\s*:/gm)) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
    return [...counts].filter(([, n]) => n > 1).map(([key]) => key);
}

/** Reads a hand-authored grammar file, refusing one that repeats a top-level key. */
export function readAuthoredJson<T>(filePath: string): T {
    const text = fs.readFileSync(filePath, 'utf-8');
    const duplicates = duplicateTopLevelKeys(text);
    if (duplicates.length > 0) {
        throw new Error(`${filePath}: key(s) listed more than once, so all but the last are silently ignored: ${duplicates.join(', ')}. Merge the entries.`);
    }
    return JSON.parse(text) as T;
}

export function splitTitle(raw: string): { title: string; romaji?: string } {
    const trimmed = raw.trim();
    const normalized = trimmed.replace(/（/g, '(').replace(/）/g, ')');

    if (!normalized.endsWith(')')) return { title: trimmed };

    let depth = 0;
    let openIndex = -1;
    for (let i = normalized.length - 1; i >= 0; i--) {
        const ch = normalized[i];
        if (ch === ')') depth++;
        else if (ch === '(') {
            depth--;
            if (depth === 0) { openIndex = i; break; }
        }
    }
    if (openIndex === -1) return { title: trimmed }; // unbalanced parens - bail out safely

    const titlePart = trimmed.slice(0, openIndex).trim();
    const romajiPart = trimmed.slice(openIndex + 1, trimmed.length - 1).trim();
    if (!titlePart || !romajiPart) return { title: trimmed };

    return { title: titlePart, romaji: romajiPart };
}

/**
 * Validate the authored contrast lessons against the family membership derived
 * from formality.json, and compile them into the emitted index. Pure (no I/O)
 * so it is unit-testable; the build wires in the real family map, axis lookup,
 * and glyph sanitiser.
 *
 * A lesson may only reference points that are genuine, non-dropped members of
 * the family it claims, and may never touch a `variant`-axis point (those
 * siblings are interchangeable, so there is nothing to disambiguate). Every
 * failure is a build error, not a silent drop: a lesson pointing at the wrong
 * id would teach a contrast the sentence never shows.
 */
/** A lesson as data/raw/grammar/contrasts.json writes it, each case's text inline, in `lang`. */
export interface AuthoredContrastLesson extends Omit<GrammarContrastLesson, 'cases'> {
    cases: { focus: string; vs: string[]; situation: string; guidance: string }[];
}

export function compileContrasts(
    raw: Record<string, { lessons: AuthoredContrastLesson[] }>,
    familyMembers: Map<string, { ids: string[]; text: TextByLanguage }>,
    axisOf: (id: string) => string | undefined,
    lang: LanguageTag,
    sanitize: (text: string) => string = (t) => t,
    warn: (message: string) => void = (m) => console.warn(m),
): { index: GrammarContrastIndex; caseCount: number } {
    const index: GrammarContrastIndex = {};
    let caseCount = 0;

    // Soft cap on lesson size: a lesson is meant to be a handful of confusable
    // points (target 5-6), but a single coherent register ladder can run a
    // little longer (the "but" family is 7), so this warns rather than fails.
    const LESSON_SOFT_CAP = 8;

    for (const [familyId, fam] of Object.entries(raw)) {
        const members = familyMembers.get(familyId);
        if (!members) {
            throw new Error(`contrasts.json: unknown family "${familyId}" - no member declares it in formality.json.`);
        }
        const memberSet = new Set(members.ids);
        const assertMember = (id: string, where: string) => {
            if (!memberSet.has(id)) {
                throw new Error(`contrasts.json: family "${familyId}" ${where} references "${id}", which is not a (non-dropped) member of that family.`);
            }
            if (axisOf(id) === 'variant') {
                throw new Error(`contrasts.json: "${id}" has axis 'variant' (interchangeable siblings), so it cannot carry a contrast lesson - remove it or reclassify the axis.`);
            }
        };

        for (const lesson of fam.lessons) {
            lesson.points.forEach(id => assertMember(id, `lesson "${lesson.id}"`));
            if (lesson.points.length > LESSON_SOFT_CAP) {
                warn(`contrasts.json: family "${familyId}" lesson "${lesson.id}" covers ${lesson.points.length} points (soft cap ${LESSON_SOFT_CAP}) - consider splitting.`);
            }
            const covered = new Set(lesson.points);
            for (const case_ of lesson.cases) {
                assertMember(case_.focus, `lesson "${lesson.id}" focus`);
                if (case_.vs.length === 0) {
                    throw new Error(`contrasts.json: family "${familyId}" case for "${case_.focus}" has an empty vs list.`);
                }
                case_.vs.forEach(vid => assertMember(vid, `lesson "${lesson.id}" vs`));
                if (case_.vs.includes(case_.focus)) {
                    throw new Error(`contrasts.json: family "${familyId}" case for "${case_.focus}" lists itself in vs.`);
                }
                // A case may only name points its own lesson covers, or the lesson
                // stops being the unit of learning the case claims to sit inside.
                for (const id of [case_.focus, ...case_.vs]) {
                    if (!covered.has(id)) {
                        throw new Error(`contrasts.json: family "${familyId}" lesson "${lesson.id}" has a case naming "${id}", which is not one of the lesson's points.`);
                    }
                }
                if (!case_.situation?.trim() || !case_.guidance?.trim()) {
                    throw new Error(`contrasts.json: family "${familyId}" case for "${case_.focus}" is missing situation or guidance text.`);
                }
                caseCount++;
            }
        }

        index[familyId] = {
            lessons: fam.lessons.map(lesson => {
                const caseIds = new Set<string>();
                return {
                    id: lesson.id,
                    title: sanitize(lesson.title),
                    points: lesson.points,
                    cases: lesson.cases.map(c => {
                        const caseId = contrastCaseId(familyId, lesson.id, c.focus, c.vs);
                        if (caseIds.has(caseId)) {
                            throw new Error(`contrasts.json: family "${familyId}" lesson "${lesson.id}" has two cases for "${c.focus}" against ${c.vs.join(', ')}: merge them.`);
                        }
                        caseIds.add(caseId);
                        const from: GrammarTextSource = { source: 'gokan', ref: caseId };
                        const text: TextByLanguage = {};
                        addRenderings(text, lang, [
                            grammarProse('family', caseId, lang, 'situation', sanitize(c.situation), from),
                            grammarProse('family', caseId, lang, 'guidance', sanitize(c.guidance), from),
                        ]);
                        return { focus: c.focus, vs: c.vs, text };
                    }),
                };
            }),
            text: members.text,
        };
    }

    // Interchangeable members: a `variant`-axis sibling has no differentiator to
    // teach, so it never carries a lesson (asserted above). It still needs to be
    // SAID, though - the regardless-a-or-b family is ten near-identical literary
    // forms, and a learner met with ten cards and no comment will assume there
    // must be a distinction and go looking for one that does not exist. So every
    // family with two or more of them gets a flat list instead of a lesson, and
    // the consumer renders it as "these are interchangeable, pick by feel".
    //
    // Emitted for families with no authored lessons at all, which is the usual
    // case for a pure variant family - hence the merge into whatever `index`
    // already holds rather than a second pass over `raw`.
    for (const [familyId, family] of familyMembers) {
        const interchangeable = family.ids.filter(id => axisOf(id) === 'variant');
        if (interchangeable.length < 2) continue;
        const existing = index[familyId];
        if (existing) existing.interchangeable = interchangeable;
        else index[familyId] = { lessons: [], interchangeable, text: family.text };
    }

    return { index, caseCount };
}

/** kuromoji tokens annotated with their character-offset span in the original sentence. */
interface SpannedToken {
    token: kuromoji.IpadicFeatures;
    start: number;
    end: number;
}

function spanTokens(tokens: kuromoji.IpadicFeatures[]): SpannedToken[] {
    let offset = 0;
    return tokens.map(token => {
        const start = offset;
        offset += token.surface_form.length;
        return { token, start, end: offset };
    });
}

/** Builds a single per-kuromoji-token GrammarExampleWord, the fallback for text a sentence-match didn't cover. */
/**
 * Resolves one kuromoji token to a vocab entry, or to null.
 *
 * Null is a perfectly good answer: an unlinked word is rendered literally, is
 * never turned into a blank, and is never clickable - so precision matters far
 * more than coverage here. A WRONG link is actively harmful, because
 * `useGrammarOrchestration` feeds positive SRS credit to the linked vocabId when
 * its blank is answered correctly: a mislinked word silently trains the wrong
 * entry in the learner's vocab queue.
 *
 * The reading fallback below used to fire for any token that missed a
 * written-form match, which produced systematically wrong links - 25.4% of all
 * links were a kana surface resolved to a kanji entry, including あり -> 蟻
 * ("ant", the reported bug), なく -> 泣く ("to cry"), なり -> 鳴り ("ringing"),
 * し -> 死 ("death") and する -> 擦る ("to rub"). Two guards now apply:
 *
 *  1. Never look up a CONJUGATED surface's reading as if it were a dictionary
 *     word. あり's reading is あり, but あり is not a word - ある is. Only the
 *     dictionary form's own reading is looked up.
 *  2. Never accept an AMBIGUOUS reading. Several entries sharing a reading means
 *     the frequency-ordered index would just hand back the commonest homophone.
 */
function wordFromToken(token: kuromoji.IpadicFeatures, lookup: ReturnType<typeof buildVocabLookup>): GrammarExampleWord {
    let match: { id: string; r: string } | undefined;
    const hasBase = token.basic_form && token.basic_form !== '*';
    const isInflected = hasBase && token.basic_form !== token.surface_form;

    if (CONTENT_POS.has(token.pos)) {
        // A conjugated token is looked up by its dictionary form FIRST. Its surface
        // is a stem, and a stem is often also a different word: 来 (来る's stem in
        // 来ました) is the entry 来 "next" (らい), so the surface-first lookup linked
        // every 見に来ました to the wrong word and made the blank's kana らい.
        match = isInflected
            ? lookup.byWrittenForm.get(token.basic_form) ?? lookup.byWrittenForm.get(token.surface_form)
            : lookup.byWrittenForm.get(token.surface_form);

        if (!match) {
            // Short inflected kana fragments are where kuromoji's analysis is
            // least reliable, and a wrong basic_form sends the match to an
            // unrelated lexeme: すれ (する's conditional stem) is analysed as a
            // form of 擦れる "to chafe", せれ as 競る "to compete", てら as 照る
            // "to shine". Requiring 3+ characters drops those while keeping real
            // inflections like わから -> 分かる.
            const tooShortToTrust = isInflected && token.surface_form.length < 3;
            // A kana dictionary form is its own reading, so this reaches entries
            // stored under a kanji written form (あります -> あり, base ある).
            const dictionaryReading = tooShortToTrust ? null
                : hasBase && KANA_ONLY.test(token.basic_form)
                ? token.basic_form
                // Otherwise only an uninflected kana token may be looked up by
                // its reading (いつも, かたわら).
                : (KANA_ONLY.test(token.surface_form) && token.basic_form === token.surface_form && token.reading)
                    ? katakanaToHiragana(token.reading)
                    : null;

            if (dictionaryReading && !lookup.ambiguousReadings.has(dictionaryReading)) {
                match = lookup.byReading.get(dictionaryReading);
            }
        }
    }

    // kuromoji uses the literal string '*' as its "no base form" sentinel
    // (particles, symbols); only keep baseForm when it's a real, different form.
    const baseForm = token.basic_form && token.basic_form !== '*' && token.basic_form !== token.surface_form
        ? token.basic_form
        : undefined;

    // The reading of THIS occurrence, not of the dictionary form: 来 in 来ました is
    // き, and くる is not something the learner can type into that blank. Matches
    // what a merged sentence-match already carries (きます for 来ます).
    const reading = match && isInflected && token.reading && token.reading !== '*'
        ? katakanaToHiragana(token.reading)
        : match?.r;

    return match
        ? { surface: token.surface_form, vocabId: match.id, reading, baseForm }
        : { surface: token.surface_form, vocabId: null, baseForm };
}

/**
 * Tokenizes one example sentence and resolves each word against the compiled
 * vocab dataset, reusing `gokan-dataset`'s own sentence-matching pipeline
 * (`SentenceTokenizer`, the same one vocab's `compiled/sentences/*.json` is
 * built with - see `build-data.ts`) instead of grammar's own earlier
 * per-token-only lookup. That earlier approach only matched a token's bare
 * surface/base form one at a time, missing multi-token compounds (顰蹙を買う)
 * and conjugation-aware deinflection (かい→買う) the same way vocab sentences
 * already handled - grammar's word-linking quality was needlessly worse than
 * vocab's for no reason other than not sharing the pipeline. Reusing it here
 * closes that gap and keeps the two activities' "click a word to see its
 * vocab entry" experience consistent, per the project's "minimize duplicated
 * UX/logic between quiz types" principle (mirrors `useQuizFocusManagement`
 * and `SRSHistoryGraph` being shared rather than reimplemented per activity).
 *
 * `SentenceTokenizer.extractMatches` returns matches keyed by DICTIONARY term
 * (not necessarily the literal surface text - a conjugated span like
 * "くれました" is returned under the key "くれる"), with character-offset
 * `start`/`length` spans into `jp` (possibly covering several kuromoji tokens
 * at once, e.g. a compound or a verb + its trailing auxiliary chain). Matches
 * are resolved to a vocabId via the SAME `lookup.byWrittenForm` grammar
 * already builds from `compiled/index/search.json` - no new vocab index is
 * needed. `GrammarExampleWord[]` still needs one entry per contiguous
 * surface slice (not an offset map, unlike vocab's `Sentence.matches`) so
 * `words[].map(w => w.surface).join('')` keeps reconstructing `jp` exactly
 * and `grammar-pattern-matcher.ts`'s span-based matching keeps working
 * unchanged - accepted sentence-matches become ONE merged word entry each
 * (spanning what was previously several kuromoji tokens), and any text a
 * match didn't cover falls back to the original per-kuromoji-token entries.
 *
 * A sentence-match is only accepted if at least one of the kuromoji tokens
 * it spans has a content POS tag (`CONTENT_POS`) - preserves the existing
 * "particles/symbols always stay literal, never a blank candidate" guarantee
 * even though `SentenceTokenizer` itself has no POS awareness (it matches
 * purely against the vocab surface-form set, which does include some
 * particle/conjunction JMDict entries).
 *
 * One real tension worth documenting rather than silently accepting: this
 * merging is actively BAD for `grammar-pattern-matcher.ts`'s pattern-marker
 * discovery, which wants maximally FINE-grained tokens so its multi-token
 * span search can find arbitrary `formation` substrings - a formation
 * literal like "ずにはいられない" can no longer be found once those characters
 * get swallowed into one large merged word (e.g. a verb match's trailing
 * auxiliary-chain absorption; `SentenceTokenizer`'s own look-ahead extension
 * for verb/adjective conjugations - see its doc comment). Measured directly:
 * running `locatePattern` against the merged output regressed pattern
 * coverage from 99.9%/98.1% to 98.9%/94.6% (8 more points losing their
 * anchor). Fixed by NOT accepting that regression - `locatePattern` runs
 * against a separate fine-grained, one-word-per-kuromoji-token array (same
 * granularity as before this change), and the resulting indices are mapped
 * onto the merged output afterward via `fineToMerged` (every original token
 * index a merged word absorbed maps to that merged word's index). This
 * keeps both properties: full pattern-location accuracy AND compound/
 * conjugation-aware vocab linking, rather than trading one for the other.
 */
/** Derived forms that are themselves ichidan verbs: an auxiliary attaches to their stem (もらえ + ます, 切れ + なかった). */
const ICHIDAN_DERIVED_FORMS: ConjugationForm[] = ['potential', 'passive', 'causative', 'causative-passive'];

/**
 * Shortest verb form looked for. A one-kana stem (み of みる, い of いる) occurs
 * all over a sentence, and every such hit would be a false anchor.
 */
const MIN_INFLECTED_FORM = 2;

/**
 * The conjugated forms of a pattern marker that ends in a verb, for the matcher
 * (grammar-pattern-matcher.ts, doc comment point 10): みる -> みたい, もらう ->
 * もらえ, 切る -> 切れ, あげます -> あげたい. The marker is tokenized to find that
 * verb and its class, and every form the dataset's conjugator produces is
 * offered, plus the stems auxiliaries attach to: the ます-stem (すぎ in
 * 遊びすぎはしない) and the stem of a derived ichidan form (もらえ in もらえますか).
 * A marker that does not end in a verb gets nothing. Shortest form first. Memoized per marker, since
 * a point's formation is matched against every one of its examples.
 */
export function markerInflector(tokenizer: kuromoji.Tokenizer<kuromoji.IpadicFeatures>): MarkerInflector {
    const forms = Object.keys(FORM_LABELS) as ConjugationForm[];
    const cache = new Map<string, string[]>();

    return marker => {
        const cached = cache.get(marker);
        if (cached) return cached;

        const tokens = tokenizer.tokenize(marker);
        // The verb is the last token, or the one before a final polite ます (あげます).
        let v = tokens.length - 1;
        if (v > 0 && tokens[v].pos === '助動詞' && tokens[v].basic_form === 'ます') v--;
        const verb = tokens[v];
        const wordClass = verb && verb.pos === '動詞'
            ? classify(verb.basic_form, verb.pos, verb.pos_detail_1, verb.conjugated_type)
            : null;

        const out = new Set<string>();
        if (wordClass) {
            const prefix = tokens.slice(0, v).map(t => t.surface_form).join('');
            for (const form of forms) {
                const conjugation = conjugate(verb.basic_form, verb.basic_form, wordClass, form);
                if (!conjugation) continue;
                for (const written of [conjugation.written, ...(conjugation.alternatives ?? []).map(a => a.written)]) {
                    const candidates = [written];
                    if (ICHIDAN_DERIVED_FORMS.includes(form) && written.endsWith('る')) candidates.push(written.slice(0, -1));
                    if (form === 'masu' && written.endsWith('ます')) candidates.push(written.slice(0, -2));
                    // The length floor is on the string actually searched for: させ (さ +
                    // せる's stem) is as distinctive as any two-kana form.
                    for (const c of candidates.map(c => prefix + c)) {
                        if (c.length >= MIN_INFLECTED_FORM && c !== marker) out.add(c);
                    }
                }
            }
        }

        // Shortest first: the matcher takes the first form it finds, and the blank
        // should cover the marker and as little of its ending as possible (させ of
        // させました, not the whole させました, which also asks for the tense).
        const result = Array.from(out).sort((a, b) => a.length - b.length);
        cache.set(marker, result);
        return result;
    };
}

export function buildExampleWords(
    tokenizer: kuromoji.Tokenizer<kuromoji.IpadicFeatures>,
    sentenceTokenizer: SentenceTokenizer,
    vocabSet: Set<string>,
    lookup: ReturnType<typeof buildVocabLookup>,
    jp: string,
    formation: string,
    /** The point's title - the only place a repeating marker is stated; see locatePattern. */
    title = '',
    /** Conjugated forms of a verb marker (markerInflector); absent means markers are looked for as written. */
    inflect?: MarkerInflector
): { words: GrammarExampleWord[]; patternWordIndices: number[]; host?: GrammarExampleHost } {
    const spanned = spanTokens(tokenizer.tokenize(jp));

    // Fine-grained pass, purely to feed locatePattern - see doc comment.
    // A conjugated token offers no reading here. A stem's reading is a fragment
    // that can equal a kana marker by accident (言い in 言いたい reads いい, the
    // marker of ～ばいい), and the dictionary form's reading used to do the same
    // (行こ carried いく and took the anchor of ～ていく). Its surface and base
    // form still match normally.
    const fineWords = spanned.map(st => {
        const word = wordFromToken(st.token, lookup);
        return word.baseForm ? { ...word, reading: undefined } : word;
    });
    const fineHit = locatePattern(formation, fineWords, title, inflect) ?? [];

    const rawMatches = sentenceTokenizer.extractMatches(jp, vocabSet);
    const candidates: { term: string; start: number; length: number; reading?: string }[] = [];
    for (const [term, occurrences] of Object.entries(rawMatches)) {
        for (const m of occurrences) candidates.push({ term, ...m });
    }

    // Keep only matches covering at least one content-POS token - see doc comment.
    const eligible = candidates.filter(m => {
        const end = m.start + m.length;
        return spanned.some(st => st.start < end && st.end > m.start && CONTENT_POS.has(st.token.pos));
    });

    // Overlap resolution, mirroring build-data.ts's vocab sentence pipeline exactly:
    // longest span wins, ties broken by longer literal term, then earliest first.
    eligible.sort((a, b) => b.length - a.length || b.term.length - a.term.length);
    const accepted: typeof eligible = [];
    for (const m of eligible) {
        const mEnd = m.start + m.length;
        const overlaps = accepted.some(a => m.start < a.start + a.length && mEnd > a.start);
        if (!overlaps) accepted.push(m);
    }
    accepted.sort((a, b) => a.start - b.start);

    // Merge-span guard. `SentenceTokenizer` extends a verb/adjective match over
    // its whole conjugation chain, and when the point's own marker sits in that
    // chain the merged word swallows it: 読みぬく became ONE word linked to 読む,
    // so `~ぬく`'s blank asked for the entire conjugated verb instead of ぬく and
    // graded it against 読む's accept-list. Same shape for 見ながら / ながら,
    // 食べてしまう / てしまう and seven more points.
    //
    // The fine-grained pass already found the right anchor (just ぬく), so the
    // fix is to refuse the merge rather than to re-map it: any match that covers
    // an anchor token AND reaches beyond it is dropped, and `emitGap` then emits
    // those tokens individually. The vocab link survives on the stem token
    // (読み has basic_form 読む, which `byWrittenForm` resolves), so this costs the
    // compound surface, not the linking.
    const anchorSpans = fineHit.map(i => spanned[i]).filter(Boolean);
    const merged = accepted.filter(m => {
        const mEnd = m.start + m.length;
        const covered = anchorSpans.filter(st => st.start >= m.start && st.end <= mEnd);
        if (covered.length === 0) return true;
        // Kept when the merge IS the anchor and nothing more - a marker that the
        // vocab index happens to carry as a word is still a legitimate link.
        const lo = Math.min(...covered.map(st => st.start));
        const hi = Math.max(...covered.map(st => st.end));
        return m.start === lo && mEnd === hi;
    });

    const words: GrammarExampleWord[] = [];
    // Maps an original (fine-grained) token index to the index in `words[]` it
    // ended up merged into - lets a fine-grained patternWordIndices hit be
    // translated onto the merged output below.
    const fineToMerged = new Map<number, number>();
    let cursor = 0;

    const emitGap = (from: number, to: number) => {
        spanned.forEach((st, fineIndex) => {
            if (st.start >= from && st.end <= to) {
                fineToMerged.set(fineIndex, words.length);
                words.push(wordFromToken(st.token, lookup));
            }
        });
    };

    for (const m of merged) {
        emitGap(cursor, m.start);

        const surface = jp.slice(m.start, m.start + m.length);
        const resolved = lookup.byWrittenForm.get(m.term);
        // baseForm only when the matched dictionary term differs from the actual
        // surface text (e.g. surface "くれました" matched under term "くれる") -
        // a compound match's term already equals its surface, so no baseForm needed.
        const baseForm = m.term !== surface ? m.term : undefined;

        const mergedIndex = words.length;
        spanned.forEach((st, fineIndex) => {
            if (st.start >= m.start && st.end <= m.start + m.length) fineToMerged.set(fineIndex, mergedIndex);
        });

        // The learned reading unless the tokenizer's agrees with it (see occurrenceReading):
        // a compound it builds from several tokens glues their readings together (一週間
        // as いちしゅうかん). A span written differently from its term is conjugated.
        const reading = resolved
            ? occurrenceReading({ term: m.term, surface, tokenizerReading: m.reading, primary: resolved.r, inflecting: m.term !== surface }).reading
            : undefined;
        words.push(resolved
            ? { surface, vocabId: resolved.id, reading: reading ?? resolved.r, baseForm }
            : { surface, vocabId: null, baseForm });

        cursor = m.start + m.length;
    }
    emitGap(cursor, jp.length);

    const patternWordIndices = Array.from(new Set(
        fineHit.map(i => fineToMerged.get(i)).filter((i): i is number => i !== undefined)
    )).sort((a, b) => a - b);

    const host = hostOf(spanned, fineHit, fineToMerged, words, patternWordIndices);
    return { words, patternWordIndices, ...(host ? { host } : {}) };
}

/**
 * The conjugated word the located pattern attaches to, on the merged `words[]`
 * (src/utils/hostWord.ts). Found on the fine-grained tokens, where a verb and
 * its auxiliaries are separate, then mapped like the pattern itself. Undefined
 * unless the words from the host's head up to the pattern are one contiguous
 * run that is written differently from the dictionary form: an unconjugated
 * host leaves nothing to ask for.
 */
function hostOf(
    spanned: SpannedToken[],
    fineHit: number[],
    fineToMerged: Map<number, number>,
    words: GrammarExampleWord[],
    patternWordIndices: number[],
): GrammarExampleHost | undefined {
    if (fineHit.length === 0 || patternWordIndices.length === 0) return undefined;
    const markerStart = Math.min(...fineHit);
    const head = hostHead(spanned.map(st => toMorphToken(st.token)), markerStart);
    if (head === null) return undefined;

    const wordIndices: number[] = [];
    for (let i = head; i < markerStart; i++) {
        const merged = fineToMerged.get(i);
        if (merged === undefined) return undefined;
        if (!wordIndices.includes(merged)) wordIndices.push(merged);
    }
    const first = wordIndices[0];
    const contiguous = wordIndices.every((w, k) => w === first + k);
    if (!contiguous || wordIndices.some(w => patternWordIndices.includes(w))) return undefined;
    if (wordIndices[wordIndices.length - 1] !== patternWordIndices[0] - 1) return undefined;

    // A merged word starting before the head (勉強 of 勉強して) names its own
    // dictionary form; without one, the lemma would not cover what the learner types.
    const wordStart = words.slice(0, first).reduce((n, w) => n + w.surface.length, 0);
    const lemma = words[first].baseForm ?? (wordStart === spanned[head].start ? spanned[head].token.basic_form : undefined);
    if (!lemma || lemma === '*') return undefined;
    const surface = wordIndices.map(w => words[w].surface).join('');
    if (surface === lemma) return undefined;

    // The kana of the host as this sentence reads it, token by token: a host that
    // links to no entry (most do not) has no other reading, and the answer is typed in kana.
    let reading = '';
    for (const [i, st] of spanned.entries()) {
        const merged = fineToMerged.get(i);
        if (merged === undefined || !wordIndices.includes(merged)) continue;
        const kana = st.token.reading && st.token.reading !== '*' ? katakanaToHiragana(st.token.reading) : st.token.surface_form;
        if (!KANA_ONLY.test(kana)) return undefined;
        reading += kana;
    }
    return { wordIndices, lemma, reading };
}

/**
 * The host an example keeps: only where the exercise should ask for it
 * (GrammarExampleHost). An inflection point always asks for its conjugated word.
 */
export function keptHost(
    located: Pick<GrammarExample, 'host'>,
    point: { kind: GrammarPoint['kind']; formation: string },
): GrammarExampleHost | undefined {
    return point.kind === 'inflection' || demandsHostForm(point.formation) ? located.host : undefined;
}

/**
 * The formation an upstream point's examples are located against. A construction's corrected
 * formation fixes its anchor too (a wrong attachment in `formation` is a wrong anchor), so it is
 * the one read. An inflection point's is not: its blank is found by conjugating
 * (inflectionBlank), and its corrected formation is written for a learner, with worked examples
 * and the forms around it (書かずに, 高くなる and 高くする), each a literal the matcher would take
 * for the pattern. Read, they moved n3-025's blank onto the ない of 良くない and n4-005's onto
 * the し of 明るくします, so an inflection point keeps the formation upstream wrote.
 */
export function formationToLocate(id: string, upstream: string, corrected: string | undefined): string {
    return POINT_FORMS[id] ? upstream : corrected ?? upstream;
}

/**
 * What a curated example of an inflection point asks for. In order:
 * 1. the word before a located ending, with it (笑わ + ずに): the matcher found
 *    the point's marker and a conjugated word in front of it;
 * 2. the one word the sentence writes in the point's form, found by conjugating
 *    (飲んで in 飲んで、出かけます, where the matcher's literal て is ambiguous);
 * 3. the located pattern's own word, when it is conjugated and the sentence has
 *    no word in the form as the conjugator writes it (食べたいです, whose です
 *    continues the form; 褒められ in 褒められました).
 * Otherwise the pattern as located, with no host: the point stays on its drill.
 */
function inflectionBlank(
    located: Pick<GrammarExample, 'words' | 'patternWordIndices' | 'host'>,
    raw: kuromoji.IpadicFeatures[],
    findForms: ReturnType<typeof createFormFinder>,
    form: ConjugationForm,
    jp: string,
): Pick<GrammarExample, 'patternWordIndices' | 'host'> {
    if (located.host) return { patternWordIndices: located.patternWordIndices, host: located.host };
    const inForm = findForms(formTokens(raw), jp).filter(f => f.form === form);
    const inflected = inForm.length === 1 ? inflectedWordIn(located.words, raw, inForm[0]) : null;
    if (inflected) return inflected;

    const indices = located.patternWordIndices;
    const own = inForm.length === 0 && indices.length > 0 && indices.every((w, k) => w === indices[0] + k)
        ? located.words[indices[0]].baseForm
        : undefined;
    const reading = indices.map(i => located.words[i].reading ?? located.words[i].surface).join('');
    return {
        patternWordIndices: indices,
        ...(own && KANA_ONLY.test(reading) ? { host: { wordIndices: indices, lemma: own, reading } } : {}),
    };
}

/**
 * A conjugated word of a sentence as an inflection point's blank: the form the
 * finder located (inflectedForms.ts) is both the pattern and its own host, given
 * as its dictionary form. Null when a word of `words[]` straddles the form's
 * edge, or a token in it has no kana reading.
 */
export function inflectedWordIn(
    words: GrammarExampleWord[],
    raw: kuromoji.IpadicFeatures[],
    found: Pick<FoundForm, 'start' | 'end' | 'lemma'>,
): Required<Pick<GrammarExample, 'patternWordIndices' | 'host'>> | null {
    const wordIndices: number[] = [];
    let offset = 0;
    for (const [i, w] of words.entries()) {
        const wordEnd = offset + w.surface.length;
        if (offset >= found.start && wordEnd <= found.end) wordIndices.push(i);
        else if (offset < found.end && wordEnd > found.start) return null;
        offset = wordEnd;
    }
    let reading = '';
    for (const st of spanTokens(raw)) {
        if (st.start < found.start || st.end > found.end) continue;
        reading += st.token.reading && st.token.reading !== '*' ? katakanaToHiragana(st.token.reading) : st.token.surface_form;
    }
    if (wordIndices.length === 0 || !KANA_ONLY.test(reading)) return null;
    return { patternWordIndices: wordIndices, host: { wordIndices, lemma: found.lemma, reading } };
}

/**
 * Each point's group in same-meaning.json, itself included. `familyIdOf` gives a canonical point's
 * family, and undefined for an id that is not one: a group must sit in one family, where a lesson
 * compares its points.
 */
export function sameMeaningGroupsOf(groups: { means: string; points: string[] }[], familyIdOf: (id: string) => string | undefined): Map<string, string[]> {
    const groupOf = new Map<string, string[]>();
    for (const { means, points } of groups) {
        const families = new Set(points.map(familyIdOf));
        if (points.length < 2 || families.size !== 1 || families.has(undefined)) {
            throw new Error(`same-meaning.json: "${means}" must name two or more canonical points of one family: ${points.map(id => `${id} (${familyIdOf(id) ?? 'none'})`).join(', ')}`);
        }
        for (const id of points) {
            if (groupOf.has(id)) throw new Error(`same-meaning.json: "${id}" is in two groups.`);
            groupOf.set(id, points);
        }
    }
    return groupOf;
}

/**
 * The blank of a sentence a lesson gives its own point (lessons.json): the words of its `target`,
 * and, when it names the word's dictionary form, the host a quiz asks to conjugate. `target` must
 * then be exactly the form taught, or the quiz would ask for one form and expect another.
 */
export function lessonExampleBlank(
    pointId: string,
    example: Pick<AuthoredLessonExample, 'jp' | 'target' | 'lemma'>,
    words: GrammarExampleWord[],
    formsOf: (lemma: string) => { written: string; reading: string }[],
): Pick<GrammarExample, 'patternWordIndices' | 'host'> {
    const at = example.jp.indexOf(example.target);
    if (at < 0) throw new Error(`lessons.json: ${pointId}: "${example.target}" is not in "${example.jp}".`);
    const wordIndices: number[] = [];
    let offset = 0;
    for (const [i, w] of words.entries()) {
        const end = offset + w.surface.length;
        if (offset >= at && end <= at + example.target.length) wordIndices.push(i);
        else if (offset < at + example.target.length && end > at) throw new Error(`lessons.json: ${pointId}: "${example.target}" cuts the word "${w.surface}" of "${example.jp}".`);
        offset = end;
    }
    if (example.lemma === undefined) return { patternWordIndices: wordIndices };
    const made = formsOf(example.lemma).find(f => f.written === example.target);
    if (!made) throw new Error(`lessons.json: ${pointId}: "${example.target}" is not the point's form of ${example.lemma}.`);
    return { patternWordIndices: wordIndices, host: { wordIndices, lemma: example.lemma, reading: made.reading } };
}

/** An example as the core keeps it: its translation is a rendering from wherever the example was read. */
function assembledExample(
    pointId: string,
    raw: { jp: string; romaji: string; en: string },
    located: Pick<GrammarExample, 'words' | 'patternWordIndices' | 'host'>,
    from: GrammarTextSource,
    seen: Set<string>,
): GrammarExample {
    const exampleId = grammarExampleId(pointId, raw.jp);
    if (seen.has(exampleId)) throw new Error(`${pointId}: the example "${raw.jp}" is listed twice, so it has no id of its own.`);
    seen.add(exampleId);
    const text: TextByLanguage = {};
    if (raw.en) addRenderings(text, SOURCE_LANG, [grammarTranslation('grammar', exampleId, SOURCE_LANG, raw.en, from)]);
    return { jp: raw.jp, romaji: raw.romaji, words: located.words, patternWordIndices: located.patternWordIndices, ...(located.host ? { host: located.host } : {}), text };
}

/**
 * A point's core title and romaji (slot codes for the source's slot words), and its text: the
 * title's name and, where the core would not render back to it, the source's own spelling
 * (src/text/grammarSlots.ts), then its prose fields and any further labels.
 */
function pointTitleAndText(
    id: string,
    upstream: { title: string; romaji?: string },
    titleFrom: GrammarTextSource,
    prose: [field: string, value: string | undefined, from: GrammarTextSource][],
    labels: Label[],
    lessonName?: string,
): { title: string; romaji?: string; text: TextByLanguage } {
    const neutral = neutralTitle(upstream.title, upstream.romaji, SOURCE_LANG);
    const titleLabel = (field: string, value: string | undefined): Label[] =>
        value === undefined ? [] : [grammarLabel('grammar', id, SOURCE_LANG, field, value, titleFrom)];
    const renderings: Rendering[] = [
        ...(lessonName !== undefined ? [grammarLabel('grammar', id, SOURCE_LANG, 'name', lessonName, { source: 'gokan', ref: id })] : titleLabel('name', neutral.name)),
        // A lesson's name replaces the source's, so its own spelling of the title goes with it.
        ...titleLabel('title', lessonName !== undefined ? undefined : neutral.ownTitle),
        ...titleLabel('romaji', neutral.ownRomaji),
        ...prose.flatMap(([field, value, from]) => (value === undefined ? [] : [grammarProse('grammar', id, SOURCE_LANG, field, value, from)])),
        ...labels,
    ];
    const text: TextByLanguage = {};
    addRenderings(text, SOURCE_LANG, renderings);
    return { title: neutral.title, ...(neutral.romaji !== undefined ? { romaji: neutral.romaji } : {}), text };
}

async function main() {
    console.log('📖 Building grammar dataset...');

    if (!fs.existsSync(SEARCH_INDEX_PATH)) {
        throw new Error(`Vocab search index not found at ${SEARCH_INDEX_PATH}. Run 'bun run build:data' first.`);
    }

    const searchIndex: SearchIndex = JSON.parse(fs.readFileSync(SEARCH_INDEX_PATH, 'utf-8'));
    if (!fs.existsSync(VOCAB_DIR)) {
        throw new Error(`${VOCAB_DIR} not found. Run 'bun run build:data' first - the kana-spelling gate in buildVocabLookup reads it.`);
    }
    const kanaWritableIds = buildKanaWritableIds(searchIndex);
    console.log(`  ✓ ${kanaWritableIds.size} entries whose kana spelling is a real written form`);
    const lookup = buildVocabLookup(searchIndex, kanaWritableIds);
    // Written forms only (matches build-data.ts's own vocabSet for its sentence
    // pipeline) - SentenceTokenizer matches literal surface text, not readings.
    const vocabSet = new Set(lookup.byWrittenForm.keys());

    // Optional - most points have no close synonym and simply won't appear in
    // this mapping. Points present get formalityLevel/usageNote/family merged
    // into their output; absent points build exactly as before.
    const formalityMap: FormalityMap = fs.existsSync(FORMALITY_PATH)
        ? readAuthoredJson(FORMALITY_PATH)
        : {};

    // Optional too - an empty/absent file simply means nothing is deduplicated.
    const overrideMap: OverrideMap = fs.existsSync(OVERRIDES_PATH)
        ? Object.fromEntries(Object.entries(
            readAuthoredJson<Record<string, OverrideEntry>>(OVERRIDES_PATH)
        ).filter(([id]) => !id.startsWith('_')))
        : {};

    // What each point is built on (src/utils/buildingBlocks.ts). Required: every conjugation
    // point needs an entry. Validated once every point is emitted, below.
    const buildingBlocks: Record<string, BuildingBlockEntry> = Object.fromEntries(Object.entries(
        readAuthoredJson<Record<string, BuildingBlockEntry>>(BUILDING_BLOCKS_PATH)
    ).filter(([id]) => !id.startsWith('_')));
    const builtOn = (id: string): Pick<GrammarPoint, 'builtOn'> => buildingBlocks[id] ? { builtOn: builtOnOf(buildingBlocks[id]) } : {};
    const emittedPoints = new Map<string, { kind: string; variantOf?: string }>();

    const duplicateMap: DuplicateMap = fs.existsSync(DUPLICATES_PATH)
        ? readAuthoredJson(DUPLICATES_PATH)
        : {};
    const droppedIds = new Set(Object.keys(duplicateMap));

    // Keys beginning with '_' are documentation, not point ids.
    const kindMapRaw: Record<string, unknown> = fs.existsSync(KINDS_PATH)
        ? JSON.parse(fs.readFileSync(KINDS_PATH, 'utf-8'))
        : {};
    const kindMap: KindMap = Object.fromEntries(
        Object.entries(kindMapRaw).filter(([key]) => !key.startsWith('_'))
    ) as KindMap;

    const variantMapRaw: Record<string, unknown> = fs.existsSync(VARIANTS_PATH)
        ? readAuthoredJson(VARIANTS_PATH)
        : {};
    const variantMap: VariantMap = Object.fromEntries(
        Object.entries(variantMapRaw).filter(([key]) => !key.startsWith('_'))
    ) as VariantMap;

    const ALLOWED_RELATIONS = new Set(['politeness', 'particle', 'contraction', 'particle+politeness', 'rendaku']);
    for (const [id, entry] of Object.entries(variantMap)) {
        if (!ALLOWED_RELATIONS.has(entry.relation)) {
            throw new Error(
                `variants.json: "${id}" declares relation "${entry.relation}", which is not one of ` +
                `${[...ALLOWED_RELATIONS].join(', ')}. A grouping claim must name a known operation - ` +
                `if none applies the points are lexical siblings and must not be grouped.`
            );
        }
        if (variantMap[entry.variantOf]) {
            throw new Error(`variants.json: "${id}" points at "${entry.variantOf}", which is itself a variant. Collapse the chain.`);
        }
        if (droppedIds.has(entry.variantOf)) {
            throw new Error(`variants.json: "${id}" points at "${entry.variantOf}", which is dropped as a duplicate.`);
        }
        if (id === entry.variantOf) {
            throw new Error(`variants.json: "${id}" is its own canonical.`);
        }
    }

    // A usageNote that names a realization operation is a claim that this point
    // and some sibling are one form of one construction. Until this check
    // existed the two mechanisms never met: 17 points asserted such a relation
    // in prose and NOT ONE carried a variantOf, so じゃ / それじゃ was not an
    // isolated miss but the one case that happened to get hand-fixed. Every
    // other ている, もらう and んです card shipped as its own SRS entry.
    //
    // Deliberately narrow. It matches only an explicit derivational claim, not
    // the weaker "near-interchangeable" wording the 11 axis: 'variant' points
    // share - those are a product question (one recognition set, or N cards?)
    // rather than a data error, and failing the build on them would force an
    // answer this check has no business forcing.
    const REALIZATION_CLAIM = /contraction of|contraction \(|contracted form of|counterpart of|rendaku|short (?:for|form of)|softer sound/i;
    const exemptRaw = (variantMapRaw['_exempt'] ?? {}) as Record<string, string>;
    const exempt = new Set(Object.keys(exemptRaw).filter(key => !key.startsWith('_')));
    const canonicalIds = new Set(Object.values(variantMap).map(entry => entry.variantOf));
    for (const [id, entry] of Object.entries(formalityMap)) {
        if (id.startsWith('_') || !entry.usageNote) continue;
        if (!REALIZATION_CLAIM.test(entry.usageNote)) continue;
        // Either end of the relation satisfies it: the canonical's own note
        // describes the pair just as often as the variant's does.
        if (variantMap[id] || canonicalIds.has(id) || exempt.has(id)) continue;
        if (droppedIds.has(id)) continue;
        throw new Error(
            `formality.json: "${id}" says it is a realization of another point ("${entry.usageNote.trim()}") ` +
            `but is neither a variant, nor the canonical of one, nor listed in variants.json's _exempt. ` +
            `Either group it in variants.json or record in _exempt why it stays a separate point.`
        );
    }

    // A canonical that is itself dropped would leave consumers chasing an alias
    // to a point that doesn't exist. Chains must be collapsed when the file is
    // authored, so this is a hard error rather than a silent re-resolve.
    for (const [dupId, entry] of Object.entries(duplicateMap)) {
        if (droppedIds.has(entry.canonical)) {
            throw new Error(
                `duplicates.json: "${dupId}" points at canonical "${entry.canonical}", which is itself ` +
                `listed as a duplicate. Collapse the chain so every canonical is a surviving point.`
            );
        }
        if (entry.relation && entry.relation !== 'redundant' && entry.relation !== 'contrast') {
            throw new Error(
                `duplicates.json: "${dupId}" has relation "${entry.relation}"; allowed values are ` +
                `"redundant" (the default) and "contrast".`
            );
        }
        if (entry.relation === 'contrast' && !entry.differentiator?.trim()) {
            throw new Error(
                `duplicates.json: "${dupId}" is a 'contrast' merge but carries no differentiator. ` +
                `Collapsing a contrastive pair is only honest if the surviving point says what the ` +
                `two settings are - see DuplicateEntry.`
            );
        }
        if (entry.relation !== 'contrast' && entry.differentiator) {
            throw new Error(`duplicates.json: "${dupId}" has a differentiator but is not a 'contrast' merge.`);
        }
        if (dupId === entry.canonical) {
            throw new Error(`duplicates.json: "${dupId}" is listed as its own canonical.`);
        }
    }

    // Group by family.id so `relatedPoints` can be derived rather than hand-
    // maintained, and so families.json can be emitted. Also catches a real
    // authoring mistake: the same family.id used with two different names.
    // Dropped duplicates are excluded up front, so no family ever lists a
    // member that was never written.
    const familyMembers = new Map<string, { name: string; ids: string[]; text: TextByLanguage }>();
    for (const [id, entry] of Object.entries(formalityMap)) {
        if (!entry.family) continue;
        if (droppedIds.has(id)) continue;
        // A realization variant is subsumed by its canonical, which carries the
        // family; the variant must not ALSO be filed under one, or it shows up as
        // an independent family member (and in its siblings' relatedPoints) while
        // being taught only through the canonical's card - the exact inconsistency
        // that left じゃ (n5-004) in the sequence-then family while それじゃ (n5-005)
        // was not. Fail loudly so the authoring mistake is fixed, not carried.
        if (variantMap[id]) {
            throw new Error(
                `formality.json: "${id}" is a realization variant (variants.json -> "${variantMap[id].variantOf}"), ` +
                `so it must not also declare a family. The canonical carries the family; remove the ` +
                `"family"/"axis" fields from this entry (keep formalityLevel/usageNote).`
            );
        }
        const existing = familyMembers.get(entry.family.id);
        if (existing) {
            if (existing.name !== entry.family.name) {
                throw new Error(
                    `formality.json: family id "${entry.family.id}" used with two different names ` +
                    `("${existing.name}" vs "${entry.family.name}" on ${id}) - pick one.`
                );
            }
            existing.ids.push(id);
        } else {
            // One rendering of the name, carried by the family's indexes and every member alike,
            // so a review of it is recorded once.
            const text: TextByLanguage = {};
            addRenderings(text, SOURCE_LANG, [grammarLabel('family', entry.family.id, SOURCE_LANG, 'family', entry.family.name, { source: 'gokan', ref: entry.family.id })]);
            familyMembers.set(entry.family.id, { name: entry.family.name, ids: [id], text });
        }
    }

    const familyIds = new Map([...familyMembers].flatMap(([familyId, { ids }]) => ids.map((id): [string, string] => [id, familyId])));
    const sameMeaningGroups = sameMeaningGroupsOf(
        readAuthoredJson<{ groups: { means: string; points: string[] }[] }>(SAME_MEANING_PATH).groups, id => familyIds.get(id));

    /** A point's family as compiled (its id, its siblings, its axis), for upstream and authored points alike. */
    const familyOf = (id: string): GrammarPoint['family'] => {
        const formality = formalityMap[id];
        if (!formality?.family) return undefined;
        const familyEntry = familyMembers.get(formality.family.id);
        if (!familyEntry) throw new Error(`formality.json: "${id}" declares family "${formality.family.id}", which has no members.`);
        const sameMeaning = (sameMeaningGroups.get(id) ?? []).filter(memberId => memberId !== id);
        return {
            id: formality.family.id,
            relatedPoints: familyEntry.ids.filter(memberId => memberId !== id),
            ...(sameMeaning.length > 0 ? { sameMeaning } : {}),
            ...(formality.axis ? { axis: formality.axis } : {}),
        };
    };

    // Pre-pass over the raw files, collecting what each 'contrast' merge donates
    // to its canonical. Separate from the emit loop below because a donor can sit
    // in a level file that is read AFTER its canonical's - N3 donates to N4 here.
    // Keyed by canonical, so a canonical absorbing two donors gets both.
    const absorbed = new Map<string, { donorId: string; differentiator: string; examples: RawGrammarEntry['examples'] }[]>();
    const donorFormations: Record<string, string> = {};
    const donorTitles: Record<string, string> = {};
    // Every raw entry by id, for overrides.json's `adopt`.
    const rawById = new Map<string, RawGrammarEntry>();
    for (const [levelStr, filename] of Object.entries(LEVEL_FILES)) {
        const donorRaw: RawGrammarEntry[] = JSON.parse(fs.readFileSync(path.join(RAW_DIR, filename), 'utf-8'));
        donorRaw.forEach((entry, i) => {
            const id = `n${Number(levelStr)}-${String(i + 1).padStart(3, '0')}`;
            rawById.set(id, entry);
            const dup = duplicateMap[id];
            if (dup?.relation !== 'contrast') return;
            const list = absorbed.get(dup.canonical) ?? [];
            list.push({ donorId: id, differentiator: dup.differentiator!, examples: entry.examples });
            absorbed.set(dup.canonical, list);
            donorFormations[id] = entry.formation;
            donorTitles[id] = entry.title;
        });
    }

    /**
     * A point's teaching content after overrides.json's `adopt` and `title`:
     * the adopted entry's title, explanations, formation and examples replace
     * the upstream ones. `formation` / `removeExamples` then apply on top.
     */
    const adoptedContent = (id: string, upstream: RawGrammarEntry): RawGrammarEntry => {
        const override = overrideMap[id];
        if (!override?.adopt && !override?.title && !override?.examples) return upstream;
        let content = upstream;
        if (override.adopt) {
            const adopted = rawById.get(override.adopt);
            if (!adopted) throw new Error(`overrides.json: "${id}" adopts "${override.adopt}", which is not a raw grammar id.`);
            if (duplicateMap[override.adopt]?.canonical !== id) {
                throw new Error(
                    `overrides.json: "${id}" adopts "${override.adopt}", which is not a duplicate folded into "${id}" ` +
                    `in duplicates.json - its content would be taught twice.`
                );
            }
            content = {
                ...upstream,
                title: adopted.title,
                short_explanation: adopted.short_explanation,
                long_explanation: adopted.long_explanation,
                formation: adopted.formation,
                examples: adopted.examples,
            };
        }
        if (override.examples) {
            if (override.removeExamples) {
                throw new Error(`overrides.json: "${id}" sets both \`examples\` and \`removeExamples\` - \`examples\` already replaces every upstream one.`);
            }
            if (override.examples.length < MIN_EXAMPLES_PER_POINT) {
                throw new Error(`overrides.json: "${id}" replaces its examples with ${override.examples.length}, below MIN_EXAMPLES_PER_POINT (${MIN_EXAMPLES_PER_POINT}).`);
            }
            content = { ...content, examples: override.examples };
        }
        return override.title ? { ...content, title: override.title } : content;
    };

    const tokenizer = await new Promise<kuromoji.Tokenizer<kuromoji.IpadicFeatures>>((resolve, reject) => {
        kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
            if (err) reject(err);
            else resolve(correctedTokenizer(t));
        });
    });
    const sentenceTokenizer = new SentenceTokenizer(tokenizer);
    const inflect = markerInflector(tokenizer);

    // The lesson of each conjugation point (lessons.json): its name, its words, its steps, whose
    // results the conjugator computes, and the formation written from them.
    const classifyWord = kuromojiClassifier(tokenizer);
    const lessons = readAuthoredJson<Record<string, AuthoredLesson>>(LESSONS_PATH);
    const lessonOf = (id: string) => {
        const lesson = lessons[id];
        const form = POINT_FORMS[id];
        if (!lesson || !form) throw new Error(`lessons.json: the conjugation point "${id}" has no ${lesson ? 'form in POINT_FORMS' : 'lesson'}.`);
        const steps = compileSteps(id, form, lesson.steps, classifyWord);
        const prose: [string, string | undefined, GrammarTextSource][] = [
            ...lesson.steps.map((s, i): [string, string, GrammarTextSource] => [stepField(i), s.rule, { source: 'gokan', ref: id }]),
            ['stepNote', lesson.note, { source: 'gokan', ref: id }],
        ];
        return { lesson, form, steps, prose, formation: formationText(lesson.steps, steps, lesson.note) };
    };
    const unknownLessons = Object.keys(lessons).filter(id => !id.startsWith('_') && !POINT_FORMS[id]);
    if (unknownLessons.length > 0) throw new Error(`lessons.json: not conjugation points: ${unknownLessons.join(', ')}`);

    interface AuthoredPoint extends RawGrammarEntry { level: number; note: string }
    const authoredPoints = Object.entries(readAuthoredJson<Record<string, AuthoredPoint>>(AUTHORED_POINTS_PATH)).filter(([id]) => !id.startsWith('_'));

    const pointsDir = path.join(OUTPUT_DIR, 'points');
    fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
    fs.mkdirSync(pointsDir, { recursive: true });

    // A donated example set is only reachable through its canonical, so a
    // canonical that never gets emitted would silently swallow it.
    const emittedIds = new Set<string>();

    const index: GrammarJlptIndex = { 1: [], 2: [], 3: [], 4: [], 5: [] };
    let totalPoints = 0;
    let totalWords = 0;
    let matchedWords = 0;
    let totalExamples = 0;
    let examplesAnchored = 0;
    let examplesWithHost = 0;
    const findForms = createFormFinder();
    const pointsWithNoAnchor: string[] = [];
    let pointsWithFormality = 0;
    let droppedForDuplicate = 0;
    let overriddenFormations = 0;
    let overriddenExamples = 0;
    const seenIds = new Set<string>();
    // Every id the raw files produce, including dropped duplicates - lets the
    // build tell "typo in duplicates.json" apart from "correctly dropped".
    const allRawIds = new Set<string>();
    const pointsWithNoTitleRomaji: string[] = [];

    for (const [levelStr, filename] of Object.entries(LEVEL_FILES)) {
        const level = Number(levelStr);
        const raw: RawGrammarEntry[] = JSON.parse(fs.readFileSync(path.join(RAW_DIR, filename), 'utf-8'));
        const levelSlug = `n${level}`;

        const entries: { id: string; upstreamEntry: RawGrammarEntry; authored?: true }[] = [
            ...raw.map((upstreamEntry, i) => ({ id: `${levelSlug}-${String(i + 1).padStart(3, '0')}`, upstreamEntry })),
            ...authoredPoints.filter(([, p]) => p.level === level).map(([id, upstreamEntry]) => ({ id, upstreamEntry, authored: true as const })),
        ];
        entries.forEach(({ id, upstreamEntry, authored }) => {
            allRawIds.add(id);
            const entry = adoptedContent(id, upstreamEntry);

            // Dropped duplicate: not emitted, not indexed. Ids stay positional
            // (derived from the raw file index), so dropping one NEVER renumbers
            // the survivors - the id space just becomes sparse. That's a
            // guarantee consumers depend on, since they store these ids against
            // user progress; see docs/SCHEMA.md.
            if (droppedIds.has(id)) {
                droppedForDuplicate++;
                return;
            }

            let pointAnchored = false;

            // A 'contrast' merge's donated sentences are anchored against the
            // DONOR's own formation, not the canonical's - ないほうがいい's examples
            // would not locate against "Verb (past tense) + ほうがいい". The blank
            // lands on the same string either way, which is exactly why the two
            // points collapsed.
            // Upstream corrections. Applied to the raw entry before anything else
            // reads it, so locatePattern sees a construction's corrected formation
            // too (formationToLocate).
            const override = overrideMap[id];
            const lesson = kindMap[id]?.kind === 'inflection' ? lessonOf(id) : undefined;
            if (lesson && (override?.formation || override?.shortExplanation || override?.longExplanation)) {
                throw new Error(`overrides.json: "${id}" is a conjugation point, so its formation and explanations are its lesson's (lessons.json).`);
            }
            const entryFormation = lesson?.formation ?? override?.formation ?? entry.formation;
            const removed = new Set(override?.removeExamples ?? []);
            const keptExamples = entry.examples.filter(ex => !removed.has(ex.jp));
            if (removed.size > 0) {
                const missing = [...removed].filter(jp => !entry.examples.some(ex => ex.jp === jp));
                if (missing.length > 0) {
                    throw new Error(
                        `overrides.json: "${id}" lists ${missing.length} example(s) to remove that no ` +
                        `longer exist upstream - the snapshot has drifted, so re-check the correction: ` +
                        `${missing.join(' | ')}`
                    );
                }
                if (keptExamples.length < MIN_EXAMPLES_PER_POINT) {
                    throw new Error(
                        `overrides.json: removing ${removed.size} example(s) would leave "${id}" with ` +
                        `${keptExamples.length}, below MIN_EXAMPLES_PER_POINT (${MIN_EXAMPLES_PER_POINT}).`
                    );
                }
                overriddenExamples += removed.size;
            }
            if (override?.formation) {
                if (override.formation === entry.formation) {
                    throw new Error(`overrides.json: "${id}" restates the upstream formation verbatim - drop the entry.`);
                }
                overriddenFormations++;
            }
            if (override?.shortExplanation === entry.short_explanation || override?.longExplanation === entry.long_explanation) {
                throw new Error(`overrides.json: "${id}" restates an upstream explanation verbatim - drop that field.`);
            }

            // Where each text was read from: the entry this point's content came from (its own, or
            // the one overrides.json adopts), or Gokan where an override wrote it.
            const gokanFrom: GrammarTextSource = { source: 'gokan', ref: id };
            const contentFrom: GrammarTextSource = authored ? gokanFrom : { source: 'hanabira', ref: override?.adopt ?? id };

            const donated = absorbed.get(id) ?? [];
            const sourceExamples: { ex: RawGrammarEntry['examples'][number]; formation: string; title: string; from: GrammarTextSource }[] = [
                ...keptExamples.map(ex => ({ ex, formation: formationToLocate(id, entry.formation, override?.formation), title: entry.title, from: override?.examples ? gokanFrom : contentFrom })),
                ...donated.flatMap(d => d.examples.map(ex => ({
                    ex, formation: donorFormations[d.donorId], title: donorTitles[d.donorId], from: { source: 'hanabira', ref: d.donorId },
                }))),
            ];

            const exampleIds = new Set<string>();
            const examples: GrammarExample[] = sourceExamples.map(({ ex, formation: exFormation, title: exTitle, from }) => {
                // The matcher reads the upstream title and formation as written: it derives only
                // language-neutral facts (which words are the pattern) from them.
                const located = buildExampleWords(tokenizer, sentenceTokenizer, vocabSet, lookup, ex.jp, exFormation, exTitle, inflect);
                totalWords += located.words.length;
                matchedWords += located.words.filter(w => w.vocabId !== null).length;

                totalExamples++;
                if (located.patternWordIndices.length > 0) { examplesAnchored++; pointAnchored = true; }

                // An inflection point's own form is found by conjugating, which is surer
                // than its formation's literal: the て of the て-form is in every sentence.
                const form = POINT_FORMS[id];
                const asked = form
                    ? inflectionBlank(located, tokenizer.tokenize(ex.jp), findForms, form, ex.jp)
                    : { patternWordIndices: located.patternWordIndices, host: keptHost(located, { kind: kindMap[id]?.kind ?? 'construction', formation: entryFormation }) };
                if (asked.host) examplesWithHost++;
                return assembledExample(id, ex, { words: located.words, ...asked }, from, exampleIds);
            });

            if (!pointAnchored) pointsWithNoAnchor.push(`${id}: ${entry.formation}`);

            seenIds.add(id);
            const formality = formalityMap[id];
            if (formality) pointsWithFormality++;

            const familyEntry = formality?.family ? familyMembers.get(formality.family.id) : undefined;
            const family = familyOf(id);

            const upstream = splitTitle(sanitizeGlyphs(entry.title));
            if (!upstream.romaji) pointsWithNoTitleRomaji.push(`${id}: ${entry.title}`);

            // A collapsed contrastive pair must say what its two settings are,
            // otherwise the merge silently hides one of them.
            const usageNote = [formality?.usageNote, ...donated.map(d => d.differentiator)]
                .filter(Boolean).map(note => sanitizeGlyphs(note!)).join(' ') || undefined;

            const derives = kindMap[id]?.derives;
            const { title, romaji, text } = pointTitleAndText(id, upstream, override?.title ? gokanFrom : contentFrom, [
                ['shortExplanation', sanitizeGlyphs(lesson?.lesson.meaning ?? override?.shortExplanation ?? entry.short_explanation), lesson || override?.shortExplanation ? gokanFrom : contentFrom],
                ['longExplanation', sanitizeGlyphs(lesson?.lesson.more ?? override?.longExplanation ?? entry.long_explanation), lesson || override?.longExplanation ? gokanFrom : contentFrom],
                ['formation', sanitizeGlyphs(entryFormation), lesson || override?.formation ? gokanFrom : contentFrom],
                // What a lesson shows under "How to form it". `formation` stays as the miner parses it.
                ['plainFormation', lesson ? undefined : sanitizeGlyphs(plainFormation(entryFormation)), gokanFrom],
                ['usageNote', usageNote, gokanFrom],
                ...(lesson?.prose ?? []),
            ], derives ? [grammarLabel('grammar', id, SOURCE_LANG, 'derives', derives, gokanFrom)] : [], lesson?.lesson.name);
            for (const [lang, familyText] of Object.entries(familyEntry?.text ?? {})) addRenderings(text, lang, familyText.renderings.map(r => sharedFrom(r, 'family', formality?.family?.id ?? '')));

            const point: GrammarPoint = {
                id,
                title,
                ...(romaji !== undefined ? { romaji } : {}),
                jlptLevel: level,
                examples,
                ...(formality?.formalityLevel ? { formalityLevel: formality.formalityLevel } : {}),
                ...(formality?.slot ? { slot: formality.slot } : {}),
                ...(family ? { family } : {}),
                // Absent from kinds.json means a plain construction - the vast
                // majority - so the default is applied here rather than
                // requiring an entry for all 788 points.
                kind: kindMap[id]?.kind ?? 'construction',
                ...(variantMap[id] ? { variantOf: variantMap[id].variantOf, variantRelation: variantMap[id].relation } : {}),
                ...builtOn(id),
                ...(lesson ? { steps: lesson.steps } : {}),
                text,
            };

            fs.writeFileSync(path.join(pointsDir, `${id}.json`), JSON.stringify(point));
            index[level].push(id);
            emittedIds.add(id);
            emittedPoints.set(id, { kind: point.kind, variantOf: point.variantOf });
            totalPoints++;
        });

        console.log(`   - N${level}: ${raw.length} grammar points`);
    }

    // Authored inflection points: base-paradigm / mood / conditional forms that
    // have no upstream point to reclassify (the vendored snapshot only teaches
    // patterns built ON conjugation, never the conjugation itself - see
    // docs/GRAMMAR_TEACHING_MODEL.md). What a learner reads, a few
    // sentences included, is the point's lesson (lessons.json). The drill is
    // generated by build-conjugations.ts from the tested conjugator. Ids use the
    // per-level 9xx range, which cannot collide with the upstream snapshot
    // (largest level is N1 at 245) and still carries the level in its prefix.
    interface AuthoredInflectionPoint {
        level: number;
        title: string;
        derives: string;
    }
    const inflectionPointsRaw: Record<string, AuthoredInflectionPoint> = fs.existsSync(INFLECTION_POINTS_PATH)
        ? Object.fromEntries(Object.entries(
            JSON.parse(fs.readFileSync(INFLECTION_POINTS_PATH, 'utf-8')) as Record<string, AuthoredInflectionPoint>
        ).filter(([id]) => !id.startsWith('_')))
        : {};
    let authoredInflectionCount = 0;
    for (const [id, entry] of Object.entries(inflectionPointsRaw)) {
        if (seenIds.has(id)) throw new Error(`inflection-points.json: "${id}" collides with an existing point id.`);
        if (!index[entry.level]) throw new Error(`inflection-points.json: "${id}" has an unknown level ${entry.level}.`);
        const from: GrammarTextSource = { source: 'gokan', ref: id };
        // An authored point may have a family too (the potential, n4-906, is one way to say 'can').
        const formality = formalityMap[id];
        if (formality) pointsWithFormality++;
        const family = familyOf(id);
        const { lesson, form, steps, prose, formation } = lessonOf(id);
        const { title, romaji, text } = pointTitleAndText(id, splitTitle(sanitizeGlyphs(entry.title)), from, [
            ['shortExplanation', sanitizeGlyphs(lesson.meaning), from],
            ['longExplanation', sanitizeGlyphs(lesson.more), from],
            ['formation', sanitizeGlyphs(formation), from],
            ['usageNote', formality?.usageNote ? sanitizeGlyphs(formality.usageNote) : undefined, from],
            ...prose,
        ], [grammarLabel('grammar', id, SOURCE_LANG, 'derives', entry.derives, from)], lesson.name);
        const familyText = family ? familyMembers.get(family.id)?.text ?? {} : {};
        for (const [lang, { renderings }] of Object.entries(familyText)) addRenderings(text, lang, renderings.map(r => sharedFrom(r, 'family', family?.id ?? '')));
        const exampleIds = new Set<string>();
        const formsOf = (lemma: string): { written: string; reading: string }[] => {
            const word = classifyWord(lemma);
            const made = word && conjugate(lemma, word.reading, word.cls, form);
            return made ? [made, ...(made.alternatives ?? [])] : [];
        };
        if ((lesson.examples ?? []).length < MIN_EXAMPLES_PER_POINT) throw new Error(`lessons.json: "${id}" has no upstream sentence, so its lesson needs at least ${MIN_EXAMPLES_PER_POINT}.`);
        const point: GrammarPoint = {
            id,
            title,
            ...(romaji !== undefined ? { romaji } : {}),
            jlptLevel: entry.level,
            examples: (lesson.examples ?? []).map(ex => {
                const { words } = buildExampleWords(tokenizer, sentenceTokenizer, vocabSet, lookup, ex.jp, '', '', inflect);
                return assembledExample(id, ex, { words, ...lessonExampleBlank(id, ex, words, formsOf) }, from, exampleIds);
            }),
            ...(formality?.formalityLevel ? { formalityLevel: formality.formalityLevel } : {}),
            ...(formality?.slot ? { slot: formality.slot } : {}),
            ...(family ? { family } : {}),
            kind: 'inflection',
            ...builtOn(id),
            steps,
            text,
        };
        fs.writeFileSync(path.join(pointsDir, `${id}.json`), JSON.stringify(point));
        index[entry.level].push(id);
        seenIds.add(id);
        emittedIds.add(id);
        emittedPoints.set(id, { kind: point.kind });
        totalPoints++;
        authoredInflectionCount++;
    }
    if (authoredInflectionCount) console.log(`   - authored inflection points: ${authoredInflectionCount}`);

    const blockProblems = buildingBlockProblems(buildingBlocks, emittedPoints);
    if (blockProblems.length > 0) {
        throw new Error(`${BUILDING_BLOCKS_PATH}:\n  ${blockProblems.join('\n  ')}`);
    }
    console.log(`   - building blocks: ${Object.keys(buildingBlocks).length} points name what they are built on (from ${BUILDING_BLOCKS_PATH})`);

    fs.mkdirSync(path.join(OUTPUT_DIR, 'index'), { recursive: true });
    fs.writeFileSync(path.join(OUTPUT_DIR, 'index', 'jlpt.json'), JSON.stringify(index));

    const familiesIndex: GrammarFamilyIndex = {};
    for (const [familyId, { ids, text }] of familyMembers) {
        familiesIndex[familyId] = { memberIds: ids, text };
    }
    fs.writeFileSync(path.join(OUTPUT_DIR, 'index', 'families.json'), JSON.stringify(familiesIndex));

    // The slots the titles name, with their labels: a title's core names them by code.
    fs.writeFileSync(path.join(OUTPUT_DIR, 'slots.json'), JSON.stringify(grammarSlots()));

    // Contrast lessons: authored situational disambiguation between confusable
    // family members (data/raw/grammar/contrasts.json). Compiled and validated
    // by compileContrasts (pure, tested) against the family membership derived
    // above, then emitted as its own index. See docs/SCHEMA.md.
    const contrastsRaw: Record<string, { lessons: AuthoredContrastLesson[] }> = fs.existsSync(CONTRASTS_PATH)
        ? readAuthoredJson(CONTRASTS_PATH)
        : {};
    const { index: contrastsIndex, caseCount: contrastUnitCount } = compileContrasts(
        contrastsRaw,
        familyMembers,
        id => formalityMap[id]?.axis,
        SOURCE_LANG,
        sanitizeGlyphs,
    );
    fs.writeFileSync(path.join(OUTPUT_DIR, 'index', 'contrasts.json'), JSON.stringify(contrastsIndex));
    const interchangeableFamilies = Object.values(contrastsIndex).filter(f => f.interchangeable).length;
    console.log(`   - contrast lessons: ${Object.keys(contrastsIndex).length} families, ${contrastUnitCount} cases (${interchangeableFamilies} families also carry an interchangeable-members note)`);

    // Aliases: dropped duplicate id -> the surviving canonical. Published so a
    // consumer holding stored progress against a dropped id can transfer it
    // instead of stranding an item it can no longer load. Kept as its own file
    // (not folded into a point) precisely because the dropped point has no file.
    const aliases: Record<string, string> = {};
    for (const [dupId, entry] of Object.entries(duplicateMap)) aliases[dupId] = entry.canonical;
    fs.writeFileSync(path.join(OUTPUT_DIR, 'index', 'aliases.json'), JSON.stringify(aliases));

    // canonical id -> every realization of the rule, so a consumer can rotate
    // through them against a single SRS entry instead of teaching each separately.
    const variantGroups: Record<string, { id: string; relation: string; formalityLevel?: string; title: string }[]> = {};
    const readPoint = (id: string): GrammarPoint => JSON.parse(fs.readFileSync(path.join(pointsDir, `${id}.json`), 'utf-8'));

    for (const [id, entry] of Object.entries(variantMap)) {
        if (!seenIds.has(id)) throw new Error(`variants.json names "${id}", which no grammar point was built for.`);
        if (!seenIds.has(entry.variantOf)) throw new Error(`variants.json: "${id}" points at "${entry.variantOf}", which no grammar point was built for.`);
        const point = readPoint(id);
        const group = variantGroups[entry.variantOf] || (variantGroups[entry.variantOf] = []);
        group.push({
            id,
            relation: entry.relation,
            ...(point.formalityLevel ? { formalityLevel: point.formalityLevel } : {}),
            title: point.title,
        });
    }
    // The canonical is the first realization of its own group.
    for (const canonicalId of Object.keys(variantGroups)) {
        const canonical = readPoint(canonicalId);
        variantGroups[canonicalId].unshift({
            id: canonicalId,
            relation: 'canonical',
            ...(canonical.formalityLevel ? { formalityLevel: canonical.formalityLevel } : {}),
            title: canonical.title,
        });
    }
    fs.writeFileSync(path.join(OUTPUT_DIR, 'index', 'variant-groups.json'), JSON.stringify(variantGroups));

    // id -> kind, for consumers that need to filter the introduction pipeline by
    // kind without fetching all 788 point files just to read one field. Read from
    // each emitted point rather than from kindMap: authored inflection points set
    // their kind directly on the point (they are not in the raw kinds.json), so
    // sourcing this index from kindMap would silently mislabel all 23 of them as
    // 'construction' - the index must always agree with the point files.
    const kindsIndex: Record<string, string> = {};
    for (const id of seenIds) kindsIndex[id] = readPoint(id).kind ?? 'construction';
    fs.writeFileSync(path.join(OUTPUT_DIR, 'index', 'kinds.json'), JSON.stringify(kindsIndex));

    console.log(`✅ Grammar dataset written to ${OUTPUT_DIR}`);
    console.log(`   - Grammar points: ${totalPoints}`);
    console.log(`   - Words tokenized: ${totalWords} (${matchedWords} resolved to a vocab id, ${(100 * matchedWords / totalWords).toFixed(1)}%)`);
    console.log(`   - Pattern located: ${totalPoints - pointsWithNoAnchor.length}/${totalPoints} points (${(100 * (totalPoints - pointsWithNoAnchor.length) / totalPoints).toFixed(1)}%), ${examplesAnchored}/${totalExamples} examples (${(100 * examplesAnchored / totalExamples).toFixed(1)}%)`);
    console.log(`   - Host word marked (the form the pattern attaches to): ${examplesWithHost} examples`);
    console.log(`   - Formality metadata: ${pointsWithFormality}/${totalPoints} points (from ${FORMALITY_PATH})`);
    const unknownOverrides = Object.keys(overrideMap).filter(id => !allRawIds.has(id));
    if (unknownOverrides.length > 0) {
        throw new Error(`overrides.json: ${unknownOverrides.length} unknown id(s): ${unknownOverrides.join(', ')}`);
    }
    const droppedOverrides = Object.keys(overrideMap).filter(id => droppedIds.has(id));
    if (droppedOverrides.length > 0) {
        throw new Error(
            `overrides.json: ${droppedOverrides.length} id(s) are also listed in duplicates.json, so the ` +
            `correction can never apply: ${droppedOverrides.join(', ')}. Move it to the canonical.`
        );
    }

    const strandedDonations = [...absorbed.keys()].filter(id => !emittedIds.has(id));
    if (strandedDonations.length > 0) {
        throw new Error(
            `duplicates.json: ${strandedDonations.length} 'contrast' canonical(s) absorbed examples but were ` +
            `never emitted, so those sentences are lost: ${strandedDonations.join(', ')}`
        );
    }

    const contrastMerges = Object.values(duplicateMap).filter(e => e.relation === 'contrast').length;
    console.log(`   - Upstream corrections: ${overriddenFormations} formation(s) replaced, ${overriddenExamples} example(s) removed (from ${OVERRIDES_PATH})`);
    console.log(`   - Duplicates dropped: ${droppedForDuplicate} (aliased in index/aliases.json, from ${DUPLICATES_PATH})`);
    console.log(`       ${droppedForDuplicate - contrastMerges} redundant (examples discarded), ${contrastMerges} contrast (examples absorbed onto the canonical)`);
    const kindCounts = { construction: 0, inflection: 0, lexical: 0 } as Record<string, number>;
    for (const id of seenIds) kindCounts[readPoint(id).kind ?? 'construction']++;
    console.log(`   - Point kinds: ${kindCounts.construction} construction, ${kindCounts.inflection} inflection, ${kindCounts.lexical} lexical (incl. authored inflection points)`);
    console.log(`   - Variant groups: ${Object.keys(variantGroups).length} canonicals, ${Object.keys(variantMap).length} realizations kept out of the introduction order`);

    const staleKindIds = Object.keys(kindMap).filter(id => !seenIds.has(id) && !droppedIds.has(id));
    if (staleKindIds.length > 0) {
        throw new Error(`kinds.json names ${staleKindIds.length} id(s) that no grammar point was built for: ${staleKindIds.join(', ')}`);
    }
    const inflectionWithoutDerives = Object.entries(kindMap)
        .filter(([, e]) => e.kind === 'inflection' && !e.derives)
        .map(([id]) => id);
    if (inflectionWithoutDerives.length > 0) {
        // `derives` is what the transformation quiz keys off, so an inflection
        // point without it would be classified but unteachable.
        throw new Error(`kinds.json: inflection points missing \`derives\`: ${inflectionWithoutDerives.join(', ')}`);
    }

    // A canonical that never got written means duplicates.json names an id the
    // raw files don't produce - the alias would dangle. Hard error, not a warning.
    const danglingCanonicals = [...new Set(Object.values(duplicateMap).map(e => e.canonical))].filter(id => !seenIds.has(id));
    if (danglingCanonicals.length > 0) {
        throw new Error(
            `duplicates.json names ${danglingCanonicals.length} canonical id(s) that no grammar point was built for: ` +
            danglingCanonicals.join(', ')
        );
    }
    if (droppedForDuplicate !== droppedIds.size) {
        // Every key in duplicates.json should have matched a raw entry. A
        // mismatch means a typo'd id that would otherwise silently do nothing.
        const unmatched = [...droppedIds].filter(id => !allRawIds.has(id));
        throw new Error(
            `duplicates.json lists ${droppedIds.size} id(s) but only ${droppedForDuplicate} matched a raw grammar entry. ` +
            `Unmatched (typo?): ${unmatched.join(', ')}`
        );
    }
    console.log(`   - Families: ${familyMembers.size} (${[...familyMembers.values()].reduce((n, f) => n + f.ids.length, 0)} points total)`);
    console.log(`   - Title/romaji split: ${totalPoints - pointsWithNoTitleRomaji.length}/${totalPoints} points (${(100 * (totalPoints - pointsWithNoTitleRomaji.length) / totalPoints).toFixed(1)}%)`);

    if (pointsWithNoTitleRomaji.length > 0) {
        console.warn(`⚠️  ${pointsWithNoTitleRomaji.length} points had no trailing-parenthetical romaji to split out of their title (kept as-is):`);
        pointsWithNoTitleRomaji.forEach(s => console.warn(`     ${s}`));
    }

    // Dropped duplicates legitimately have a formality.json entry and no built
    // point, so they're excluded here - otherwise every deduplicated id would
    // show up as a false "typo" warning.
    const staleFormalityIds = Object.keys(formalityMap).filter(id => !seenIds.has(id) && !droppedIds.has(id));
    if (staleFormalityIds.length > 0) {
        // Loud, not silent: a typo'd id in formality.json would otherwise silently
        // never apply and nobody would notice.
        console.warn(`⚠️  ${staleFormalityIds.length} id(s) in ${FORMALITY_PATH} don't match any built grammar point (typo?): ${staleFormalityIds.join(', ')}`);
    }

    if (pointsWithNoAnchor.length > 0) {
        // Loud, not silent: any point where the pattern couldn't be located in a
        // SINGLE example (of the ones it has) gets logged, so it stays visible
        // and reviewable rather than quietly degrading to a vocab-only quiz at
        // runtime. See docs/SCHEMA.md and the grammar-pattern-location issue.
        console.warn(`⚠️  ${pointsWithNoAnchor.length} points have NO example with a located pattern:`);
        pointsWithNoAnchor.forEach(s => console.warn(`     ${s}`));
    }
}

// Guarded so `splitTitle` can be imported for unit testing (build-grammar.test.ts)
// without triggering the full build pipeline (kuromoji, the vocab search index,
// raw data files) as an import-time side effect.
if (import.meta.main) {
    main().catch(err => {
        console.error(err);
        process.exit(1);
    });
}
