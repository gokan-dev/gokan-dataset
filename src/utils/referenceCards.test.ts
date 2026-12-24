import kuromoji from 'kuromoji';
import { beforeAll, describe, expect, it } from 'vitest';
import { labelsOf, proseOf } from '../text/renderings';
import type { ConjugationForm } from './conjugator';
import { kuromojiClassifier } from './formationCheck';
import type { ClassifyWord } from './formationCheck';
import { cardProblems, compileCard } from './referenceCards';
import type { AuthoredCardSection, AuthoredChooseSection, CardTools } from './referenceCards';

const row = (point: string, use = 'Use it') => ({ point, use, jp: '家に帰ります。', en: 'I am going home.', target: 'に帰ります' });
const choose = (points: string[], over: Partial<AuthoredChooseSection> = {}): AuthoredChooseSection => ({ type: 'choose', title: 'Which one?', rows: points.map(p => row(p)), ...over });
const chapters = [{ id: 'c1', points: ['a', 'b', 'c'] }, { id: 'c2', points: ['d', 'e'] }];
const problemsOf = (cards: Record<string, AuthoredCardSection[]>, without: Record<string, string> = {}, interchangeable: string[] = []) =>
    cardProblems({ cards, without }, { chapters, interchangeable: new Set(interchangeable) });

describe('cardProblems', () => {
    it('accepts a card for each chapter that compares, and asks nothing of a chapter of two points', () => {
        expect(problemsOf({ c1: [choose(['a', 'b'])] })).toEqual([]);
        expect(problemsOf({}, { c1: 'Nothing to compare.' })).toEqual([]);
    });

    it('asks for a card or a reason from three points on, never both, and only for chapters that exist', () => {
        expect(problemsOf({})).toEqual([expect.stringContaining('"c1" has 3 points and no card')]);
        expect(problemsOf({ c1: [choose(['a', 'b'])] }, { c1: 'x' })).toEqual(['"c1" has a card and a reason not to have one']);
        expect(problemsOf({ c1: [choose(['a', 'b'])], gone: [choose(['a', 'b'])] })).toEqual(['"gone" is not a chapter']);
    });

    it('refuses a point not taught yet, named twice, or a table with none of the chapter', () => {
        expect(problemsOf({ c1: [choose(['a', 'd'])] })).toEqual(['"c1": "Which one?" names d, which is not taught yet']);
        expect(problemsOf({ c1: [choose(['a', 'a'])] })).toEqual(['"c1": "Which one?" names a twice']);
        expect(problemsOf({ c1: [choose(['a', 'b'])], c2: [choose(['a', 'b'])] })).toEqual(['"c2": "Which one?" shows no point of the chapter']);
    });

    it('refuses a highlight that is not in the sentence, and a use too long for a phone', () => {
        expect(problemsOf({ c1: [choose([], { rows: [row('a'), { ...row('b'), target: 'から' }] })] })).toEqual(['"c1": b: "から" is not in "家に帰ります。"']);
        expect(problemsOf({ c1: [choose([], { rows: [row('a'), row('b', 'x'.repeat(61))] })] })).toEqual([expect.stringContaining('longer than 60')]);
    });

    it('refuses a table that compares points with no difference without saying so', () => {
        expect(problemsOf({ c1: [choose(['a', 'b', 'c'])] }, {}, ['a', 'b'])).toEqual([expect.stringContaining('compares a, b, which mean the same')]);
        expect(problemsOf({ c1: [choose(['a', 'b'], { note: 'They mean the same.' })] }, {}, ['a', 'b'])).toEqual([]);
    });
});

