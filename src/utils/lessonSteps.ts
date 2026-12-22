import type { GrammarStep } from '../models/grammar.model';
import { conjugate } from './conjugator';
import type { ConjugationForm, WordClass } from './conjugator';
import type { ClassifyWord } from './formationCheck';

/**
 * How a conjugation point's form is made, one step per kind of word, from
 * data/raw/grammar/lessons.json. The steps name dictionary forms only: what each becomes is
 * computed by the conjugator, the same one the drill grades with, so a lesson cannot teach a form
 * the drill then marks wrong. The point's `formation` text is written from the steps, so the two
 * cannot disagree either.
 */

export interface AuthoredStep {
    kind: WordClass['kind'];
    rule: string;
    words: string[];
    /** Show the short form (書かされる for 書かせられる): the conjugator's first alternative. */
    short?: boolean;
}

export interface AuthoredLessonExample {
    jp: string;
    romaji: string;
    en: string;
    /** The part of the sentence that is the point. */
    target: string;
    /** The dictionary form of `target`, given when `target` is exactly the form taught. */
    lemma?: string;
}

export interface AuthoredLesson {
    name: string;
    meaning: string;
    more: string;
    steps: AuthoredStep[];
    note?: string;
    examples?: AuthoredLessonExample[];
}

/** What each kind of word is called above its step, in English. */
export const STEP_LABELS: Record<WordClass['kind'], string> = {
    godan: 'Godan verbs',
    ichidan: 'Ichidan verbs',
    irregular: 'Irregular verbs',
    'i-adjective': 'い-adjectives',
    'na-adjective': 'な-adjectives and nouns',
};

/** A lesson's steps with their results computed. Throws on a word of another kind, or one with no such form. */
export function compileSteps(pointId: string, form: ConjugationForm, steps: AuthoredStep[], classifyWord: ClassifyWord): GrammarStep[] {
    return steps.map(({ kind, words, short }) => ({
        kind,
        pairs: words.map(from => {
            const word = classifyWord(from);
            if (word?.cls.kind !== kind) throw new Error(`lessons.json: ${pointId} shows ${from} as ${kind}, and it is ${word ? word.cls.kind : 'no dictionary form the conjugator knows'}`);
            const made = conjugate(from, word.reading, word.cls, form);
            const to = short ? made?.alternatives?.[0] : made;
            if (!to) throw new Error(`lessons.json: ${pointId} shows ${from}, which has no ${short ? 'short ' : ''}${form} form in the conjugator`);
            return { from, fromReading: word.reading, to: to.written, toReading: to.reading };
        }),
    }));
}

/** A lesson's steps as one text, the point's `formation`: "Godan verbs: ... (書く -> 書ける)." */
export function formationText(steps: AuthoredStep[], compiled: GrammarStep[], note?: string): string {
    const lines = steps.map(({ kind, rule }, i) => {
        const pairs = compiled[i].pairs.map(({ from, to }) => `${from} -> ${to}`).join(', ');
        const label = steps.findIndex(s => s.kind === kind) === i ? `${STEP_LABELS[kind]}: ` : '';
        return `${label}${rule} (${pairs})`;
    });
    return [...lines, ...(note ? [note] : [])].join(' ');
}
