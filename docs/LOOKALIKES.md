# Look-alikes: the "do not confuse with" model

**Status: built (D1 to D14, 2026-12-14) by `scripts/build-lookalikes.ts` and `src/lookalikes/`.** The field is documented in docs/SCHEMA.md ("Look-alikes"), the shipped rule's figures in docs/lookalikes-benchmark.md. Issue: gokan-dataset#76. Display in the apps: gokan-srs#338 (umbrella gokan-srs#339).

This file records what `lookalikes` means, how it is computed, every decision taken about it and the evidence behind each one, so a consumer can judge the data and a maintainer can change it without undoing a reason they cannot see. Settle open questions here, in this file.

## What it is

`lookalikes` lists, on a kanji or a word, the kanji or words that **look** so much like it that a learner may take one for the other: 末 and 未, 人 and 入. It is about visual form only. It is distinct from `synonyms` and its `confusable` tier, which are about meaning.

The list is meant to be **sparse**. A kanji or word with no genuine look-alike has no field at all. It never gets "its nearest neighbour" by default. A wrong "do not confuse with" costs a learner more than a missing one: it plants a confusion that was not there. So the model is tuned for precision, not recall.

## Decisions

Each decision is dated, with what it rules out and why.

### D1. Score every pair, no candidate filter (2026-12-14)

The first proposal scored only kanji sharing a KRADFILE component. That misses classic pairs. Of 35 well-known look-alike pairs, 5 share no component: 人/入, 土/士, 刀/力, 午/牛, 日/曰, mostly the simple kanji learners meet first. Scoring all 3,128 kanji against each other is about 4.9 million short edit distances, a few seconds of compute, and it can be pruned exactly: a stroke edit distance is at least the difference in stroke counts, so a pair whose counts differ too much cannot pass the threshold.

### D2. Stroke edit distance as the base score (2026-12-14)

The score is the edit distance between the two kanji's stroke-type sequences, from KanjiVG, divided by the larger stroke count, so a pair's similarity is `1 - distance / max(strokes)`.

