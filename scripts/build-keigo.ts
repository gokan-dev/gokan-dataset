import fs from 'fs';
import path from 'path';
import type { KeigoEntry, KeigoForms, KeigoKind, KeigoKindLink, KeigoLink } from '../src/models/keigo.model';
import type { SynonymForms } from '../src/models/synonym.model';
import type { Vocabulary } from '../src/models/vocabulary.model';
import { jmdictSenses } from '../src/text/jmdict';
import { nuanceHeadword, synonymForms } from './build-synonyms';

/**
 * The keigo map (gokan-dataset#69): which words are keigo, in which senses, of which kind, and the
 * plain words they stand for, written onto each word's core vocab file:
 *
 *   - `keigo` on a keigo word: its entries, each naming its own senses, its kind and its plain
 *     words (いらっしゃる: いる, 行く, 来る) or the other side of a pair (母 / お母さん);
 *   - `keigoForms` on a plain word: the reverse, its keigo forms by the senses they stand for.
 *
 * Every link embeds the other word's answerable forms (`w`, `r`, `pos`, `u`, as a near-synonym
 * does), so an app grading a typed plain word for a keigo card never fetches another file. A plain
 * link also lists the plain word's other keigo forms (`others`: おる's link to いる names
 * いらっしゃる), so the same card tells the wrong register from a plain miss.
 *
 * SOURCE is the hand-authored data/raw/vocab/keigo.json (drafted from JMdict's tags, then read by
 * a person). JMdict's per-sense register tags (`hon`, `hum`, `pol` in `misc.rawTags`) are the
 * seed and the cross-check, not the map: they link nothing, a few come from a rare reading or a
 * merged homograph (気持ち "gratitude" is `hum`), and `pol` mixes teineigo with the お of お茶.
 * So every tagged sense of every word is either in an entry or in the file's `notKeigo` list,
 * with why, and the build fails on one that is neither: a word cannot silently fall out of the
 * map when JMdict or the merging moves a sense.
 *
 * SENSES are indices into a word's JMdict senses in its English text, in order (`jmdictSenses`,
 * the `senses` an app's English view of the word lists), the same on both sides of a link.
 *
 * Language-neutral (kinds, ids, sense indices, Japanese forms), so it is core data, not text.
 *
 * Run: `bun run build:data` runs it after build:synonyms (it reads and rewrites the assembled vocab
 * files). Pure helpers are exported for build-keigo.test.ts.
 */

const VOCAB_DIR = './build/assembled/vocab';
export const KEIGO_PATH = './data/raw/vocab/keigo.json';
/** The language whose JMdict senses the indices count: the one every app shows. */
const SENSES_LANG = 'en';

export const KEIGO_KINDS: readonly KeigoKind[] = ['sonkeigo', 'kenjougo', 'teineigo', 'bikago'];
/** JMdict's register tags this map accounts for, sense by sense. */
export const KEIGO_TAGS: ReadonlySet<string> = new Set(['hon', 'hum', 'pol']);

/** Another word as keigo.json names it: `word` is its headword, checked, so a link never drifts onto another word. */
export interface RawKeigoLink {
    id: string;
    word: string;
    senses: number[];
}

export interface RawKeigoEntry extends RawKeigoLink {
    kind: KeigoKind;
    plain?: RawKeigoLink[];
    /** Declared on both sides: the build checks each side lists the other. */
    pair?: RawKeigoLink[];
}

/** Senses JMdict tags that are not keigo in a learner's sense, each with the reason. */
export interface RawNotKeigo extends RawKeigoLink {
    why: string;
}

export interface RawKeigo {
    entries: RawKeigoEntry[];
    notKeigo: RawNotKeigo[];
}

/** What the map reads of a word. */
export interface KeigoWord {
    headword: string;
    forms: Omit<SynonymForms, 'f'>;
    /** Each of its senses' JMdict tags, in order. */
    senses: { tags: string[] }[];
}

export interface WordKeigo {
    keigo?: KeigoEntry[];
    keigoForms?: KeigoForms[];
}

/** Every word id keigo.json names: build-data keeps these words even when nothing else would (お目にかける). */
export function keigoWordIds(raw: RawKeigo): Set<string> {
    const ids = new Set<string>();
    for (const e of raw.entries) {
        ids.add(e.id);
        for (const l of [...(e.plain ?? []), ...(e.pair ?? [])]) ids.add(l.id);
    }
    for (const n of raw.notKeigo) ids.add(n.id);
    return ids;
}

/** keigo.json as it is on disk, or no entries when there is none yet. */
export function readKeigo(file = KEIGO_PATH): RawKeigo {
    // The repository's own hand-authored file, in the shape above; buildKeigo checks every value.
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) as RawKeigo : { entries: [], notKeigo: [] };
}

const sameSenses = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((n, i) => n === b[i]);
const kindOrder = (k: KeigoKind) => KEIGO_KINDS.indexOf(k);

