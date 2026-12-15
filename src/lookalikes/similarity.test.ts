import { describe, expect, it } from 'vitest';
import { Codes, editDistance, glyph, glyphScore, pathPoints, strokeScore } from './similarity';

describe('editDistance and strokeScore', () => {
    it('counts insertions, deletions and substitutions', () => {
        expect(editDistance([1, 2, 3], [1, 2, 3])).toBe(0);
        expect(editDistance([1, 2, 3], [1, 3])).toBe(1);
        expect(editDistance([1, 2, 3], [4, 2, 5])).toBe(2);
        expect(editDistance([], [1, 2])).toBe(2);
    });

    it('divides the distance by the longer sequence', () => {
        expect(strokeScore([1, 2, 3, 4], [1, 2, 3, 5])).toEqual({ score: 0.75, distance: 1 });
        expect(strokeScore([], [])).toEqual({ score: 1, distance: 0 });
    });

    it('encodes the same string as the same code', () => {
        const codes = new Codes();
        expect([...codes.encode(['㇐', '㇑', '㇐'])]).toEqual([0, 1, 0]);
    });
});

describe('pathPoints', () => {
    it('follows absolute and relative moves, lines and curves', () => {
        expect(pathPoints('M10,20L30,40')).toEqual([[10, 20], [30, 40]]);
        expect(pathPoints('M10,20l5,5h5v-10')).toEqual([[10, 20], [15, 25], [20, 25], [20, 15]]);
        const curve = pathPoints('M0,0c10,0,10,10,10,10');
        expect(curve.at(-1)).toEqual([10, 10]);
        expect(curve).toHaveLength(17);
    });
});

describe('glyph', () => {
    const horizontal = ['M20,54L90,54'];
    const vertical = ['M54,20L54,90'];

    it('is a unit vector, so a glyph correlates 1 with itself', () => {
        expect(glyphScore(glyph(horizontal), glyph(horizontal))).toBeCloseTo(1, 5);
    });

    it('scores a cross-shaped difference lower than a small shift', () => {
        const shifted = ['M20,58L90,58'];
        expect(glyphScore(glyph(horizontal), glyph(shifted))).toBeGreaterThan(glyphScore(glyph(horizontal), glyph(vertical)));
    });
});