describe('compileCard', () => {
    const forms: Record<string, ConjugationForm> = { nai: 'plain-negative', masu: 'masu', potential: 'potential', ta: 'plain-past', made: 'causative-passive' };
    let classifyWord: ClassifyWord;
    let tools: CardTools;

    beforeAll(async () => {
        const tokenizer = await new Promise<kuromoji.Tokenizer<kuromoji.IpadicFeatures>>((resolve, reject) => {
            kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => (err ? reject(err) : resolve(t)));
        });
        classifyWord = kuromojiClassifier(tokenizer);
        tools = { formOf: id => forms[id], classifyWord, wordsOf: jp => [{ surface: jp, vocabId: null }] };
    });

    it('computes every form with its reading', () => {
        const { sections, text } = compileCard('c1', [{ type: 'forms', title: 'Forms', note: 'N.', words: ['書く', '来る'], columns: [{ point: 'nai', says: "don't do" }, { point: 'ta', says: 'did' }] }], 'en', tools);
        expect(sections).toEqual([{
            type: 'forms', points: ['nai', 'ta'], rows: [
                { word: '書く', reading: 'かく', forms: [{ written: '書かない', reading: 'かかない' }, { written: '書いた', reading: 'かいた' }] },
                { word: '来る', reading: 'くる', forms: [{ written: '来ない', reading: 'こない' }, { written: '来た', reading: 'きた' }] },
            ],
        }]);
        expect(labelsOf(text, 'en', { field: 'section1Title' })).toEqual(['Forms']);
        expect(labelsOf(text, 'en', { field: 'section1Says2' })).toEqual(['did']);
        expect(proseOf(text, 'en', 'section1Note')).toBe('N.');
    });

    it('shows the short form where a word has one, and the full form where it has none', () => {
        const { sections } = compileCard('c1', [{ type: 'forms', title: 'F', words: ['書く', '食べる'], columns: [{ point: 'made', says: 'am made to', short: true }] }], 'en', tools);
        expect(sections[0]).toMatchObject({ rows: [{ forms: [{ written: '書かされる', reading: 'かかされる' }] }, { forms: [{ written: '食べさせられる' }] }] });
    });

    it('sorts the forms of a godan verb by the sound they use, in the order of the kana row', () => {
        const { sections } = compileCard('c1', [{ type: 'sounds', title: 'Sounds', word: '書く', points: ['potential', 'masu', 'nai'] }], 'en', tools);
        expect(sections[0]).toEqual({
            type: 'sounds', word: '書く', reading: 'かく', rows: [
                { sound: 'か', forms: [{ point: 'nai', written: '書かない', reading: 'かかない' }] },
                { sound: 'き', forms: [{ point: 'masu', written: '書きます', reading: 'かきます' }] },
                { sound: 'け', forms: [{ point: 'potential', written: '書ける', reading: 'かける' }] },
            ],
        });
    });

    it('refuses a form that does not exist, or that does not change the last sound', () => {
        const compile = (section: AuthoredCardSection) => () => compileCard('c1', [section], 'en', tools);
        expect(compile({ type: 'forms', title: 'F', words: ['する'], columns: [{ point: 'potential', says: 'can' }] })).toThrow('する has no form for potential');
        expect(compile({ type: 'forms', title: 'F', words: ['書く'], columns: [{ point: 'tara', says: 'if' }] })).toThrow('tara is not a conjugation point');
        expect(compile({ type: 'sounds', title: 'S', word: '書く', points: ['ta'] })).toThrow('ta does not change the last sound of 書く (書いた)');
        expect(compile({ type: 'sounds', title: 'S', word: '食べる', points: ['nai'] })).toThrow('食べる is not a godan verb');
    });

    it('keeps the words of a sentence and a dialogue, and their text apart', () => {
        const { sections, text } = compileCard('c1', [choose(['a', 'b']), { type: 'dialogue', title: 'D', lines: [{ speaker: 'A', jp: 'はい。', en: 'Yes.' }] }], 'en', tools);
        expect(sections[0]).toMatchObject({ type: 'choose', rows: [{ point: 'a', target: 'に帰ります', words: [{ surface: '家に帰ります。' }] }, { point: 'b' }] });
        expect(sections[1]).toEqual({ type: 'dialogue', lines: [{ speaker: 'A', jp: 'はい。', words: [{ surface: 'はい。', vocabId: null }] }] });
        expect(proseOf(text, 'en', 'section1Use2')).toBe('Use it');
        expect(proseOf(text, 'en', 'section2En1')).toBe('Yes.');
    });
});
