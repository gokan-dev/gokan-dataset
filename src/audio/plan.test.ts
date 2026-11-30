import { describe, it, expect } from 'vitest';
import { inputFor, planClip, planInput, type Pronounce } from './plan';
import type { AudioItem } from './scope';
import type { AudioQuery } from './voicevox';

/** A fake engine: reads 人気 as ニンキ and 日本 as ニッポン, kana as written, and drops the rest. */
const engine: Pronounce = async text => text
    .replace(/今日/g, 'キョー').replace(/人気/g, 'ニンキ').replace(/日本/g, 'ニッポン').replace(/先生/g, 'センセー')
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
    /** The fake engine's query: one accent phrase, its morae from `engine`, its accent always 2 (heiban or odaka). */
    const analysis = {
        pronounce: engine,
        query: async (text: string): Promise<AudioQuery> => ({
            accent_phrases: [{ moras: [...(await engine(text))].map(t => ({ text: t })), accent: 2 }],
        }),
    };
    const hashi = (downstep: number): AudioItem => ({ id: 'w:4', text: 'はし', readings: [], accent: { downstep, morae: 2 } });

    it('keeps the query and writes no accent where the engine already says it', async () => {
        const plan = await planClip(hashi(0), 'forced', analysis);
        expect(plan.decision).toEqual({ kind: 'agrees' });
        expect(plan.accent).toBeUndefined();
        expect(plan.query).toEqual(await analysis.query('はし'));
    });

    it("writes the dataset's accent into the query where the engine says another", async () => {
        const plan = await planClip(hashi(1), 'forced', analysis);
        expect(plan.accent).toBe(1);
        expect(plan.query).toEqual({ accent_phrases: [{ moras: [{ text: 'は' }, { text: 'し' }], accent: 1 }] });
    });

    it('leaves a sentence to the engine', async () => {
        const plan = await planClip(sentence, 'forced', analysis);
        expect(plan).toEqual({ input: '今日はひとけがない。', query: await analysis.query('今日はひとけがない。') });
    });
});
