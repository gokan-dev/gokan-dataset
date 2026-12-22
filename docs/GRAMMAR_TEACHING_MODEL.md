# How the grammar teaching model works

Plain-English explanation of every moving part. The current *contents* (all 148 chapters, all 99 lessons) live in the generated [CURRICULUM.md](CURRICULUM.md); the exact field names and types live in [SCHEMA.md](SCHEMA.md). This file is the one that explains what any of it means.

---

## The five words, and how they relate

There are five groupings in the data, and they answer different questions. Most confusion comes from assuming two of them are the same thing.

| Word | Answers | Example |
| --- | --- | --- |
| **Point** | One grammar item the learner studies. | 「～から、～」 (`n5-073`) |
| **Chapter** | *When* is this point introduced? | `n5-c16` "Giving a reason" |
| **Family** | Which points mean roughly the same thing? | `causality` (15 points) |
| **Lesson** | Which points do learners actually mix up? | "から / ので" |
| **Case** | In this concrete situation, which one, and why? | "Apologising → use ので" |

The relationships:

```
POINT ──── belongs to exactly one ────► CHAPTER   (when you meet it)
  │
  └─────── belongs to at most one ────► FAMILY    (what it means)
                                          │
                                          └── split into ──► LESSON(s)   (what you confuse)
                                                                │
                                                                └── teaches ──► CASE(s)
```

**A chapter and a lesson are unrelated groupings.** This is the single most important thing to hold on to. A chapter is a slot in a sequence. A lesson is a set of things you mix up. They are allowed to cut across each other, and they do.

> A lesson was called a **chunk** until 2026-09. The word kept getting read as a synonym for "chapter", which is exactly backwards, so it was renamed.

---

## Point

One grammar item: a title, explanations, a formation template, and 2 to 5 example sentences. 768 of them: 739 from the vendored upstream snapshot, after 89 upstream entries that repeat another point (the same pattern ingested at two levels, or one suffix ingested once per inflection, like ぶる / ぶった / ぶって) are retired as duplicates and aliased onto their canonical rather than kept as cards, plus 27 authored inflection points that teach conjugation (see "Inflection points and conjugation" below) and 2 authored constructions the snapshot lacks (たら and なら, D8).

Some points are **realization variants** of another point: the same construction with one slot filled differently, which upstream listed separately. The contraction では → じゃ gives じゃ on its own, and それじゃ once the anaphoric それ is fronted, so それでは / それじゃ / じゃ are not three things to learn but one thing written three ways. それじゃ and じゃ are both marked `variantOf: "n5-006"` (それでは). It is not a one-off: 25 points across 20 canonicals are variants, spanning contractions (じゃ, なくちゃ, んです, ありゃしない), plain/polite pairs (だから → ですから, になる → になります), particle alternations (どこにも / どこへも / どこも), and rendaku softenings (くらい → ぐらい).

Note what that field does and does not claim. A variant may not point at another variant, because the build rejects chains, so every realization is recorded against the group's canonical regardless of how it is actually derived. じゃ is filed under それでは, but it does not come *from* それでは: the contraction is では → じゃ, and それ is a separate prefix. `variantOf` says "same card as", not "descends from".

A variant is never introduced on its own and never gets its own SRS card; it rotates inside the canonical's card instead. 25 points are variants, so 743 are actually introduced.

This matters for confusion: if you find yourself mixing up two forms and it turns out one is `variantOf` the other, **you were never supposed to tell them apart**.

### Two build guards keep the variant and family models from drifting apart

They are separate mechanisms that used to never meet, so a point could quietly belong to both, which is a contradiction: a variant is subsumed by its canonical, so it cannot also stand as an independent family member.

1. **A point whose prose claims a realization must be grouped.** If a usage note says "contraction of", "rendaku", and so on, the point must be a variant, the canonical of one, or explicitly exempted. Before this check, 17 points asserted such a relation in prose and *not one* carried a `variantOf`: じゃ / それじゃ was not an isolated miss, it was the one case that happened to get hand-fixed, while every other ている, もらう and んです shipped as its own SRS card.
2. **A variant may not also carry a family.** The canonical carries the family; the variant is one of its realizations, not a sibling of it. Before this check, じゃ (`n5-004`) had stayed a `sequence-then` family member while それじゃ (`n5-005`) did not, so the two contractions of one point were filed inconsistently and じゃ showed up in the family's related-points list as if it were a distinct point. The build now fails if a variant declares a family, and the 11 variants that did (`n5-004`, `n3-049`, the five どこにも forms, plus ぐらい, なくちゃ, んです and でしょう) had their family removed.

### Inflection points and conjugation