/**
 * The map, per word id, from keigo.json and the words it names. Throws, listing every problem, on
 * a file the build would otherwise ship wrong: an id that is no compiled word or a `word` that is
 * not its headword, senses empty, unsorted, repeated or out of range, an unknown kind, a word
 * linked to itself, one sense given the same kind twice or both mapped and not keigo, a pair one
 * side of which does not list the other, and a JMdict `hon`, `hum` or `pol` sense on any word that
 * is neither mapped nor listed not keigo.
 */
export function buildKeigo(raw: RawKeigo, words: ReadonlyMap<string, KeigoWord>): Map<string, WordKeigo> {
    const problems: string[] = [];
    const name = (l: RawKeigoLink) => `${l.word} ${l.id}${JSON.stringify(l.senses)}`;
    const checkLink = (l: RawKeigoLink, where: string): boolean => {
        const word = words.get(l.id);
        if (!word) {
            problems.push(`${where}: ${l.word} ${l.id} is not a compiled word`);
            return false;
        }
        if (word.headword !== l.word) problems.push(`${where}: ${l.id} is ${word.headword}, not ${l.word}`);
        const sorted = l.senses.every((n, i) => i === 0 || n > l.senses[i - 1]);
        if (l.senses.length === 0 || !sorted) problems.push(`${where}: ${name(l)} needs its senses listed once each, in order`);
        for (const n of l.senses) {
            if (!Number.isInteger(n) || n < 0 || n >= word.senses.length) problems.push(`${where}: ${l.word} has no sense ${n} (it has ${word.senses.length})`);
        }
        return true;
    };

    // Which senses each word has mapped (by kind) and listed not keigo.
    const mapped = new Map<string, Map<number, Set<KeigoKind>>>();
    const notKeigo = new Map<string, Set<number>>();
    const entryOn = (id: string, senses: readonly number[]) => raw.entries.find(e => e.id === id && sameSenses(e.senses, senses));

    for (const e of raw.entries) {
        const where = `entry ${name(e)}`;
        if (!checkLink(e, where)) continue;
        if (!KEIGO_KINDS.includes(e.kind)) problems.push(`${where}: unknown kind ${e.kind}`);
        const bySense = mapped.get(e.id) ?? new Map<number, Set<KeigoKind>>();
        mapped.set(e.id, bySense);
        for (const n of e.senses) {
            const kinds = bySense.get(n) ?? new Set<KeigoKind>();
            if (kinds.has(e.kind)) problems.push(`${where}: sense ${n} is ${e.kind} in two entries`);
            kinds.add(e.kind);
            bySense.set(n, kinds);
        }
        for (const [list, links] of [['plain', e.plain ?? []], ['pair', e.pair ?? []]] as const) {
            const seen = new Set<string>();
            for (const l of links) {
                const at = `${where}, ${list} ${name(l)}`;
                checkLink(l, at);
                if (l.id === e.id) problems.push(`${at}: a word is not its own ${list} word`);
                if (seen.has(l.id)) problems.push(`${at}: listed twice`);
                seen.add(l.id);
            }
        }
        for (const l of e.pair ?? []) {
            const other = entryOn(l.id, l.senses);
            if (!other) problems.push(`${where}: pairs ${name(l)}, which has no entry on those senses`);
            else if (!(other.pair ?? []).some(p => p.id === e.id && sameSenses(p.senses, e.senses))) problems.push(`${where}: pairs ${name(l)}, which does not pair it back`);
        }
    }
    for (const n of raw.notKeigo) {
        const where = `notKeigo ${name(n)}`;
        if (!checkLink(n, where)) continue;
        if (n.why.trim() === '') problems.push(`${where}: says no why`);
        const set = notKeigo.get(n.id) ?? new Set<number>();
        for (const s of n.senses) {
            if (mapped.get(n.id)?.has(s)) problems.push(`${where}: sense ${s} is also mapped`);
            set.add(s);
        }
        notKeigo.set(n.id, set);
    }
    for (const [id, word] of words) {
        word.senses.forEach((sense, n) => {
            const tags = sense.tags.filter(t => KEIGO_TAGS.has(t));
            if (tags.length === 0 || mapped.get(id)?.has(n) || notKeigo.get(id)?.has(n)) return;
            problems.push(`${word.headword} ${id} sense ${n} is tagged ${tags.join(', ')} and neither mapped nor listed not keigo`);
        });
    }
    if (problems.length > 0) throw new Error(`${KEIGO_PATH}:\n  ${problems.join('\n  ')}`);

    const link = (l: RawKeigoLink): KeigoLink => ({ id: l.id, senses: l.senses, ...words.get(l.id)!.forms });
    const kindLink = (l: RawKeigoLink, kind: KeigoKind): KeigoKindLink => ({ id: l.id, senses: l.senses, kind, ...words.get(l.id)!.forms });
    const kindOf = (l: RawKeigoLink): KeigoKind => entryOn(l.id, l.senses)!.kind;
    const byId = new Map<string, WordKeigo>();
    const of = (id: string) => byId.get(id) ?? byId.set(id, {}).get(id)!;
    for (const e of raw.entries) {
        const entry: KeigoEntry = { senses: e.senses, kind: e.kind };
        if (e.plain?.length) entry.plain = e.plain.map(link);
        if (e.pair?.length) entry.pair = e.pair.map(l => kindLink(l, kindOf(l)));
        (of(e.id).keigo ??= []).push(entry);
        for (const l of e.plain ?? []) {
            const groups = (of(l.id).keigoForms ??= []);
            let group = groups.find(g => sameSenses(g.senses, l.senses));
            if (!group) groups.push(group = { senses: l.senses, forms: [] });
            group.forms.push(kindLink(e, e.kind));
        }
    }
    // A stable order, whatever the file's: by first sense, then kind, then id.
    const bySenses = (a: { senses: number[] }, b: { senses: number[] }) => a.senses[0] - b.senses[0] || a.senses.length - b.senses.length;
    const byKind = (a: KeigoKindLink, b: KeigoKindLink) => kindOrder(a.kind) - kindOrder(b.kind) || a.id.localeCompare(b.id) || a.senses[0] - b.senses[0];
    for (const w of byId.values()) {
        w.keigo?.sort((a, b) => bySenses(a, b) || kindOrder(a.kind) - kindOrder(b.kind));
        w.keigoForms?.sort(bySenses);
        for (const g of w.keigoForms ?? []) g.forms.sort(byKind);
    }
    // Each plain link carries the plain word's other keigo forms on any of the linked senses (the
    // entry's own word left out), once all of them are known.
    for (const [id, w] of byId) {
        for (const entry of w.keigo ?? []) {
            for (const l of entry.plain ?? []) {
                const others = new Map<string, KeigoKindLink>();
                for (const g of byId.get(l.id)?.keigoForms ?? []) {
                    if (!g.senses.some(n => l.senses.includes(n))) continue;
                    for (const f of g.forms) if (f.id !== id) others.set(`${f.id} ${f.kind} ${f.senses.join(',')}`, f);
                }
                if (others.size > 0) l.others = [...others.values()].sort(byKind);
            }
        }
    }
    return byId;
}

