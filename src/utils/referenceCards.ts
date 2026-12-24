import type { GrammarChapterCard, GrammarCardForm, GrammarCardSection, GrammarExampleWord } from '../models/grammar.model';
import type { LanguageTag, TextByLanguage } from '../models/text.model';
import { cardField, grammarLabel, grammarProse } from '../text/grammarText';
import { addRenderings } from '../text/renderings';
import { conjugate } from './conjugator';
import type { ConjugationForm } from './conjugator';
import type { ClassifyWord } from './formationCheck';

/**
 * A chapter's reference card (data/curriculum/reference-cards.json, docs/GRAMMAR_TEACHING_MODEL.md
 * D12): one page that puts the chapter's points side by side. The verb and adjective forms are
 * computed by the conjugator, the one the drill grades with, so a card names dictionary forms only.
 */

export interface AuthoredFormsSection {
    type: 'forms';
    title: string;
    note?: string;
    words: string[];
    /**
     * One column per conjugation point, with what it says in a word or two ("did"). `short` shows the
     * short form of the words that have one (書かされる for 書かせられる), the conjugator's first alternative.
     */
    columns: { point: string; says: string; short?: boolean }[];
}

export interface AuthoredSoundsSection {
    type: 'sounds';
    title: string;
    note?: string;
    /** A godan verb. Which of its sounds each form uses is computed. */
    word: string;
    points: string[];
}

export interface AuthoredChooseSection {
    type: 'choose';
    title: string;
    note?: string;
    rows: { point: string; use: string; jp: string; en: string; target: string }[];
}

export interface AuthoredDialogueSection {
    type: 'dialogue';
    title: string;
    note?: string;
    lines: { speaker: string; jp: string; en: string }[];
}

export type AuthoredCardSection = AuthoredFormsSection | AuthoredSoundsSection | AuthoredChooseSection | AuthoredDialogueSection;

export interface AuthoredReferenceCards {
    cards: Record<string, AuthoredCardSection[]>;
    /** Chapters of MIN_COMPARED points or more that have no card, each with the reason. */
    without: Record<string, string>;
}

/** From this many points on, a chapter has a card or a written reason not to. */
export const MIN_COMPARED = 3;
/** The longest "use it for" a table cell holds on a phone. */
export const MAX_USE = 60;

/** The five sounds a godan verb's last one moves through, by its dictionary ending. */
const SOUND_ROWS: Record<string, string> = {
    く: 'かきくけこ', ぐ: 'がぎぐげご', す: 'さしすせそ', つ: 'たちつてと', ぬ: 'なにぬねの', ぶ: 'ばびぶべぼ', む: 'まみむめも', る: 'らりるれろ', う: 'わいうえお',
};

/** What a card is checked against: the chapters in teaching order, and what each point is. */
export interface CardContext {
    chapters: { id: string; points: string[] }[];
    /** The points whose family says there is no difference to teach (axis 'variant'). */
    interchangeable: ReadonlySet<string>;
}

const pointsOf = (section: AuthoredCardSection): string[] => {
    switch (section.type) {
        case 'forms': return section.columns.map(c => c.point);
        case 'sounds': return section.points;
        case 'choose': return section.rows.map(r => r.point);
        case 'dialogue': return [];
    }
};

/** What is wrong with the authored cards, as messages; empty when nothing is. */
export function cardProblems({ cards, without }: AuthoredReferenceCards, { chapters, interchangeable }: CardContext): string[] {
    const problems: string[] = [];
    const known = new Set(chapters.map(c => c.id));
    for (const id of [...Object.keys(cards), ...Object.keys(without)]) if (!known.has(id)) problems.push(`"${id}" is not a chapter`);
    for (const id of Object.keys(without)) if (cards[id]) problems.push(`"${id}" has a card and a reason not to have one`);

    const taught = new Set<string>();
    for (const chapter of chapters) {
        for (const id of chapter.points) taught.add(id);
        const sections = cards[chapter.id];
        if (!sections) {
            if (chapter.points.length >= MIN_COMPARED && !without[chapter.id]) problems.push(`"${chapter.id}" has ${chapter.points.length} points and no card: add one, or say why not in "without"`);
            continue;
        }
        const say = (what: string) => problems.push(`"${chapter.id}": ${what}`);
        if (sections.length === 0) say('the card is empty');
        const titles = sections.map(s => s.title);
        titles.filter((t, i) => titles.indexOf(t) !== i).forEach(t => say(`two sections are called "${t}"`));
        for (const section of sections) {
            const points = pointsOf(section);
            points.filter(id => !taught.has(id)).forEach(id => say(`"${section.title}" names ${id}, which is not taught yet`));
            points.filter((id, i) => points.indexOf(id) !== i).forEach(id => say(`"${section.title}" names ${id} twice`));
            if (section.type !== 'dialogue' && !points.some(id => chapter.points.includes(id))) say(`"${section.title}" shows no point of the chapter`);
            if (section.type !== 'choose') continue;
            if (section.rows.length < 2) say(`"${section.title}" has nothing to compare`);
            for (const row of section.rows) {
                if (!row.target || !row.jp.includes(row.target)) say(`${row.point}: "${row.target}" is not in "${row.jp}"`);
                if (row.use.length > MAX_USE) say(`${row.point}: "${row.use}" is longer than ${MAX_USE} characters`);
            }
            const same = section.rows.filter(r => interchangeable.has(r.point)).map(r => r.point);
            if (same.length > 1 && !section.note) say(`"${section.title}" compares ${same.join(', ')}, which mean the same: its note must say so`);
        }
    }
    return problems;
}