Evidence (Yencken & Baldwin, COLING 2008, and Yencken's thesis, 2010, chapter 4): among radical-vector, rendered-pixel, tree-edit and stroke-edit metrics, the two edit distances were best at finding the high-similarity pairs this feature needs, and statistically indistinguishable from each other (thesis Table 4.4, p = 0.934). Radical-based metrics rank the whole similarity range well against human ratings but are poor at picking out true look-alikes. The figures are modest. On expert flashcard pairs, MAP is 0.32 for stroke edit against about 0.2 for the radical metrics, and the top-ranked neighbour is an expert's pick about 31% of the time (thesis Table 4.3). On native speakers' pooled judgements, stroke edit is best at 0.41 (Table 4.5).

The MAP values printed in the COLING and ECAI 2008 papers (0.59 for stroke edit) were miscalculated. The author's erratum points to the thesis tables above, and these are the numbers to cite.

### D3. Filters on top of the score, because the score alone is noisy (2026-12-14)

The same thesis measured the score on real learners. In Kanji Tester, distractors picked by stroke edit distance drew no more errors than random ones (section 6.5), and the author names the cause: the model "still has significant noise when compared with human judgements". So the raw score is not used alone:

- **Same layout.** Both kanji must have the same top-level structure (left-right, top-bottom, enclosure, whole), read from KanjiVG's position attributes. Yeh & Li (2002) found that readers judge similarity by overall structure first, and that the most similar pairs share a structure and one component. Yencken's best radical metric used the same idea through SKIP codes. KANJIDIC2's SKIP codes have commercial-use restrictions and are not used.
- **Short-kanji guard.** On a kanji of two or three strokes, one edit moves the normalized score by a third or more, so short kanji need a near-exact stroke match.
- **Mutual rank.** A pair is kept only if each kanji is among the other's closest few. In dense families (氵 with a phonetic part), this keeps true twins and drops kanji that merely look related.

Which of these filters stay, and their parameters, is decided by the benchmark.

### D4. An absolute threshold, never "the closest N" (2026-12-14)

Yencken's own search kept, for each kanji, the neighbours scoring within 90% of its best one. That gives every kanji about 2.65 neighbours (COLING 2008, section 4.2): nearest neighbours by default, the volume this model refuses. One fixed threshold applies to every pair, so a kanji in a sparse region gets nothing. This follows the thesis's own finding that "the real-world prevalence of highly similar characters is likely to be very low" and that "some regions in grapheme space are visually dense, and others visually sparse".

### D5. The algorithm only, no hand-curated list yet (2026-12-14)

No include or exclude file for now. The first benchmark decides whether the computed lists are good enough, or whether a curated correction layer (as `data/raw/vocab/synonyms.json` is for synonyms) is needed.

### D6. Symmetric, no cap in the data (2026-12-14)

Every pair at or above the threshold is listed on both sides, as `synonyms` is. How many to show is the consuming app's choice, so it can change without a rebuild. Volume is held down by the threshold (D4), not by a cap.

### D7. Words: one look-alike kanji apart (2026-12-14)

Two words are look-alikes when they have the same length and are identical except at one position, where the two kanji are a look-alike pair. The word pair takes that kanji pair's score. This is Yencken & Baldwin's word model (COLING 2008, section 4), where a word's similarity is built from its kanji's. It covers every word written with kanji, not only JLPT or frequency-ranked ones, ordered by score, then frequency. Word volume follows kanji sparsity: a word whose kanji have no look-alike has none.

Left out: words that share one kanji and differ in the other (体験 / 経験). Laufer's research on "synforms" (similar lexical forms) shows learners do confuse words of shared form, but in Japanese this relation would cover a large share of all compounds and is about meaning as much as form. Kana look-alikes (シ / ツ, ソ / ン) are also left out.

### D8. Swapped compounds are not look-alikes (2026-12-14)

Compounds with their two kanji in reverse order (会社 "company" / 社会 "society") are not listed. The question was whether the science shows learners confuse them.

- **What is established:** skilled readers of Chinese and Japanese code character order loosely in the first instants of reading. Gu, Li & Liversedge (2015) found that a two-character word flashed with its characters swapped primes the correct word. Yang, Hino et al. (2020, *Journal of Memory and Language*) found the effect even with four-character words written fully backwards, and showed it is orthographic, not driven by sound or meaning: logographic readers code "character positions in a quite flexible fashion".
- **What is not:** these studies test native readers, in masked primes of about 50 ms that are never consciously seen, mostly with swapped forms that are not words. No study found measures learners choosing or reading the wrong word of a real swapped pair. The nearest learner evidence (German-speaking learners inferring a compound's meaning from its kanji's positions, J-STAGE 2023) is about meaning inference, not confusion.

So the mechanism is plausible but the confusion is not measured, and listing these pairs would also mix a second relation into a field that means "looks alike". Revisit as a separate field (for example `transposed`) once there is direct evidence, or a measurement of our own.

### D9. The scoring rule, from benchmark 2 (2026-12-14)

**Partly superseded:** its mutual top 3 is replaced by D10 (no count cap), and its shared-part route is being reworked in benchmark 3.

Chosen with the maintainer from the configurations measured in benchmark 2 (the "broad" one). Two kanji are look-alikes when they pass the layout check (the same top-level structure, a single-block kanji matching any) and either:

- their stroke score (stroke edit distance over KanjiVG base stroke types, normalized) is at least 0.75 **and** their glyph score (correlation of the blurred rendered strokes) is at least 0.7, lowered to 0.5 when the two stroke sequences are identical; or
- they share a part in the same position, with the same number of parts, and their glyph score is at least 0.8.

Kanji of 3 strokes or fewer also need identical stroke sequences. Of the candidates, a pair is kept only when each kanji is among the other's 3 closest, ranked by the mean of the two scores. A pair's `score` is that mean.

This supersedes D2's "stroke edit distance as the base score" as the whole rule: the stroke score stays, but on its own it was not precise enough (benchmark 1). D3's part-by-part alignment was dropped because it measured no better. Measured result: 1,887 kanji pairs, 66% of kanji with a list of 1 to 3 (mean 1.8), 91% of judged pairs confirmed by native raters, learners picking them 3.6 times as often as an average one-kanji-apart option, and 505 word pairs.

Known limits: a large phonetic family (険, 検, 験, 剣, 倹) exceeds the mutual top 3, so 険 / 検 is not listed. A few identical-sequence pairs are wrong (味 / 果, 仕 / 丘, 反 / 友). Both are candidates for a later curated layer (D5).

## Method

As built (`scripts/build-lookalikes.ts`, `src/lookalikes/`, every value in `src/lookalikes/config.ts`):

1. **KanjiVG** (`data/raw/kanji/kanjivg-20260714.xml.gz`, CC BY-SA 3.0, Ulrich Apel) gives each kanji's stroke types, stroke paths, layout and top-level parts (`src/lookalikes/kanjivg.ts`). 3,125 of the 3,128 kanji have its data. 〇, 俠 and 蠟 have none and get no field.
2. **Scores** (`similarity.ts`): the stroke score on base stroke types, with exact pruning by stroke count (D1, D2), and the glyph score (D9).
3. **Routes** (`pairs.ts`): layout, the short-kanji check, then the first route a pair passes: identical, visual, shared part, reading (D9 to D12). Variant pairs are never listed (D14).
4. **Scores on each pair:** `look` and `mixup` (D13).
5. **Words** (`words.ts`): pairs one look-alike kanji apart, with their own `mixup` (D7, D14).
6. **Output:** `lookalikes` on `kanji/{character}.json`, `kanji.json` and `vocab/{id}.json`. Each list is symmetric, sorted by `mixup`, and absent when empty.
7. **Benchmark:** `bun run benchmark:lookalikes` measures the shipped rule against Yencken's published data and writes docs/lookalikes-benchmark.md. It is run by hand, and is not part of the build. Benchmarks 1 to 3 below explored the alternatives with an exploratory script that is not kept. Their figures are recorded here, and the shipped rule's are reproduced by the committed benchmark.

## Benchmark 1: stroke edit distance alone (2026-12-14)

Run on KanjiVG r20260714 (3,125 of the 3,128 kanji, missing 〇, 俠 and 蠟), all 4.9 million pairs in about 10 seconds. Measured against 561 gold pairs (the expert flashcards and the native-speaker pool picks), the 557 pool pairs the raters judged, and 28,271 Kanji Tester offers where a wrong option was one kanji away from the answer (learners picked such an option 2.2% of the time overall).

**The reimplementation is faithful.** On 19,450 pairs from Yencken's published jōyō neighbour lists, 89% of our scores (KanjiVG's full stroke types) are within 0.05 of his.

