// Look-alikes (docs/LOOKALIKES.md): the kanji and words that look like a kanji or word, on its
// core file, each with two scores. `look` says how alike they look, `mixup` how likely a learner
// is to confuse them (decision D13). A list is sorted by mixup, highest first, and absent when
// nothing qualifies: a kanji with no real look-alike has no field.

/** The route that admitted a pair (D9, D12). */
export type LookalikeRoute = 'visual' | 'identical' | 'sharedPart' | 'reading';

interface LookalikeScores {
    /** How alike they look, 0 to 1: the mean of the stroke score and the glyph score. */
    look: number;
    /** How likely a learner is to confuse them, 0 to 1 (D13). Rank and filter on this. */
    mixup: number;
    route: LookalikeRoute;
    /** The only part they share is the radical (D12): rated less alike by eye, picked more by learners. */
    radicalOnly?: true;
}

export interface KanjiLookalike extends LookalikeScores {
    character: string;
    /** They share an on reading. */
    sharedReading?: true;
    /** They share a KANJIDIC2 English meaning label. Derived from English, a weight of mixup only. */
    sharedMeaning?: true;
    /** The other kanji's KANJIDIC2 newspaper rank, absent past 2,500. */
    newspaperFrequency?: number;
}

export interface VocabLookalike extends LookalikeScores {
    /** The other word's JMdict id. */
    id: string;
    /** Its primary written form and reading, so a page needs no other file to draw it. */
    w: string;
    r: string;
    /** The kanji pair the two words differ by: this word's, then the other's. */
    kanji: [string, string];
    /** Same reading (意志 / 意思), or a close one (開ける / 聞ける). */
    homophone?: true;
    closeReading?: true;
    /** Listed near-synonyms of each other (from the English synonyms, so English-derived). */
    synonyms?: true;
    /** They share a part of speech, so one can stand in the other's place in a sentence. */
    samePos?: true;
    /** The other word's frequency rank (kanjiRank). */
    f: number;
}
