import fs from 'fs';
import path from 'path';
import { gunzipSync } from 'zlib';
import { EXTRA_VARIANTS_PATH, KANJIDIC_PATH, KANJIVG_PATH, UNIHAN_VARIANTS_PATH } from '../src/lookalikes/config';
import { parseKanjiVg } from '../src/lookalikes/kanjivg';
import { kanjiPairs, type KanjiInput, type KanjiPair } from '../src/lookalikes/pairs';
import { extraVariantPairs, kanjidicVariantPairs, unihanVariantPairs, type KanjidicVariantEntry } from '../src/lookalikes/variants';
import { wordPairs, type WordInput, type WordPair } from '../src/lookalikes/words';
import type { Kanji } from '../src/models/kanji.model';
import type { KanjiLookalike, VocabLookalike } from '../src/models/lookalike.model';
import type { Vocabulary } from '../src/models/vocabulary.model';

/**
 * Look-alikes (docs/LOOKALIKES.md; gokan-dataset#76): the kanji and words that look like each
 * kanji and word, written onto its core file as `lookalikes`, each entry with two scores, `look`
 * and `mixup` (D13), sorted by mixup. Absent when nothing qualifies.
 *
 * Reads KanjiVG (stroke types, paths and parts), KANJIDIC2, Unihan and
 * data/raw/kanji/variants-extra.json (variant forms, never listed), and the assembled kanji (on readings, English meaning labels, newspaper rank) and
 * vocabulary (written form, reading, parts of speech, frequency, near-synonyms). The rule and its
 * evidence are in docs/LOOKALIKES.md; every threshold and weight is in src/lookalikes/config.ts.
 *
 * Language-neutral data (characters, forms, scores), so it is core data, not text. Two inputs are
 * English-derived and only weigh in `mixup`, flagged on the entry: a shared KANJIDIC2 meaning
 * label (`sharedMeaning`) and listed near-synonyms (`synonyms`).
 *
 * Run: `bun run build:data` runs it after build:keigo (it reads and rewrites the assembled kanji
 * and vocab files).
 */

const KANJI_DIR = './build/assembled/kanji';
const KANJI_LIST = './build/assembled/kanji.json';
const VOCAB_DIR = './build/assembled/vocab';
const LANG = 'en';

const t0 = Date.now();
const strokes = parseKanjiVg(gunzipSync(fs.readFileSync(KANJIVG_PATH)).toString('utf8'));
const kanjiList = JSON.parse(fs.readFileSync(KANJI_LIST, 'utf-8')) as Kanji[];

const labels = (k: Kanji): string[] => (k.text[LANG]?.renderings ?? [])
    .flatMap(r => (r.role === 'label' && typeof r.value === 'string' ? [r.value.toLowerCase().replace(/^to /, '')] : []));
const inputs: KanjiInput[] = kanjiList.flatMap(k => {
    const s = strokes.get(k.character);
    return s ? [{ character: k.character, strokes: s, on: k.readings.on, meanings: labels(k), newspaperFrequency: k.newspaperFrequency }] : [];
});
const missing = kanjiList.filter(k => !strokes.has(k.character)).map(k => k.character);

const kanjidic = JSON.parse(fs.readFileSync(KANJIDIC_PATH, 'utf-8')) as { characters: KanjidicVariantEntry[] };
const variants = new Set([
    ...kanjidicVariantPairs(kanjidic.characters),
    ...unihanVariantPairs(gunzipSync(fs.readFileSync(UNIHAN_VARIANTS_PATH)).toString('utf8').split('\n')),
    ...extraVariantPairs(JSON.parse(fs.readFileSync(EXTRA_VARIANTS_PATH, 'utf-8')) as { pairs: { pair: string; why: string }[] }),
]);

const kPairs = kanjiPairs(inputs, variants);

// Kanji: each kanji's list, by mixup, then character for a stable order.
const rank = new Map(kanjiList.map(k => [k.character, k.newspaperFrequency]));
const kanjiLists = new Map<string, KanjiLookalike[]>();
const kanjiEntry = (p: KanjiPair, other: string): KanjiLookalike => ({
    character: other, look: p.look, mixup: p.mixup, route: p.route,
    ...(p.radicalOnly ? { radicalOnly: true as const } : {}),
    ...(p.sharedReading ? { sharedReading: true as const } : {}),
    ...(p.sharedMeaning ? { sharedMeaning: true as const } : {}),
    ...(rank.get(other) !== undefined ? { newspaperFrequency: rank.get(other) } : {}),
});
for (const p of kPairs.values()) {
    for (const [self, other] of [[p.a, p.b], [p.b, p.a]]) {
        const list = kanjiLists.get(self) ?? [];
        list.push(kanjiEntry(p, other));
        kanjiLists.set(self, list);
    }
}
const byMixup = <T extends { mixup: number }>(key: (x: T) => string) => (x: T, y: T): number => y.mixup - x.mixup || (key(x) < key(y) ? -1 : 1);
for (const list of kanjiLists.values()) list.sort(byMixup<KanjiLookalike>(x => x.character));