Representative configurations. "Pool precision" is the share of kept pairs, among those the raters judged, that they picked as confusable. "Learner pick rate" is how often Kanji Tester learners picked one kanji of a kept pair when the other was the answer.

| configuration | pairs | kanji with a list | recall | pool precision | learner pick rate |
|---|---|---|---|---|---|
| raw score, T = 0.7 | 8,799 | 86.9% | 35.1% | 64% | 4.1% |
| layout + short + mutual top 3, T = 0.75 | 1,977 | 60.0% | 20.5% | 70% | 5.6% |
| the same, parts aligned, T = 0.75 | 1,768 | 54.2% | 18.2% | 73% | 5.8% |
| the same, parts aligned, T = 0.85 | 299 | 14.2% | 6.1% | 87% | 4.7% |

What it shows:

- **The signal is real.** Kept pairs are picked by learners 2.5 times as often as an average one-kanji-apart option, and the D3 filters raise precision and the pick rate while cutting volume by three quarters.
- **It is not good enough on its own.** At thresholds that keep the classic pairs, more than half of all kanji get a list, and about one kept pair in four was judged not confusable by the raters. Two systematic errors:
  - **False look-alikes:** pairs with the same kinds of strokes in different shapes, such as 詩 / 博, 中 / 口, 骨 / 胃 and 作 / 任.
  - **Missed families:** kanji sharing a large component whose differing part is drawn with different strokes, such as 険 / 検, 粋 / 酔, 輸 / 論, 券 / 巻, 崇 / 祟 and 右 / 石. This is the "same structure, one shared component" case that Yeh & Li (2002) found the most similar of all.
