<div align="center">

# gokan-dataset

**An open, cross-linked Japanese dataset: vocabulary, kanji, grammar, and tokenized example sentences, as flat static JSON.**

35,872 words &middot; 3,128 kanji &middot; 766 grammar points &middot; 31,289 sentence sets

[Download](https://github.com/gokan-dev/gokan-dataset/releases/latest) &nbsp;&middot;&nbsp; [Format documentation](docs/SCHEMA.md) &nbsp;&middot;&nbsp; [See it in use: the Gokan dictionary](https://gokan-srs.com/dictionary/) &nbsp;&middot;&nbsp; [The app it powers](https://gokan-srs.com/) ([source](https://github.com/gokan-dev/gokan-srs))

[![License: CC BY-SA 4.0](https://img.shields.io/badge/license-CC%20BY--SA%204.0-blue)](#license)

</div>

## What this is

Several excellent Japanese datasets exist, and none of them talk to each other. JMDict knows what a word means but not how common it is. JPDB knows frequency but not which kanji a learner needs first. Tatoeba has hundreds of thousands of sentences with no link to the words inside them.

This repository does that joining once, at build time, and publishes the result as plain JSON files you can read with `fetch` or `JSON.parse`. No database, no API, no runtime.

For every word you get its readings, meanings, part of speech, JLPT level, frequency rank, the kanji it contains, the words it is built from, the words that contain it, and example sentences with the position of every word inside them already resolved.

Two things are Gokan's own, made from that joined data:

- **Common patterns** (不思議に思う, 気がする, 年を取る): counted at build time from the example sentences with the kuromoji tokenizer, no model involved. See `patterns` in [docs/SCHEMA.md](docs/SCHEMA.md).
- **Synonym nuance lines** ("奇妙 leans eerie or uneasy, while 不思議 can also be a pleasant wonder."): drafted by a model from both words' meanings and examples, then read and edited by a person before they are merged (`data/raw/synonym-nuances.json`). See `nuance` in [docs/SCHEMA.md](docs/SCHEMA.md).

## Quick look

A word, as the English view gives it (the English archive of a [release](https://github.com/gokan-dev/gokan-dataset/releases/latest), see [Two layouts](#two-layouts)):

```jsonc
// vocab/1589350.json
{
  "id": "1589350",
  "writtenForm": { "kanji": "思う", "alternatives": ["想う", "憶う"], "containedKanji": ["思"] },
  "reading": { "primary": "おもう", "alternatives": [] },
  "frequency": { "kanjiRank": 20 },
  "jlptLevel": 4,
  "senses": [
    { "pos": ["v5u", "vt"], "glosses": ["to think", "to consider", "to believe"] }
  ]
}
```

Sentences carry the offsets of every word they contain, so you can render a sentence with each word linked or glossed without tokenizing anything yourself:

```jsonc
{
  "original": "長い目で見れば違ってくると思います。",
  "en": [{ "text": "I suppose it's different when you think about it over the long term." }],
  "matches": {
    "1589350": [{ "start": 12, "length": 3, "reading": "おもい" }]
  }
}
```

## Two layouts

`compiled/` keeps a file's facts and its text apart, so the same word can be explained in several languages, each text carrying where it came from:

- **The core files** (`compiled/vocab/1589350.json`) hold what does not depend on a language: spellings, readings, frequency, JLPT level, the kanji and words a word is linked to, sentence offsets.
- **The text files** (`compiled/text/{lang}/vocab/1589350.json`, at the core file's own path) hold its meanings, translations and explanations in one language, as renderings with their source and review status. English is complete. Simplified Chinese (`zh-hans`) covers about 16,000 words and every kanji, Traditional Chinese (`zh-hant`) about 15,000 words, and French, Spanish and Portuguese the kanji meanings. [docs/MULTILINGUAL.md](docs/MULTILINGUAL.md) is the model.

```bash
curl https://raw.githubusercontent.com/gokan-dev/gokan-dataset/main/compiled/vocab/1589350.json
curl https://raw.githubusercontent.com/gokan-dev/gokan-dataset/main/compiled/text/en/vocab/1589350.json
```

**The English view** joins the two back into one file per entity, with the English inline: the shape [docs/SCHEMA.md](docs/SCHEMA.md) documents, and the one the Quick look shows. Every release ships it as its own archive. To build it yourself from a `compiled/` directory, `englishView` (`src/layout/english.ts`) reads it from disk and `englishFile` (`src/layout/englishFile.ts`) does one file anywhere, a browser included; `bun scripts/export-english.ts <out dir>` writes the whole view.

## Layout

```
compiled/                 build output, and the only thing most consumers need
  datapackage.json        a Frictionless Data Package: every resource, its schema, and every source with its license
  schemas/                a JSON Schema for every kind of file
  text/{lang}/...         each language's text, at the core files' own paths (see Two layouts)
  kanji.json              3,128 kanji: meanings, readings, strokes, radical, components, and their place in each learning order (KKLC, RTK, ...)
  kanji/{character}.json  one file per kanji, the same entry as in kanji.json
  vocab/{id}.json         one file per word, keyed by JMDict id
  sentences/{id}.json     example sentences for that word, with match offsets
  grammar/points/{id}.json  grammar point with formation, explanation, examples
  media/index.json        the anime in the listening library
  media/library.json      every title's whole-series vocabulary, for ranking them
  media/{id}.json         one file per anime: each episode's vocabulary, with counts
  index/
    frequency.json        word ids in frequency order
    jlpt.json             JLPT level to word ids
    kklc.json             KKLC step to word ids
    kanji-vocab.json      kanji to the words containing it
    kanji-components.json visual component to the kanji drawn with it
    kanji-orders/{order}.json  the kanji of one learning order (KKLC, RTK, JLPT...) in teaching order
    search.json           compact search index: written form, reading, gloss
    audio.json            the voice clips are read in, and its credit (once clips exist)
data/raw/                 upstream sources, Git LFS tracked
data/audio/               voice.json (the chosen voice), clips/ (every clip, Git LFS) and clips.json (each item's clip)
scripts/                  the build pipeline
src/models/               TypeScript types mirroring the compiled shape
```

[docs/SCHEMA.md](docs/SCHEMA.md) documents every file and field.

[docs/MULTILINGUAL.md](docs/MULTILINGUAL.md) is the model for explaining Japanese in languages beyond English, built through Chinese: one mechanism for every entity, first-hand sources only, and the benchmark behind the choice of sources.

[docs/JLPT_COVERAGE.md](docs/JLPT_COVERAGE.md) shows where every JLPT level comes from (id list, deck fill, hand-set, derived), every hand correction, and the JLPT entries no compiled word answers, grouped by why. Regenerated on every `bun run build:data`.

[docs/LOOKALIKES.md](docs/LOOKALIKES.md) is the model behind `lookalikes` (the kanji and words that look like each other): how it is scored, every decision taken and the research behind each one, including what was deliberately left out. [docs/lookalikes-benchmark.md](docs/lookalikes-benchmark.md) measures the shipped rule (`bun run benchmark:lookalikes`).

For the grammar half specifically, three docs answer different questions:

- **[docs/GRAMMAR_TEACHING_MODEL.md](docs/GRAMMAR_TEACHING_MODEL.md)** explains the model in plain English: what a point, chapter, family, lesson and case each are, how they relate, and why the curriculum is arranged the way it is. Start here.
- **[docs/CURRICULUM.md](docs/CURRICULUM.md)** is the generated inventory: every chapter, the points in it, and the lessons it unlocks. Regenerated on every `bun run build:grammar`, so it cannot drift.
- **[docs/SCHEMA.md](docs/SCHEMA.md)** has the exact field names and validation rules.

## Using it

**Download a release.** Each [release](https://github.com/gokan-dev/gokan-dataset/releases/latest) has two archives, built from one commit of `main`, with their SHA-256 sums:

- `gokan-dataset-{version}.zip`: `compiled/` as it is, every language and the text layer.
- `gokan-dataset-{version}-english.zip`: the English view, one file per entity in the shape [docs/SCHEMA.md](docs/SCHEMA.md) documents.

Pin a release for reproducible work: the version names the day it was cut, and the release names its commit.

**Or read the repository.** Clone it, add it as a submodule, or point a CDN at it. `compiled/` is about 200,000 files, so a clone takes a while:

```bash
git clone --depth 1 https://github.com/gokan-dev/gokan-dataset.git
```

There is no build step required to read the data, only to regenerate it from source. [`gokan-srs`](https://github.com/gokan-dev/gokan-srs) consumes this repository as a git submodule: every page of the [Gokan dictionary](https://gokan-srs.com/dictionary/) and every card of the [Gokan app](https://gokan-srs.com/) is built from it.

If you are building a Japanese learning tool, a reading assistant, a frequency-ordered study list, or anything that needs vocabulary joined to kanji and real sentences, this is meant to save you the assembly work.

If you publish something built on it, credit it as **Gokan dataset**, linked to [gokan-srs.com/dictionary](https://gokan-srs.com/dictionary/) or to this repository, alongside the upstream sources' own credits (see [License](#license)): it lets others find the data, and see it in use.

## Rebuilding from source

Only needed if you are changing the pipeline. It reads from `data/raw/` and `data/sources/`, which are Git LFS tracked.

**CI builds the dataset; you do not.** Push your change (sources, scripts or types) to a branch. The Build workflow (`.github/workflows/build.yml`) runs the build incrementally from the `build/` an earlier run cached, runs the tests, and commits whatever changed in `compiled/` and the generated docs back to your branch, as a `github-actions[bot]` commit. Pull it before you push again. If nothing changed, it commits nothing. On `main` it also runs `check:determinism`: a full rebuild from the raw sources that must leave every byte of `compiled/` as it was. On CI's Ubuntu runner a full build's stages take about 4 minutes (the whole run about 6), against over an hour on Windows. A change that reruns only some stages takes less.

`bun run build` (`scripts/build.ts`) runs the stages in a fixed order and skips each stage whose inputs are unchanged since its last successful run. A stage's inputs are its source files, its script and every module the script imports, the toolchain (Bun's version, `bun.lock`) and the stages whose output it reads. Each run's stamp is kept in `build/.stamps/` (`src/pipeline/stamps.ts`). A stage that rewrites another stage's files in place also reruns that stage, so a change to any part of `build:data` reruns all of `build:data`, and the same goes for `build:grammar`. `build:layout` writes `compiled/` in place: it writes a file only when its bytes change, and removes the files it no longer produces.

```bash
bun install
bun run build                       # every stage that is out of date
bun scripts/build.ts --dry-run      # which stages would run, without running them
bun scripts/build.ts --force        # delete build/ and run every stage from the raw sources (or DATASET_BUILD_FORCE=1)
bun run build:data                  # only the vocabulary, kanji and sentence stages (also build:grammar, build:layout, build:kanji...)
bun run select:media   # add Jiten's easiest anime to the selection (network, run by hand)
bun run fetch:media    # snapshot selected titles that have none yet (network, run by hand; --refresh for all)
bun run fetch:covers   # record each title's AniList cover URL (network, run by hand, after fetch:media)
```

Every `build:*` script runs its stage through `scripts/build.ts`, so its stamp stays true. Running a stage's script directly (`bun scripts/build-media.ts --allow-missing`) skips the stamps, so the next `bun run build` does not know that the stage ran, and the stages after it are not rerun. A full local build rewrites about 160,000 files in `build/` and takes over an hour on Windows, so leave it to CI.

Pitch accents (`pitchAccent` on a word, see [docs/SCHEMA.md](docs/SCHEMA.md)) come from two committed snapshots in `data/raw/accents/`, which `attach:accent` reads offline. Refreshing them is by hand:

```bash
bun run fetch:accents:wiktionary                       # Wiktionary's {{ja-pron}} accents, through its API (about 15 minutes, resumable)
bun run extract:accents:unidic <unidic-cwj-3.1.0/lex_3_1.csv>   # UniDic's dictionary-form accents, from its downloaded lexicon
```

Audio (words, sentences and grammar examples read aloud, see [docs/SCHEMA.md](docs/SCHEMA.md), Audio) is text-to-speech from a running [VOICEVOX](https://voicevox.hiroshiba.jp/) engine. The clips are made by hand and committed; the site's audio bucket is filled by gokan-srs's deploy alone:

```bash
docker run -d --rm -p 127.0.0.1:50021:50021 voicevox/voicevox_engine:cpu-latest   # or the desktop app, or the nvidia image
bun run sample:audio                                   # the listening test: data/audio/.sample/index.html
bun run build:audio                                    # make the missing clips into data/audio/clips/, from the committed compiled/ (Ctrl+C stops, run again to continue)
bun run measure:accent                                 # how many words the engine already says with the dataset's accent (queries only)
git add data/audio                                     # then push: CI attaches the clips (attach:audio) and commits compiled/
```

`build:audio` prints progress every 10 seconds (done, clips per second, time left, space used; also in `data/audio/.build/progress.json`), makes the most frequent words first, and refuses an engine whose version differs from `data/audio/voice.json`'s, since that would rename every clip. Ctrl+C, or a file `data/audio/.build/STOP`, ends it cleanly; running it again continues. A run that finishes removes the clips no item uses any more; the bucket keeps them.

The clips are in Git LFS, and `.lfsconfig` keeps their content out of clones and pulls: a checkout has their pointer files, which is all `build:audio` and `attach:audio` need. Before gokan-srs publishes a dataset version (staging or production), its deploy runs `upload:audio` on it: it lists the bucket and writes the committed clips it lacks, one PUT each, never overwriting or deleting, fetching from LFS only those. A deploy writes at most 2,000 and fails over that, so a deployed dataset never names a clip the site lacks; a first fill or a voice change sets gokan-srs's `AUDIO_MAX_UPLOADS` variable (read by staging deploys only) for one staging deploy of that version, then deletes it. Its key can only list the bucket and add clips, and no other machine holds one.

For the full build, use a GPU: VOICEVOX's Windows engine in its DirectML build (`voicevox_engine-windows-directml-<version>.7z` from the [engine releases](https://github.com/VOICEVOX/voicevox_engine/releases), then `run.exe --use_gpu`) made the first build's 107,307 clips in 18.7 hours of synthesis with two workers (1.59 clips/s), against about three times that on a CPU. They come to 710 MB in Opus: words 2.4 KiB a clip, sentences 8.5 KiB, grammar examples 9.1 KiB. The Docker NVIDIA image could not load the voice models under WSL2.

The anime in `media/` are listed in `data/raw/media/selection.json`: a few picked by hand, plus Jiten's 100 easiest eligible anime added by `select:media` (Adult and Ecchi genres and titles over 52 episodes are skipped). Adding one by hand means adding its Jiten deck id there, running `bun run fetch:media <id>` to snapshot it into `data/raw/media/jiten/`, then `bun run fetch:covers` and `bun run build:media`. Only selected titles are fetched: Jiten's terms rule out mirroring its whole database.

Sentence linking runs through a Kuromoji-based tokenizer (`src/utils/tokenizer.ts`) that handles compounds and deinflection, so 通っている resolves to 通う rather than splitting into fragments.

```bash
bun run test
```

## How decisions are recorded

What this dataset says is shaped by choices: a source taken or rejected, a threshold, a filter, what is included and what is deliberately left out, how ties are broken. Whoever uses the data inherits those choices, so each one is written down where they can find it, with its reasons.

- **Every such decision is recorded** in the design doc for that part of the dataset (`docs/<MODEL>.md`, such as [docs/LOOKALIKES.md](docs/LOOKALIKES.md) or [docs/MULTILINGUAL.md](docs/MULTILINGUAL.md)): dated, saying what it decides, what it rules out and why. [docs/SCHEMA.md](docs/SCHEMA.md) says what a field is. The design doc says why it is that way.
- **Its reasons are backed by evidence whenever possible:** a study (cited precisely enough to check, a table or a page, from the source itself, with its errata applied), a measurement on this dataset (a benchmark, counts, examples), or a source's documented behaviour.
- **When there is no evidence, the doc says so:** it marks the decision a judgement call and names what would change it. An unsupported choice is never presented as a supported one.
- **A decision changed later is amended in place**, with the new date and the reason for the change. The superseded reasoning stays, marked as such, so the history of why is not lost.

A change that adds or alters such a decision updates its doc in the same pull request. No check can tell a decision from a detail, so a reviewer checks it: for every threshold, filter, inclusion or exclusion the diff introduces, the doc records it with its evidence or says there is none.

## License

This repository's own content (the build scripts, types and documentation, its hand-written text, and the compiled dataset as a combined work) is licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), whose full text is in [LICENSE](LICENSE). The release archives carry the same terms.

The compiled output is a derivative work of several upstream sources, each with its own terms. Check them before redistributing:

| Source | Provides | Terms |
|---|---|---|
| [JMDict](https://www.edrdg.org/edrdg/licence.html) | Dictionary entries, glosses | CC BY-SA 4.0, attribution to EDRDG required |
| [KANJIDIC2](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project), [KRADFILE/RADKFILE](https://www.edrdg.org/krad/kradinf.html) | Kanji meanings, readings, strokes, grade, radical, book orders (`kanji.json`); components (`data/raw/kanji/`, as JSON from [jmdict-simplified](https://github.com/scriptin/jmdict-simplified) 3.6.2) | CC BY-SA 4.0, attribution to EDRDG required. KANJIDIC2's SKIP codes have commercial-use restrictions and are not used |
| [KanjiVG](https://kanjivg.tagaini.net/) | Each kanji's strokes and parts, for its look-alikes (`lookalikes`, docs/LOOKALIKES.md; `data/raw/kanji/kanjivg-20260714.xml.gz`) | CC BY-SA 3.0, copyright Ulrich Apel, attribution required |
| [Tatoeba](https://tatoeba.org/en/terms_of_use) | Example sentences | Per-sentence, mostly CC BY 2.0 FR |
| [ppasupat/vocab-kanji](https://github.com/ppasupat/vocab-kanji) | KKLC step data | See that repository |
| [JPDB](https://jpdb.io) | Frequency data | See their terms |
| [stephenmk/yomitan-jlpt-vocab](https://github.com/stephenmk/yomitan-jlpt-vocab) | JLPT levels with JMdict ids (`data/raw/jlpt/waller-ids`) | CC BY-SA 4.0; list data CC BY, Jonathan Waller, via tanos.co.uk |
| [jamsinclair/open-anki-jlpt-decks](https://github.com/jamsinclair/open-anki-jlpt-decks) | JLPT decks and textbook lesson tags (`data/raw/jlpt/waller-decks`) | MIT; list data CC BY, Jonathan Waller, via tanos.co.uk |
| [Wiktionary](https://en.wiktionary.org/wiki/Wiktionary:Copyrights) | Pitch accents (`pitchAccent`, `source: "wiktionary"`), from its `{{ja-pron}}` templates (`data/raw/accents/wiktionary.tsv`) | CC BY-SA 4.0, attribution to Wiktionary's contributors |
| [UniDic](https://clrd.ninjal.ac.jp/unidic/) (unidic-cwj 3.1.0, NINJAL) | Pitch accents Wiktionary lacks (`source: "unidic"`), from its lexicon's `aType` (`data/raw/accents/unidic.tsv`) | Used under its New BSD option; its notice is `data/raw/accents/UNIDIC-BSD-LICENSE` |
| [hanabira.org-japanese-content](https://github.com/tristcoil/hanabira.org-japanese-content) | Grammar points: explanations, formations, examples and their translations | [CC BY 4.0](https://github.com/tristcoil/hanabira.org-japanese-content/blob/main/LICENSE), attribution with a link to hanabira.org. The explanations and examples are hanabira's own writing ([its author](https://github.com/tristcoil/hanabira.org-japanese-content/issues/6)) |
| [Jiten](https://jiten.moe) | Per-episode anime vocabulary and speech statistics (`media/`) | [CC BY-SA 4.0](https://jiten.moe/terms), attribution required |
| [AniList](https://anilist.co) | Cover image URLs in `media/` (`cover`) | URLs only, the images stay on AniList's CDN. The artwork belongs to each title's studio and is **not** covered by this repository's license |
| [VOICEVOX](https://voicevox.hiroshiba.jp/) voice (`index/audio.json`) | Audio clips in `data/audio/clips/`, by key (`audio.clip`) | **Not** covered by this repository's license: the clips are under the chosen voice's own terms (`termsUrl` in `index/audio.json`), which require its credit, `VOICEVOX:冥鳴ひまり` |

If you redistribute the compiled data, verify compliance with all of the above, not only this repository's own license.
