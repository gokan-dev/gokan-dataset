import type { IpadicFeatures, Tokenizer } from 'kuromoji';
import { classify, conjugate } from './conjugator';
import type { ConjugationForm, WordClass } from './conjugator';
import { katakanaToHiragana } from './tokenizer';

/**
 * Checks an inflection point's formation against the conjugator, so a formation a learner reads
 * cannot teach a form the drill then marks wrong. Upstream formations got this wrong in a way no
 * reader of the JSON would catch: n4-021 said "Group 1 Verbs: Change the last hiragana to ～せる",
 * which gives 書せる, never 書かせる. See docs/GRAMMAR_TEACHING_MODEL.md, "Formations are checked".
 *
 * Two rules, both over the formation's worked examples (書く -> 書かせる):
 *   1. every worked example is the point's own form of its dictionary form, or a stem of it
 *      (書く -> 書き, the ます-stem, is the start of 書きます), as the conjugator makes it;
 *   2. every word class the form applies to is shown by at least one worked example, so a rule
 *      stated in prose alone ("change the last hiragana") is always backed by one the check reads.
 */

/** A worked example: a dictionary form and what the point makes of it. */
export interface WorkedExample {
    from: string;
    to: string;
}

/** The classes a formation must each show once. */
export type ShownClass = WordClass['kind'];

/** A word's class and its reading in hiragana, or null when it is not a dictionary form the conjugator knows. */
export type ClassifyWord = (word: string) => { cls: WordClass; reading: string } | null;

/**
 * Classifies a word as build-conjugations.ts does: one token, in its dictionary form. Its reading
 * is the token's, so a worked example written in kana (くる -> こさせる) is checked too.
 */
export function kuromojiClassifier(tokenizer: Tokenizer<IpadicFeatures>): ClassifyWord {
    return word => {
        const tokens = tokenizer.tokenize(word);
        if (tokens.length !== 1 || tokens[0].basic_form !== word) return null;
        const t = tokens[0];
        const cls = classify(word, t.pos, t.pos_detail_1, t.conjugated_type);
        return cls ? { cls, reading: katakanaToHiragana(t.reading ?? word) } : null;
    };
}

/** Text that cannot be part of a word on either side of an arrow. */
const BOUNDARY = String.raw`\s,、。.;:()（）/+'"「」`;
const EXAMPLE = new RegExp(`([^${BOUNDARY}]+?)\\s*(?:->|→)\\s*([^${BOUNDARY}]+)`, 'g');

/** Every "X -> Y" (or "X → Y") in a formation, in order. */
export function workedExamples(formation: string): WorkedExample[] {
    return [...formation.matchAll(EXAMPLE)].map(m => ({ from: m[1], to: m[2] }));
}

/** The classes a form applies to: verbs show all three, adjective forms their own class. */
export function classesShownBy(form: ConjugationForm): ShownClass[] {
    if (form.startsWith('i-adj-')) return ['i-adjective'];
    if (form.startsWith('na-adj')) return ['na-adjective'];
    return ['godan', 'ichidan', 'irregular'];
}

/** What is wrong with a formation, as messages naming the point; empty when nothing is. */
export function formationProblems(pointId: string, form: ConjugationForm, formation: string, classifyWord: ClassifyWord): string[] {
    const problems: string[] = [];
    const shown = new Set<ShownClass>();
    for (const { from, to } of workedExamples(formation)) {
        const word = classifyWord(from);
        if (!word) {
            problems.push(`${pointId}: "${from} -> ${to}" starts from "${from}", which is not a dictionary form the conjugator knows`);
            continue;
        }
        const made = conjugate(from, word.reading, word.cls, form);
        if (!made) {
            problems.push(`${pointId}: "${from} -> ${to}" shows ${from}, which has no ${form} form in the conjugator`);
            continue;
        }
        const accepted = [made, ...(made.alternatives ?? [])].flatMap(c => [c.written, c.reading]);
        if (to === from || !accepted.some(answer => answer.startsWith(to))) {
            problems.push(`${pointId}: "${from} -> ${to}" disagrees with the conjugator, which makes ${[...new Set(accepted)].join(' / ')}`);
            continue;
        }
        shown.add(word.cls.kind);
    }
    const missing = classesShownBy(form).filter(kind => !shown.has(kind));
    if (missing.length > 0) {
        problems.push(`${pointId}: the formation shows no worked example for ${missing.join(', ')}`);
    }
    return problems;
}