/** What the map reads of an assembled vocab file. */
export function keigoWord(v: Vocabulary): KeigoWord {
    // synonymForms never sets `f` (build-synonyms adds the rank itself): these are a word's forms alone.
    const forms = synonymForms(v);
    return {
        headword: nuanceHeadword(forms),
        forms,
        senses: jmdictSenses(v.text, SENSES_LANG).map(s => ({ tags: s.misc.rawTags })),
    };
}

function main() {
    console.log('🙇 Building the keigo map...');
    const files = fs.readdirSync(VOCAB_DIR).filter(f => f.endsWith('.json')).sort();
    const vocab = new Map<string, Vocabulary>();
    const words = new Map<string, KeigoWord>();
    for (const file of files) {
        // Output of this repository's own build-data stage, already typed by it.
        const v = JSON.parse(fs.readFileSync(path.join(VOCAB_DIR, file), 'utf-8')) as Vocabulary;
        vocab.set(v.id, v);
        words.set(v.id, keigoWord(v));
    }
    const raw = readKeigo();
    const map = buildKeigo(raw, words);

    // Write each word's fields, set or cleared, skipping files whose value is already right so an
    // unchanged rebuild touches nothing.
    let written = 0;
    for (const [id, v] of vocab) {
        const next = map.get(id) ?? {};
        if (JSON.stringify(v.keigo ?? null) === JSON.stringify(next.keigo ?? null)
            && JSON.stringify(v.keigoForms ?? null) === JSON.stringify(next.keigoForms ?? null)) continue;
        if (next.keigo) v.keigo = next.keigo; else delete v.keigo;
        if (next.keigoForms) v.keigoForms = next.keigoForms; else delete v.keigoForms;
        fs.writeFileSync(path.join(VOCAB_DIR, `${id}.json`), JSON.stringify(v));
        written++;
    }

    const entries = [...map.values()].flatMap(w => w.keigo ?? []);
    const counts = KEIGO_KINDS.map(k => `${k} ${new Set([...map].filter(([, w]) => w.keigo?.some(e => e.kind === k)).map(([id]) => id)).size}`);
    console.log(`✅ Keigo map embedded into compiled vocab files`);
    console.log(`   - Entries: ${entries.length}, on ${[...map.values()].filter(w => w.keigo).length} words (${counts.join(', ')})`);
    console.log(`   - Plain words with keigo forms: ${[...map.values()].filter(w => w.keigoForms).length}`);
    console.log(`   - Senses listed not keigo: ${raw.notKeigo.reduce((n, x) => n + x.senses.length, 0)}`);
    console.log(`   - Vocab files rewritten: ${written}`);
}

if (import.meta.main) {
    try {
        main();
    } catch (err) {
        console.error(err instanceof Error ? err.message : err);
        process.exit(1);
    }
}
