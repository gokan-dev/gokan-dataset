import type { AudioRef } from './audio.model';
import type { KeigoEntry, KeigoForms } from './keigo.model';
import type { VocabLookalike } from './lookalike.model';
import type { TextByLanguage } from './text.model';

export interface Vocabulary {
    /** JMdict word ID (lexeme-level, stable) */
    id: string;

    /** Primary written form (common kanji form) */
    writtenForm: {
        kanji: string;
        alternatives: string[]; // alternative kanji writings
        containedKanji: string[];
    };

    /** Reading information */
    reading: {
        primary: string;        // main reading shown on intro card
        alternatives: string[]; // other valid readings (rare, secondary)
    };

    /** Frequency information */
    frequency: {
        kanjiRank: number;
        kanaRank?: number;
    };

    /** JLPT level (1=N1 hardest ... 5=N5 easiest), if this word is JLPT-tagged. Descriptive/display-only - not used for learning order. */
    jlptLevel?: number;

    /**
     * Set only when the level is inferred rather than listed: the id of the listed word
     * this one is formed from (一緒に from 一緒, お店 from 店, 早く from 早い), whose level
     * it takes. See inheritJlptLevels in the dataset's scripts/jlpt-derived.ts.
     */
    jlptLevelFrom?: string;

    /** Textbook lessons that teach this word (Genki, Intermediate Japanese), from Waller's JLPT decks. */
    textbooks?: TextbookLesson[];

    /** Learning order constraints */
    progression: {
        kklcStep: number;
    };

    /** IDs of other vocabularies contained within this one (for inheritance) */
    components?: string[];

    /** IDs of other vocabularies this word is a component of */
    parents?: string[];

    /** Its parts of speech: the union of its JMdict senses', in the order they first name them. */
    pos: string[];

    /**
     * Its explanation-language text, by language: each JMdict entry it holds (itself, and the
     * homographs merged into it) as one definition, and its near-synonyms. See src/text/jmdict.ts.
     */
    text: TextByLanguage;

    /** Derived helpers for card generation (optional but useful) */
    usageHints?: UsageHints;

    /** JMdict marks its headword spelling as common (a news or frequency list has it). */
    isCommon: boolean;

    /** If this entry is a unified merged entry from multiple homographs sharing the exact kanji form */
    mergedVocabs?: MergedVocabInfo[];

    /**
     * Learned in kana: ここ, not 此処. The word is shown by its reading, needs no kanji
     * to be learned, and sits outside the KKLC order. Absent otherwise. See
     * decideUsuallyKana in scripts/build-common.ts.
     */
    usuallyKana?: true;

    /** The word read aloud, when a clip of it exists (scripts/attach-audio.ts). */
    audio?: AudioRef;

    /**
     * Its Tokyo pitch accent, one entry per reading a source covers, in its reading order
     * (scripts/attach-accent.ts). Absent when no source covers any of its readings.
     */
    pitchAccent?: PitchAccent[];

    /**
     * The frequent forms it takes in its sentences (不思議に思う, 気がする, 年を取る), the most
     * used first, counted at build time (src/utils/wordPatterns.ts). Each sentence occurrence
     * that is one names it (`SentenceMatch.pattern`). Absent when none is frequent enough.
     */
    patterns?: WordPattern[];

    /**
     * The senses in which it is keigo, each with its kind and the plain words it stands for
     * (scripts/build-keigo.ts, from data/raw/vocab/keigo.json). Absent on a word that is never keigo.
     */
    keigo?: KeigoEntry[];

    /** Its keigo forms, by the senses they stand for: the reverse of `keigo[].plain`. Absent when it has none. */
    keigoForms?: KeigoForms[];

    /**
     * The words one look-alike kanji apart from it, by mixup (scripts/build-lookalikes.ts,
     * docs/LOOKALIKES.md). Absent when none qualifies.
     */
    lookalikes?: VocabLookalike[];
}

/** One of a word's common patterns: Japanese text and a count, so language-neutral (core). */
export interface WordPattern {
    /** As a learner reads it: each word by its headword, 不思議な〜 for a form that goes before a noun. */
    text: string;
    /** How many of the word's sentences hold it. */
    sentences: number;
}

/** Where a word's pitch accent comes from: Wiktionary (CC BY-SA 4.0), else UniDic (New BSD). */
export type PitchAccentSource = 'wiktionary' | 'unidic';

/** One reading's pitch accent. */
export interface PitchAccent {
    /** One of the word's readings, as the word writes it. */
    reading: string;
    /** Its accepted patterns, most usual first: 0 heiban (no drop), n a drop after mora n. */
    downsteps: number[];
    source: PitchAccentSource;
}

export interface MergedVocabInfo {
    /** The original JMDict ID of the merged word */
    id: string;
    /** True if this was the highest frequency word that absorbed the others */
    isBase: boolean;
    /** The original primary reading for this specific word */
    originalPrimaryReading: string;
}

export interface Sense {
    /** Part(s) of speech for THIS sense */
    pos: string[];

    /** Register / usage flags (arch, abbr, suffix, etc.) */
    misc: {
        isAbbreviation?: boolean;
        isSuffix?: boolean;
        isPrefix?: boolean;
        isArchaic?: boolean;
        isRare?: boolean;
        rawTags: string[]; // kept for display/debug, not logic
    };

    /** Meanings, grouped by sense */
    glosses: string[];

    /** Structured related terms (for context generation) */
    related: {
        compounds: string[]; // e.g. 中学校, 中国
    };

    /** If this sense only applies to specific readings (used for disambiguating merged vocabs) */
    appliesToReadings?: string[];
}

export interface UsageHints {
    /** Suggested minimal context for intro card */
    examplePattern?: string; // e.g. "〜中", "Xの中"

    /** True if reading depends on context (homograph warning) */
    requiresContext: boolean;
}

/** A lesson of a textbook that teaches a word. Genki runs 1-23 (I: 1-12, II: 13-23). */
export interface TextbookLesson {
    book: 'genki' | 'intermediate-japanese';
    lesson: number;
}
