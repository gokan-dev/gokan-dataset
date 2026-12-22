# Data format

Everything under `compiled/` is plain, static JSON - no runtime, no auth, no rate limits. Fetch it directly (e.g. via a CDN in front of this repo, or your own copy) or read it from a clone/submodule. Field types below are TypeScript, mirrored exactly in [`src/models/`](../src/models).

**This page documents the English view**: each file with its English text inline (glosses, translations, explanations). In `compiled/` itself that text sits apart, under `compiled/text/{lang}/` at the core file's path, as renderings with their source ([docs/MULTILINGUAL.md](MULTILINGUAL.md), "Compiled output"), and the core file holds the rest. A release's English archive is this view, ready to read; `englishView` (`src/layout/english.ts`) and `englishFile` (`src/layout/englishFile.ts`) build it from `compiled/`. See the README's "Two layouts".

## `compiled/vocab/{id}.json`: one file per word

One file per vocabulary entry, keyed by its JMDict word ID (`id` in the filename and in the JSON body agree).

```ts
interface Vocabulary {
  id: string;                    // JMdict word ID (stable)
  writtenForm: {
    kanji: string;                // primary written form
    alternatives: string[];       // alternative kanji writings
    containedKanji: string[];     // the kanji characters used in `kanji`
  };
  reading: {
    primary: string;              // main reading
    alternatives: string[];       // other valid readings (rare/secondary)
  };
  frequency: {
    kanjiRank: number;            // JPDB frequency rank
    kanaRank?: number;            // JPDB rank of the word written in kana; for a usuallyKana word the best of its hiragana, own katakana and standalone kana rows
  };
  jlptLevel?: number;             // 1 (N1, hardest) .. 5 (N5, easiest), from Waller's JLPT lists resolved per JMdict id (see below). Most entries have none: the lists cover ~8k of JMdict's words.
  jlptLevelFrom?: string;         // set only when jlptLevel is inferred: the id of the listed word this one is formed from by one affix (一緒に from 一緒). See below.
  textbooks?: Array<{ book: 'genki' | 'intermediate-japanese'; lesson: number }>; // textbook lessons that teach the word, from Waller's decks. Absent otherwise.
  progression: {
    kklcStep: number;             // KKLC (Kanji Kentei) chapter step this word's kanji require. 99999 if its kanji fall outside the KKLC index.
  };
  components?: string[];          // IDs of other vocab entries contained within this one (a word learned in kana also by its kana, on whole tokens: する in 気がする; never a lone particle)
  parents?: string[];             // IDs of vocab entries this word is a component of
  senses: Sense[];
  usageHints?: {
    examplePattern?: string;      // e.g. "〜中", "Xの中"
    requiresContext: boolean;     // true if the reading is ambiguous without context
  };
  mergedVocabs?: MergedVocabInfo[]; // present if this entry absorbed one or more homographs sharing the same kanji form - see below
  isCommon: boolean;              // true if JMDict marks this word (or an absorbed homograph) as common. Not declared on the shared TS type but present on every emitted file.
  usuallyKana?: true;             // learned in kana (ここ, not 此処): shown by its reading, needs no kanji, outside the KKLC order. Absent otherwise. See below.
  audio?: { clip: string };       // the word read aloud, when a clip exists (see Audio below)
  pitchAccent?: Array<{           // Tokyo pitch accent, one entry per reading a source covers, in reading order. See below.
    reading: string;              // one of the word's readings, as the word writes it
    downsteps: number[];          // accepted patterns, most usual first: 0 heiban, n a drop after mora n
    source: "wiktionary" | "unidic";
  }>;
  patterns?: Array<{              // common patterns (不思議に思う, 年を取る), the most used first, at most 5. See below.
    text: string;                 // as a learner reads it; 不思議な〜 for the form before a noun
    sentences: number;            // how many of the word's sentences hold it (those whose match has its index as `pattern`)
  }>;
  keigo?: KeigoEntry[];           // the senses in which it is keigo, with the kind and plain words. See below.
  keigoForms?: KeigoForms[];      // a plain word's keigo forms, by the senses they stand for. See below.
  lookalikes?: VocabLookalike[];  // the words one look-alike kanji apart, by mixup. See "Look-alikes" below.
}

type KeigoKind = "sonkeigo" | "kenjougo" | "teineigo" | "bikago";

interface KeigoEntry {
  senses: number[];               // its own senses the entry covers (indices into its JMdict senses, see below)
  kind: KeigoKind;
  plain?: (KeigoLink & { others?: (KeigoLink & { kind: KeigoKind })[] })[]; // the plain words it stands for: いらっしゃる for いる, 行く and 来る
  pair?: (KeigoLink & { kind: KeigoKind })[]; // the other side of a pair, neither side plain: 母 / お母さん
}

interface KeigoForms {
  senses: number[];               // its own senses the forms stand for
  forms: (KeigoLink & { kind: KeigoKind })[]; // いる's "to be": いらっしゃる (sonkeigo), おる (kenjougo)...
}

interface KeigoLink {
  id: string;                     // the other word
  senses: number[];               // the other word's senses that take part
  w: string[];                    // its answerable forms, as a near-synonym embeds them (see `synonyms`)
  r: string[];
  pos?: string[];
  u?: true;
}

interface Sense {
  pos: string[];                  // part(s) of speech for this sense
  misc: {
    isAbbreviation?: boolean;
    isSuffix?: boolean;
    isPrefix?: boolean;
    isArchaic?: boolean;
    isRare?: boolean;
    rawTags: string[];             // original JMDict tags, kept for reference
  };
  glosses: string[];               // English meanings for this sense
  related: { compounds: string[] }; // related compound words, e.g. 中学校, 中国
  appliesToReadings?: string[];    // if set, this sense only applies to these specific readings (see mergedVocabs)
}

interface MergedVocabInfo {
  id: string;                      // the original JMDict ID this reading came from, pre-merge
  isBase: boolean;                 // true for the highest-frequency entry that absorbed the others
  originalPrimaryReading: string;
  originalGlosses: string[];
}
```

**Homographs**: JMDict lists some words as separate entries purely because they share a kanji form with different readings/meanings (e.g. 上手, 上手い). The build pipeline merges these into a single `Vocabulary` entry, keeping each absorbed reading's own senses (tagged via `appliesToReadings`) and a `mergedVocabs` audit trail of what was merged in.

- **Who merges**: only words for which the shared spelling is a normal one (`mayShareHeadword`). A word whose headword JMdict tags `rK`, `sK`, `ateji`, `iK` or `oK` keeps its own entry: 彼 is how かれ is written but only a rare spelling of あれ, and 米 is ateji for メートル. Merging those folded different words into one (あれ became a reading of かれ and lost its N5 level and kana display). Two compiled entries can therefore share `writtenForm.kanji`; the split-off one is normally `usuallyKana`.
- **Which base** (`chooseMergeBase`): the reading JPDB ranks best under its own row, as before (N4 点 is てん, not ちょぼ), except where two independent sources agree it picked a minor reading: another member is on Waller's lists at N5-N3, at least two levels easier, and anime says it at least twice as often and at least 10 times (Jiten, per JMdict id). That moves exactly 9 bases: 丈 だけ, 極 ごく, 御 お, 寺 てら, 種 たね, 盛り さかり, 内 うち (JPDB's 内|ない row is inflated by the auxiliary ない), 否 いや, 等 など. Ranking by the lists, by anime counts or by JMdict's common flag was tried and moved 53 to 91 bases, many wrongly.
- **Levels across a merge**: a homograph's `jlptLevel` and `textbooks` carry over to the base only when it is read like the base. 辛い/からい (N5) does not make 辛い/つらい N5.

When a base moves, the old base id appears in `index/merged-map.json`.

**`jlptLevel`**: from two copies of Jonathan Waller's lists (tanos.co.uk, the data jisho.org shows), vendored under `data/raw/jlpt/` and resolved by `scripts/jlpt-levels.ts`. The id list gives every entry a hand-assigned JMdict id and is the authority. Waller's Anki decks only fill entries the id list lacks (顔, 母, 父, 頑張る), matched on exact spelling and reading, or for a kana entry (ない) on the one word usually written in kana whose common spelling it is; their N3 is a looser revision, so they never move a level. `data/raw/vocab/jlpt-corrections.json` holds the reviewed residue: 11 id-list rows sent to an interjection instead of the word Waller glosses (N5 これ to "hey; oi" instead of the pronoun 此れ), the hand-set の (N5), and the rows checked and kept. The build fails on any kana row of the id list that could be such a mistake and is not settled there. Every level is reported in `docs/JLPT_COVERAGE.md`.

A word not on the lists but formed from a listed word by one affix takes that word's level, with `jlptLevelFrom` naming it (`scripts/jlpt-derived.ts`): X+に (一緒に), an adjective's く form (早く), お/ご+X (お店), X+たち (私たち), X+も (誰も). Both the spelling and the reading must follow the affix, the base must itself be listed, and idioms are excluded by hand (`derivedExclude`, e.g. 為に).

A word on the lists is kept by the build even when JMdict does not mark it common and no sentence uses it: する, それ, そこ and とても, whose only kanji (為る, 其れ, 其処, 迚も) are rare, are in the dataset as words learned in kana.

**`usuallyKana`**: the word is learned in kana. Most such words have a rare kanji spelling JMDict lists first (此処, 彼の, 有る, 沢山), which is not what anyone learns; a consumer should show `reading.primary` as the headword and may mention `writtenForm.kanji` as the kanji spelling. The rule (`decideUsuallyKana` in `scripts/build-common.ts`) was chosen by benchmarking every available signal against 1,175 hand-labelled words:

- the first sense is tagged `uk` in JMdict, **and**
- either JPDB shows the kana spelling at least 2x as often as the kanji spelling (`USUALLY_KANA_RATIO`), counting the word's own katakana spelling and, when JPDB has no row at all for the kanji spelling, the standalone kana row, each only when that row's key is unique; or JMdict tags the headword `rK` (rarely used kanji form), which covers spellings JPDB has no evidence for.