- **Aligning strokes part by part (left part against left part) did not help** (D3's planned refinement): its precision is within noise of the plain score. This replicates Yencken's finding that tree edit and stroke edit distance perform alike.
- **The layout check needed one correction:** KanjiVG marks some simple kanji as one block and their twin as top-bottom (午 / 牛, 天 / 夫). A kanji marked as one block is now compatible with any layout.
- **The rater data cannot measure sparsity.** Every one of the 312 published pool answers picks at least one look-alike, and the flashcards give every kanji a neighbour by their format. How many kanji should have no list is therefore not measured by either source.

So, per D5, the algorithm alone does not meet the bar this model sets.

## Benchmark 2: a second, shape-aware signal (2026-12-14)

Chosen with the maintainer after benchmark 1: add an independent measure that sees where strokes are, keep a pair only when both measures agree, and admit "same structure, one shared part" pairs (Yeh & Li's most similar case) through their own route. Still no hand curation.

**The glyph score.** Each kanji is drawn from its KanjiVG strokes on a 32 x 32 grid, blurred (σ 1.2 px) and compared by correlation, for all 4.9 million pairs in 5 seconds. Rendered-image distance is Yencken's L1 metric in another form: "noisy for low-to-medium similarity pairs, but very useful in distinguishing near neighbours" (COLING 2008, section 3.1.2). Its medians: 0.53 for random pairs, 0.71 for gold pairs, 0.71 for pool pairs the raters picked, 0.54 for pool pairs they did not pick. So it separates what the raters accepted from what they rejected, which the stroke score alone did poorly.

**Agreement.** Requiring both measures to agree (stroke score at least 0.75 and glyph score at least 0.7) raises pool precision from 70% to 93% and the learner pick rate from 5.6% to 7.3%, while the share of kanji with a list falls from 60% to 46%. It also removes the false look-alikes benchmark 1 found (詩 / 博, 断 / 粋, 中 / 口).

**Identical stroke sequences.** 42 pairs share an identical stroke sequence. About half are true look-alikes, but KanjiVG draws them in different proportions, so their glyph score is low (人 / 入 0.68, 日 / 曰 0.53, 午 / 牛 0.53). The rest are not look-alikes (八 / 人 0.18, 申 / 叶 0.34, 味 / 果 0.52). For these pairs only, the glyph threshold is 0.5. This keeps 人 / 入, 日 / 曰 and 午 / 牛, and lets a few wrong pairs through (味 / 果, 仕 / 丘, 反 / 友).

**Shared parts.** 97,268 pairs share a part in the same position. Admitting them with a glyph score of at least 0.8 recovers 券 / 巻, 概 / 慨 and 緑 / 縁 at 91% pool precision. 険 / 検 is still missed: its family (剣, 験, 倹...) is larger than the mutual top 3.

| configuration | pairs | kanji with a list | recall | pool precision | pivot precision | learner pick rate | word pairs |
|---|---|---|---|---|---|---|---|
| benchmark 1, filtered stroke score, T = 0.75 | 1,977 | 60.0% | 20.5% | 70% | 27% | 5.6% | 641 |
| strict: both signals, identical sequences, mutual top 3 | 1,164 | 46.0% | 15.5% | 93% | 43% | 8.0% | 363 |
| broad: strict plus shared parts (glyph ≥ 0.8) | 1,887 | 66.4% | 18.2% | 91% | 38% | 7.8% | 505 |

Both proposed configurations keep lists short (a mean of 1.6 to 1.8, at most 3), and their pairs are picked by Kanji Tester learners 3.6 times as often as an average one-kanji-apart option. The choice between them is how much volume the shared-part route is worth.

## D10. No count cap in the data: every pair is judged on its own (2026-12-14)

Supersedes D9's mutual top 3. That rule kept a pair only when each kanji was among the other's 3 closest, which is a count cap. It contradicts D6, and it dropped true look-alikes for the sole reason that a kanji had many: 検 has 14 candidates above the thresholds, and 険 came 5th. The dataset is exhaustive: a pair is listed when it passes a quality rule judged on that pair alone, never on its rank. Limiting how many to show is the consuming app's choice, made on metadata each entry carries (its scores, the route that admitted it, its rank in each list, both items' frequency). Removing the cap also exposed that the shared-part route was too loose (benchmark 3).

## D11. Reading, meaning, part of speech and frequency are recorded on every pair (2026-12-14)

A look-alike pair's usefulness to a learner depends on more than looks. The evidence, checked at the source:

- **A shared or close reading: strong.** In 4,100 erroneous Chinese words, 76% of wrong characters were phonologically similar to the right one, 46% visually similar and 29% both (Liu et al., ACM TALIP 2011). Japanese kanji writing errors are mostly sound-based in adult natives, and 60% sound-based, 44% shape-based and 30% meaning-based in a mixed sample of Japanese students and Australian learners. Liu & Lin (ACL 2008) call characters "similar in both pronunciation and internal structure" the most confusing to new learners. A phonetic family such as 険 検 験 剣 倹 (all ケン) is exactly that case. Caveat: these are writing errors, and native readers recognising kanji words rely more on visual than phonological information (Japanese Journal of Psychology, J-STAGE), so reading confusions may lean more on looks.
- **A close meaning: indirect.** In speech, word substitutions related in both form and meaning occur above chance, the "mixed error effect" (Dell & Reich 1981; Nooteboom & Quené 2008). That is native speech production, not L2 reading. Laufer's synform research explains learners' confusion of similar forms by insecure knowledge, and does not show that semantic similarity itself increases it.
- **Fitting the same context: through grammar.** Word substitutions keep the target's part of speech, "one of the strongest characteristics" of these errors (Fay & Cutler 1977, as cited by Cutler 1979), while malapropisms are typically unrelated in meaning.
- **Frequency: a rare item matters next to a frequent one.** A word with a higher-frequency orthographic neighbour is recognised more slowly (Grainger et al. 1989, measured in response times, not errors). Yencken's confusion model makes confusion likeliest when the target is rare and its neighbour frequent (COLING 2008, section 4.2), and a reanalysis of Fay & Cutler's malapropisms finds more of them among high-frequency words with many similar words. A pair of two rare items is of little use. That its error has few consequences is a judgement call, not a finding.

So each pair carries: whether the two share an on or kun reading (kanji), or how close their readings are (words); whether they share a meaning (a KANJIDIC label, or listed near-synonyms); whether they share a part of speech; and both items' frequency rank and JLPT level. A shared reading also admits a pair with weaker looks (benchmark 3's reading route).