A handful of points are `kind: 'inflection'`. These teach a *transformation* (書く → 書いて) rather than a fixed marker the cloze quiz can blank, so they are drilled differently: the learner is shown a dictionary form and a target form and produces the conjugation.

The forms themselves are **computed, never authored**. `src/utils/conjugator.ts` conjugates any word from its dictionary form plus its class (godan row / ichidan / irregular する・来る / い-adjective / copula), and `build-conjugations.ts` runs it over common words from the frequency-ordered vocab index to generate the drill items in `compiled/grammar/conjugations.json`. So correctness lives in one function tested per form × class, not in thousands of hand-entered cells.

There are two sources of inflection points:

1. **13 upstream points** the snapshot happened to include (て-form, たい, causative, passive, causative-passive, adjective adverbials, and a few more), reclassified as `inflection` in `kinds.json`.
2. **27 authored points** (`data/raw/grammar/inflection-points.json`) for the base conjugation paradigm the snapshot never taught as its own items: it only ever taught patterns built *on* conjugation (Verb た ことがある) while assuming the learner could already form た. These fill that gap:
   - **Verbs**: polite ます / ました / ません / ませんでした; plain past た, plain negative ない, plain past-negative なかった; volitional, imperative, prohibitive, the ば conditional, the negative て-form なくて, and the potential (`n4-906`, which replaced the upstream `n1-178`: see D1 below).
   - **い-adjectives**: negative くない, past かった, past-negative くなかった, ば conditional ければ, negative て-form くなくて.
   - **Copula** (covers な-adjectives *and* nouns, since a な-adjective is just noun + copula): だ / だった / じゃない / じゃなかった / です / でした / じゃないです / て-form で / negative て-form じゃなくて.

   The negative て-form (なくて / くなくて / じゃなくて) is the counterpart of the て-form: because the negative ない conjugates like an い-adjective, its て-form is なくて (parallel to 高い → 高くて). Deliberately distinct from ないで ("without doing"), which the snapshot already teaches as its own construction.

   Their ids use the per-level `9xx` range (`n5-901`, `n4-901`, …) so they cannot collide with the upstream snapshot, and what a learner reads, two sentences or more included, is their lesson in `lessons.json` (see "What a lesson looks like"). The drill is generated. The form each one drills is mapped in `build-conjugations.ts`; a few forms the snapshot already teaches as constructions (たら, `n4-907`, whose たら is a fixed word a quiz can blank, and ましょう, `n5-054`) are deliberately NOT duplicated here.

An inflection point is only *teachable* once `conjugations.json` actually carries drill items for it, so the app filters out any that have none rather than serving an ungradable card.

An inflection point is also asked **inside a sentence**. Its mined pool (`compiled/grammar/mined/{id}.json`, see SCHEMA.md) holds corpus sentences that write the form, with the conjugated word marked as the example's `host`, so the app can blank it and give its dictionary form: the bare drill for the first reviews, the sentence after.

### Formations are checked against the conjugator

The drill's answers come from the conjugator, but the formation a learner reads beside it is text, and upstream text was wrong in ways no reader of the JSON would catch: the causative's "Group 1 Verbs: change the last hiragana to ～せる" gives 書せる, never 書かせる. So a lesson's steps name dictionary forms only, and the build computes what each becomes with that conjugator (`src/utils/lessonSteps.ts`), then writes the point's `formation` from the steps. The result is checked too (`src/utils/formationCheck.ts`, run over the raw sources by `scripts/inflection-formations.test.ts`):

- **Every worked example agrees.** Each `X → Y` in the formation must start from a dictionary form, and `Y` must be the point's form of `X` as the conjugator makes it (an accepted alternative counts, as the short causative-passive 待たされる does), or a stem of it, the start of that form (書く → 書き, the stem ます attaches to).
- **Every class is shown.** A verb form shows at least one godan, one ichidan and one irregular verb, an adjective form one adjective of its class. A rule stated only in prose is always backed by an example the check reads.

A formation therefore shows only its own point's form: a comparison with another form belongs in the explanation, not in `→`.

A corrected formation is text for a learner, not an anchor: an inflection point's examples are still located against the formation upstream wrote (`formationToLocate`, D5).

### Building blocks: what a point is made of

Most grammar attaches to a conjugated word, so a point is only learnable once its form is known: ないでください needs the ない-form, ちゃう is てしまう said quickly. Each point names what it is built on (`builtOn`, authored in `data/raw/grammar/building-blocks.json`, D6):

- its **base**, the form it attaches to: `dictionary` for a conjugation made straight from the dictionary form, otherwise the point that teaches the form, taken whole (食べて + いる) or as a stem (食べ + ながら, 書か + ずに);
- its **parts**, the points it is made of beyond that (ばいい is ば and いい).

