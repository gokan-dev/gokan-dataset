import fs from 'fs';
import { describe, expect, it } from 'vitest';
import type { Kanji } from '../src/models/kanji.model';
import type { Vocabulary } from '../src/models/vocabulary.model';

/** The look-alikes, as built (CI runs the tests after the build, as for build-synonyms and build-keigo). */
describe('look-alikes, as built', () => {
    const kanji = (c: string) => JSON.parse(fs.readFileSync(`./build/assembled/kanji/${c}.json`, 'utf-8')) as Kanji;
    const word = (id: string) => JSON.parse(fs.readFileSync(`./build/assembled/vocab/${id}.json`, 'utf-8')) as Vocabulary;
    const all = () => JSON.parse(fs.readFileSync('./build/assembled/kanji.json', 'utf-8')) as Kanji[];

    it.each([['末', '未'], ['人', '入'], ['日', '曰'], ['険', '検'], ['券', '巻'], ['粋', '枠'], ['粋', '酔']])('lists %s and %s on each other', (a, b) => {
        expect(kanji(a).lookalikes?.map(l => l.character)).toContain(b);
        expect(kanji(b).lookalikes?.map(l => l.character)).toContain(a);
    });

    it('lists no variant form of a kanji (頬 / 頰, 繋 / 繫, 呑 / 吞, 倶 / 俱)', () => {
        for (const [a, b] of [['頬', '頰'], ['繋', '繫'], ['呑', '吞'], ['倶', '俱']]) {
            expect(kanji(a).lookalikes?.map(l => l.character) ?? []).not.toContain(b);
        }
    });

    it('gives a kanji with no real look-alike no field', () => {
        expect(kanji('辞').lookalikes).toBeUndefined();
        expect(kanji('夢').lookalikes).toBeUndefined();
    });

    it('is symmetric, sorted by mixup, never a kanji with itself, and the same in kanji.json', () => {
        const list = all();
        const byChar = new Map(list.map(k => [k.character, k]));
        for (const k of list) {
            const ls = k.lookalikes ?? [];
            if (k.lookalikes) expect(ls.length).toBeGreaterThan(0);
            for (let i = 1; i < ls.length; i++) expect(ls[i - 1].mixup).toBeGreaterThanOrEqual(ls[i].mixup);
            for (const l of ls) {
                expect(l.character).not.toBe(k.character);
                const back = byChar.get(l.character)?.lookalikes?.find(x => x.character === k.character);
                expect(back, `${k.character} -> ${l.character}`).toMatchObject({ look: l.look, mixup: l.mixup, route: l.route });
            }
        }
        expect(kanji('検').lookalikes).toEqual(byChar.get('検')?.lookalikes);
    });

    it('pairs words one look-alike kanji apart, with their forms and metadata (意志 / 意思)', () => {
        const ishi = word('1156560').lookalikes?.find(l => l.id === '1156610');
        expect(ishi).toMatchObject({ w: '意思', r: 'いし', kanji: ['志', '思'], homophone: true });
        expect(word('1156610').lookalikes?.find(l => l.id === '1156560')?.mixup).toBe(ishi?.mixup);
    });
});
