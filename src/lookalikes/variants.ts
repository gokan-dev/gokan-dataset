// Variant forms: one character drawn two ways (頬 / 頰, 繋 / 繫, 呑 / 吞). They score as the closest
// look-alikes of all, but there is nothing to tell apart, so they are never listed (D14).
//
// Two sources, both already used by the dataset:
//   - KANJIDIC2's variant cross-references, resolved through the codes that name one character
//     (JIS X 0208, 0212, 0213 and UCS). Dictionary numbers (Nelson, De Roo, O'Neill...) are not
//     used: several kanji share one dictionary entry (己, 已 and 巳 share a Nelson number), and
//     resolving through them would drop real look-alikes.
//   - Unihan's Japanese new and old forms, z-variants and semantic variants.
import { UNIHAN_VARIANT_FIELDS, VARIANT_CODE_TYPES } from './config';

interface CodeRef { type: string; value: string }
export interface KanjidicVariantEntry {
    literal: string;
    codepoints: CodeRef[];
    misc: { variants: CodeRef[] };
}

/** An unordered pair of characters as one string, the lower code point first. */
export const pairKey = (a: string, b: string): string => (a < b ? a + b : b + a);

export function kanjidicVariantPairs(entries: readonly KanjidicVariantEntry[]): Set<string> {
    const types = new Set<string>(VARIANT_CODE_TYPES);
    const byCode = new Map<string, string>();
    for (const e of entries) for (const c of e.codepoints) if (types.has(c.type)) byCode.set(`${c.type}:${c.value.toLowerCase()}`, e.literal);
    const pairs = new Set<string>();
    for (const e of entries) {
        for (const v of e.misc.variants) {
            if (!types.has(v.type)) continue;
            const other = byCode.get(`${v.type}:${v.value.toLowerCase()}`);
            if (other && other !== e.literal) pairs.add(pairKey(e.literal, other));
        }
    }
    return pairs;
}

/** Unihan_Variants.txt lines: `U+5451<TAB>kSemanticVariant<TAB>U+541E<kMatthews U+...`. */
export function unihanVariantPairs(lines: readonly string[]): Set<string> {
    const fields = new Set<string>(UNIHAN_VARIANT_FIELDS);
    const cp = (s: string): string => String.fromCodePoint(parseInt(s.slice(2), 16));
    const pairs = new Set<string>();
    for (const line of lines) {
        if (!line.startsWith('U+')) continue;
        const [from, field, values] = line.split('\t');
        if (!fields.has(field) || !values) continue;
        for (const v of values.split(' ')) {
            const to = v.split('<')[0];
            if (!to.startsWith('U+')) continue;
            const a = cp(from), b = cp(to);
            if (a !== b) pairs.add(pairKey(a, b));
        }
    }
    return pairs;
}

/** data/raw/kanji/variants-extra.json: pairs the sources miss. A pair must name two characters, with a reason. */
export function extraVariantPairs(file: { pairs: { pair: string; why: string }[] }): Set<string> {
    const pairs = new Set<string>();
    for (const { pair, why } of file.pairs) {
        const [a, b, ...rest] = [...pair];
        if (!a || !b || rest.length || a === b || !why.trim()) throw new Error(`variants-extra.json: "${pair}" must be two different characters, with a reason`);
        pairs.add(pairKey(a, b));
    }
    return pairs;
}