Every conjugation point has an entry, and the build refuses a teaching order that introduces a point before anything it names. A test reads every example whose host is a verb or an い-adjective and checks that the host is written in one of the point's bases, so a base named by mistake shows up as a sentence that does not use it.

The conjugation drills lean on the same idea from the other side: 帰る, 入る, 走る, 知る and 切る look ichidan and are godan, so every drill that asks godan verbs carries at least two of them (`looksIchidan`).

## What a lesson looks like

The page a learner reads before the first question on a point. The order was settled with the maintainer on 2026-12-22, on a mock-up of the potential form, and every point follows it:

1. **The chapter, on its first point only.** At the very top, above a line: its title, then its `summary`, one or two sentences with an example for each thing the chapter teaches. Never in the middle of the lesson.
2. **The name of the form** (`name`, "Potential form") as the title, and the pattern (Verb える／られる) smaller, under it. A point with no name has its pattern as the title.
3. **The meaning** (`shortExplanation`): one short sentence on what it lets you say. It never shows a form the lesson has not explained yet, unless the example is translated right there.
4. **How to form it** (`steps`): one step per kind of word, each with its rule and its words, the changed ending underlined (書く → 書ける). Then `stepNote`, the question a learner asks next ("Why not 書けられる?"). A construction shows what it starts from (`builtOn`) and its `plainFormation`.
5. **In a sentence**: two or three short examples, the point highlighted. This is the part that shows how the form is used, so no lesson goes without it.
6. **Grammar points with the same meaning**, a section of its own under a line, with its own heading and no box: the points in `family.sameMeaning`, the current one in dark bold text and the others in grey. When they differ in how formal they sound, each says so. When none means the same, the section is "How it differs from similar points", with the `usageNote`.

A related point is not always one with the same meaning: ないでください is in the family of てください, and asks for the opposite. Only `sameMeaning` goes under that heading. Its groups are written by hand in `same-meaning.json`, because nothing else in the data says it: かもしれない (might) and んだって (I heard) are in one family, both marked as differing by how formal they are.

### Plain words

A lesson explains something new, so it never explains it with another new thing. Write as if to someone who has never studied grammar:

- **Say what it does, not what it is called.** "だ means 'is'" teaches. "The plain copula" does not.
- **When it is hard to explain, show it.** One example with its translation is worth more than a definition: 早い, early, becomes 早く起きる, get up early.
- **Compare with English when it helps**: 'quick' becomes 'quickly' by adding '-ly', and 早い becomes 早く.
- **Short sentences, one idea each.** Start with what the learner can already say, then what is new.
- **The names of the forms stay** (て-form, potential form, passive form), because textbooks and teachers use them. The lesson gives the name, then the meaning. Godan and ichidan stay for the same reason, always with example verbs beside them.

The words to avoid, and what to write instead, are listed in `src/utils/plainWords.ts`. `scripts/plain-words.test.ts` refuses them in every text a learner reads, at every level, and checks that every construction has a meaning Gokan wrote, short and with a Japanese example in it (D7, D10).

## Chapter

A run of points meant to be met together, and the unit of the introduction order. 148 of them.

They exist because the upstream data is alphabetical, which is actively hostile: it put seven near-synonymous connectives first and the case particles at positions 40+. Genki reaches は and basic verb conjugation in chapter 3 of 23.

Chapters come from three places:

1. **Hand-written, N5 and N4** (`data/curriculum/chapters.json`, 46 chapters). At these levels points genuinely depend on each other: 「Verb た ことがある」 is unteachable before the た-form. So the sequence is authored by hand.
2. **Generated from families, N3 to N1** (60 chapters). Above N3 points are largely independent idioms with no dependency chain, so the useful thing to do is group each family together and let the lessons do the teaching. The build decides which of these chapters exist. Their titles and introductions are written by hand in `data/curriculum/family-chapters.json` (D11).
3. **Hand-written themes, N3 to N1** (`data/curriculum/themes.json`, 42 chapters) for the points a theme lists, family or not (see "A theme keeps the points it lists" below). These replaced an alphabetical dump that put 42% of the whole dataset into 18 buckets of 20 named "Further N2 patterns (3 of 5)". One bucket held にほかならない, ということ, "whenever", "before" and "based-on" side by side, related only by having adjacent ids. A theme does not claim to sequence its points against each other; it only guarantees the chapter has a subject.

**A chapter's level is its position, not a claim about its contents.** `n5-c17` is an N5 chapter that contains だが (N2) and ものの (N2), because those are register variants of でも, and a register variant adds no new structure. Gating them behind two more JLPT levels would only mean the ladder is never seen whole.

### When a family spans levels: absorb, or level-gate?

