/**
 * A construction's formation as a learner reads it. The formation itself is a template that the
 * pattern matcher and the sentence miner parse ("Verb-ますstem + にくい"), in the many spellings
 * its source used, so it is never reworded: this writes the same template with one spelling for
 * each form, and in plain words (docs/GRAMMAR_TEACHING_MODEL.md, D7).
 */

/** What follows "Verb": the source's spellings of each form, longest first, and how a lesson says it. */
const VERB_FORMS: [spelling: string, plain: string][] = [
    ['potential[- ]negative(?: form)?', "Verb (can't do)"],
    ['(?:ない|negative)[- ]?(?:form)?[- ]?stem|ない[- ]form \\(without ない\\)', 'Verb ない-form (without ない)'],
    ['causative(?: form)?', 'Verb (させる form)'],
    ['volitional(?: form)?|う stem', 'Verb (volitional form)'],
    ['(?:ます|masu)[- ]?stem|stem', 'Verb (without ます)'],
    ['(?:casual[- ])?past(?: form)?|[たt]a?(?:[- ]?form)?(?![a-zぁ-ん])', 'Verb た-form'],
    ['(?:casual[, ]+)?non-past|dictionary(?: form)?|る(?: form)?(?![ぁ-ん])', 'Verb (dictionary form)'],
    ['(?:negative|negation|ない)(?:[- ]?form)?(?![ぁ-ん])', 'Verb ない-form'],
    ['(?:て|te)(?:[- ]?form)?(?![a-zぁ-ん])', 'Verb て-form'],
    ['ば(?:[- ]?form)?(?![ぁ-ん])', 'Verb ば-form'],
    ['ます[- ]?form', 'Verb ます-form'],
    ['casual(?: form)?', 'Verb (casual form)'],
];

const ADJECTIVE_FORMS: [spelling: string, plain: string][] = [
    ['(?:negative|negation)(?: form)?', ' (negative)'],
    ['casual[- ]past(?: form)?', ' (past)'],
    ['casual(?: form)?', ' (casual form)'],
    ['(?:て|te)[- ]?form', ' て-form'],
    ['ば[- ]?form', ' ば-form'],
];

export function plainFormation(formation: string): string {
    let text = formation;
    for (const [spelling, plain] of VERB_FORMS) text = text.replace(new RegExp(`\\bverb[- ](?:${spelling})`, 'gi'), plain);
    for (const [spelling, plain] of ADJECTIVE_FORMS) text = text.replace(new RegExp(`(?<=Adjective)-(?:${spelling})`, 'gi'), plain);
    return text
        .replace(/\bVerb \((?:ます|masu)[- ]stem\)/g, 'Verb (without ます)')
        .replace(/(い|な)-?Adjective（(?:語幹|連用形)）/g, '$1-Adjective')
        .replace(/\b(i-|い-|な-)?(Adjective|adjective) stems?\b/g, (_, kind: string | undefined, word: string) => `${kind ?? ''}${word} (without ${kind === 'な-' ? 'な' : 'い'})`)
        .replace(/(い-|な-)Adjective stems?\b/g, (_, kind: string) => `${kind}Adjective (without ${kind[0]})`)
        .replace(/Verb \(casual form\) \(non-past\)|Verb \(casual form\) \(dictionary form\)/g, 'Verb (dictionary form)')
        .replace(/Verb \(casual form\) \(negative\)/g, 'Verb ない-form')
        .replace(/\bnon-past\b/g, 'dictionary form')
        .replace(/\bClause\b/g, 'Sentence')
        .replace(/\bclause\b/g, 'sentence')
        .replace(/\bPredicate\b/g, 'Description')
        .replace(/\bnominalized verb\b/g, 'verb + の');
}
