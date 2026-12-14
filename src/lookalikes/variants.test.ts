import { describe, expect, it } from 'vitest';
import { extraVariantPairs, kanjidicVariantPairs, pairKey, unihanVariantPairs } from './variants';

describe('kanjidicVariantPairs', () => {
    it('resolves a variant through the JIS code that names one character', () => {
        const pairs = kanjidicVariantPairs([
            { literal: '頬', codepoints: [{ type: 'ucs', value: '982c' }, { type: 'jis208', value: '1-43-43' }], misc: { variants: [{ type: 'jis212', value: '1-72-04' }] } },
            { literal: '頰', codepoints: [{ type: 'ucs', value: '9830' }, { type: 'jis212', value: '1-72-04' }], misc: { variants: [{ type: 'jis208', value: '1-43-43' }] } },
        ]);
        expect([...pairs]).toEqual([pairKey('頬', '頰')]);
    });

    it('never resolves a dictionary number, which several kanji share (己, 已)', () => {
        const pairs = kanjidicVariantPairs([
            { literal: '己', codepoints: [{ type: 'ucs', value: '5df1' }], misc: { variants: [] } },
            { literal: '已', codepoints: [{ type: 'ucs', value: '5df2' }], misc: { variants: [{ type: 'nelson_c', value: '1' }] } },
        ]);
        expect(pairs.size).toBe(0);
    });
});

describe('unihanVariantPairs', () => {
    it('reads the Japanese new and old forms and semantic variants, with or without a source tag', () => {
        const pairs = unihanVariantPairs([
            '# comment',
            'U+5451\tkSemanticVariant\tU+541E<kMatthews',
            'U+6A9C\tkJapaneseNewVariant\tU+6867',
            'U+4E00\tkSpecializedSemanticVariant\tU+5F0C',
            'U+96FB\tkSimplifiedVariant\tU+7535',
        ]);
        expect(pairs).toEqual(new Set([pairKey('呑', '吞'), pairKey('檜', '桧')]));
    });
});

describe('extraVariantPairs', () => {
    it('takes each hand-listed pair, and refuses one without two characters and a reason', () => {
        expect(extraVariantPairs({ pairs: [{ pair: '倶俱', why: 'one character' }] })).toEqual(new Set([pairKey('倶', '俱')]));
        expect(() => extraVariantPairs({ pairs: [{ pair: '倶', why: 'x' }] })).toThrow();
        expect(() => extraVariantPairs({ pairs: [{ pair: '倶俱', why: ' ' }] })).toThrow();
    });
});