A family like *concession* has members at N3, N2 and N1. Two options:

- **Absorb**: one chapter, the whole ladder at once. Ideal, because the ladder is finally visible as a ladder.
- **Level-gate**: one chapter per level. Each sitting stays digestible, but you never see the whole thing, and a lesson can only compare that level's members.

The rule: **absorb a pure register ladder of 6 members or fewer, level-gate everything else.**

- *Pure register* means no member carries a `constraint` axis. A constraint member adds a meaning restriction you can get wrong, and stepping through those one level at a time is exactly what level-gating is for. One constraint member disqualifies the whole family, whatever its size.
- *6 or fewer* because concession absorbed would be 11 forms in one chapter, which is not a chapter, it is a wall.
- The count is over the **whole family**, not just its register members. Splitting a mixed family into an absorbed half and a level-gated half fragments it worse than either rule on its own.

Currently 5 families are absorbed and 65 level-gated. A level-gated family puts the level in its chapter titles (`"N2: Even Though (Although / Despite)"`) so three chapters do not share one name.

### A theme keeps the points it lists

At N3 to N1, an authored theme that lists a point is that point's chapter, even when the point has a family. A generated family chapter only collects the members no theme claims. (Absorbed register ladders, above, still take their members from anywhere: teaching a small ladder whole is a stronger reason than a theme's topic.)

It used to be the other way round, and that was right while families covered a curated few hundred points. Once the family-coverage pass linked nearly every point, "family beats theme" re-cut the 42 themes into dozens of one- and two-point chapters (151 chapters became 197, median size 5 fell to 3), even though the themes already group those same siblings by meaning: "As if, seeming like, putting it on" is the resemblance and pretending families. A family still gives a themed point its related points, its differentiator and its lessons. It just no longer decides the chapter.

### The reference card

A chapter has one page that puts its points side by side: its **reference card** (`data/curriculum/reference-cards.json`), for the start of the chapter and for the chapter's page. A lesson explains one point. The card is where the learner compares them, and comes back to look something up. It is made of up to four kinds of section:

- **`forms`**: a few verbs or adjectives in several forms, one column per conjugation point.
- **`sounds`**: which sound of a godan verb each form uses (書か + ない, 書き + ます, 書け + ば).
- **`choose`**: "Use it for...", one line per point, with a sentence. The sentences are as alike as they can be, so that only the point changes: 窓を開けておく, 窓が開けてある, 窓を開けてしまった.
- **`dialogue`**: the same kind of exchange with a friend, then with a teacher, for the polite speech chapters.

Written by hand, in the same plain words, except the forms, which the conjugator computes. The build refuses a card that names a point not taught yet, and a chapter of 3 points or more with neither a card nor a reason (D12).

## Family

The near-synonym group: points a learner asking "how do I say X?" would be shown together. 123 families covering 668 points, hand-assigned in `data/raw/grammar/formality.json`. Of the 75 points with no family, 38 are conjugation drills and the rest are one-off constructions with no sibling a learner would confuse them with.

Each member carries an **axis**, saying what it adds over its siblings:

| Axis | Means | Consequence |
| --- | --- | --- |
| `register` | Differs only in formality. でも casual, しかし formal, けれども literary. | Safe to teach adjacently across levels. Absorbable. |
| `constraint` | Adds a meaning restriction you can get wrong. おかげで is positive-only, ばかりに negative-only. | Stays level-gated. Needs a lesson. |
| `variant` | No differentiator exists. The siblings are interchangeable. | Gets a note, never a lesson. |

## Lesson

**A family is not a lesson.** The family is "what means roughly this"; the lesson is "what you actually mix up". The causality family has 15 members, and nobody confuses all 15 with each other. So a family is split into lessons of about 5 or 6 points each, and each lesson is a set that genuinely blurs together.

Splitting is also where a too-coarse family gets corrected. The *sequence-then* family lumped そして/それから (and-then) with じゃ/それでは (well then, in that case). Those are two different meanings, and one four-way lesson over them would be incoherent, so そして/それから is its own lesson.

99 lessons across 68 families, plus interchangeable-member notes on 6.

### `taughtInChapterId`

Every lesson is stamped with the chapter of whichever of its points is introduced **last**. That is the earliest moment the lesson is honest: a contrast is only meaningful once every point it names is a real memory.

A lesson is **allowed to span chapters**, and 3 of the 95 do. The から/ので lesson is one: から is introduced in `n5-c16` and ので in `n4-c12`, so it anchors to `n4-c12` and fires there, by which time から has been known for a whole JLPT level.

This was a deliberate decision against the original plan, which assumed a lesson could never span chapters. Enforcing that would have deleted the から/ので lesson, which is the motivating example for the whole feature. What *is* enforced is the rule that actually carries weight:

