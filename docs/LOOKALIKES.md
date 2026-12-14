# Look-alikes: the "do not confuse with" model

**Status: design decided 2026-12-14, not yet built.** The threshold is set after a first benchmark (see Method, step 6). Issue: gokan-dataset#76. Display in the apps: gokan-srs#338 (umbrella gokan-srs#339).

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

## Method

1. KanjiVG supplies each kanji's stroke types and layout (to add to the source registry and README credits: CC BY-SA 3.0, Ulrich Apel).
2. Score every kanji pair (D1, D2), pruned exactly by stroke count.
3. Apply the filters (D3) and the absolute threshold (D4).
4. Derive word pairs (D7).
5. Write `lookalikes` on `kanji/{id}.json` and `vocab/{id}.json`: symmetric, sorted by score, absent when empty, each entry carrying what a page needs to draw it (the kanji's character, or the word's written form, reading and short gloss). Threshold and filter parameters live in one config the build reads.
6. **Benchmark, before the threshold is fixed:** precision and recall at each candidate threshold against Yencken's published data, plus samples to judge by eye, since that data is incomplete (even expert raters agreed only weakly, κ = 0.34). The data is used offline for evaluation only and is not shipped: the White Rabbit expert flashcard pairs (245 kanji), the pooled native-speaker judgements (100 pivots) and the Kanji Tester learner error logs, all CC BY 3.0. The chosen threshold, with its precision and recall, is recorded here and in docs/SCHEMA.md.

## Open questions

- The benchmark's result: threshold, which D3 filters stay, whether a curated layer is needed (D5).
- Whether tree edit distance over KanjiVG's component tree, equal to stroke edit in Yencken's tests and tunable through edit weights, does better on our data.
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
