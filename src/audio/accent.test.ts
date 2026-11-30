import { describe, it, expect } from 'vitest';
import { accentPattern, decideAccent, voicevoxAccent, withAccent, wordAccent } from './accent';
import type { AudioQuery } from './voicevox';

/** A query as VOICEVOX 0.26.0 returns it, cut to the fields read. */
function query(morae: string[], accent: number, phrases = 1): AudioQuery {
    const phrase = { moras: morae.map(text => ({ text, pitch: 5.4 })), accent, pause_mora: null, is_interrogative: false };
    return { accent_phrases: Array.from({ length: phrases }, () => phrase), speedScale: 1 };
}

describe('voicevoxAccent', () => {
    // Pinned against VOICEVOX 0.26.0 (gokan-srs#269): its accent is the 1-based mora of the
    // drop, 0 is refused, and 橋 (odaka) and 端 (heiban) both come back as accent 2.
    it('writes heiban as the mora count, the same as odaka', () => {
        expect(voicevoxAccent(0, 2)).toBe(2);
        expect(voicevoxAccent(0, 3)).toBe(3);
        expect(voicevoxAccent(3, 3)).toBe(3);
    });

    it('writes atamadaka and nakadaka as the mora of the drop', () => {
        expect(voicevoxAccent(1, 2)).toBe(1);
        expect(voicevoxAccent(2, 4)).toBe(2);
    });
});

describe('wordAccent', () => {
    const reading = { primary: 'はし', alternatives: ['きょう'] };

    it("takes the first downstep of the word's primary reading", () => {
        expect(wordAccent({ reading, pitchAccent: [{ reading: 'はし', downsteps: [2, 0], source: 'wiktionary' }] })).toEqual({ downstep: 2, morae: 2 });
    });

    it('has none when only another reading has an accent, or none at all', () => {
        expect(wordAccent({ reading, pitchAccent: [{ reading: 'きょう', downsteps: [1], source: 'unidic' }] })).toBeUndefined();
        expect(wordAccent({ reading })).toBeUndefined();
    });

    it('counts morae as the dataset does: a small kana joins, っ, ん and ー stand alone', () => {
        expect(wordAccent({ reading: { primary: 'がっこう', alternatives: [] }, pitchAccent: [{ reading: 'がっこう', downsteps: [0], source: 'wiktionary' }] })?.morae).toBe(4);
        expect(wordAccent({ reading: { primary: 'きょう', alternatives: [] }, pitchAccent: [{ reading: 'きょう', downsteps: [1], source: 'wiktionary' }] })?.morae).toBe(2);
    });
});

describe('accentPattern', () => {
    it('names the four patterns', () => {
        expect(accentPattern({ downstep: 0, morae: 3 })).toBe('heiban');
        expect(accentPattern({ downstep: 1, morae: 3 })).toBe('atamadaka');
        expect(accentPattern({ downstep: 2, morae: 3 })).toBe('nakadaka');
        expect(accentPattern({ downstep: 3, morae: 3 })).toBe('odaka');
    });
});

describe('decideAccent', () => {
    it('keeps the analysis where the engine already says the accent', () => {
        expect(decideAccent(query(['ハ', 'シ'], 1), { downstep: 1, morae: 2 })).toEqual({ kind: 'agrees' });
    });

    it('takes heiban and odaka as agreeing: a word said alone sounds the same', () => {
        expect(decideAccent(query(['ハ', 'シ'], 2), { downstep: 0, morae: 2 })).toEqual({ kind: 'agrees' });
        expect(decideAccent(query(['ハ', 'シ'], 2), { downstep: 2, morae: 2 })).toEqual({ kind: 'agrees' });
    });

    it('writes the dataset accent where the engine says another', () => {
        expect(decideAccent(query(['ハ', 'シ'], 2), { downstep: 1, morae: 2 })).toEqual({ kind: 'written', accent: 1, engine: 2 });
        expect(decideAccent(query(['ハ', 'シ'], 1), { downstep: 0, morae: 2 })).toEqual({ kind: 'written', accent: 2, engine: 1 });
    });

    it('leaves a word read as several accent phrases to the engine', () => {
        expect(decideAccent(query(['ア', 'イ'], 1, 2), { downstep: 1, morae: 4 })).toEqual({ kind: 'split' });
    });

    it('leaves a word whose morae the engine counts otherwise to the engine', () => {
        expect(decideAccent(query(['ハ', 'シ', 'ル'], 1), { downstep: 2, morae: 2 })).toEqual({ kind: 'morae' });
    });
});

describe('withAccent', () => {
    it('replaces the accent of the single phrase and leaves the original query as it was', () => {
        const original = query(['ハ', 'シ'], 2);
        const written = withAccent(original, 1);
        expect(written.accent_phrases).toEqual(query(['ハ', 'シ'], 1).accent_phrases);
        expect(written.speedScale).toBe(1);
        expect(original).toEqual(query(['ハ', 'シ'], 2));
    });

    it('refuses a query of several phrases', () => {
        expect(() => withAccent(query(['ハ'], 1, 2), 1)).toThrow(/one accent phrase/);
    });
});