> A case's `focus` may never be introduced **before** one of its `vs` siblings.

That is a hard build error. It caught five lessons authored backwards.

## Case

One concrete situation inside a lesson. Four fields:

- **`focus`** the point to reach for
- **`vs`** the sibling(s) you would wrongly reach for instead
- **`situation`** when this comes up
- **`guidance`** which one fits, and why the obvious alternative does not

```jsonc
{
  "focus": "n4-110",                    // ので
  "vs": ["n5-073"],                     // から
  "situation": "Explaining or apologising for something (why you were late, why you cannot come).",
  "guidance": "Reach for ので. It frames the reason as a calm explanation of the situation, which sounds considerate and is safe in polite or formal speech. から puts the weight on your reason itself, which in an apology can read as pushing an excuse."
}
```

A case is **directed**: `focus` is the one met later, so the lesson teaches the new thing against the known thing, never the reverse. 138 cases.

---

## Where a learner actually sees this

- **At introduction.** When a point is introduced and it is the `focus` of a case, the app shows that case. It is deferred if any `vs` sibling is not known yet, so the contrast always lands between two real memories.
- **On the family page** (`/grammar/family/:familyId`). Every lesson and case for that family, regardless of what has been introduced. This is where you go back to compare deliberately.
- **In the exercises.** Two facts are computed per example for the cards (SCHEMA.md): `host`, the conjugated word a pattern attaches to, so a card can ask for the form with the marker; and `ruledOut`, the family siblings the sentence excludes by connection, which are the wrong options of the choice card. A sibling excluded by meaning is not marked: that needs an authored claim (a case, or a per-example exclusion).
- **Nowhere else yet.** Chapters are not surfaced in the UI at all: the app reads the flat introduction order and nothing else. `taughtInChapterId` exists so an end-of-chapter review could be built later.

## When there is nothing to teach

Some families are `variant` all the way down. `regardless-a-or-b` is ten near-identical literary "whether A or B" forms that upstream gives one shared usage note to, verbatim.

Those get an **interchangeable note**, not a lesson, and authoring a lesson that names a `variant` point is a build error. The note is the point: a learner who meets the fourth of ten near-identical forms in silence concludes a distinction must exist and goes hunting for one that is not there. Saying "there is no rule here" out loud is more useful than saying nothing.

---

## Known gaps

- **Confusion sets that cross families cannot be expressed.** A lesson lives inside one family. If a learner mixes up それでは (sequence-then) with しかし (contradiction), no lesson can pair them, because they are in different families. This is a real limitation of the model, not an authoring backlog.
- **`axis` is heuristic-seeded and only partly hand-reviewed.** It was seeded from the wording of each point's usage note, which over-assigns `register` to anything whose note happens to mention only formality. The absorb rule is capped at 3 JLPT levels of distance as a guardrail, and points held back by that cap are printed at build time as hand-correction candidates.
- **Lessons cover the worst confusions, not every family.** Since the family-coverage pass nearly every confusable point has a family and a usage note (which is what the quiz card shows), but only 68 of the 123 families have an authored lesson. A family with no lesson still gets its related points and differentiator on the detail page.
- **N2 and N1 lessons say what a point starts from only in their text.** `building-blocks.json` (D6) covers the N5-N3 points.
- **The upstream sentences that stayed were only read for mistakes.** Many are correct but plain or a little stiff. A point's sentences can be replaced as a whole in `overrides.json` (`examples`), as D10 did for the worst ones.
- **The 75 unfamilied points are unfamilied on purpose**: 38 conjugation drills, and one-off constructions (を, ずつ, すぎる, …) with no sibling to confuse them with. A new upstream point with a real sibling should get a family in the same change that adds it.

## Decisions

Dated, as the README's "How decisions are recorded" asks. Earlier choices are described in the sections above. New ones go here.

### D1. The potential is an authored N4 point, and n1-178 is retired onto it (2026-12-21)

The one point teaching the potential form was the upstream `n1-178` (～が Verb られる), in an N1 theme chapter ("Not impossible, not unheard of"), with a usage note calling it "literary". The potential is everyday N4 grammar: Genki II (3rd edition) teaches potential verbs in lesson 13, well before the passive (lesson 21), the causative (22) and the causative-passive (23). It is also the form a learner confuses with exactly those three (書ける, 書かれる, 書かせる), which the N4 chapter `n4-c02` "Potential, passive, causative" teaches without it.

So the potential is now `n4-906`, authored like the other conjugation points (formation, explanations, drilled by the conjugator over godan verbs only, since an ichidan potential is the same string as its passive), first in `n4-c02`, in the `ability` family beside ことができる. `n1-178` is retired onto it in `duplicates.json`, so a learner's progress on it carries over through `aliases.json`.

