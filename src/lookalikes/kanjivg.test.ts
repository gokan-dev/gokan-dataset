import { describe, expect, it } from 'vitest';
import { baseStrokeType, layoutOf, parseKanji, parseKanjiVg } from './kanjivg';

// 明 as KanjiVG writes it (paths shortened).
const AKI = `<g id="kvg:0660e" kvg:element="明">
	<g id="kvg:0660e-g1" kvg:element="日" kvg:position="left" kvg:radical="general">
		<path id="kvg:0660e-s1" kvg:type="㇑" d="M16,25L16,70"/>
		<path id="kvg:0660e-s2" kvg:type="㇕a" d="M19,27L43,25L43,68"/>
		<path id="kvg:0660e-s3" kvg:type="㇐a" d="M19,47L41,45"/>
		<path id="kvg:0660e-s4" kvg:type="㇐a" d="M19,66L41,64"/>
	</g>
	<g id="kvg:0660e-g2" kvg:element="月" kvg:position="right">
		<path id="kvg:0660e-s5" kvg:type="㇓" d="M57,16L41,95"/>
		<path id="kvg:0660e-s6" kvg:type="㇆a" d="M59,18L87,14L87,90"/>
		<path id="kvg:0660e-s7" kvg:type="㇐a" d="M59,39L86,36"/>
		<path id="kvg:0660e-s8" kvg:type="㇐a" d="M59,57L86,55"/>
	</g>
</g>`;

describe('parseKanji', () => {
    const k = parseKanji('明', AKI);

    it('reads every stroke in order, with its type and path', () => {
        expect(k.types).toEqual(['㇑', '㇕a', '㇐a', '㇐a', '㇓', '㇆a', '㇐a', '㇐a']);
        expect(k.paths[0]).toBe('M16,25L16,70');
    });

    it('reads the layout and the top-level parts, with their names and radical flag', () => {
        expect(k.layout).toBe('lr');
        expect(k.parts).toEqual([
            { position: 'left', element: '日', radical: true, strokes: 4 },
            { position: 'right', element: '月', radical: false, strokes: 4 },
        ]);
    });

    it('gives a kanji with no positioned parts the whole layout and no parts', () => {
        const one = parseKanji('一', '<g id="kvg:04e00" kvg:element="一"><path id="kvg:04e00-s1" kvg:type="㇐" d="M11,54L98,51"/></g>');
        expect(one.layout).toBe('whole');
        expect(one.parts).toEqual([]);
    });
});

describe('parseKanjiVg', () => {
    it('keys kanji by character and skips variant drawings', () => {
        const xml = `<kanji id="kvg:kanji_0660e">${AKI}</kanji><kanji id="kvg:kanji_0660e-Kaisho">${AKI}</kanji>`;
        const all = parseKanjiVg(xml);
        expect([...all.keys()]).toEqual(['明']);
    });
});

describe('layoutOf and baseStrokeType', () => {
    it('reads the structure from the parts\' positions', () => {
        expect(layoutOf(['top', 'bottom'])).toBe('tb');
        expect(layoutOf(['tare', ''])).toBe('enc');
        expect(layoutOf([''])).toBe('whole');
    });

    it('drops a stroke type\'s sub-variant letter and alternative', () => {
        expect(baseStrokeType('㇐a')).toBe('㇐');
        expect(baseStrokeType('㇒/㇔')).toBe('㇒');
    });
});