/** What the compiler needs from the pipeline: the forms, the words, and the tokenizer behind them. */
export interface CardTools {
    formOf: (pointId: string) => ConjugationForm | undefined;
    classifyWord: ClassifyWord;
    wordsOf: (jp: string) => GrammarExampleWord[];
}

function compileSection(section: AuthoredCardSection, { formOf, classifyWord, wordsOf }: CardTools): GrammarCardSection {
    const wordOf = (written: string) => {
        const word = classifyWord(written);
        if (!word) throw new Error(`${written} is no dictionary form the conjugator knows`);
        return word;
    };
    const formOfWord = (written: string, pointId: string, short = false): GrammarCardForm | null => {
        const form = formOf(pointId);
        if (!form) throw new Error(`${pointId} is not a conjugation point, so it has no form of ${written}`);
        const word = wordOf(written);
        const made = conjugate(written, word.reading, word.cls, form);
        const shown = short ? made?.alternatives?.[0] ?? made : made;
        return shown ? { written: shown.written, reading: shown.reading } : null;
    };
    switch (section.type) {
        case 'forms': return {
            type: 'forms',
            points: section.columns.map(c => c.point),
            rows: section.words.map(word => {
                const forms = section.columns.map(c => formOfWord(word, c.point, c.short));
                if (forms.some(f => f === null)) throw new Error(`"${section.title}": ${word} has no form for ${section.columns.filter((_, i) => forms[i] === null).map(c => c.point).join(', ')}`);
                return { word, reading: wordOf(word).reading, forms: forms.filter(f => f !== null) };
            }),
        };
        case 'sounds': {
            const { cls, reading } = wordOf(section.word);
            const row = SOUND_ROWS[reading.slice(-1)];
            if (cls.kind !== 'godan' || !row) throw new Error(`"${section.title}": ${section.word} is not a godan verb`);
            const root = reading.slice(0, -1);
            const soundOf = (pointId: string) => {
                const form = formOfWord(section.word, pointId);
                const sound = form?.reading.startsWith(root) ? form.reading.charAt(root.length) : '';
                if (!form || !sound || !row.includes(sound)) throw new Error(`"${section.title}": ${pointId} does not change the last sound of ${section.word} (${form?.written ?? 'no form'})`);
                return { sound, form: { point: pointId, ...form } };
            };
            const made = section.points.map(soundOf);
            return {
                type: 'sounds', word: section.word, reading,
                rows: [...row].flatMap(sound => {
                    const forms = made.filter(m => m.sound === sound).map(m => m.form);
                    return forms.length > 0 ? [{ sound, forms }] : [];
                }),
            };
        }
        case 'choose': return { type: 'choose', rows: section.rows.map(({ point, jp, target }) => ({ point, jp, target, words: wordsOf(jp) })) };
        case 'dialogue': return { type: 'dialogue', lines: section.lines.map(({ speaker, jp }) => ({ speaker, jp, words: wordsOf(jp) })) };
    }
}

/** A chapter's card: its tables with their forms computed, and its words as the chapter's text. */
export function compileCard(chapterId: string, sections: AuthoredCardSection[], lang: LanguageTag, tools: CardTools): GrammarChapterCard {
    const text: TextByLanguage = {};
    const from = { source: 'gokan', ref: chapterId };
    const label = (field: string, value: string) => addRenderings(text, lang, [grammarLabel('chapter', chapterId, lang, field, value, from)]);
    const prose = (field: string, value: string) => addRenderings(text, lang, [grammarProse('chapter', chapterId, lang, field, value, from)]);
    const compiled = sections.map((section, s) => {
        label(cardField(s, 'Title'), section.title);
        if (section.note !== undefined) prose(cardField(s, 'Note'), section.note);
        if (section.type === 'forms') section.columns.forEach((c, i) => label(cardField(s, 'Says', i), c.says));
        if (section.type === 'choose') section.rows.forEach((r, i) => { prose(cardField(s, 'Use', i), r.use); prose(cardField(s, 'En', i), r.en); });
        if (section.type === 'dialogue') section.lines.forEach((l, i) => prose(cardField(s, 'En', i), l.en));
        try {
            return compileSection(section, tools);
        } catch (err) {
            throw new Error(`reference-cards.json: "${chapterId}": ${err instanceof Error ? err.message : String(err)}`);
        }
    });
    return { sections: compiled, text };
}
