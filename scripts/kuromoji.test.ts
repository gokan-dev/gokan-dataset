import { describe, it, expect, beforeAll } from 'vitest';
import kuromoji from 'kuromoji';
import { SentenceTokenizer } from '../src/utils/tokenizer';

describe('Kuromoji Sentence Parsing & Compound Logic', () => {
    let tokenizer: kuromoji.Tokenizer<kuromoji.IpadicFeatures>;

    beforeAll(async () => {
        tokenizer = await new Promise((resolve, reject) => {
            kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
                if (err) reject(err);
                else resolve(t);
            });
        });
    });

    // We simulate the logic in build-sentences.ts
    function testMatch(sentence: string, targetVocab: string): boolean {
        const parser = new SentenceTokenizer(tokenizer);
        const matches = parser.extractMatches(sentence, [targetVocab]);
        return !!matches[targetVocab];
    }

    it('should distinguish between 通り (street) and 通る (to pass) appropriately', () => {
        // Here we expect "通り" to match "通り" but NOT "通る"
        expect(testMatch('この通りを歩く', '通り')).toBe(true);
        expect(testMatch('この通りを歩く', '通る')).toBe(false);

        // Here we expect "通る" to match "通る" but NOT "通り"
        expect(testMatch('車が通る', '通る')).toBe(true);
        expect(testMatch('車が通る', '通り')).toBe(false);
    });

    it('should properly match the compound 顰蹙を買う when conjugated to かい', () => {
        expect(testMatch('文句を言って顰蹙をかいまくる。', '顰蹙を買う')).toBe(true);
    });

    // kuromoji reads both of these 行っ as 行う (おこなっ): the sentences then linked to 行う and
    // showed おこな over 行 in gokan-srs's meaning cards.
    it('reads 行っ as 行く unless its clause gives it an object', () => {
        const parser = new SentenceTokenizer(tokenizer);
        const goes = (sentence: string) => {
            const matches = parser.extractMatches(sentence, ['行く', '行う']);
            return { 行く: matches['行く']?.map(m => m.reading), 行う: matches['行う']?.map(m => m.reading) };
        };
        expect(goes('私はそこへ1度行ったことがある。')).toEqual({ 行く: ['いった'], 行う: undefined });
        expect(goes('私が行ってもいい？')).toEqual({ 行く: ['いって'], 行う: undefined });
        expect(goes('友人を見送りに駅へ行ってきました。')).toEqual({ 行く: ['いってきました'], 行う: undefined });
        expect(goes('この道をまっすぐ行ってください。')).toEqual({ 行く: ['いってください'], 行う: undefined });
        expect(goes('会議を東京で行った。')).toEqual({ 行く: undefined, 行う: ['おこなった'] });
        expect(goes('毎年この調査を行っています。')).toEqual({ 行く: undefined, 行う: ['おこなっています'] });
    });

    it('should extend the highlighted length to include subsequent auxiliary verbs and verb suffixes', () => {
        const parser = new SentenceTokenizer(tokenizer);
        const matches = parser.extractMatches('先日便に回虫が出ました。', ['出る']);
        const matchArray = matches['出る'];

        expect(matchArray).toBeDefined();
        // The original sentence is 12 chars: '先', '日', '便', 'に', '回', '虫', 'が', '出', 'ま', 'し', 'た', '。'
        // '出' is length 1. But '出ました' is length 4.
        expect(matchArray[0].length).toBe(4);
    });
});
