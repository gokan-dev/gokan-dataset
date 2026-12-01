import { decideAccent, withAccent, type AccentDecision } from './accent';
import { toKatakana, pronunciationKey } from './kana';
import type { InputVariant } from './config';
import type { AudioItem, ReadingSpan } from './scope';
import type { AudioQuery } from './voicevox';

/** The engine's pronunciation of a text, in kana (VOICEVOX: the morae of its audio query). */
export type Pronounce = (text: string) => Promise<string>;

export interface InputPlan {
    written: string;
    /** The text with each misread word in kana; the written text when nothing is misread. */
    forced: string;
    /** Our readings the engine does not say from the written text. */
    misread: ReadingSpan[];
}

function withKana(text: string, spans: readonly ReadingSpan[]): string {
    let out = '';
    let cursor = 0;
    for (const span of spans) {
        out += text.slice(cursor, span.start) + span.reading;
        cursor = span.start + span.length;
    }
    return out + text.slice(cursor);
}

/**
 * Finds the words the engine reads differently from us. A word is compared in place: the
 * sentence is pronounced once as written and once with that word in kana, and the two
 * compared as pronounced (pronunciationKey), so the rest of the sentence, read the same
 * both times, cancels out. A word item is one span over its whole text.
 *
 * The kana is sent only when the engine says it as our reading: it parses hiragana as text,
 * so はは comes back as ワワ (the particle), はてる as ワテル and つかう as ツカア, where it reads
 * 母, 果てる and 使う right. On VOICEVOX 0.26.0, 273 of the 2,161 words sent in kana were
 * said wrong that way (gokan-srs#269); katakana is no way around it, the engine then splits
 * the word into several accent phrases.
 */
export async function planInput(item: AudioItem, pronounce: Pronounce): Promise<InputPlan> {
    if (item.readings.length === 0) return { written: item.text, forced: item.text, misread: [] };
    const base = pronunciationKey(await pronounce(item.text));
    const misread: ReadingSpan[] = [];
    for (const span of item.readings) {
        // A span already in kana says what it shows.
        if (toKatakana(item.text.slice(span.start, span.start + span.length)) === toKatakana(span.reading)) continue;
        const substituted = pronunciationKey(await pronounce(withKana(item.text, [span])));
        if (substituted === base) continue;
        if (pronunciationKey(await pronounce(span.reading)) === pronunciationKey(span.reading)) misread.push(span);
    }
    return { written: item.text, forced: withKana(item.text, misread), misread };
}

export function inputFor(plan: InputPlan, variant: InputVariant): string {
    switch (variant) {
        case 'written': return plan.written;
        case 'forced': return plan.forced;
    }
}

/** What a clip is made from: the text sent to the engine, and the query to synthesize. */
export interface ClipPlan {
    input: string;
    query: AudioQuery;
    /** For a word with an accent in the dataset, what was done with it. */
    decision?: AccentDecision;
    /** The accent written over the engine's, also in the clip's key; absent when none is. */
    accent?: number;
}

/**
 * Plans an item's clip: its input (planInput), then, for a word with an accent, the engine's
 * query with the dataset's accent written where the engine says another (decideAccent), and
 * its morae's pitches computed again for it: synthesis says the pitches, not the accent field.
 */
export async function planClip(item: AudioItem, variant: InputVariant, analysis: { pronounce: Pronounce; query: (text: string) => Promise<AudioQuery>; moraPitch: (query: AudioQuery) => Promise<AudioQuery> }): Promise<ClipPlan> {
    const input = inputFor(await planInput(item, analysis.pronounce), variant);
    const query = await analysis.query(input);
    if (!item.accent) return { input, query };
    const decision = decideAccent(query, item.accent);
    return decision.kind === 'written'
        ? { input, query: await analysis.moraPitch(withAccent(query, decision.accent)), decision, accent: decision.accent }
        : { input, query, decision };
}
