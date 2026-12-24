import type { GrammarBase, GrammarBuiltOn, GrammarExample } from '../models/grammar.model';
import { conjugate } from './conjugator';
import type { ConjugationForm } from './conjugator';
import type { ClassifyWord } from './formationCheck';

/**
 * What a grammar point is built on (data/raw/grammar/building-blocks.json, gokan-dev/gokan-srs#360):
 * the forms it attaches to and the points it is made of, so a learner meets 〜ずに as the ない-form
 * without ない + ずに, and the app can send them back to the ない-form when ずに fails on it.
 * See docs/GRAMMAR_TEACHING_MODEL.md, "Building blocks".
 */

/** One entry of building-blocks.json: GrammarBuiltOn plus the reviewer's note. */
export interface BuildingBlockEntry extends GrammarBuiltOn {
    note?: string;
}

/** The points a point depends on: its bases, then its parts. */
export function dependenciesOf(entry: GrammarBuiltOn): string[] {
    const bases = Array.isArray(entry.base) ? entry.base.map(b => b.point) : [];
    return [...bases, ...(entry.parts ?? [])];
}

/** The compiled shape of an entry: the note is for reviewers, not learners. */
export function builtOnOf(entry: BuildingBlockEntry): GrammarBuiltOn {
    return {
        ...(entry.base !== undefined ? { base: entry.base } : {}),
        ...(entry.parts?.length ? { parts: entry.parts } : {}),
    };
}

/**
 * What is wrong with the entries against the compiled points, as messages; empty when nothing is.
 * `points` maps every compiled point id to its kind and, for a variant, its canonical.
 */
export function buildingBlockProblems(
    entries: Record<string, BuildingBlockEntry>,
    points: Map<string, { kind: string; variantOf?: string }>,
): string[] {
    const problems: string[] = [];
    for (const [id, entry] of Object.entries(entries)) {
        const point = points.get(id);
        if (!point) { problems.push(`"${id}" is not a compiled grammar point (retired as a duplicate, or a typo)`); continue; }
        if (entry.base === undefined && !entry.parts?.length) problems.push(`"${id}" names neither a base nor parts`);
        if (entry.base === 'dictionary' && point.kind !== 'inflection') problems.push(`"${id}" is a ${point.kind}: only a conjugation point starts from the dictionary form`);
        if (Array.isArray(entry.base) && entry.base.length === 0) problems.push(`"${id}" has an empty base: write "dictionary", or leave base out`);
        const deps = dependenciesOf(entry);
        for (const dep of deps) {
            const target = points.get(dep);
            if (dep === id) problems.push(`"${id}" names itself`);
            else if (!target) problems.push(`"${id}" names "${dep}", which is not a compiled grammar point`);
            else if (target.variantOf) problems.push(`"${id}" names "${dep}", a variant of "${target.variantOf}": name the canonical, which is the one taught`);
        }
        if (new Set(deps).size !== deps.length) problems.push(`"${id}" names the same point twice`);
    }
    for (const [id, point] of points) {
        if (point.kind === 'inflection' && !entries[id]) problems.push(`"${id}" is a conjugation point with no entry: name its base, or "dictionary"`);
    }
    return problems;
}

/** Every point introduced before one it is built on, as messages; empty when none is. */
export function orderProblems(entries: Record<string, GrammarBuiltOn>, order: string[]): string[] {
    const position = new Map(order.map((id, i) => [id, i]));
    const problems: string[] = [];
    for (const [id, entry] of Object.entries(entries)) {
        const at = position.get(id);
        if (at === undefined) continue;
        for (const dep of dependenciesOf(entry)) {
            const depAt = position.get(dep);
            if (depAt !== undefined && depAt > at) {
                problems.push(`"${id}" (#${at + 1} in the teaching order) is built on "${dep}", introduced later (#${depAt + 1})`);
            }
        }
    }
    return problems;
}