Rejected: keeping `n1-178` and correcting its level through an override. Its title, formation, explanations and usage note would all have needed replacing, leaving nothing upstream to keep, and it had two examples.

Corrected 2026-12-22: this entry said that the mined sentences every inflection point gets would do for examples. The potential gets none (`build-grammar-sentences.ts` leaves it out, because the tokenizer reads 話せる as a verb of its own), so it shipped with no sentence at all. Its lesson now has four, and the build refuses an authored conjugation point with fewer than two.

### D2. Inflection formations show a worked example for every class, checked against the conjugator (2026-12-21)

See "Formations are checked against the conjugator" above. Measured on the raw sources when the check was added: 31 of the 40 inflection points failed it. None of their worked examples disagreed with the conjugator. Every failure was a class shown only in prose (the causative's 書せる rule, the passive's う-verbs-only rule, the ず-form's missing する → せず), or a worked example that started from a form other than the dictionary form (食べてしまった → 食べちゃった). Each was rewritten (upstream points through `overrides.json`, authored points in `inflection-points.json`).

A stem counts as a worked example (書く → 書き), because a formation often names the stem a suffix attaches to. This is a judgement call: a stem passes if it is the start of the conjugator's form, so a wrong stem (書せ) still fails, but a stem that is too short to teach anything (書) would pass. If one ever shows up, the rule should require a stem to end where the conjugator's stem ends.

### D3. The short causative-passive is offered for godan verbs except those ending in す (2026-12-21)

The conjugator accepted 話さされる as the short causative-passive of 話す. It is not Japanese: the contraction of させられる to される applies to godan verbs whose あ-row is not さ, and Genki II lesson 23 teaches it that way (待たされる, but 話させられる). Ichidan and irregular verbs have only the full form. The conjugator now gives a す-verb the full form only, and `n4-020`'s formation says so.

### D4. An upstream explanation can be overridden (2026-12-21)

`overrides.json` could replace a formation, a title or the examples, but not the explanations. `n4-063` (られる) was explained as "passive or potential", which contradicts D1: the potential is its own point, and `n4-063` is drilled as the passive. Its `shortExplanation` and `longExplanation` are now replaced by Gokan's (the passive, with the ichidan overlap named). Like a formation, an overriding explanation must differ from the upstream text, and it is recorded with source `gokan`.

### D5. An inflection point's examples are located against its upstream formation (2026-12-21)

The pattern matcher finds a point's blank by searching each example for the formation's literal strings. A construction's corrected formation is meant to move its anchor (that is why the 13 corrections before D2 were written), so it is still the one read. The formations D2 rewrote are different: they teach, so they name worked examples and the forms around the point (書かずに, 高くなる and 高くする, "ずに replaces ない"), and the matcher took those for the pattern. Built once that way, 22 examples of 10 points moved. Among them, n3-025's 食べずに寝るのは良くないです blanked the ない of 良くない, n4-005's 明るくします blanked し, and one n4-020 example lost its blank. Stripping the worked examples alone fixed almost none of them, since the prose names forms too.

An inflection point's blank is found by conjugating (`inflectionBlank`), and the formation's literal is only its fallback, so the inflection points keep the formation upstream wrote, and their anchors are what they were. One gain is given up: under the new formation, n4-063's 選ばれました found its passive, which it does not under the upstream one.

### D6. Points name what they are built on, and the teaching order respects it (2026-12-21)

The entries were seeded by measurement, then read one by one: for every N5-N3 construction, the form its examples' host words are in (151 of the 701 constructions have a host), and its formation. Where the two disagreed, the sentence won unless it was a fault of the host's recording. Only points whose base is a form some point teaches got an entry: a construction after a noun or a plain form is built on nothing a learner has to learn first.

- **A chunk is not made of what it looks like.** てもいい (`n4-096`) is taught whole first and ても (`n4-097`) on its own later, so it is not listed as made of ても: its `note` says why. Three notes like it explain the entries a reader would question (`n4-025` たほうがいい also takes the ない-form, because ないほうがいい was merged into it).
- **A verb derived from the host carries the base too.** 行われている is the て-form of the passive of 行う: the host is recorded as 行う, the base applies to 行われる. The check accepts any base of the host's causative, passive, potential or causative-passive.
- **Bases can be several.** ても follows 食べて, 高くて and 書かなくて, so its base lists the て-forms of the verb, the adjective and the negative.
- **Conjugation points are not checked against their hosts.** Their own host is in their own form (させる, 食べちゃった), which is not spelled from the base. The drill and the formation check (D2) cover them.
- **One example is excused**, 雨が降り始めたとたん, whose host is recorded as 降る for the compound 降り始める. It is listed in the test with that reason, and the test fails once the sentence is gone.

The first build against the chapters as they were found four points introduced before their base. Each moved, and each move matches the order textbooks use (Genki I teaches the short forms and ないでください together, in lesson 8, two lessons after the て-form):

- `n5-050` ないでください left the て-form chapter for the end of `n5-c27`, after the plain negative.
- `n4-051` ないことにする and `n4-052` ないことになる follow ることにする and ることになる, in one chapter `n4-c16`.
- `n4-c11` "Quoting and embedding" (と思う) now comes before `n4-c09` "Intention and purpose" (ようと思う).

### D7. Lessons are written in plain words, and a check refuses the others (2026-12-22)

The maintainer never understood what a "copula" is from the lessons, and expected most learners not to either: "The plain copula." reads as noise. The rule is in "Plain words" above. Every conjugation lesson and every N5 and N4 chapter introduction was rewritten to it, with the N3 themes, and so was every N5-N3 explanation, usage note, family name and contrast case that used one of the words now refused.

The conjugation lessons moved to one file, `lessons.json`, with their steps as data. Before, a rule was a paragraph of up to 346 characters covering three kinds of verbs at once. The formation text is now written from the steps, so `overrides.json` can no longer hold a conjugation point's text.

- **The sentences of the 27 authored conjugation points are Gokan's own**, short and with everyday words. Sentences from the corpus were tried first. Too many had a loose translation ("A Mr Smith came to see you" for スミスさんが来ました) or a word harder than the form.
- **Kept: godan and ichidan.** "う-verbs and る-verbs" looks simpler, and is wrong for the verbs that matter most here (帰る ends in る and is godan).

### D8. たら, なら, させてください and ことだ (2026-12-22)

- **たら (`n4-907`) and なら (`n4-908`) are new points**, in `authored-points.json`. The snapshot teaches only what is built on them (たらいい, もしも～なら). Genki II (3rd edition) teaches なら in lesson 13 and たら in lesson 17. They follow ば in `n4-c19`, and たらいい, たらどうですか and たらいかがですか are now built on たら.
- **The upstream `n3-027` (させてください) is folded into `n4-080`, not `n5-049`.** As a contrast inside てください, it put three causative sentences (帰らせてください) in an N5 lesson, an entire level before the causative. `n4-080` teaches exactly that pattern.
- **ことだ (`n3-016`) follows the dictionary form or the ない-form.** Upstream said the ます-stem, and none of its examples does that.
- **ことができる (`n5-059`) is marked formal**, as the potential's own note says. Both were neutral.

### D9. The formation a learner reads is written in plain words, and 38 were corrected (2026-12-22)

A construction's `formation` is parsed by the pattern matcher and the sentence miner, in the many spellings upstream used for one form (Verb-ますstem, Verb-stem, Verb-masu-stem). `src/utils/plainFormation.ts` writes it once more for a learner, with one spelling for each form (Verb (without ます)), as the prose field `plainFormation`. The template itself is left alone.

Reading all of the N5-N3 ones for that showed that many taught something nobody says: 静かだかもしれない, 降りでしょう, したたらいい. 38 are corrected in `overrides.json`, each with its reason, and five example sentences that made the same mistakes are removed (彼女は医者だらしい).

### D10. Every construction's lesson was rewritten, at every level (2026-12-22)

D7 made the conjugation lessons plain. The constructions still opened with an imported line ("Express a reason or a cause for something"). All of them now have a meaning, an explanation and, where they have near-synonyms, a "how it differs" note written by Gokan in `overrides.json` and `formality.json`:

- **The meaning** says what it means in a few English words, then shows one short sentence with its translation. At most 150 characters.
- **The explanation** says how to attach it, where a learner will meet it (with friends, at work, in novels), and the mistake to avoid, each with an example. For the rarest N1 points it says plainly that reading them is enough.
- **The note** puts the point beside the one it is most confused with, with an example of each.

Reading every pattern against its sentences, as D9 did for N5-N3, found the same kind of mistakes in N2 and N1: 見た以来, 行くざるを得ない, 学生の以上. 109 formations were corrected, about 100 sentences that are not correct Japanese were removed, and 62 points whose imported sentences were mostly wrong got new ones (219 sentences by Gokan). Each entry's `note` says why.

- **A corrected formation also moves the quiz's blank**, because the matcher reads it. Every changed point was located before and after. Where plain wording made the blank worse, the wording follows the matcher: `Verb ～うが` and not `Verb-volitional form + が` (which took the が of バスが), `どこ + Particle` and not each particle spelled out (which blanked どこに, not どこ).

### D11. Every chapter opens with words written for it (2026-12-22)

A family chapter's title and introduction were made by the build: "N2: Conditional (If / Assuming That)", then "3 ways to say this at N2. You will meet others at other levels". A learner meets them at the top of a lesson, and they say nothing about what is coming. The 60 family chapters now have their own title and introduction, with an example or two taken from their lessons, and the 31 N2 and N1 themes were rewritten the same way.

The level left the titles, because each chapter now has its own ("Instead of", "It depends"). The build stops when a family chapter has no words, or when words have no chapter, so a new upstream point that makes a new chapter needs its introduction in the same change.

### D12. A chapter that compares has a reference card (2026-12-22)

gokan-srs#361 asked for a card "for every chapter that inflects or contrasts". 114 of the 148 chapters have one.

- **From 3 points on, a chapter has a card or a written reason not to.** With 2 points, each lesson's "how it differs" already puts the two side by side, so a card would repeat it. One chapter of 2 points has one all the same, because learners mix its two up so often (たことがある and ことがある). 4 larger chapters have none: their points have nothing in common.
- **A card compares what a learner mixes up, not every point of the chapter.** A theme gathers points around a subject, so its card often has two or three small tables and leaves out a point that resembles none.
- **No made-up differences.** The first draft said that ともなく is for the eyes and ともなしに for the ears. They mean the same. A table that puts points of axis `variant` side by side must now say in its note that they do not differ, or the build stops. For the points of one group in `same-meaning.json`, only how formal they are, or what they attach to, may differ: no check can tell, so a reviewer reads those rows.
- **Most sentences are the lessons' own** (the example in each point's meaning). About 100 are new, written so that the lines of a table can be compared.
- **The causative-passive is shown in its short form** (書かされる), the one people say, as Genki II lesson 23 does (待たされる). The note gives the long one.

