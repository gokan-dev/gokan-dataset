/**
 * The words a lesson never uses (docs/GRAMMAR_TEACHING_MODEL.md, "Plain words", D7). A learner who
 * meets an idea for the first time should not have to learn the grammarian's name for it as well:
 * "だ means 'is'" teaches, "the plain copula" does not. Each entry says what to write instead.
 *
 * Checked over every text Gokan wrote for a learner, and over all N5-N3 text whoever wrote it
 * (scripts/plain-words.test.ts). Names of the forms taught (potential, passive, volitional form)
 * stay: a lesson says what the form is called, then what it means.
 */
export const HARD_WORDS: readonly [pattern: RegExp, instead: string][] = [
    [/\bcopulas?\b/i, "'is' (だ / です)"],
    [/\binflect(?:s|ed|ing|ion|ions)?\b/i, 'change, change its ending'],
    [/\bconjugat(?:e|es|ed|ing|ion|ions)\b/i, 'change, or "take the て-form"'],
    [/\bnominali[sz]\w*/i, 'turn into a noun, with an example'],
    [/\bdesiderative\b/i, 'want to'],
    [/\bpredicates?\b/i, 'the verb or adjective'],
    [/\bnon-past\b/i, 'now or later'],
    [/\bregisters?\b/i, 'how formal it sounds'],
    [/\bhypothetical(?:s|ly)?\b/i, 'an imagined situation, if'],
    [/\badverbial(?:ly)?\b/i, 'says how, with an example'],
    [/\battributive\b/i, 'goes before a noun'],
    [/\bauxiliar(?:y|ies)\b/i, 'a verb added after'],
    [/\bconcessi(?:on|ve)\b/i, 'even though'],
    [/\bcontrastive\b/i, 'but'],
    [/\bconnectives?\b/i, 'a word that joins sentences'],
    [/\bconjunctions?\b/i, 'a word that joins sentences'],
    [/\bpresuppos\w*/i, 'needs, starts from'],
    [/\brendaku\b/i, 'said with a softer sound'],
    [/\bclauses?\b/i, 'sentence, part of the sentence'],
    [/\bstems?\b/i, 'the ます-form without ます'],
    [/\b(?:suffix|prefix)(?:es)?\b/i, 'an ending, a beginning'],
    [/\bprovisional\b/i, 'if'],
    [/\bhearsay\b/i, 'something you heard'],
    [/\b(?:un)?contract(?:ion|ions|ed)\b/i, 'short for, said quickly'],
    [/\bhonorifics?\b/i, "raises the other person's action"],
    [/\bhumble\b/i, 'lowers your own action'],
    [/\bvolitional\b(?! form)/i, 'volitional form (its name), or an example'],
    [/\b(?:in)?transitive\b/i, 'show the pair of verbs'],
    [/\bbenefactive\b/i, 'for someone'],
    [/\binterrogative\b/i, 'question'],
    [/\bsuperlative\b/i, 'the most'],
    [/\bapposition\b/i, 'show an example'],
    [/\beuphon\w*/i, 'sound change, with an example'],
    [/連用形|未然形|意向形|命令形|音便/, 'the form by its example (ます-form)'],
];

/** The hard words a text uses, as messages saying what to write instead; empty when it is plain. */
export function hardWordsIn(text: string): string[] {
    return HARD_WORDS.flatMap(([pattern, instead]) => {
        const found = text.match(pattern);
        return found ? [`"${found[0]}": write ${instead}`] : [];
    });
}