/**
 * What a stem drops from its form: the ない-form's stem is 書か, the ます-form's 書き, and a
 * derived form that is itself an ichidan verb (書かせる) drops its る.
 */
const STEM_ENDINGS: Partial<Record<ConjugationForm, string>> = {
    'masu': 'ます',
    'plain-negative': 'ない',
    'causative': 'る',
    'passive': 'る',
    'potential': 'る',
};

/** The strings a word starts with when it takes a base: its form, every accepted alternative, or their stems. */
export function baseSpellings(lemma: string, word: Word, form: ConjugationForm, takes: GrammarBase['takes']): string[] {
    const made = conjugate(lemma, word.reading, word.cls, form);
    if (!made) return [];
    const written = [made.written, ...(made.alternatives ?? []).map(a => a.written)];
    if (takes === 'form') return written;
    const ending = STEM_ENDINGS[form];
    if (!ending) throw new Error(`no stem is defined for the ${form} form`);
    return written.filter(w => w.endsWith(ending)).map(w => w.slice(0, -ending.length));
}

/** The derived forms that are themselves ichidan verbs, and so take any base in turn (行われている, 飲ませてあげた). */
const DERIVED_VERBS: ConjugationForm[] = ['causative', 'passive', 'potential', 'causative-passive'];

type Word = NonNullable<ReturnType<ClassifyWord>>;

/** A verb and every verb derived from it, each with its class: 行う, 行わせる, 行われる... */
function verbsFrom(lemma: string, word: Word): { lemma: string; word: Word }[] {
    const own = [{ lemma, word }];
    const kind = word.cls.kind;
    if (kind !== 'godan' && kind !== 'ichidan' && kind !== 'irregular') return own;
    const derived = DERIVED_VERBS.flatMap(form => {
        const made = conjugate(lemma, word.reading, word.cls, form);
        if (!made) return [];
        return [made, ...(made.alternatives ?? [])].map(m => ({ lemma: m.written, word: { cls: { kind: 'ichidan' as const }, reading: m.reading } }));
    });
    return [...own, ...derived];
}

/**
 * The examples whose host word does not take any of the point's bases, as messages. Only an
 * example with a host whose dictionary form the conjugator knows is judged: a noun or a な-adjective
 * before the pattern says nothing about a verb base. A base taken by a verb derived from the host
 * counts (行われている is the て-form of the passive of 行う). Meant for constructions: a conjugation
 * point's own host is in that point's form (させる, 食べちゃう), which is not spelled from its base.
 * `formOf` gives the form a base point teaches.
 */
export function hostProblems(
    pointId: string,
    entry: GrammarBuiltOn,
    examples: Pick<GrammarExample, 'words' | 'host'>[],
    formOf: (pointId: string) => ConjugationForm | undefined,
    classifyWord: ClassifyWord,
): string[] {
    if (!Array.isArray(entry.base)) return [];
    const bases = entry.base.flatMap(b => {
        const form = formOf(b.point);
        return form ? [{ form, takes: b.takes }] : [];
    });
    if (bases.length === 0) return [];
    const problems: string[] = [];
    for (const { host, words } of examples) {
        if (!host) continue;
        const word = classifyWord(host.lemma);
        if (!word) continue;
        const text = words.slice(host.wordIndices[0]).map(w => w.surface).join('');
        const spellings = verbsFrom(host.lemma, word)
            .flatMap(v => bases.flatMap(b => baseSpellings(v.lemma, v.word, b.form, b.takes)));
        if (spellings.length > 0 && !spellings.some(s => text.startsWith(s))) {
            // Named by the host's own spellings: its derived verbs' would bury them.
            const own = [...new Set(bases.flatMap(b => baseSpellings(host.lemma, word, b.form, b.takes)))];
            const sentence = words.map(w => w.surface).join('');
            problems.push(`${pointId}: in ${sentence}, ${host.lemma} is written ${text.slice(0, (own[0] ?? spellings[0]).length)}, not ${own.join(' / ')}`);
        }
    }
    return problems;
}