## Benchmark 3: no cap, routes judged per pair, axes on learners (2026-12-14)

**Established:**

- **Visual route alone, no cap:** 1,769 pairs, 48.6% of kanji with a list, a 90th percentile of 5 entries and a maximum of 14, with 88% of judged pairs confirmed by raters. This is a sound exhaustive core.
- **Reading route:** admits pairs sharing an on reading whose glyph score is at least 0.7 and whose stroke score is at least 0.6 or which share a part, for example 粋 / 酔 (スイ) and 験 / 検 / 険 (ケン).
- **Learner data cannot test the reading or frequency axes.** Kanji Tester's form questions show a meaning and ask for the written form, so sound plays no part. A shared reading changed nothing (look-alikes sharing an on reading: 1 pick in 95 offers), while a shared meaning raised the pick rate of non-look-alike options from 2.1% to 15.0% (9 of 60 offers), largely because that task cues meaning. Its options never include kanji outside the 2,000 most frequent. The reading and frequency weights therefore rest on the literature above, as judgement calls.
- **Raters judged looks independently of sound:** they confirmed 46% of judged pairs sharing an on reading and 45% of those not sharing one.
- **Words:** under the visual, shared-part and reading routes, 985 to 1,243 word pairs. 4% are homophones (意志 / 意思, 高級 / 高給), 7% have close readings (開ける / 聞ける, 限界 / 眼界), 3% are listed near-synonyms (連絡 / 連結), 93% share a part of speech, 48% have a member among the 5,000 most frequent words, and 15% have both outside the 20,000 most frequent (mostly fish names: 鯉 / 鮭).