`uk` alone flags 分かる and 眼鏡; frequency alone flags 物 and 所; together they flag 591 words with about 1% false positives. Doubt resolves to kanji, since the kanji spelling disambiguates homophones (いる is 居る and 要る). The residue is excluded by hand in `data/raw/vocab/usually-kana-overrides.json` (`{ exclude: { [vocabId]: { word, why } } }`); the build fails on an exclusion that names no compiled word or a word the rule no longer flags. `scripts/usually-kana.test.ts` checks the compiled output against the labelled set (`scripts/usually-kana.labels.json`): no word labelled as learned with its kanji may be flagged.

**`pitchAccent`** (gokan-srs#176): where the reading drops. A mora is a kana with any small ゃゅょぁぃぅぇぉゎ after it; っ, ん and ー are morae of their own. With `n` the downstep, mora 1 is high when `n` is 1 and low otherwise; from mora 2, a mora is high up to and including mora `n` (every one when `n` is 0) and low after it. A particle after the word stays high only for 0 (heiban), which is what tells 端 (0) from 橋 (2, odaka), both はし.

- **Sources**, both committed snapshots read offline by `attach:accent` (the end of `build:data`): Wiktionary's `{{ja-pron}}` accents (`data/raw/accents/wiktionary.tsv`, `fetch:accents:wiktionary`), then UniDic's `aType` for what Wiktionary lacks (`data/raw/accents/unidic.tsv`, `extract:accents:unidic`). On words both cover they share a pattern 98% of the time; where they differ Wiktionary is usually the dictionary value (お金: 0, UniDic 2), hence the order. `source` names the one used.
- **Matching** (`src/accent/pitchAccent.ts`): by written form (the word's spellings) and reading, katakana and hiragana alike. A word without kanji or learned in kana is also looked up by its reading; a kanji word never is, since a kana page (はし) can hold another word's accent.
- **Left out**: Wiktionary's per-part accents (`3+0`, for compounds and phrases), an unnumbered nakadaka, and a number beyond the reading's morae; the build fails on any written accent the app could not draw (`assertPitchAccent`). Multi-word expressions (にとって, ことができる) and particles have no single accent in either source, and no field.

**`patterns`** (gokan-srs#177): the frequent forms a word takes in its own sentences, counted by `build:data` from kuromoji's tokens (`src/utils/wordPatterns.ts`), with no model and no outside source.

- **What a pattern is**: the word and what follows it, up to three tokens (particles, the copula, ない, and a verb, which ends it): 気がする, 手に入れる, 不思議ではない. Right after the word only a light verb may follow (する, なる, ある, いる, できる, 思う, 言う, 見える, 感じる: 勉強する); after a particle any verb may (気を失う). A verb's pattern is the content noun and case particle before it instead (年を取る, 連絡を取る), since what follows a verb is its own inflection, except a causative or passive, which makes another verb and stays (目を輝かせた is 目を輝かせる, never 目を輝く: the build fails on a verb's pattern that does not say whether most of its sentences derive the verb, `headFormProblems`); a pronoun or こと there names nothing (私を見る, ことができる are not patterns). An i-adjective's is read from its く form (早くなる). The word and する alone (描写する) is no pattern: Meanings already says the word is a する noun.
- **Dictionary forms**: an inflected token counts in its dictionary form (思った as 思う, 不思議だった as 不思議だ, です as だ), so one pattern is one entry. The copula alone (不思議だ, 不思議な〜) is a pattern of a na-adjective only: for a noun, 人だ says nothing. A pattern never ends on a bare は or を.
- **Which are kept**: those held by at least 3 of the word's sentences and 2% of them (tuned on 不思議, 取る, 気 and 手: 5% left 取る, 1,030 sentences, with none), counting a pattern's sentences beyond its kept longer forms, so 不思議に goes when nearly every one is 不思議に思う; then the 5 most used. Words are named by their headwords, kana for a word learned in kana, and a pattern is counted by how it is written, so 勉強する is one pattern whether or not する was matched as a word of its own; に and へ before 行く or 来る are one pattern (学校に行く, 学校へ行く), written with the particle most of its sentences use.
- **In sentences** (patterns): each occurrence that is a kept pattern carries its index (`matches[vocabId][n].pattern`, below), its longest kept form, so a pattern's `sentences` is exactly how many sentences a consumer filtering on it shows.

**`keigo`, `keigoForms`** (gokan-dataset#69): the keigo map. おる is the humble way to say いる, いらっしゃる the honorific way to say いる, 行く and 来る, お茶 the beautified 茶; nothing in JMdict links them, so this does.

- **Kinds**: `sonkeigo` (honorific, raises the person spoken about: いらっしゃる, おっしゃる), `kenjougo` (humble, lowers the speaker and their side: おる, 申す, 伺う), `teineigo` (polite, to the listener: ございます, ありがとうございます), `bikago` (a beautified word, said of anyone's: お茶, お金). JMdict's `pol` tag covers both of the last two.
- **Per sense**: `senses` are indices into the word's JMdict senses in its English text, in order (the `senses` an English view of the word lists, `jmdictSenses` in `src/text/jmdict.ts`), on both sides of every link. 見える is honorific only in its "to come" sense, so its other senses carry nothing.
- **`plain`**: the plain words a keigo sense stands for, by id and sense. A beautified noun links its bare noun (お茶 to 茶); one with no bare noun in use (お腹, お辞儀, お土産) has a kind and no link, as do titles (陛下) and set phrases with no plainer form (初めまして).
- **`pair`**: words that are both keigo and neither plain: the family words said of one's own family (母, `kenjougo`) and of someone else's (お母さん, `sonkeigo`), and the like (家内 / 奥さん, 弊社 / 御社). Each side lists the other, with the other's kind.
- **`keigoForms`**: on a plain word, the reverse of `plain`: いる's "to be" lists いらっしゃる, おいでになる and ござる (`sonkeigo`) and おる (`kenjougo`). Every `plain` link has its `keigoForms` entry and the other way round.
- **`others`** (gokan-dataset#73): on a `plain` link, the plain word's other keigo forms on any of the linked senses, the entry's own word left out, each with its kind: おる's link to いる lists いらっしゃる, おいでになる, ござる and おいで (`sonkeigo`). Absent when there is none. It lets a quiz on おる tell いらっしゃる typed for it (the wrong register) from a plain miss.
- **Embedded forms**: every link carries the other word's `w`, `r`, `pos` and `u`, as a near-synonym does, so a quiz can tell a typed plain word (いる for おる) from a miss without fetching another file.
- **Source**: written by hand in `data/raw/vocab/keigo.json` (drafted from JMdict's tags, then read by a person), built by `scripts/build-keigo.ts`. JMdict's `hon`, `hum` and `pol` sense tags are the cross-check: every tagged sense of every word is either in the map or in the file's `notKeigo` list with a reason (気持ち "gratitude" is tagged humble, but its humility is in ほんの気持ち), and the build fails on one that is neither. A word the map names is kept by the build even when it is rare (お目にかける, ご覧に入れる). The patterns that make keigo from any verb (お〜になる, お〜する) are grammar, not words, and are not in this map.

## `compiled/sentences/{vocabId}.json`: example sentences, one file per word

Only vocab with at least one matched sentence get a file (most files: 3-5 sentences; not every word has one).

```ts
type SentenceFile = Sentence[];

interface Sentence {
  id: string;                      // source sentence ID
  original: string;                // Japanese text
  en: { id: string; text: string }[]; // one or more English translations
  indices?: string;                 // reading hints/furigana, if available
  vocabIds: string[];               // every vocab entry (by id) found in this sentence
  matches?: Record<string, { start: number; length: number; reading?: string; pattern?: number }[]>;
  // ^ vocabId -> where it occurs in `original` (character offset + length), for highlighting.
  //   An array because a word can appear more than once in the same sentence. `pattern` is the
  //   index, in that word's `patterns`, of the common pattern this occurrence is (absent: none).
  audio?: { clip: string };         // the sentence read aloud, when a clip exists (see Audio below)
}
```

**Which word a span belongs to** (`resolveSentenceMatch`, `src/utils/readingDisambiguation.ts`): the tokenizer finds every written form of every word in the sentence, then candidates are removed on evidence. Tatoeba's own annotation (`indices`) decides first where it names the exact JMdict entry (`妻(#1294330)`); otherwise homographs are split by reading, a written form goes to the word it is the headword of (妻 is "wife", not 端/つま), a word matched through another spelling or spelled as another word plus a particle (誰が) needs the reading to agree unless Tatoeba lists it there, and a misread headword is dropped only when a Tatoeba reading contradicts it. Whether a word is kept for being used in a sentence is decided before this, as it always was, so these rules never remove a word from the dataset, only wrong example sentences.

**Words written in kana** (`annotatedKanaMatches`, `src/utils/sentenceReading.ts`): the tokenizer finds a word only by its written forms, so それ, この or して, written in kana but listed under 其れ, 此の and 為る, are invisible to it. Tatoeba's annotation names the entry behind such a span (`其れ{それ}`, `為る(する){して}`, sometimes the entry id), so the span is linked to it like any other match, with the kana as its reading; nothing is guessed. A kana headword links only through an entry id (a bare どう names a spelling, not 如何 or 堂), and a span must start and end on a token boundary, so a stale annotation never links a kana run inside another word. Where an annotated span and a tokenizer match cover the same text, the annotation wins. Kana in a sentence Tatoeba does not annotate is not matched (about a third of the sentences). `compiled/sentence_matching.log` counts the spans linked this way, with a sample of each.

**`reading`** is the furigana of that occurrence (`occurrenceReading`, `src/utils/sentenceReading.ts`): Tatoeba's reading when its annotation gives one for the word (日米間 is かん, 一羽 is わ), else the tokenizer's when it agrees with the word's learned reading, conjugation included, else the learned reading with the sentence's okurigana (日本 にほん, not the tokenizer's にっぽん; 一週間 いっしゅうかん, not いちしゅうかん). So a learner sees either the reading they learned or one the sentence justifies.

## `compiled/kanji.json`: flat array, all kanji

```ts
type KanjiFile = Kanji[];

interface Kanji {
  character: string;
  steps: KanjiSteps;            // position in each learning order (below)
  frequency?: number;           // JPDB kanji frequency rank
  newspaperFrequency?: number;  // KANJIDIC2 newspaper rank, 1-2500
  meanings: string[];           // English, KANJIDIC2 order
  readings: { on: string[]; kun: string[]; nanori: string[] };  // kun in KANJIDIC2 notation: まな.ぶ, -がく
  strokeCount: number;
  grade?: number;               // 1-6 kyouiku, 8 the rest of the jouyou, 9-10 jinmeiyou
  radical?: { number: number; character: string };  // Kangxi radical; absent only for 〇
  components: string[];         // visual components (KRADFILE), real forms: 海 -> 氵 母 毋 𠂉
  lookalikes?: KanjiLookalike[]; // the kanji that look like it, by mixup. See "Look-alikes" below.
}

interface KanjiSteps {          // 1 = taught first; absent when the order does not teach the kanji
  kklc?: number;                // Kodansha Kanji Learner's Course
  rtk?: number;                 // Remembering the Kanji, 6th edition: 1-2200 book 1, 2201-3000 book 3
  rtkLegacy?: number;           // Remembering the Kanji, editions 1-5
  kanjiInContext?: number;      // Kanji in Context
  kanjiKana?: number;           // Kanji & Kana, 2nd edition (the jouyou by school grade)
  henshall?: number;            // A Guide to Remembering Japanese Characters
  essentialKanji?: number;      // Essential Kanji (O'Neill)
  kanjiFlashcards?: number;     // Japanese Kanji Flashcards (White Rabbit Press)
  tuttleCards?: number;         // Tuttle Kanji Cards
  maniette?: number;            // Les Kanjis dans la tête (French RTK adaptation)
  jlpt?: number;                // a level, 5 (N5) .. 1 (N1), not a position
  frequency?: number;           // reserved, currently unused
}
```

Built by `scripts/build-kanji.ts` from KKLC, the JLPT kanji list, JPDB, and KANJIDIC2, KRADFILE and RADKFILE (`data/raw/kanji/`, the [jmdict-simplified](https://github.com/scriptin/jmdict-simplified) JSON release). The book orders are KANJIDIC2's reference numbers for books that teach in sequence; lookup dictionaries (Nelson, Halpern, Morohashi, Kodansha Compact) number by radical and are left out. The build fails if two kanji share a position in one order.

**Which kanji**: KKLC first, in its order (the KKLC position, and so every word's `kklcStep`, is unchanged), then by code point: every kanji a learning order teaches, the JLPT list, the jouyou and the jinmeiyou. Grade 10, an old form of a jouyou kanji allowed in names (德 for 徳), is kept only when an order teaches it. CJK compatibility ideographs (U+FA45 looks like 海) are never kept: NFC turns each into another kanji, so as a key or URL it would collide with it.

**Components** are KRADFILE's, with RADKFILE's stand-ins replaced by the real forms (汁 is written for 氵, 邦 and 阡 for the right and left 阝, kept apart as ⻏ and ⻖). Six kanji outside KRADFILE's JIS set take the components of their common form, drawn the same but for a stroke detail: 𠮟 (叱) and 剝 (剥), the jouyou's own forms, and 俱 吞 簞 蟬. 〇 is a symbol, not a kanji: it has no radical or components.

## `compiled/kanji/{character}.json`: one kanji

The `Kanji` entry of `kanji.json` for that character (`kanji/学.json`), so a page showing one kanji reads about 1 KB instead of the whole list.

## `compiled/index/kanji-orders/{order}.json`: one learning order

```ts
type KanjiOrderList = string[];  // the kanji in teaching order: rtk.json starts ["一", "二", "三", ...]
```

The first N entries are the kanji a learner N kanji into that method knows. One file per order: `kklc`, `rtk`, `rtkLegacy`, `kanjiInContext`, `kanjiKana`, `henshall`, `kanjiFlashcards`, `tuttleCards`, `maniette` (by their `steps` position, which every one of them numbers without gaps), and two derived orders: `jlpt` (N5 first, the most frequent first within a level) and `frequency` (KANJIDIC2's newspaper rank, the 2,434 ranked kanji). `frequency` deliberately does not use `Kanji.frequency`: JPDB ranks the kanji as a word on its own (学 is 5839, 海 722), not how often a reader meets it. Essential Kanji has no list: its numbering skips six positions, so a list index would drift from the book.

## `compiled/index/kanji-components.json`: component → kanji

```ts
type KanjiComponentIndex = Record<string, { strokeCount: number; kanji: string[] }>;  // "氵" -> { 3, [海, 池, ...] }
```

Every component a kanji of `kanji.json` is drawn with, with its stroke count (for a picker grouped by strokes) and the kanji containing it, in `kanji.json` order.

## `compiled/grammar/points/{id}.json`: one file per grammar point

Sourced from [hanabira.org-japanese-content](https://github.com/tristcoil/hanabira.org-japanese-content) (`data/raw/grammar/*.json`, CC license, attribution required). Built by `scripts/build-grammar.ts` (`bun run build:grammar`), which needs `compiled/index/search.json` to already exist (run `build:data` first).

**Word matching reuses `src/utils/tokenizer.ts`'s `SentenceTokenizer`** - the same compound/deinflection-aware matcher `build-data.ts` uses for vocab sentences - rather than a lighter grammar-only pass (an earlier design choice, since reversed for consistency: every sentence in the app, vocab or grammar, is now tokenized identically, so a word click in either place behaves the same way and matches with the same quality). `SentenceTokenizer.extractMatches()` returns dictionary-form matches keyed by term, which `build-grammar.ts` filters to spans covering at least one content-POS token (名詞/動詞/形容詞/副詞 - particles/symbols are never turned into a match even if `SentenceTokenizer` itself would match one), then resolves overlaps exactly like `build-data.ts`'s own vocab pipeline (longest span wins, ties broken by longer literal, then earliest first). As of the last build this resolves 42.1% of tokenized words to a vocab id (up from 39.5% under the old per-token-only matcher), since compounds and conjugated forms (e.g. `通っている` → `通う`, `早かろうが` → `早い`) now merge into one `GrammarExampleWord` instead of being split across several unmatched fragments.

This merging is good for word-to-vocab linking but bad for `patternWordIndices` (below) - a formation's literal marker can get absorbed into the middle of a merged conjugated word and become unfindable. `buildExampleWords` therefore runs `grammar-pattern-matcher.ts`'s `locatePattern` against a **separate, fine-grained** one-word-per-kuromoji-token array (never exposed in the compiled output) and maps the resulting indices back onto the merged `words[]` actually shipped, via a token-to-merged-word index map built while constructing it. This restores pattern-location coverage to exactly its pre-merge baseline (827/828 points, 3248/3310 examples, 99.9%/98.1%) while still getting the word-matching quality improvement.

The upstream `title` bundles the Japanese pattern with a romaji transliteration in a trailing parenthetical (e.g. `"～けど、～ (〜kedo、～)"`) - `build-grammar.ts` splits these apart at build time (`splitTitle`, handling nested parens and full-width（）vs half-width () mismatches) so a consumer can choose independently where to show which, rather than the two being welded into one string. 819/828 points (98.9%) split cleanly as of the last build; the remainder (no trailing parenthetical, or one that sits mid-string rather than at the end) keep their full original string as `title` with no `romaji` rather than a guessed split - logged as a build-time warning, not silently dropped.

`formalityLevel`/`usageNote`/`family` are sourced separately from `data/raw/grammar/formality.json`, a hand-authored, reviewable mapping (`{ [pointId]: { formalityLevel?, usageNote?, family?: { id, name } } }`) merged in at build time rather than computed - most points have no close synonym and simply aren't present in it. A point only declares its own `family.id`/`family.name`; `family.relatedPoints` on the compiled output is DERIVED by grouping every mapping entry that shares the same `family.id` (a build error if the same id is used with two different names - a real authoring mistake, not something to silently accept). Also emitted as `compiled/grammar/index/families.json` (`Record<familyId, { name, memberIds }>`), mirroring `index/jlpt.json`'s shape, so a consumer can list every family without scanning all 828 point files. Written in original wording; specific formality/nuance claims are checked against freely-accessible references (cited in the authoring commit/PR, not embedded in the data) rather than copied from any single copyrighted source. A point id in the mapping that doesn't match any built point logs a build-time warning rather than silently doing nothing.

```ts
interface GrammarPoint {
  id: string;              // assigned at build time, e.g. "n5-001" - the upstream dataset has no ids of its own
  title: string;           // Japanese/pattern portion only, e.g. "～けど、～" - split from the upstream title's trailing romaji parenthetical (see above)
  romaji?: string;         // e.g. "kedo" - absent for the ~1.3% of points with no trailing parenthetical to split
  jlptLevel: number;       // 1 (N1) .. 5 (N5) - every grammar point has one, unlike vocab
  shortExplanation: string;
  longExplanation: string;
  formation: string;       // e.g. "Noun + が + いちばん + Adjective/Verb"
  kind: 'construction' | 'inflection' | 'lexical'; // the NATURE of the point - which exercise can test it. See below.
  derives?: string;        // inflection only: which derivation it teaches, e.g. "て-form"
  examples: GrammarExample[];
  formalityLevel?: 'casual' | 'neutral' | 'polite' | 'formal' | 'very-formal-literary'; // register, for points that have one - most don't
  usageNote?: string;      // short, quiz-card-length line covering whatever actually disambiguates this point from its near-synonyms (usually register, sometimes connotation/nuance instead)
  family?: {                // the named near-synonym family this point belongs to, if any
    id: string;              // stable slug, e.g. "contradiction" - shared by every member
    name: string;             // display name, e.g. "Contradiction (But / However)"
    relatedPoints: string[]; // ids of the OTHER points in this family (derived at build time from every entry sharing this family.id, not hand-maintained)
    axis?: 'register' | 'constraint' | 'variant'; // WHAT this member adds over its siblings - see below
  };
  name?: string;           // what a conjugation point's form is called ("Potential form"). A label; the title carries it too
  steps?: {                // how a conjugation point's form is made, one step per kind of word. Every inflection point has it, no other point
    kind: 'godan' | 'ichidan' | 'irregular' | 'i-adjective' | 'na-adjective';
    rule: string;          // in words. Prose `step1`, `step2`... in the text files
    pairs: { from: string; fromReading: string; to: string; toReading: string }[]; // 書く -> 書ける, computed by the conjugator
  }[];
  plainFormation?: string; // a construction's formation in plain words, what a lesson shows. `formation` is the template the build parses
  stepNote?: string;       // the question a learner asks next ("Why not 書けられる?")
  builtOn?: {               // what the point is made of: see "builtOn" below. Every inflection point has one
    base?: 'dictionary' | { point: string; takes: 'form' | 'stem' }[]; // the form the point attaches to
    parts?: string[];       // the points it is made of, beyond its base
  };
}

interface GrammarExample {
  jp: string;
  romaji: string;
  en: string;
  words: GrammarExampleWord[]; // tokenized `jp`, in order - concatenating every `surface` reconstructs `jp` exactly
  host?: GrammarExampleHost;    // the conjugated word the pattern attaches to, where an exercise should ask for its form: see "host" below
  ruledOut?: string[];          // ids of the family siblings that cannot stand in this example's blank, by connection alone: see "ruledOut" below
  patternWordIndices: number[]; // indices into `words[]` that are this grammar point's literal, invariant markers (が/いちばん for "Noun + が + いちばん + Adjective/Verb") - located at build time by scripts/grammar-pattern-matcher.ts, matching `formation`'s literal Japanese against `words[]` surface/baseForm/reading. Always present; empty when the pattern couldn't be confidently located in this specific example (99.9% of points have at least one non-empty example as of the last build - see the pattern-location issue for the one documented exception and the matching methodology).
}

interface GrammarExampleHost {
  wordIndices: number[]; // indices into `words[]`, contiguous, ending where the pattern starts (on an inflection point, the pattern's own word)
  lemma: string;         // its dictionary form (する), as an exercise gives it
  reading: string;       // the host words in kana, as this sentence reads them (して)
}

interface GrammarExampleWord {
  surface: string;
  vocabId: string | null;  // resolved against compiled/index/search.json; null for particles/symbols/unmatched, which are never turned into a fill-in-the-blank
  reading?: string;         // reading of THIS occurrence when the word is conjugated (き for the 来 of 来ました), otherwise the matched vocab's primary reading; only set when vocabId is set
  baseForm?: string;        // kuromoji's dictionary/base form (e.g. "思う" for the conjugated token "思っ"), only set when it differs from `surface`. Lets pattern-location (and any future consumer) match a formation's dictionary-form literal against a conjugated token without fuzzy/edit-distance matching.
}
```

### `GrammarExample.host`: the word a pattern attaches to

A formation such as `Verb-て form + から` teaches two things: the marker and the form before it. `patternWordIndices` covers only the marker, so a blank over it asks for から and leaves して written. `host` names the conjugated word, so an exercise can give its dictionary form and ask for the whole attachment (する, answer してから).

- **When it is set.** Only where the point's formation demands a form of the word before the marker (て-form, た-form, ない-form, a stem, volitional, ば, potential, causative, passive: `demandsHostForm` in `src/utils/hostWord.ts`), and that word is written differently from its dictionary form. The dictionary and plain forms are left out on purpose: there the host is written as the learner knows it, and asking for it would add a question about tense, not about the point. On an `inflection` point the host is always kept, and is the pattern itself where the conjugated word was found by conjugating (see the mined pools below).
- **How it is found.** On the fine-grained kuromoji tokens, like the pattern: from the token before the marker, walking back over auxiliaries, a connective て and bound verbs (させ, られ) to an independent verb or い-adjective (`hostHead`). A marker after a noun or a particle has no host. The token run is then mapped onto the merged `words[]`; it must be contiguous and end where the pattern starts.
- **`reading`** is the kana of those tokens as kuromoji reads them. Most hosts link to no vocab entry, so there is no other reading, and the answer is typed in kana.

The last build marks 591 curated examples, on 154 construction points and 13 inflection points.

### `builtOn`: the forms and points a point is made of

Authored in `data/raw/grammar/building-blocks.json` (`{ [pointId]: { base?, parts?, note? } }`; `note` is for the reviewer and is not compiled), checked by `src/utils/buildingBlocks.ts`. So a page can say "you need the て-form first" and link it, and the teaching order can be held to it.

- **`base`** is the form the point attaches to. `"dictionary"` marks a conjugation point made straight from the dictionary form (the て-form, the ない-form); only an `inflection` point may say it. Otherwise each entry names the point that teaches the form, and whether the point takes that form whole (`form`: 食べて + いる) or its stem (`stem`: 食べ + ながら from ます, 書か + ずに from ない, 書かせ + られる from the causative). Several entries mean any of them (ても after 食べて, 高くて, 書かなくて).
- **`parts`** are the points it is made of beyond its base: てしまう for ちゃう, ば and いい for ばいい.

Build checks: every `inflection` point has an entry; every id names a compiled point, never a variant (the canonical is the one taught) nor itself; and the teaching order (`build-curriculum.ts`) never introduces a point before anything it names. A test (`scripts/building-blocks.test.ts`) also holds the bases to the examples: where an example's host word is a verb or an い-adjective, the text from the host on must start with one of its bases (or a base of a verb derived from it: 行われている is the て-form of the passive of 行う).

The last build: 143 entries, all 40 inflection points (19 from the dictionary form) and 103 constructions.

### `GrammarExample.ruledOut`: siblings the sentence excludes by connection

The ids of the point's family siblings that cannot stand in this example's blank, because the word before the blank is in a form they never attach to (にしろ after a volitional, べからず after a て-form). These are the wrong answers a choice exercise may offer: the learner can rule them out by the form in front of the blank.

It is deliberately narrow (`src/utils/attachment.ts`), because a wrong exclusion tells a learner that a valid sentence is wrong. Formation texts are loose about ordinary attachment (`Noun + にせよ` also follows a plain verb, and a mined pool only repeats what its formation says), so **nothing is concluded from a noun, a plain form or an adjective before the blank**. A first version that did excluded にせよ after 降る. Nor from a verb stem, which is also a noun (買い物をしに帰る is valid, though に帰ります is only ever shown after a noun): a second version excluded it. Only two forms are marked enough to conclude from, the て-form and the volitional (`hostFormOf`). A sibling is listed only when:

- the word before the blank is a て-form or a volitional, and neither the sibling's formation nor any of its own examples (curated and mined) shows that form; or
- the sibling attaches to marked forms only (its formation names a て-form, a volitional or a stem and no ordinary attachment, and every one of its examples follows one), and the word before the blank is an ordinary one.

A sibling whose marker opens with て is never listed after a て-form (してても is the spoken していても, not a clean wrong answer). Inflection points take no part: they have no marker to weigh. Whether a sibling that does attach means the wrong thing is a claim about meaning and is not made here.

Written by `scripts/build-grammar-ruled-out.ts`, after the mined pools exist. The last build lists a sibling on 3,182 examples across 132 points; 80 points have an example ruling out two or more.

### `kind`: the nature of a point, and which exercise can test it

The discriminating test is about the **answer key**, not the text:

> **Can you write the correct answer without knowing which word it attaches to?**

| kind | test | example | testable by |
|---|---|---|---|
| `construction` | **yes**: identity is a fixed string | `ので`, `しか〜ない`, `ことがある` | cloze on the marker |
| `inflection` | **no**: identity is an operation; the answer differs per input word | て-form: 飲む→飲んで, 食べる→食べて, する→して | transformation drill only |
| `lexical` | yes, but the answer is one dictionary word | `いつも`, `ほとんど` | cloze (arguably vocabulary) |

Counts as of the last build: **768 construction, 20 inflection, 0 lexical** (`lexical` not yet populated).

**Presupposing a form is not the same as teaching one.** 339 of 788 points have a `formation` that presupposes a conjugated form; only 20 teach a derivation. `Verb たほうがいい` consumes the past tense: its answer key is always `ほうがいい`, so it is a construction. `Verb て～` *is* the て-form: its answer key is a different string for every verb, so it is an inflection.

That is why the classification is hand-authored in `data/raw/grammar/kinds.json` and not detected. Mechanical signals were measured and all over-fire, because most Japanese grammar attaches to a conjugated word:

```
anchor surface varies across examples : 284 / 788
anchor includes a conjugated word     : 386 / 788
formation mentions a stem/form        : 135 / 788
union of the above                    : 464 / 788  (59% - useless)
```

Only explicit derivation language (`→`, `Replace`, `Group 1/2/3`, `godan`/`ichidan`) narrows it to a reviewable 40 candidates, of which 20 survive the answer-key test.

Why it matters: `inflection` points cannot be tested by the cloze quiz, and the dataset proves it: `n1-178` (the potential form, since retired onto the authored N4 point `n4-906`) is the **only** point in 828 with no locatable pattern, and it is a conjugation rule. The other 19 do get an anchor, but it is the wrong thing: `n5-046` (the て-form, presupposed by 74 later points) anchors on `て`, so the quiz blanks a fixed kana instead of asking for the conjugation.

Authoring rules: only non-`construction` points appear in `kinds.json`; anything absent defaults to `construction`. An `inflection` entry **must** carry `derives` (the build fails otherwise), because that is what a transformation quiz keys off. An id in the file that no point was built for is also a build failure.

### `family.axis`: what a member adds over its siblings

99 of the 123 families span more than one JLPT level, so level alone cannot say whether two siblings may be taught together. `axis` records what the member actually adds, which does:

| value | meaning | consequence |
|---|---|---|
| `register` | differs ONLY by formality | groups **across** levels - だが (N2) belongs beside でも (N5), because once you know でも it is a one-line register fact with no new structure |
| `constraint` | adds a semantic restriction that can be got wrong | stays level-gated as an escalation ladder (だけ → しか〜ない → しかない → に過ぎない) |
| `variant` | no differentiator exists; siblings are interchangeable stylistic choices | one recognition set, not N independent points |

`constraint` is the deliberate default for anything ambiguous, because it is the conservative choice: it leaves the point where its JLPT level puts it. `variant` is detected exactly (the `usageNote` is byte-identical to a sibling's - 9 of the 12 `regardless-a-or-b` members share one verbatim). The `register`/`constraint` split is seeded from the wording of each `usageNote` and **has not yet had a full hand pass**; see the grammar-axis issue.

`axis` also tells a consumer *what to say* when introducing the point, which is the other half of making adjacency safe: proximity without a stated differentiator is worse than scattering.

## `compiled/grammar/conjugations.json`: drill items for the inflection points

Answer keys for the transformation quiz, one entry per `kind: 'inflection'` point. Built by `scripts/build-conjugations.ts` (`bun run build:conjugations`, chained from `build:grammar`).

```ts
type GrammarConjugations = Record<string, {   // grammar point id
  form: ConjugationForm;      // 'te' | 'tai' | 'zu' | 'chatta' | 'toku' | 'causative'
                              // | 'causative-passive' | 'passive' | 'potential'
                              // | 'i-adj-adverbial' | 'i-adj-te'
                              // | 'i-adj-negative-polite' | 'na-adj-adverbial'
  formLabel: string;          // shown to the learner, e.g. "て-form"
  items: {
    vocabId: string;          // keyed on the vocab id, not the surface, so 入る (はいる/いる) is unambiguous
    lemma: string;            // 飲む
    lemmaReading: string;     // のむ
    target: string;           // 飲んで
    targetReading: string;    // のんで  - accepted as an alternative answer
    alternatives?: string[];  // other correct answers, e.g. 書かされる for the causative-passive
    wordClass: 'godan' | 'ichidan' | 'irregular' | 'i-adjective' | 'na-adjective';
    looksIchidan?: true;      // a godan verb ending in いる/える (帰る): see "trap verbs" below
  }[];
}>;
```

**Trap verbs.** 帰る, 入る, 走る, 知る and 切る are godan verbs that end in いる or える and so look ichidan: the conjugations learners get wrong most (帰ない for 帰らない). Every drill that asks godan verbs is given two of them, rotating over the drills, at fixed places among its first items. A drill may hold a third, which frequency put there anyway (知る often is). Each is marked `looksIchidan` so an app can say why the answer is what it is. The build fails if a given one does not make it in.

**No authored Japanese.** Lemmas come from the frequency-ordered vocab index; targets are computed by `src/utils/conjugator.ts`, which is tested per form × class.

Class detection uses kuromoji's `conjugated_type`, which already encodes the て/た euphony subtype: the part that makes Japanese conjugation hard:

```
書く → 五段・カ行イ音便   (書いて)      行く → 五段・カ行促音便   (行って)
買う → 五段・ワ行促音便   (買って)      帰る → 五段・ラ行  走る → 五段・ラ行
```

Four things it cannot do, handled explicitly:

- **`する` comes back as 五段・ラ行**, colliding with 擦る (a real godan ラ行 verb also read する). Irregulars come from a hardcoded table. `する` is also *injected* into the inventory, since the vocab index carries it as 為る at position ~18,200.
- **な-adjectives are 名詞 with `conjugated_type: '*'`**: detected from `pos_detail_1 === '形容動詞語幹'`.
- **Passive and potential exclude ichidan verbs.** 食べられる is *both*, so an ichidan item cannot say which form was asked. Godan keeps them distinct (書かれる vs 書ける).
- **Morphology cannot judge plausibility.** 見えたい is derivable and is not Japanese, because 見える is already stative. Stative verbs are excluded from the forms needing a volitional agent (たい, causative, causative-passive, potential). 分かる is also excluded from the potential, where 分かれる collides with 分かれる/別れる, and so are 知る (知れる means "to become known": a learner says 分かる) and 入る (はいれる is written like 入れる, いれる, "to put in").

Build guards: every inflection point must have a form mapping and at least 6 items, and a target identical to its lemma fails the build.

## `compiled/grammar/mined/{id}.json`: corpus sentences that use a point's construction

One file per eligible construction point, each a `GrammarExample[]` (identical shape to `points/{id}.json`'s own `examples` - see above), mined from the vocab sentence corpus so a consumer can pick the sentence that best exercises the vocabulary a given learner is currently studying, instead of only the 3-5 curated examples. Built by `scripts/build-grammar-sentences.ts` (`bun run build:grammar-sentences`, chained from `build:grammar`); needs `build:data` (the sentence corpus + `index/search.json`) and `build:grammar` (the points) to have run first.

Two matchers compose, and both are precision gates:

1. **`src/utils/formationMiner.ts`** (morphology-aware) decides *whether* a sentence uses the construction, over ~228k arbitrary sentences where a purely literal test floods (a literal てある matches である/がある; てから matches 駅から). It compiles each point's `formation` into an ordered `Element[]` rule where an element is either a plain surface **literal** or a **morphological** constraint over kuromoji's POS / conjugation-form / 自立-vs-非自立 / base-form tags. The te-auxiliary family is the motivating class: "a 非自立 verb (base ∈ ある/いる/おく/しまう/みる/いく/くる/くださる) preceded by a 接続助詞 て/で preceded by a 動詞", which literal matching cannot express (てある dropped from 9,888 literal matches to 146 clean ones).
2. **`buildExampleWords`** (shared with `build-grammar.ts`) then tokenizes the accepted sentence and runs `locatePattern` to place `patternWordIndices` the same way curated examples are processed - so a mined example is indistinguishable in shape from a hand-authored one, and a sentence whose pattern cannot be located is dropped.

**A formation is compiled with its slots, not just its literals.** Every variant compiles to its own rule (a formation listing `Verb-casual + から / … / Noun + だから` mines plain から too, not only the longest literal), and each rule records what the formation requires around its literals:

- a **leading** slot: content must precede the marker, and when the slot names a part of speech the word right before it must be one (a sentence-initial しかし, whose A clause is not in the sentence, is rejected; so is the adverb 後で for `Verb-た + あとで`). Only two verb forms are distinguished, て-form and volitional, because the formation texts describe the others too loosely to enforce;
- an **interior** slot between two literal groups: content must sit between them, every group, 1-char particles included, must match in order, and a slot naming a part of speech must end in one (`Noun1 を Noun2 として` needs its を and a noun before として, so 誘惑しようとして is rejected; a noun slot sees past case particles, so ヨーロッパへも fills `Noun2 + も`; `こそ … が` rejects こそが);
- a **trailing** slot (or a title ending in `～`): a clause must follow in the same sentence (sentence-final …んだから。 is rejected).

**The marker must look the way it does in the point's curated examples.** Each point's curated examples are tokenized to build a marker lexicon: which morphemes the marker consists of and how kuromoji tags them. A mined marker tagged differently (the verb やら vs the particle; quotative と vs conjunctive と), cut into different tokens (率直なものの言い方 is な+もの+の, not the concessive ものの), glued onto a longer token when the curated examples never glue it (べからず, 少なからず, 見かけ), or followed by a word that signals another construction the curated examples never show (quotative と**は**; a noun right after ものの, the genitive in ものの一つ that kuromoji mis-tags as the concessive) is rejected.

**Connectives open a clause.** For a point whose authored `slot` is `sentence-initial` (しかし, だから, でも, だが, ですから, なぜなら), the marker must follow punctuation: kuromoji can tag a mid-sentence だから as the connective after a misparse (恥ずかしがりやだから), and the tag alone cannot tell.

**Post-location filters.** The blank `locatePattern` places is re-checked against the matched rule (it may pick a different occurrence than the one the rule accepted); a sentence whose marker also appears unblanked (the answer would be visible) is dropped; and a sentence longer than 60 characters or more than two sentences (a speech transcript) is never an example.

**Scope: high-precision points only.** Every morphological rule, distinctive multi-char literals, and 2-char markers whose formation pins the word before them to a verb or adjective (what separates reason から from source から); the ~function-word literal over-matchers (こと/なら/だろう/まで/という/ところ/…) stay deferred (`isHighPrecision` in the build script). A few variants whose grammatical sense cannot be told from a common literal one are excluded by hand (`EXCLUDED_VARIANTS`: の上に as "on top of", につけ as 身につける). A point pool is capped at 60 (reservoir-sampled from all matches, so it is a stable, diverse slice rather than the first 60). Each point samples from its own random stream seeded on its id, so adding or dropping one point never reshuffles another point's pool (with one shared stream, it reshuffled ~100 unrelated pools, and with them the sentences learners had been seeing). The last build mined **16,023 examples across 522 points** (median pool 26, 188 at the cap). Points with no eligible rule, or deferred as low-precision, or with zero verified matches, simply have no file - the consumer falls back to the point's own curated `examples`.

**Inflection points have a pool too.** They are excluded from the mining above (no marker to mine by). Their sentences are the ones that write the form they teach, found by `src/utils/inflectedForms.ts`: every independent verb, い-adjective and な-adjective in a sentence is conjugated into every form the conjugator knows, and the sentence is checked for the result. The match must end on a token boundary (食べた is not found in 食べたい), the longest form at a word wins (高く is not found in 高くない), a form the sentence conjugates further is dropped (食べたら), two forms written alike (the ichidan passive and potential) name nothing, and a bound verb or adjective (れる, せる, the ない after a verb) is never a word of its own. A sentence qualifies for a point when exactly one of its words is in the point's form (`POINT_FORMS`), of a class its drill allows (`PREFERRED_CLASSES`), and is not ない. The conjugated word is both the example's `patternWordIndices` and its `host` (`inflectedWordIn`). Same cap, same per-point random stream. The curated examples of an inflection point are located the same way, in `build-grammar.ts`, which is surer than their formation's literal.

Five forms are not mined, because a corpus sentence cannot be trusted to show them (`UNMINED_FORMS`): the prohibitive (泣くな is written like the exclamation in 当てはまるな), a な-adjective's に and で (健康に気を遣う is the noun with a particle), the potential (書ける is tokenized as a verb of its own) and ず (the corpus has the literary sentence-final 得ず, the point teaches ずに). Their points keep to their curated examples and the drill. 1,914 examples across the 35 mined inflection points as of the last build.

## `compiled/grammar/index/aliases.json`: deduplicated point ids

40 points in the upstream files are the same pattern ingested twice, usually at two different JLPT levels (`～ても` appears as both `n3-052` and `n4-097`; `Verb ることができる` as both `n5-059` and `n4-065`). They are self-documented: the authored `usageNote` on each flags it. `data/raw/grammar/duplicates.json` (`{ [droppedId]: { canonical, note } }`) maps each one to the surviving point, and the build emits the flattened mapping here.

The **canonical is the member a learner meets first** - the easiest level, i.e. the *highest* `jlptLevel` (5 = N5). Ties resolve to the lower id. Chains are collapsed when the file is authored (three existed: `n3-114` → `n3-112` → `n4-059`, all `ように`), and the build hard-errors if any canonical is itself a duplicate, or if a canonical names a point that was never built.

```ts
type GrammarAliasIndex = Record<string, string>; // dropped point id -> surviving canonical id
```

**Ids are never renumbered.** They are positional (`n5-001` = first entry in the N5 raw file), so dropping a duplicate leaves the id space sparse rather than shifting its neighbours. Consumers store these ids against user progress, so this is a guarantee, not an implementation detail. A consumer holding progress against a dropped id should transfer it to the canonical rather than stranding an item it can no longer load.

Dropped points are not emitted to `points/`, do not appear in `index/jlpt.json`, and are excluded from `family.relatedPoints` and `families.json`.

## `compiled/grammar/index/teaching-order.json`: the curriculum

The order in which points should be **introduced**, replacing `index/jlpt.json`'s alphabetical order for that purpose. Built by `scripts/build-curriculum.ts` (`bun run build:curriculum`, chained from `build:grammar`) from the authored spine at `data/curriculum/chapters.json` and the authored themes at `data/curriculum/themes.json`.

```ts
interface GrammarTeachingOrder {
  order: string[];              // every surviving point id, in introduction order (the flattening of `chapters`)
  chapters: GrammarChapter[];
}

interface GrammarChapter {
  id: string;                   // stable slug, e.g. "n5-c17" - safe to store against user progress
  title: string;                // e.g. "But: one meaning, many registers"
  summary: string;              // what the chapter teaches, and why these points sit together
  jlptLevel: number;            // the chapter's POSITION in the curriculum, not a claim about every member's own level
  points: string[];             // member ids, in teaching order
}
```

Why this exists: `index/jlpt.json` follows the upstream files' alphabetical order, which puts the superlative first, then seven near-synonymous connectives (five of them meaning "well then"), and the case particles at positions 40+ (`Noun は` #40, `Noun を` #43, `Verb て` #46). For comparison, Genki reaches は and basic verb conjugation in chapter 3 of 23.

Two tiers, deliberately:

- **N5 and N4 are hand-sequenced** in `chapters.json` (40 chapters), because at those levels points genuinely depend on each other - `Verb た ことがある` is unteachable before the た-form.
- **N3/N2/N1 chapters are generated** from the authored **themes** at `data/curriculum/themes.json` (a theme keeps every point it lists, family or not) and from family clusters of whatever no theme lists (their titles and introductions are in `data/curriculum/family-chapters.json`). Above N3 the points are largely independent idiomatic expressions with no dependency chain. This tier is intentionally coarser: a theme does not sequence its points against each other, it only guarantees the chapter has a subject.

Themes replaced an alphabetical dump that put 315 points (42% of the dataset) into 18 buckets of 20 named "Further N2 patterns (3 of 5)" - one bucket held `にほかならない`, `ということ`, "whenever", "before" and "based-on" side by side for no reason beyond adjacent ids. That fallback still exists in `build-curriculum.ts` and anything unthemed lands in it, but it is **empty** against the dataset as it stands, and the build names every unthemed point so a newly-added one is visible rather than silently dumped. Current shape: **145 chapters, median 5 points, max 12** (was 117 chapters, max 20).

A tier-1 chapter may declare `absorbRegisterFamilies`, which folds in the `axis: 'register'` members of those families **from any level** - the mechanism that puts だが (N2) in an N5 chapter. Absorption is capped at 3 levels of distance (2 for `very-formal-literary`), a guardrail over the not-yet-hand-reviewed `axis` values: `Verbる べからざる Noun` (N1) reads as "formal, literary" and was classified `register`, but it is an archaic noun-modifying form with no place in an N4 chapter. Points held back this way are listed at build time as hand-correction candidates. `constraint` members are never absorbed.

In tier 2 the same question is settled automatically, per family, by the **absorb-vs-level-gate rule**. A family spread across N3-N1 is taught either as one chapter holding the whole ladder, or as one chapter per level:

- **Absorbed** when it is a *pure register ladder* (no `constraint` member) of **at most 6** members. The chapter is placed at its easiest member's level, easiest register first. This is the only way the ladder is ever visible whole.
- **Level-gated** otherwise, and the chapter titles carry the level (`"N2: Even Though (Although / Despite)"`) so three chapters do not share one name. Cross-level relationships then live on the family page rather than in a chapter.

The size test is over the **whole** family, not just its register members: splitting a mixed family into an absorbed register half and a level-gated constraint half fragments it worse than either rule alone. Absorbing concession would mean 11 forms at once, which is why the cap exists. 12 ladders are absorbed and 35 families level-gated as of the last build.

**Every surviving point appears in exactly one chapter, and the build fails if not** - a point missing from the order would simply never be introduced, with nothing erroring at runtime.

## `compiled/grammar/index/reference-cards.json`: the chapters' reference cards

A chapter's points side by side, to show at its start and on its page. Built by `scripts/build-reference-cards.ts` from `data/curriculum/reference-cards.json`. A chapter with nothing to compare has no entry.

```ts
type GrammarReferenceCards = Record<string, { sections: GrammarCardSection[] }>; // chapter id -> its card

type GrammarCardSection =
  // words in several forms: rows[i].forms[j] is words[i] in the form points[j] teaches
  | { type: 'forms'; points: string[]; rows: { word: string; reading: string; forms: { written: string; reading: string }[] }[] }
  // a godan verb, and which sound of its last kana each form uses, in the order か き く け こ
  | { type: 'sounds'; word: string; reading: string; rows: { sound: string; forms: { point: string; written: string; reading: string }[] }[] }
  // when to use each point, with a sentence. Highlight every place `target` occurs in `jp`.
  | { type: 'choose'; rows: { point: string; jp: string; target: string; words: GrammarExampleWord[] }[] }
  | { type: 'dialogue'; lines: { speaker: string; jp: string; words: GrammarExampleWord[] }[] };
```

Its words are the chapter's text (`compiled/text/<lang>/grammar/index/reference-cards.json`), named by place, counting from 1: `section1Title`, `section1Note` (optional), `section1Says2` (what the 2nd column says, "did"), `section1Use2` and `section1En2` (the 2nd row's use and translation, or a dialogue's 2nd line). The English view puts them back in place: `title`, `note`, `columns[].says`, `rows[].use`, `rows[].en`, `lines[].en`.

Build checks: a card names only points its chapter or an earlier one teaches; a `choose` row's `target` is in its sentence; a table of interchangeable points says so in its note; and a chapter of 3 points or more has a card, or a reason under `without`.

## `compiled/grammar/index/jlpt.json`: grammar points by JLPT level

```ts
type GrammarJlptIndex = Record<number, string[]>; // level (1..5) -> grammar point ids, in the source's original (alphabetical) order - grammar has no frequency data to sort by
```

## `compiled/grammar/index/families.json`: named near-synonym families

```ts
type GrammarFamilyIndex = Record<string, { name: string; memberIds: string[] }>; // familyId -> display name + every member point id
```

## `compiled/grammar/index/contrasts.json`: situational disambiguation lessons

Answers the question a `usageNote` cannot: *given a real situation, which member do I reach for, and why not the obvious alternative?* から and ので both gloss as "because", but only ので fits an apology. That fact is contrastive and lives in neither point's own entry.

Authored by hand (AI-drafted, human-reviewed) in `data/raw/grammar/contrasts.json` and compiled by `build-grammar.ts`'s `compileContrasts` (pure, unit-tested). A family is partitioned into confusability-first **lessons** (small groups of points - target 5-6, soft cap - close enough to be actively disambiguated together, like interleaving look-alike kanji; a small family can be one lesson, a large one is split). Each lesson carries directed **cases**: one concrete situation, which point to reach for in it, and why the obvious alternative does not fit. A case may only name points its own lesson covers.

```ts
type GrammarContrastIndex = Record<string, {   // familyId ->
  name: string;                                 // the family's display name (copied from families.json for convenience)
  lessons: {
    id: string;                                 // stable slug within the family, e.g. "reason-core"
    title: string;                              // short display title, e.g. "から / ので"
    points: string[];                           // the confusable points this lesson covers
    cases: {                                    // the situations taught here; focus/vs are a subset of `points`
      focus: string;                            // the point this case teaches the learner to reach for
      vs: string[];                             // the sibling(s) `focus` is most confused with
      situation: string;                        // a concrete situation where the choice matters
      guidance: string;                         // which point fits, and why the obvious alternative does not
    }[];
    taughtInChapterId?: string;                 // chapter this lesson can first be taught in
  }[];
  interchangeable?: string[];                   // `variant`-axis members: no lesson, a note instead
}>;
```

Coverage as of the last build: **68 families, 99 lessons, 144 cases**, plus interchangeable-member notes on 6 families.

> **A lesson is not a chapter**, and the two are easy to conflate. A chapter is a slot in the introduction order; a lesson is a set of points a learner actually mixes up. They cut across each other by design. (A lesson was called a "chunk" until 2026-09, which made the collision worse.) [GRAMMAR_TEACHING_MODEL.md](GRAMMAR_TEACHING_MODEL.md) explains the whole model in plain English, and [CURRICULUM.md](CURRICULUM.md) is the generated inventory of what currently exists.

A case is **directed**: `focus` is the point met LATER in the teaching order, so by the time it is introduced the `vs` siblings are already known and the contrast lands between two real memories. The consumer surfaces a case at `focus`'s introduction (deferring it if a `vs` sibling isn't known yet) and on a revisitable family page.

`taughtInChapterId` is stamped by `build-curriculum.ts`, which is the only step that knows the chapters: it is the chapter of whichever point the lesson covers is introduced last, so it is the earliest moment at which every point the lesson names is a real memory. The curriculum design work assumed the stronger rule that a lesson may not span chapters at all; that rule would delete the から/ので lesson this section opens with (から is introduced in `n5-c16`, ので in `n4-c12`), so what is enforced instead is the invariant that actually carries the weight: **a case's `focus` may never be introduced before one of its `vs` siblings**, a build error in `build-curriculum.ts`. Lessons that do span chapters are counted in the build output (3 of 96 currently), because a lesson confined to one chapter is still the better shape wherever it is achievable.

`interchangeable` lists the family's `variant`-axis members, when it has two or more. Those siblings have no differentiator, so they can never carry a lesson (a build error) - but silence is worse than a one-line note: a learner who meets ten near-identical literary forms with no comment will assume a distinction exists and go looking for one. Render it as "these are interchangeable, pick by feel", not as a lesson. A family may have this and **no lessons at all**, which is the normal shape for a pure variant family, so `lessons: []` is not a bug.

Validation is strict (each is a build error, not a silent drop): `focus`/`vs`/`points` must be genuine, non-dropped members of the family; a case may never reference a `variant`-axis point; `vs` must be non-empty and exclude `focus`; every `focus`/`vs` id must be one of its own lesson's `points`; `situation`/`guidance` must be non-blank; and no `focus` may precede its `vs` in the teaching order. A lesson covering more points than the soft cap (8) warns rather than failing, so a coherent register ladder (the "but" family is 7) is allowed.

### `GrammarPoint.slot`: syntactic position, for interchangeability grading

A point may carry `slot?: 'clause-final' | 'sentence-initial' | 'predicate-final' | 'pre-noun' | 'adverbial'`, authored in `formality.json`. It exists so a consumer can decide whether one family sibling can grammatically stand in for another: two near-synonyms are interchangeable in a cloze blank only if they fill the **same slot**. けど (clause-final) and でも (sentence-initial) share the "but" family and the same gloss, but でも cannot drop into a clause-final けど blank, so that substitution must grade wrong, not as a minor register slip. Populated for family members that could plausibly be swapped; absent elsewhere.

## `compiled/media/`: the listening library

Per-episode vocabulary for a small, hand-picked set of anime, so a consumer can tell a learner how much of an episode's vocabulary they already know. Sourced from [Jiten](https://jiten.moe) (derived data, CC BY-SA 4.0, attribution required). Neither Jiten nor this dataset distributes subtitles: what is stored is which words an episode uses and how often.

The titles are listed in `data/raw/media/selection.json` (hand-picked entries, plus `source: 'easiest'` entries added by `scripts/select-easiest-anime.ts`, `bun run select:media`, from Jiten's difficulty ranking); `scripts/fetch-jiten.ts` (`bun run fetch:media`, network, run by hand, only titles without a snapshot unless given ids or `--refresh`) snapshots each one into `data/raw/media/jiten/{deckId}.json`, and `scripts/build-media.ts` (`bun run build:media`, offline, chained from `build:data`) compiles the snapshots. Types are in `src/models/media.model.ts`.

`media/index.json` is `MediaIndexEntry[]`, and `media/{id}.json` is one `MediaTitle` (the same fields plus `episodes`):

```ts
interface MediaIndexEntry {
  id: string;                    // Jiten deck id
  kind: 'anime';
  title: { original: string; reading: string; romaji?: string; english?: string };   // reading: see below
  releaseYear?: number;
  episodeCount: number;
  speechSpeed: number;           // morae per minute across the series, 0 when unknown
  difficulty: number;            // Jiten's estimate, roughly 0 (easiest) to 5
  links: { anilist?: string; myanimelist?: string };
  genres: string[];              // Jiten genre names, e.g. "Comedy", "Slice of Life"
  tags: string[];                // up to five Jiten community tags voted by at least 60%
  cover?: { urlSmall: string; url: string; urlHiRes: string; color?: string; source: 'AniList' };   // see below
  source: { name: 'Jiten'; url: string; license: 'CC BY-SA 4.0' };
}

interface MediaEpisode {
  number: number;
  title: string;
  speechSpeed: number;           // morae per minute, 0 when unknown
  sourceUniqueWords: number;     // every word Jiten counted, Gokan vocabulary or not
  words: [vocabId: string, occurrences: number][];   // Gokan vocabulary only, most frequent first
}
```

`media/library.json` is `Record<id, [vocabId: string, occurrences: number][]>`: each title's words summed over every episode, so a consumer can rank the whole library by coverage without loading each title file. A film or special has a single episode.

**Only words that resolve to a `vocab/{id}.json` are kept**, directly or through a merged homograph (`mergedVocabs`). Particles, kana-only words and loanwords are not in this dataset's vocabulary, so they drop out, and roughly a third of an episode's distinct words with them. Any coverage figure computed from `words` is therefore coverage of the episode's kanji vocabulary, not of everything said; `sourceUniqueWords` is there so a consumer can say how much was left out.

**`title.reading` is the original title in hiragana**, read by kuromoji at build time (`buildTitleReader`), so a consumer can find a title written in kanji by its kana or romaji without a dictionary of its own. Only tokens with kanji take kuromoji's reading; kana keep their spelling (the particle は stays は) and Latin, digits and punctuation are left as written. Names and coined readings are sometimes misread (古見 as ふるみ, 干物妹 as ほしものいもうと) and are not corrected by hand: AniList's `romaji` holds the right reading, so a search should match both.

**`cover` is a URL on AniList's CDN, not data this repository licenses.** `scripts/fetch-anilist-covers.ts` (`bun run fetch:covers`, network, run by hand) looks each title up by the AniList id in Jiten's links and writes `data/raw/media/covers.json`; `build:media` attaches it when present. `urlSmall` is about 100px wide (thumbnails), `url` about 230px (cards), `urlHiRes` about 460px (a title page): AniList's three fixed sizes, so a consumer can list them in a `srcset` and let the browser pick, `color` AniList's dominant colour for a placeholder. The artwork belongs to its studio: load it from AniList at display time, do not copy it into a redistributed build.

## `compiled/index/*.json`: lookup indexes

Precomputed so consumers don't have to scan the full `vocab/`/`kanji.json` for common lookups.

| File | Shape | What it's for |
|---|---|---|
| `frequency.json` | `Array<{ id: string; containedKanji: string[]; usuallyKana?: true }>` | All vocab, sorted by frequency rank: a `usuallyKana` word at its kana spelling's rank (ここ is #56, 此処 #10545). `containedKanji` are the kanji a learner must know to be shown the word, so a `usuallyKana` entry has none. |
| `kklc.json` | `Record<kklcStep, vocabId[]>` | Vocab grouped by the KKLC step that unlocks them. `usuallyKana` words are left out: they teach no kanji. |
| `kklc-kanji.json` | `Record<kklcStep, character[]>` | Kanji grouped by KKLC step. |
| `jlpt.json` | `Record<jlptLevel, Array<{ id: string; containedKanji: string[]; usuallyKana?: true }>>` | Vocab grouped by JLPT level (1=N1..5=N5), frequency-sorted within a level, entries shaped as in `frequency.json`. Levels are keys `"1"`..`"5"`. |
| `kanji-vocab.json` | `Record<character, vocabId[]>` | Reverse index: which vocab entries contain a given kanji in their kanji spelling (`usuallyKana` words included), frequency-sorted. |
| `search.json` | `Array<{ id, w: string, r: string, m: string, u?: true }>` | Compact full-text search index: `w`=kanji, `r`=reading, `m`=first sense's glosses joined by ", ", `u`=`usuallyKana` (show `r` as the headword). |
| `merged-map.json` | `Record<oldId, newId>` | Maps a homograph's original JMDict ID to the merged entry's ID it now lives under (see `mergedVocabs` above). |
| `audio.json` | `AudioIndex` (`src/models/audio.model.ts`) | The voice every clip is read in and how to use them: `engine`, `engineVersion`, `voice`, `style`, `credit` (show it where clips play), `termsUrl`, `extension` and `contentType` of the clip files. Present only when at least one clip is attached (see Audio below). |

## Audio: `audio?: { clip }` on words, sentences and grammar examples

A word (`vocab/{id}.json`), a sentence (in every `sentences/{vocabId}.json` it appears in) and a grammar example (`grammar/points/`, `grammar/mined/`) carry `audio: { clip: string }` when a clip of it exists. The file is `audio/{clip}.{extension}` on the site serving the dataset, `extension` from `index/audio.json`. **The clips are not under this repository's licence:** they are text-to-speech in one VOICEVOX voice, under that voice's terms, which require the credit in `index/audio.json`. They are committed in `data/audio/clips/` (Git LFS) and served from an audio bucket that mirrors it, named by content, so a clip never changes under its name (cache it forever).

- **What has a clip** (the first build, gokan-srs#164): every word's reading, each word's first 3 sentences in the order a new learner meets them (`src/audio/ranking.ts`), and every grammar example. A grammar example that is one of our sentences shares that sentence's clip.
- **What it says:** a word is read from its written form when the engine says it as our `reading.primary`, else from the kana. In a sentence, a matched word the engine reads differently from its `matches[].reading` is sent in kana (`voice.json`'s `variant: "forced"`), so the clip says what the furigana shows.
- **Its accent** (gokan-srs#269): a word's clip says the first downstep of its `pitchAccent` for `reading.primary`, the accent the app draws. Where the engine's own analysis drops elsewhere, the downstep is written into its query before synthesis (`src/audio/accent.ts`: VOICEVOX's `accent` is the 1-based mora of the drop, heiban written as the mora count, which a word said alone shares with odaka), and the engine computes its morae's pitches again for it (`/mora_pitch`): synthesis says the pitches, so an accent written alone sounds exactly as before. A word the engine reads as several accent phrases, or with another mora count, keeps the engine's analysis. Sentences and grammar examples always do: a word's accent changes with its neighbours. Measured on VOICEVOX 0.26.0 (`bun run measure:accent`): the engine already said 87.6% of the 24,483 words with an accent as the dataset gives them (92.2% of those in the 5,000 most frequent words); 2,604 got a written accent, 424 were left to it for several phrases and 3 for another mora count. A pattern is about as often wrong as any other (heiban 8.6%, atamadaka 8.7%, odaka 11.6%), nakadaka most (16.0%). Atamadaka comes out weakest: the engine's pitches for it are close to flat on some words (楽).
- **Its kana** (gokan-srs#269): a word the engine misreads is sent in kana only when the engine says that kana as our reading (`planInput`). It parses hiragana as text, so はは came back as ワワ (the particle), はてる as ワテル and つかう as ツカア where it reads 母, 果てる and 使う right: 273 of the 2,161 words sent in kana before this rule. Katakana is no way around it: the engine splits the word into several accent phrases.
- **The key** (`src/audio/key.ts`) is a hash of everything the clip is made from: engine and version, voice style, synthesis parameters, format, the exact text sent, and the accent written over the engine's, when one is. The same input always gives the same key, so a clip is written to the bucket once, and a word the engine already says right keeps its key.
- **How it gets there:** `bun run build:audio` (by hand, the engine running, reading the committed `compiled/`) makes the missing clips into `data/audio/clips/` and lists them in `data/audio/clips.json`: each item's key and a hash of the text, readings and, for a word, accent it was made from, so a word whose accent changes in the dataset loses its clip until it is made again. Both are committed. `attach:audio` (the end of `build:data` and `build:grammar`, offline) writes `audio` only where that hash still matches, so an edited sentence loses its clip until it is made again, and fails if `clips.json` names a clip the folder lacks. Before gokan-srs deploys a dataset version, it writes that version's committed clips the bucket lacks (`upload:audio`), and fails rather than deploy short of them, so a deployed dataset never names a clip the site does not have.

**Near-synonyms are not an index file.** They are embedded on each `vocab/{id}.json` as `synonyms?: Array<{ id: string; relation: "interchangeable" | "confusable"; shared: string[]; overlap: number; curated?: true; w?: string[]; r?: string[]; pos?: string[]; u?: true }>`, symmetric, written by `scripts/build-synonyms.ts`. `w`/`r`/`pos` are the other word's answerable forms (written forms kanji-first, readings primary-first including merged homographs' readings, and only its inflecting POS codes), and `u` marks it `usuallyKana` (name it by `r[0]`), so a consumer can tell whether a typed answer is that word without fetching its vocab file: a word can list hundreds of pairs. They are absent only on a hand-added pair naming a word the scan skipped. Any two words sharing a normalized gloss (lowercased, leading "to"/article and parentheticals dropped) form a pair. `shared` lists those glosses and `overlap` is shared over the smaller word's gloss count. The pair is a synonym **in a given sense**, so a consumer is expected to check `shared` against the text it is quizzing on: a sentence or cue that uses a shared gloss makes the pair interchangeable there. `relation` is the out-of-context tier: `interchangeable` when the pair passes the ratio floor (0.30), sense coverage or the transitivity-pair rule, `confusable` otherwise. `curated: true` marks a tier set by `data/raw/vocab/synonyms.json`, which a consumer should not override from context (必ず / 常に share "always" and stay `confusable`). A word with no field has no near-synonym handling.

**`nuance`** on a pair (gokan-srs#177): one line, the same on both words, saying how the two differ (register, connotation, typical use), in the style of Merriam-Webster's "Choose the right synonym": "奇妙 leans eerie or uneasy, while 不思議 can also be a pleasant wonder." The lines are English text, kept with the English synonyms, and written in `data/raw/synonym-nuances.json` (`{ nuances: [{ ids, words, nuance }] }`, `words` naming the pair for a reader of the file). A model drafts them from both words' meanings, their shared glosses and three example sentences of each; a person reads and edits every line in the PR that adds it, and nothing unreviewed ships. They cover the pairs a word page shows as its Closest synonyms (the first sense's section, up to 5, = or ≈), in batches by the word's frequency rank: the 1,000 most frequent words first (4,101 pairs). The build (`applyNuances`) fails on a line whose pair is no longer a synonym pair, a pair listed twice, `words` that do not name its ids, a line over 120 characters, a Japanese run over 12 characters (the app keeps each on one line, so a longer one would overflow a phone's row; the longest drafted is 毎度ありがとうございます), an em dash, or a semicolon (two clauses are joined by a comma and a word such as "while", or written as two sentences).

## Look-alikes: `lookalikes` on kanji and words

The kanji and words that look like a kanji or word, on its core file (`kanji/{character}.json`, `kanji.json` and `vocab/{id}.json`). The model, every decision behind it and its evidence are in [LOOKALIKES.md](LOOKALIKES.md). The benchmark figures for the shipped rule are in [lookalikes-benchmark.md](lookalikes-benchmark.md).

```ts
type LookalikeRoute = "visual" | "identical" | "sharedPart" | "reading";

interface KanjiLookalike {
  character: string;
  look: number;                 // how alike they look, 0..1: mean of the stroke and glyph scores
  mixup: number;                // how likely a learner is to confuse them, 0..1: rank and filter on this
  route: LookalikeRoute;        // the rule that admitted the pair
  radicalOnly?: true;           // the only part they share is the radical
  sharedReading?: true;         // they share an on reading
  sharedMeaning?: true;         // they share a KANJIDIC2 English meaning label (English-derived)
  newspaperFrequency?: number;  // the other kanji's KANJIDIC2 newspaper rank, absent past 2,500
}

interface VocabLookalike {
  id: string;                   // the other word
  w: string;                    // its primary written form
  r: string;                    // its primary reading
  kanji: [string, string];      // the kanji the two differ by: this word's, then the other's
  look: number;                 // the kanji pair's look
  mixup: number;                // 0..1, from the kanji pair's looks and the words' own reading, meaning, part of speech and frequency
  route: LookalikeRoute;        // the kanji pair's route
  radicalOnly?: true;
  homophone?: true;             // same reading (意志 / 意思)
  closeReading?: true;          // kana edit distance at most a third of the longer reading (開ける / 聞ける)
  synonyms?: true;              // listed near-synonyms of each other (English-derived)
  samePos?: true;               // they share a part of speech
  f: number;                    // the other word's frequency rank (kanjiRank)
}
```

- **Membership** (LOOKALIKES.md D9 to D12): a pair is listed when it passes one route. `visual`: stroke score at least 0.75 and glyph score at least 0.7. `identical`: the same stroke sequence, glyph score at least 0.5 (人 / 入, 日 / 曰). `sharedPart`: a shared part, not the radical, covering at least half of each kanji's strokes, glyph score at least 0.75 (険 / 検). `reading`: a shared on reading, glyph score at least 0.7, and a stroke score of at least 0.6 or a shared part (粋 / 酔). Every route also needs a compatible layout, and kanji of 3 strokes or fewer an identical stroke sequence. There is no count cap (D10): a kanji lists every pair that passes, and an app shows as many as it wants, by `mixup`.
- **Absent** when nothing qualifies: about a third of kanji, and most words, have no field. Variant forms of one character (頬 / 頰, 繋 / 繫) are never listed (D14).
- **Symmetric**: when A lists B, B lists A with the same `look`, `mixup` and `route`. Sorted by `mixup`, highest first, then character or id.
- **Words**: the primary written forms of two words learned in kanji (not `usuallyKana`), the same length and differing at one position only, where the two kanji are a look-alike pair. Their gloss is not embedded: it is English text, in the word's text file.
- **Language**: core data. Two flags come from English (`sharedMeaning`, `synonyms`) and only weigh in `mixup` (D14).
- **Source**: `scripts/build-lookalikes.ts` and `src/lookalikes/`, from KanjiVG (`data/raw/kanji/kanjivg-20260714.xml.gz`, CC BY-SA 3.0, Ulrich Apel), KANJIDIC2 and Unihan (variants), and the assembled kanji and words. Every threshold and weight is in `src/lookalikes/config.ts`.

## Notes for consumers

- IDs are JMDict word IDs (strings, but numeric) - stable across rebuilds unless upstream JMDict removes an entry outright.
- `kklcStep`/kanji `steps.kklc` of `99999` is a sentinel meaning "outside the KKLC index" (falls back to frequency-only ordering), not a real step number.
- This is a snapshot, not a live feed. For reproducible work, pin a [release](https://github.com/gokan-dev/gokan-dataset/releases) (versioned by the day it was cut, naming its commit) or a commit SHA.
- Licensing: see [README.md](../README.md) - this is a derivative of several upstream sources (JMDict, KKLC, JPDB, Tatoeba), each with their own terms.