## Where each thing is authored

| File | Hand-written? | What it holds |
| --- | --- | --- |
| `data/curriculum/chapters.json` | yes | The N5/N4 chapter spine |
| `data/curriculum/themes.json` | yes | N3-N1 thematic chapters; a theme keeps every point it lists |
| `data/curriculum/family-chapters.json` | yes | The title and introduction of each family chapter (D11) |
| `data/curriculum/reference-cards.json` | yes | The reference card of each chapter (D12) |
| `data/raw/grammar/formality.json` | yes | Family, axis, register and usage note per point |
| `data/raw/grammar/contrasts.json` | yes | Lessons and cases |
| `data/raw/grammar/variants.json` | yes | Which points are realizations of another |
| `data/raw/grammar/duplicates.json` | yes | Which points are dropped as duplicates (retired, aliased to a canonical) |
| `data/raw/grammar/lessons.json` | yes | The lesson of every conjugation point: name, meaning, steps, sentences (D7) |
| `data/raw/grammar/inflection-points.json` | yes | Which conjugation points are authored: level, pattern, what each derives |
| `data/raw/grammar/same-meaning.json` | yes | Which points mean the same, so a lesson lists them together |
| `data/raw/grammar/authored-points.json` | yes | Authored constructions the snapshot lacks (たら, なら, D8) |
| `data/raw/grammar/overrides.json` | yes | Corrections to upstream points: formation, explanations, title, examples |
| `data/raw/grammar/building-blocks.json` | yes | What each point is built on: its base form, its parts (D6) |
| `src/utils/buildingBlocks.ts` | code | Checks the building blocks: ids, the teaching order, the examples' hosts |
| `src/utils/conjugator.ts` | code | The conjugation engine: dictionary form + class -> any form |
| `src/utils/lessonSteps.ts` | code | Computes what each word of a step becomes, and writes the formation from the steps |
| `src/utils/referenceCards.ts` | code | Checks the reference cards and computes their forms |
| `src/utils/plainFormation.ts` | code | A construction's formation in plain words, for a lesson to show |
| `src/utils/plainWords.ts` | code | The words a lesson never uses, and what to write instead |
| `src/utils/formationCheck.ts` | code | Checks every inflection formation's worked examples against the conjugator |
| `compiled/grammar/index/teaching-order.json` | generated | The chapters and the flat order |
| `compiled/grammar/index/reference-cards.json` | generated | The reference cards, their forms computed and their sentences split into words |
| `compiled/grammar/conjugations.json` | generated | Drill items per inflection point, computed by the conjugator |
| `compiled/grammar/index/contrasts.json` | generated | Lessons, validated and anchored |
| `compiled/grammar/index/variant-groups.json` | generated | Each canonical's realizations, for card rotation |
| `compiled/grammar/index/aliases.json` | generated | Retired/duplicate id → canonical, for progress migration |
| `docs/CURRICULUM.md` | generated | The full readable inventory |
