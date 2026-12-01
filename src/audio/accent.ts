import { morae } from '../accent/pitchAccent';
import type { Vocabulary } from '../models/vocabulary.model';
import type { AudioQuery } from './voicevox';

/**
 * A word clip's accent (gokan-srs#269): the dataset's first downstep for the word's primary
 * reading (0 heiban, n a drop after mora n), and that reading's mora count. Only word clips
 * carry one: inside a sentence a word's accent changes with its neighbours, so sentences and
 * grammar examples keep the engine's own analysis.
 */
export interface ClipAccent {
    downstep: number;
    morae: number;
}

export function wordAccent(vocab: Pick<Vocabulary, 'reading' | 'pitchAccent'>): ClipAccent | undefined {
    const primary = vocab.reading.primary;
    const downstep = vocab.pitchAccent?.find(a => a.reading === primary)?.downsteps[0];
    return downstep === undefined ? undefined : { downstep, morae: morae(primary).length };
}

/**
 * The dataset's downstep as VOICEVOX writes it: `accent` is the 1-based mora the pitch drops
 * after, and 0 is refused. Heiban has no drop, and a phrase said on its own sounds the same
 * whether it falls after its last mora (odaka) or never (heiban): VOICEVOX 0.26.0 analyses
 * 橋 (odaka) and 端 (heiban) alike, as accent 2. So heiban is written as the mora count.
 */
export function voicevoxAccent(downstep: number, moraCount: number): number {
    return downstep === 0 ? moraCount : downstep;
}

export type AccentPattern = 'heiban' | 'atamadaka' | 'nakadaka' | 'odaka';

export function accentPattern(accent: ClipAccent): AccentPattern {
    if (accent.downstep === 0) return 'heiban';
    if (accent.downstep === 1) return 'atamadaka';
    return accent.downstep === accent.morae ? 'odaka' : 'nakadaka';
}

/**
 * What a word clip does with the dataset's accent, given the engine's query for its input:
 * - `agrees`: the engine already says it, and the clip keeps its key;
 * - `written`: the engine says another, so `accent` is written into the query (and the key);
 * - `split`: the engine reads the word as several accent phrases, so it keeps its analysis;
 * - `morae`: the engine says another number of morae than the reading has, so the dataset's
 *   downstep would land on another mora, and it keeps its analysis.
 */
export type AccentDecision =
    | { kind: 'agrees' }
    | { kind: 'written'; accent: number; engine: number }
    | { kind: 'split' }
    | { kind: 'morae' };

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function decideAccent(query: AudioQuery, accent: ClipAccent): AccentDecision {
    const phrases = query.accent_phrases;
    if (!Array.isArray(phrases) || phrases.length !== 1) return { kind: 'split' };
    const phrase: unknown = phrases[0];
    if (!isRecord(phrase) || !Array.isArray(phrase.moras) || typeof phrase.accent !== 'number') return { kind: 'split' };
    if (phrase.moras.length !== accent.morae) return { kind: 'morae' };
    const wanted = voicevoxAccent(accent.downstep, accent.morae);
    return phrase.accent === wanted ? { kind: 'agrees' } : { kind: 'written', accent: wanted, engine: phrase.accent };
}

/** The query with its single accent phrase's accent replaced; the cached query is left as it was. */
export function withAccent(query: AudioQuery, accent: number): AudioQuery {
    const phrases = query.accent_phrases;
    if (!Array.isArray(phrases) || phrases.length !== 1 || !isRecord(phrases[0])) throw new Error('withAccent: expected one accent phrase');
    return { ...query, accent_phrases: [{ ...phrases[0], accent }] };
}