let kanjiWritten = 0;
const nextKanjiList = kanjiList.map(k => {
    const { lookalikes: _old, ...rest } = k;
    const list = kanjiLists.get(k.character);
    return list ? { ...rest, lookalikes: list } : rest;
});
for (const k of nextKanjiList) {
    const p = path.join(KANJI_DIR, `${k.character}.json`);
    const next = JSON.stringify(k, null, 2);
    if (fs.existsSync(p) && fs.readFileSync(p, 'utf-8') === next) continue;
    fs.writeFileSync(p, next);
    kanjiWritten++;
}
fs.writeFileSync(KANJI_LIST, JSON.stringify(nextKanjiList, null, 2));

// Words: their primary written form, learned in kanji (a word learned in kana is not read in kanji).
const vocabFiles = fs.readdirSync(VOCAB_DIR).filter(f => f.endsWith('.json')).sort();
const vocab = new Map<string, Vocabulary>();
for (const f of vocabFiles) {
    const v = JSON.parse(fs.readFileSync(path.join(VOCAB_DIR, f), 'utf-8')) as Vocabulary;
    vocab.set(v.id, v);
}
const wordInputs: WordInput[] = [...vocab.values()]
    .filter(v => !v.usuallyKana && [...v.writtenForm.kanji].some(c => strokes.has(c)))
    .map(v => ({
        id: v.id, w: v.writtenForm.kanji, r: v.reading.primary, pos: v.pos, rank: v.frequency?.kanjiRank,
        synonyms: new Set((v.text[LANG]?.synonyms ?? []).map(s => s.id)),
    }));
const wPairs = wordPairs(wordInputs, kPairs);
const wordLists = new Map<string, VocabLookalike[]>();
const wordEntry = (p: WordPair, other: WordInput, kanji: [string, string]): VocabLookalike => ({
    id: other.id, w: other.w, r: other.r, look: p.look, mixup: p.mixup, route: p.route, kanji,
    ...(p.radicalOnly ? { radicalOnly: true as const } : {}),
    ...(p.homophone ? { homophone: true as const } : {}),
    ...(p.closeReading ? { closeReading: true as const } : {}),
    ...(p.synonyms ? { synonyms: true as const } : {}),
    ...(p.samePos ? { samePos: true as const } : {}),
    f: other.rank ?? 999999,
});
for (const p of wPairs) {
    const add = (self: WordInput, other: WordInput, kanji: [string, string]): void => {
        const list = wordLists.get(self.id) ?? [];
        list.push(wordEntry(p, other, kanji));
        wordLists.set(self.id, list);
    };
    add(p.a, p.b, p.kanji);
    add(p.b, p.a, [p.kanji[1], p.kanji[0]]);
}
for (const list of wordLists.values()) list.sort(byMixup<VocabLookalike>(x => x.id));

let vocabWritten = 0;
for (const v of vocab.values()) {
    const list = wordLists.get(v.id);
    if (JSON.stringify(v.lookalikes ?? null) === JSON.stringify(list ?? null)) continue;
    if (list) v.lookalikes = list; else delete v.lookalikes;
    fs.writeFileSync(path.join(VOCAB_DIR, `${v.id}.json`), JSON.stringify(v));
    vocabWritten++;
}

const routes = new Map<string, number>();
for (const p of kPairs.values()) routes.set(p.route, (routes.get(p.route) ?? 0) + 1);
console.log(`✅ Look-alikes embedded into kanji and vocab files (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
console.log(`   - Kanji with KanjiVG data: ${inputs.length} of ${kanjiList.length}${missing.length ? ` (none for ${missing.join('')})` : ''}`);
console.log(`   - Variant pairs never listed: ${variants.size}`);
console.log(`   - Kanji pairs: ${kPairs.size} (${[...routes].map(([r, c]) => `${r} ${c}`).join(', ')}), kanji with a list: ${kanjiLists.size}`);
console.log(`   - Word pairs: ${wPairs.length}, words with a list: ${wordLists.size}`);
console.log(`   - Files rewritten: ${kanjiWritten} kanji, ${vocabWritten} vocab`);
