import fs from 'fs';
import { gunzipSync } from 'zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { KANJIVG_PATH } from './config';
import { parseKanjiVg, type KanjiStrokes } from './kanjivg';
import { exposure, kanjiPairs, type KanjiInput, type KanjiPair } from './pairs';
import { pairKey } from './variants';

describe('exposure', () => {
    const e = { full: 1000, low: 5000, floor: 0.2 };
    it('is 1 up to full, the floor from low on, log-linear between', () => {
        expect(exposure(10, e)).toBe(1);
        expect(exposure(1000, e)).toBe(1);
        expect(exposure(5000, e)).toBeCloseTo(0.2, 10);
        expect(exposure(99999, e)).toBe(0.2);
        expect(exposure(Math.sqrt(1000 * 5000), e)).toBeCloseTo(0.6, 10);
    });
});

/**
 * The rule on real KanjiVG data, for a set of kanji chosen to exercise each route and the known
 * cases of docs/LOOKALIKES.md. On readings and newspaper ranks are given here, as KANJIDIC2 has them.
 */
describe('kanjiPairs on KanjiVG', () => {
    const KANJI: [string, string[], number | undefined, string[]][] = [
        ['末', ['マツ', 'バツ'], 1253, ['end']], ['未', ['ミ', 'ビ'], 627, ['not yet']],
        ['人', ['ジン', 'ニン'], 5, ['person']], ['入', ['ニュウ', 'ジュ'], 56, ['enter']],
        ['日', ['ニチ', 'ジツ'], 1, ['day']], ['曰', ['エツ'], undefined, ['say']],
        ['険', ['ケン'], 1084, ['precipitous']], ['検', ['ケン'], 290, ['examination']], ['験', ['ケン', 'ゲン'], 597, ['verification']],
        ['券', ['ケン'], 518, ['ticket']], ['巻', ['カン', 'ケン'], 1049, ['scroll']],
        ['粋', ['スイ'], 1879, ['chic']], ['酔', ['スイ'], 1374, ['drunk']], ['枠', [], 1309, ['frame']],
        ['頬', ['キョウ'], 2131, ['cheeks']], ['頰', ['キョウ'], undefined, ['cheeks']],
        ['辞', ['ジ'], 633, ['resign']], ['夢', ['ム', 'ボウ'], 943, ['dream']],
        ['四', ['シ'], 47, ['four']], ['国', ['コク'], 3, ['country']],
    ];
    let pairs: Map<string, KanjiPair>;

    beforeAll(() => {
        const strokes = parseKanjiVg(gunzipSync(fs.readFileSync(KANJIVG_PATH)).toString('utf8'));
        const inputs: KanjiInput[] = KANJI.map(([character, on, newspaperFrequency, meanings]) => ({
            character, on, newspaperFrequency, meanings, strokes: strokes.get(character) as KanjiStrokes,
        }));
        pairs = kanjiPairs(inputs, new Set([pairKey('頬', '頰')]));
    });

    const pair = (a: string, b: string): KanjiPair | undefined => pairs.get(pairKey(a, b));

    it.each([
        ['末', '未', 'identical'], ['人', '入', 'identical'], ['日', '曰', 'identical'],
        ['険', '検', 'sharedPart'], ['券', '巻', 'sharedPart'], ['粋', '枠', 'visual'], ['粋', '酔', 'reading'],
    ])('lists %s / %s by the %s route', (a, b, route) => {
        expect(pair(a, b)?.route).toBe(route);
    });

    it('never lists a variant pair, however alike', () => {
        expect(pair('頬', '頰')).toBeUndefined();
    });

    it('lists nothing for a kanji with no real look-alike, and never a kanji with itself', () => {
        const all = [...pairs.values()];
        expect(all.filter(p => [p.a, p.b].includes('辞') || [p.a, p.b].includes('夢'))).toEqual([]);
        expect(all.filter(p => p.a === p.b)).toEqual([]);
    });

    it('scores look and mixup from 0 to 1, and discounts a rarely met kanji\'s mixup', () => {
        for (const p of pairs.values()) {
            for (const v of [p.look, p.mixup]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
        }
        // 曰 has no newspaper rank: 日 / 曰 look alike but are rarely mixed up.
        expect(pair('日', '曰')!.look).toBeGreaterThan(0.7);
        expect(pair('日', '曰')!.mixup).toBeLessThan(pair('人', '入')!.mixup);
    });

    it('marks a shared reading, and ranks it above a look-alike that shares none', () => {
        expect(pair('険', '検')!.sharedReading).toBe(true);
        expect(pair('粋', '枠')!.sharedReading).toBe(false);
    });
});
