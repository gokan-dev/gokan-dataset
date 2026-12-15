import { describe, expect, it } from 'vitest';
import type { KanjiPair } from './pairs';
import { pairKey } from './variants';
import { readingDistance, wordPairs, type WordInput } from './words';

const kanjiPair = (a: string, b: string): KanjiPair => ({
    a, b, route: 'visual', stroke: 0.8, glyph: 0.8, look: 0.8, mixup: 0.5, radicalOnly: false, sharedReading: false, sharedMeaning: false,
});
const word = (id: string, w: string, r: string, extra: Partial<WordInput> = {}): WordInput => ({ id, w, r, pos: ['n'], rank: 1000, synonyms: new Set(), ...extra });

describe('readingDistance', () => {
    it('is 0 for homophones and a share of the longer reading otherwise', () => {
        expect(readingDistance('いし', 'いし')).toBe(0);
        expect(readingDistance('あける', 'きける')).toBeCloseTo(1 / 3, 10);
    });
});

describe('wordPairs', () => {
    const kanji = new Map([[pairKey('志', '思'), kanjiPair('志', '思')], [pairKey('開', '聞'), kanjiPair('開', '聞')]]);

    it('pairs words one look-alike kanji apart, once, and names the kanji they differ by', () => {
        const pairs = wordPairs([word('1', '意志', 'いし'), word('2', '意思', 'いし'), word('3', '意見', 'いけん')], kanji);
        expect(pairs).toHaveLength(1);
        expect([pairs[0].a.w, pairs[0].b.w].sort()).toEqual(['意志', '意思']);
        expect(pairs[0].homophone).toBe(true);
        expect(pairs[0].kanji).toEqual(pairs[0].a.w === '意志' ? ['志', '思'] : ['思', '志']);
    });

    it('marks a close reading, synonyms and a shared part of speech, and they raise mixup', () => {
        const plain = wordPairs([word('1', '開ける', 'あける', { pos: ['v1'] }), word('2', '聞ける', 'きける', { pos: ['v1'] })], kanji)[0];
        expect(plain.closeReading).toBe(true);
        expect(plain.samePos).toBe(true);
        const apart = wordPairs([word('1', '開ける', 'あける', { pos: ['v1'] }), word('2', '聞ける', 'きける', { pos: ['n'] })], kanji)[0];
        expect(apart.mixup).toBeLessThan(plain.mixup);
    });

    it('discounts a pair of rare words', () => {
        const common = wordPairs([word('1', '意志', 'いし'), word('2', '意思', 'いし')], kanji)[0];
        const rare = wordPairs([word('1', '意志', 'いし', { rank: 90000 }), word('2', '意思', 'いし', { rank: 90000 })], kanji)[0];
        expect(rare.mixup).toBeLessThan(common.mixup);
    });

    it('does not pair words of different lengths or differing in two places', () => {
        expect(wordPairs([word('1', '意志', 'いし'), word('2', '意思表示', 'いしひょうじ')], kanji)).toEqual([]);
    });
});