**A large shared radical: tested, and kept with a flag.** A pair sharing a big radical (木, 糸, 魚, 金) passes the visual route even when the parts that tell them apart look little alike: 棟 lists 株, 根 and 模, and 鯉 lists eight fish. Three ways to test whether the differing parts look alike were tried, and none worked:

- their stroke-type sequences are too coarse at a part's size (東 and 朱 share most stroke kinds);
- their rendered images correlate highly whatever they are, because two parts drawn in the same place overlap (the shared-part route grew to 13,118 pairs);
- Schuhmacher's component transport distance (kanjistat.data's precomputed `dct`, 2,136 jōyō kanji, CC BY-SA 4.0) rates them as close as true look-alikes: 林 / 株 0.047 and 棟 / 練 0.051, against 険 / 検 0.088 (0 is identical, 0.25 the cap).

On its own, Schuhmacher's distance also measured worse than our rule at the same recall. At `dct` ≤ 0.09 (19.1% recall), 79% of judged pairs were confirmed and learners picked them 4.4% of the time. Our visual route (18.2% recall) scored 88% and 7.6%. As a third filter it raised precision to 90 to 94% but halved recall, and it gives 人 / 入 its cap (0.25), the few-stroke weakness its own documentation names. It is not adopted, which also keeps an external precomputed input out of the build.

The assumption that radical-only pairs are not confused was then tested directly, and the data does not support it:

| visual-route pairs | pairs | raters confirmed (looks only) | learners picked |
|---|---|---|---|
| no shared part | 411 | 96% (24 / 25) | 6.9% (21 / 303) |
| sharing a non-radical part | 277 | 100% (5 / 5) | 9.7% (3 / 31) |
| sharing only their radical | 1,081 | 78% (21 / 27) | 8.6% (14 / 163) |

Over every similar pair learners were offered, sharing only a radical tripled the pick rate (6.0%, 89 / 1,485, against 2.0%, 298 / 14,587, with no shared part). Native raters judge these pairs less alike, but learners confuse them more. A plausible reason is that the radical carries the meaning category, and Kanji Tester cues by meaning. Either way, they are real mix-ups, not noise.

### D12. Radical-only pairs are kept and flagged, and the shared-part route admits non-radical parts only (2026-12-14)

From the result above:

- A visual-route pair whose only shared part is the radical is **kept and flagged**, so an app can leave it out.
- The shared-part route admits a pair only when the shared part is **not** the radical and covers at least half of each kanji's strokes, with a glyph score of at least 0.75. This is the phonetic family case, such as 険 / 検 and 講 / 購.

**The measured result** (visual + identical + shared non-radical part + reading):

- **Volume:** 3,156 kanji pairs. 65.7% of kanji have a list, with a median of 2 entries, a 90th percentile of 6 and a maximum of 23.
- **Quality:** recall 22.3%. 87% of judged pairs were confirmed by raters, and learners picked kept pairs 6.6% of the time.
- **Routes:** 1,737 visual, 32 identical, 528 shared part and 859 reading. 1,538 pairs are flagged radical-only.
- **Words:** 792 word pairs, of which 4% are homophones and 8% have close readings.

**Still open for the build:**

- **The pair score:** settled by D13 (two scores, `look` and `mixup`).
- **Kanji outside the jōyō set** are scored by the same rule. Only the evaluation data is jōyō-only.

### D13. Two scores on every pair: `look` and `mixup` (2026-12-14)

Looking alike and being mixed up are different, and both are valid. The radical-only pairs show it: raters judging looks found them less alike (78% confirmed against 96%), while learners picked them more often (8.6% against 6.9%). So every pair carries two scores:

- **`look`**: how alike the two look, from the stroke and glyph scores. It explains why the pair is listed, and is checked against native raters' judgements of looks.
- **`mixup`**: how likely a learner is to confuse them. Apps rank and filter on this one. It is checked against learner errors and, where those cannot measure, the literature.

Membership does not change: a pair enters only through D9 to D12's visual routes, so every entry looks alike to some degree, and `mixup` decides which matter.

**How `mixup` is computed.** A logistic regression on the 28,271 Kanji Tester offers one kanji away from the answer (631 picks) measures what that data can:

