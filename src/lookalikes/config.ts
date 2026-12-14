// Every threshold and weight of the look-alike model, in one place, each with the decision in
// docs/LOOKALIKES.md that sets it and why. Changing a value here changes the data: record the
// change and its evidence in that doc (README, "How decisions are recorded").

/** The KanjiVG snapshot the stroke data comes from (data/raw/kanji/). */
export const KANJIVG_PATH = './data/raw/kanji/kanjivg-20260714.xml.gz';

/** The glyph score's drawing: a G x G grid, Gaussian blur of BLUR px (D9, benchmark 2). */
export const GLYPH_GRID = 32;
export const GLYPH_BLUR = 1.2;

/** Pairs whose stroke score falls below this are not kept as stroke neighbours (pruning only). */
export const STROKE_FLOOR = 0.5;

/** The routes a pair can enter by (D9, D12). */
export const ROUTES = {
    /** Visual: both measures agree. */
    visual: { stroke: 0.75, glyph: 0.7 },
    /** Identical stroke sequences, drawn in different proportions (人 / 入, 日 / 曰). */
    identical: { glyph: 0.5 },
    /** A shared part that is not the radical, covering at least half of each kanji (険 / 検). */
    sharedPart: { glyph: 0.75, nonRadicalShare: 0.5 },
    /** A shared on reading with weaker looks (粋 / 酔): glyph, and stroke score or a shared part. */
    reading: { glyph: 0.7, stroke: 0.6 },
} as const;

/** Kanji of this many strokes or fewer need an identical stroke sequence (D3). */
export const SHORT_KANJI_STROKES = 3;

/**
 * The mixup weights (D13). glyph, stroke and radicalOnly are fitted on Kanji Tester's learner
 * picks; reading and meaning are judgement calls grounded in the literature, as D13 records.
 */
export const KANJI_MIXUP_WEIGHTS = { glyph: 1.2, stroke: 0.9, radicalOnly: 0.78, sharedOnReading: 0.8, sharedMeaning: 0.43 } as const;

/**
 * Exposure (D13, a judgement call): a mix-up needs the learner to meet both, so the rarer
 * member's newspaper rank discounts the score, 1 up to `full`, falling log-linearly to `floor`
 * at `low` and beyond. A kanji with no newspaper rank counts as rank `low`.
 */
export const KANJI_EXPOSURE = { full: 1000, low: 5000, floor: 0.2 } as const;

/**
 * Word mixup (D14, judgement calls: no learner data covers words). A word pair keeps its kanji
 * pair's visual terms and replaces the kanji's reading and meaning terms with the words' own.
 */
export const WORD_MIXUP_WEIGHTS = { homophone: 0.8, closeReading: 0.4, synonyms: 0.43, samePos: 0.3 } as const;

/** Two readings are close when their kana edit distance is at most this share of the longer (D14). */
export const CLOSE_READING = 1 / 3;

/** Word exposure on the rarer member's frequency rank (kanjiRank), as KANJI_EXPOSURE (D14). */
export const WORD_EXPOSURE = { full: 5000, low: 50000, floor: 0.2 } as const;

/** KANJIDIC2 variant references that name one character, so they can be resolved (D14). */
export const VARIANT_CODE_TYPES = ['jis208', 'jis212', 'jis213', 'ucs'] as const;

/**
 * Unihan fields whose pairs are one character drawn two ways (D14): the Japanese new and old forms
 * (shinjitai and kyujitai), z-variants and semantic variants. kSpecializedSemanticVariant is left out:
 * it links characters interchangeable only in some uses, which can be two kanji worth telling apart.
 */
export const UNIHAN_VARIANT_FIELDS = ['kJapaneseNewVariant', 'kJapaneseOldVariant', 'kZVariant', 'kSemanticVariant'] as const;

/** Unihan's variants file, already in the source registry (data/sources/unihan). */
export const UNIHAN_VARIANTS_PATH = './data/sources/unihan/Unihan_Variants.txt.gz';

/** Variant pairs the two sources miss, each with why it is one character (D14). */
export const EXTRA_VARIANTS_PATH = './data/raw/kanji/variants-extra.json';

/** KANJIDIC2, for its variant cross-references. */
export const KANJIDIC_PATH = './data/raw/kanji/kanjidic2-all-3.6.2.json';
