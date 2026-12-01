import { describe, it, expect } from 'vitest';
import { inputFor, planClip, planInput, type Pronounce } from './plan';
import type { AudioItem } from './scope';
import type { AudioQuery } from './voicevox';

/**
 * A fake engine: reads 人気 as ニンキ and 日本 as ニッポン, 母 right but its kana はは as the
 * particle (ワワ), other kana as written, and drops the rest.
 */
const engine: Pronounce = async text => text
    .replace(/今日/g, 'キョー').replace(/人気/g, 'ニンキ').replace(/日本/g, 'ニッポン').replace(/先生/g, 'センセー')
    .replace(/母/g, 'ハハ').replace(/はは/g, 'ワワ')
    .replace(/[^ぁ-ゖァ-ヶー]/g, '');

const sentence: AudioItem = {
    id: 's:1',
    text: '今日は人気がない。',
    readings: [{ start: 0, length: 2, reading: 'きょう' }, { start: 3, length: 2, reading: 'ひとけ' }],
};

describe('planInput', () => {
    it('sends in kana only the words the engine reads differently from us', async () => {
        const plan = await planInput(sentence, engine);
        expect(plan.misread).toEqual([{ start: 3, length: 2, reading: 'ひとけ' }]);
        expect(plan.forced).toBe('今日はひとけがない。');
        expect(plan.written).toBe('今日は人気がない。');
    });

    it('keeps the written text when the engine agrees, long vowels included', async () => {
        const plan = await planInput({ id: 'w:1', text: '先生', readings: [{ start: 0, length: 2, reading: 'せんせい' }] }, engine);
        expect(plan.misread).toEqual([]);
        expect(plan.forced).toBe('先生');
    });

    it('sends a misread word item in kana', async () => {
        const plan = await planInput({ id: 'w:2', text: '日本', readings: [{ start: 0, length: 2, reading: 'にほん' }] }, engine);
        expect(plan.forced).toBe('にほん');
    });

    it('keeps the written text when the engine would misread the kana itself', async () => {
        const plan = await planInput({ id: 'w:5', text: '母', readings: [{ start: 0, length: 1, reading: 'はは' }] }, engine);
        expect(plan.misread).toEqual([]);
        expect(plan.forced).toBe('母');
    });

    it('leaves an item without readings as written', async () => {
        const plan = await planInput({ id: 'w:3', text: 'ここ', readings: [] }, engine);
        expect(plan).toEqual({ written: 'ここ', forced: 'ここ', misread: [] });
    });

    it('picks the input of the chosen variant', async () => {
        const plan = await planInput(sentence, engine);
        expect(inputFor(plan, 'written')).toBe(plan.written);
        expect(inputFor(plan, 'forced')).toBe(plan.forced);
    });
});

describe('planClip', () => {
    /**
     * The fake engine's query: one accent phrase, its morae from `engine`, its accent always 2
     * (heiban or odaka), each mora's pitch 5. Its /mora_pitch gives the mora the pitch drops
     * after 6 and the others 5, so a test sees whether the pitches follow the accent written.
     */
    const analysis = {
        pronounce: engine,
        query: async (text: string): Promise<AudioQuery> => ({
            accent_phrases: [{ moras: [...(await engine(text))].map(t => ({ text: t, pitch: 5 })), accent: 2 }],
        }),
        moraPitch: async (query: AudioQuery): Promise<AudioQuery> => ({
            ...query,
            accent_phrases: (query.accent_phrases as { moras: { text: string }[]; accent: number }[]).map(p => ({
                ...p, moras: p.moras.map((m, i) => ({ ...m, pitch: i + 1 === p.accent ? 6 : 5 })),
            })),
        }),
    };
    const hashi = (downstep: number): AudioItem => ({ id: 'w:4', text: 'はし', readings: [], accent: { downstep, morae: 2 } });

    it('keeps the query and writes no accent where the engine already says it', async () => {
        const plan = await planClip(hashi(0), 'forced', analysis);
        expect(plan.decision).toEqual({ kind: 'agrees' });
        expect(plan.accent).toBeUndefined();
        expect(plan.query).toEqual(await analysis.query('はし'));
    });

    it("writes the dataset's accent into the query where the engine says another, with its pitches computed again", async () => {
        const plan = await planClip(hashi(1), 'forced', analysis);
        expect(plan.accent).toBe(1);
        // Synthesis says the pitches, not the accent field: an accent with the engine's pitches sounds as before.
        expect(plan.query).toEqual({ accent_phrases: [{ moras: [{ text: 'は', pitch: 6 }, { text: 'し', pitch: 5 }], accent: 1 }] });
    });

    it('leaves a sentence to the engine', async () => {
        const plan = await planClip(sentence, 'forced', analysis);
        expect(plan).toEqual({ input: '今日はひとけがない。', query: await analysis.query('今日はひとけがない。') });
    });
});
