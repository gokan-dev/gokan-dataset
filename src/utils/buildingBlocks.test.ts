import { describe, it, expect, beforeAll } from 'vitest';
import kuromoji from 'kuromoji';
import type { GrammarExample } from '../models/grammar.model';
import { baseSpellings, buildingBlockProblems, builtOnOf, hostProblems, orderProblems } from './buildingBlocks';
import { kuromojiClassifier } from './formationCheck';
import type { ClassifyWord } from './formationCheck';
import type { ConjugationForm } from './conjugator';

const points = new Map<string, { kind: string; variantOf?: string }>([
    ['n5-046', { kind: 'inflection' }],
    ['n5-906', { kind: 'inflection' }],
    ['n5-050', { kind: 'construction' }],
    ['n5-048', { kind: 'construction' }],
    ['n5-070', { kind: 'construction', variantOf: 'n5-047' }],
]);

describe('buildingBlockProblems', () => {
    it('accepts entries that name compiled points', () => {
        expect(buildingBlockProblems({
            'n5-046': { base: 'dictionary' },
            'n5-906': { base: 'dictionary' },
            'n5-050': { base: [{ point: 'n5-906', takes: 'form' }] },
            'n5-048': { base: [{ point: 'n5-046', takes: 'form' }], parts: ['n5-050'] },
        }, points)).toEqual([]);
    });

    it('requires an entry for every conjugation point', () => {
        expect(buildingBlockProblems({ 'n5-046': { base: 'dictionary' } }, points))
            .toEqual(['"n5-906" is a conjugation point with no entry: name its base, or "dictionary"']);
    });

    it('refuses what names nothing, or the wrong thing', () => {
        const problems = buildingBlockProblems({
            'n5-046': { base: 'dictionary' },
            'n5-906': { base: 'dictionary' },
            'n5-050': { base: 'dictionary' },
            'n5-048': { parts: ['n5-048', 'n5-999', 'n5-070'] },
            'n5-999': { base: [] },
        }, points);
        expect(problems).toEqual([
            '"n5-050" is a construction: only a conjugation point starts from the dictionary form',
            '"n5-048" names itself',
            '"n5-048" names "n5-999", which is not a compiled grammar point',
            '"n5-048" names "n5-070", a variant of "n5-047": name the canonical, which is the one taught',
            '"n5-999" is not a compiled grammar point (retired as a duplicate, or a typo)',
        ]);
    });
});

describe('orderProblems', () => {
    const entries = { 'n5-050': { base: [{ point: 'n5-906', takes: 'form' as const }] } };

    it('refuses a point introduced before its base (ないでください before ない)', () => {
        expect(orderProblems(entries, ['n5-046', 'n5-050', 'n5-906']))
            .toEqual(['"n5-050" (#2 in the teaching order) is built on "n5-906", introduced later (#3)']);
    });

    it('accepts it once the base comes first', () => {
        expect(orderProblems(entries, ['n5-046', 'n5-906', 'n5-050'])).toEqual([]);
    });
});

describe('builtOnOf', () => {
    it('drops the reviewer note and empty parts', () => {
        expect(builtOnOf({ base: 'dictionary', parts: [], note: 'why' })).toEqual({ base: 'dictionary' });
    });
});

describe('base spellings and hosts', () => {
    let classify: ClassifyWord;
    const forms: Record<string, ConjugationForm> = { 'n5-046': 'te', 'n5-906': 'plain-negative', 'n5-901': 'masu', 'n4-021': 'causative' };

    beforeAll(async () => {
        const tokenizer = await new Promise<kuromoji.Tokenizer<kuromoji.IpadicFeatures>>((resolve, reject) => {
            kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
                if (err) reject(err); else resolve(t);
            });
        });
        classify = kuromojiClassifier(tokenizer);
    }, 30000);

    const spell = (word: string, form: ConjugationForm, takes: 'form' | 'stem') => baseSpellings(word, classify(word)!, form, takes);

    it('spells a form whole, or its stem', () => {
        expect(spell('書く', 'te', 'form')).toEqual(['書いて']);
        expect(spell('書く', 'plain-negative', 'stem')).toEqual(['書か']);
        expect(spell('書く', 'masu', 'stem')).toEqual(['書き']);
        expect(spell('書く', 'causative', 'stem')).toEqual(['書かせ']);
    });

    /** One example: its words, the first being the host. */
    const example = (lemma: string, ...surfaces: string[]): Pick<GrammarExample, 'words' | 'host'> => ({
        words: surfaces.map(surface => ({ surface, vocabId: null })),
        host: { wordIndices: [0], lemma, reading: '' },
    });
    const teBase = { base: [{ point: 'n5-046', takes: 'form' as const }] };

    it('accepts a host in its base form, and names one that is not', () => {
        expect(hostProblems('n5-048', teBase, [example('待つ', '待って', 'から')], id => forms[id], classify)).toEqual([]);
        expect(hostProblems('n5-048', teBase, [example('待つ', '待った', 'から')], id => forms[id], classify))
            .toEqual(['n5-048: in 待ったから, 待つ is written 待った, not 待って']);
    });

    it('accepts the base taken by a verb derived from the host (行われている)', () => {
        expect(hostProblems('n4-036', teBase, [example('行う', '行われて', 'いる', '間に')], id => forms[id], classify)).toEqual([]);
    });

    it('takes a stem (書かずに)', () => {
        const stemBase = { base: [{ point: 'n5-906', takes: 'stem' as const }] };
        expect(hostProblems('n3-025', stemBase, [example('書く', '書か', 'ずに')], id => forms[id], classify)).toEqual([]);
    });

    it('does not judge a host the conjugator does not know', () => {
        expect(hostProblems('n5-048', teBase, [example('学生', '学生', 'から')], id => forms[id], classify)).toEqual([]);
    });
});