| feature | odds ratio, all offers | odds ratio, non-adaptive | used |
|---|---|---|---|
| glyph score (per unit) | 3.83 | 3.01 | fitted: 1.2 |
| stroke score (per unit) | 2.02 | 3.13 | fitted: 0.9 |
| shares only its radical | 2.14 | 2.21 | fitted: 0.78 |
| shared meaning (KANJIDIC label) | 4.91 | 1.54 (not significant) | judgement: 0.43, the non-adaptive estimate |
| shared on reading | 0.89 | 1.09 | judgement: 0.8 |
| offered option rarer than the answer (per 10x) | 0.94 | 0.92 | not used, see exposure |

Held-out AUC is about 0.6. Learners guess often, so no model separates their picks sharply, and the extra features add little beyond looks on this data. The judgement calls and their grounds:

- **Shared meaning: 0.43.** The all-offers estimate is inflated, because adaptive mode re-offered what had fooled a learner and the task cues meaning. The non-adaptive estimate is used, and the literature supports a real but modest effect (the mixed error effect, D11).
- **Shared reading: 0.8.** The task involves no sound, so the data cannot measure it. The literature puts sound-based errors at least as often as shape-based ones (76% against 46%, Liu et al. 2011), so it is set equal to the measured radical effect, a conservative reading of that evidence.
- **Exposure.** A mix-up needs the learner to meet both kanji, and Kanji Tester never offered kanji outside the common jōyō set, so frequency could not be measured. The weighted sum is therefore multiplied by an exposure factor on the rarer member's newspaper frequency rank: 1 up to rank 1,000, falling log-linearly to 0.2 at rank 5,000 and beyond. The result is divided by the largest value the weighted sum can take (all weights at their maximum), so `mixup` runs 0 to 1 and does not move when other pairs change. **Amended 2026-12-14** (D14): it first read "rescaled to 0 to 1 over the dataset", which ties every pair's score to the most extreme pair in the data.

**Result.** The highest `mixup` pairs are classic learner confusions: 問 / 聞, 間 / 関, 違 / 遺, 退 / 逮, 個 / 価, 給 / 級 (キュウ), 感 / 患 (カン), 簡 / 管 (カン), 語 / 護 (ゴ) and 携 / 掲. The lowest are rare pairs (躍 / 擢, 芽 / 穿). Within a list, 検 ranks 権 (0.81), 険 and 験 ahead of 梗 and 鹸 (0.05 to 0.08). The highest `look` pairs, by contrast, are look-alikes a learner rarely meets, or variant forms. On learners, the top third by `mixup` was picked 6.9% of the time and the middle third 5.4%. The bottom third was never offered, because it is made of rare kanji.

**Found on the way: variant forms.** The highest `look` pairs include variant forms of one kanji (倶 / 俱, 繋 / 繫, 呑 / 吞, 頬 / 頰). They are one character, not two to tell apart, and are to be left out using Unihan's variant fields, which the dataset already sources.

**Words** follow the same split. A word pair's `look` is its kanji pair's `look`. Its `mixup` uses the word's own reading closeness (homophone, or close kana), whether they are listed near-synonyms, whether they share a part of speech, and the word frequencies in place of the kanji ones. No learner data covers words, so those weights are judgement calls, set to match the kanji weights. Recorded when the build implements them.

### D14. Variants, words' mixup, and what an entry embeds (2026-12-14)

Settled while building:

- **Variant forms are never listed.** The highest `look` pairs include one character drawn two ways (頬 / 頰, 繋 / 繫, 呑 / 吞, 檜 / 桧). There is nothing to tell apart, so they are excluded, from three places:
  - **KANJIDIC2's variant cross-references,** resolved through the codes that name a single character (JIS X 0208, 0212, 0213, UCS). Its dictionary numbers (Nelson, De Roo, O'Neill...) are not used: 己, 已 and 巳 share a Nelson entry, and resolving through it would drop that classic pair.
  - **Unihan's fields** `kJapaneseNewVariant`, `kJapaneseOldVariant`, `kZVariant` and `kSemanticVariant`. `kSpecializedSemanticVariant` is left out, because it links characters interchangeable only in some uses.
  - **`data/raw/kanji/variants-extra.json`,** for a pair both sources miss, each with its reason. Today that is one pair, 倶 / 俱, with a glyph score of 0.987, the highest of any pair. A "drawn almost the same" threshold was considered and rejected: the next pair down, 井 / 丼 (0.96), is two kanji worth telling apart.

  In all, 3,597 variant pairs are excluded.
- **Words' mixup: judgement calls,** because no learner data covers words. A word pair keeps its kanji pair's visual terms (glyph 1.2, stroke 0.9, radical-only 0.78), and replaces the kanji's reading and meaning terms with the words' own:
  - a homophone 0.8, set equal to the kanji reading weight; a close reading (kana edit distance at most a third of the longer reading) 0.4, half of that;
  - listed near-synonyms 0.43, the kanji meaning weight;
  - a shared part of speech 0.3. Word substitutions keep the target's part of speech (Fay & Cutler 1977), and this weight is set below the others because 93% of word pairs share one, so it separates little.

  The exposure factor runs on the rarer word's frequency rank: 1 up to rank 5,000, down to 0.2 at rank 50,000. The sum is divided by its largest possible value. A word learned in kana (`usuallyKana`) is not paired, since it is not read in kanji.
- **English-derived inputs.** A shared KANJIDIC2 meaning label and listed near-synonyms come from English. They weigh only in `mixup` and are flagged on the entry (`sharedMeaning`, `synonyms`), so the field stays core data (docs/MULTILINGUAL.md). Everything else is language-neutral.
- **What an entry embeds.** A kanji entry carries the character, and a word entry the other word's written form and reading, so a page can draw a list without fetching another file. Neither carries a gloss, which amends the payload decision recorded on gokan-dataset#76: a gloss is English text, and belongs in the text layer (docs/MULTILINGUAL.md, principle 2). A page that shows glosses takes them from each word's text file.

## Open questions

- A curated layer (D5) for the few wrong pairs that remain, such as identical stroke sequences in different shapes (味 / 果, 仕 / 丘, 反 / 友).
- Fitting D13's judgement calls (shared reading, meaning, frequency) on learner data that can measure them. Kanji Tester cannot, because its task involves no sound and only common kanji. Mix-ups recorded by the apps, if they were ever collected across learners, could.
- Swapped compounds as a separate field (D8).

## References

- Yencken, L. & Baldwin, T. (2008). Measuring and predicting orthographic associations: modelling the similarity of Japanese kanji. COLING 2008, 1041-1048. https://aclanthology.org/C08-1131
- Yencken, L. (2010). Orthographic support for passing the reading hurdle in Japanese. PhD thesis, University of Melbourne. https://lars.yencken.org/papers/phd-thesis.pdf (chapter 4: similarity metrics, Tables 4.2-4.6; chapter 6: Kanji Tester)
- Erratum to the 2008 MAP figures: https://lars.yencken.org/papers/ecai-2008-errata.md
- Yencken's datasets (CC BY 3.0): https://lars.yencken.org/datasets/kanji-confusion
- Yeh, S.-L. & Li, J.-L. (2002). Role of structure and component in judgments of visual similarity of Chinese characters. *Journal of Experimental Psychology: Human Perception and Performance*, 28(4), 933-947.
- Yang, H., Hino, Y., Chen, J., Yoshihara, M., Nakayama, M., Xue, J. & Lupker, S. J. (2020). The origins of backward priming effects in logographic scripts for four-character words. *Journal of Memory and Language*, 113, 104107.
- Gu, J., Li, X. & Liversedge, S. P. (2015). Character order processing in Chinese reading. *Journal of Experimental Psychology: Human Perception and Performance*, 41(1), 127-137 (cited through Yang, Hino et al.).
- Laufer, B. (1988). The concept of 'synforms' (similar lexical forms) in vocabulary acquisition. *Language and Education*, 2(2), 113-132.
- Schuhmacher, D. (2023). Distance maps between Japanese kanji characters based on hierarchical optimal transport. https://arxiv.org/abs/2304.02493 (a heavier alternative distance, not evaluated against human judgements in its abstract)
- KanjiVG, Ulrich Apel, CC BY-SA 3.0: https://kanjivg.tagaini.net/
