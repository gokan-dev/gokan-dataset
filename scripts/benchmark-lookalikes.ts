#!/usr/bin/env bun
// The look-alike benchmark (docs/LOOKALIKES.md): the shipped rule (src/lookalikes/), measured
// against Yencken's published evaluation data, so the figures the doc records can be reproduced.
// Run by hand, not by the build: `bun run benchmark:lookalikes`. It reads compiled/ (the core
// kanji and words, and their English text), downloads the evaluation data once into
// build/.cache/lookalikes-eval/ (CC BY 3.0, used for evaluation only and never shipped), and
// writes docs/lookalikes-benchmark.md.
//
// Evaluation data (https://lars.yencken.org/datasets/kanji-confusion, Yencken 2010):
//   - flashcards.csv: White Rabbit Press's expert look-alike pairs for 284 kanji;
//   - poolexp_judgements.yaml.gz: native speakers picking look-alikes from candidate pools;
//   - kanjitester_responses_2010_04_22.yaml.bz2: learners' answers in Kanji Tester, of which the
//     "pick the written form" questions say which wrong kanji learners took for the right one.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { gunzipSync } from 'zlib';
import { EXTRA_VARIANTS_PATH, KANJIDIC_PATH, KANJIVG_PATH, UNIHAN_VARIANTS_PATH } from '../src/lookalikes/config';
import { parseKanjiVg } from '../src/lookalikes/kanjivg';
import { kanjiPairs, type KanjiInput, type KanjiPair } from '../src/lookalikes/pairs';
import { extraVariantPairs, kanjidicVariantPairs, pairKey, unihanVariantPairs, type KanjidicVariantEntry } from '../src/lookalikes/variants';

const CACHE = './build/.cache/lookalikes-eval';
const BASE = 'https://lars.yencken.org/datasets/kanji-confusion/';
const OUT = './docs/lookalikes-benchmark.md';

async function cached(file: string): Promise<string> {
    const p = path.join(CACHE, file);
    if (!fs.existsSync(p)) {
        fs.mkdirSync(CACHE, { recursive: true });
        const res = await fetch(BASE + file);
        if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
        fs.writeFileSync(p, Buffer.from(await res.arrayBuffer()));
    }
    return p;
}

/** The flat YAML records these files hold: scalars and lists of scalars. */
function yamlRecords(text: string): Record<string, string | string[]>[] {
    const scalar = (s: string): string => {
        s = s.trim();
        if (s.startsWith('"')) { try { return JSON.parse(s) as string; } catch { return s.slice(1); } }
        if (s.startsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
        return s;
    };
    const out: Record<string, string | string[]>[] = [];
    for (const doc of text.split(/^---\s*$/m)) {
        const r: Record<string, string | string[]> = {};
        let list: string | null = null;
        for (const line of doc.split(/\r?\n/)) {
            const item = /^- (.*)$/.exec(line);
            const current = list === null ? undefined : r[list];
            if (item && Array.isArray(current)) { current.push(scalar(item[1])); continue; }
            const kv = /^(\w+):\s*(.*)$/.exec(line);
            if (!kv) continue;
            if (kv[2] === '') { list = kv[1]; r[list] = []; } else { list = null; r[kv[1]] = scalar(kv[2]); }
        }
        if (Object.keys(r).length) out.push(r);
    }
    return out;
}
const asList = (v: string | string[] | undefined): string[] => (Array.isArray(v) ? v : []);

// ---------- the shipped rule, on compiled/ ----------
interface CompiledKanji { character: string; readings: { on: string[] }; newspaperFrequency?: number }
interface KanjiText { entities: Record<string, { renderings?: { role: string; value?: unknown }[] }> }
const t0 = Date.now();
const strokes = parseKanjiVg(gunzipSync(fs.readFileSync(KANJIVG_PATH)).toString('utf8'));
const kanjiList = JSON.parse(fs.readFileSync('./compiled/kanji.json', 'utf-8')) as CompiledKanji[];
const kanjiText = JSON.parse(fs.readFileSync('./compiled/text/en/kanji.json', 'utf-8')) as KanjiText;
const inputs: KanjiInput[] = kanjiList.flatMap(k => {
    const s = strokes.get(k.character);
    const meanings = (kanjiText.entities[k.character]?.renderings ?? [])
        .flatMap(r => (r.role === 'label' && typeof r.value === 'string' ? [r.value.toLowerCase().replace(/^to /, '')] : []));
    return s ? [{ character: k.character, strokes: s, on: k.readings.on, meanings, newspaperFrequency: k.newspaperFrequency }] : [];
});
const variants = new Set([
    ...kanjidicVariantPairs((JSON.parse(fs.readFileSync(KANJIDIC_PATH, 'utf-8')) as { characters: KanjidicVariantEntry[] }).characters),
    ...unihanVariantPairs(gunzipSync(fs.readFileSync(UNIHAN_VARIANTS_PATH)).toString('utf8').split('\n')),
    ...extraVariantPairs(JSON.parse(fs.readFileSync(EXTRA_VARIANTS_PATH, 'utf-8')) as { pairs: { pair: string; why: string }[] }),
]);
const pairs = kanjiPairs(inputs, variants);
const inSet = new Set(inputs.map(k => k.character));
const ms = Date.now() - t0;

// ---------- evaluation data ----------
const flash: [string, string][] = [];
for (const line of fs.readFileSync(await cached('flashcards.csv'), 'utf-8').split(/\r?\n/)) {
    const [, pivot, ds] = line.trim().split(/\s+/);
    if (pivot && ds) for (const d of ds) flash.push([pivot, d]);
}
const judged = new Map<string, boolean>();
for (const r of yamlRecords(gunzipSync(fs.readFileSync(await cached('poolexp_judgements.yaml.gz'))).toString('utf8'))) {
    const p = r.pivot as string;
    for (const d of asList(r.distractors)) if (inSet.has(p) && inSet.has(d) && !judged.has(pairKey(p, d))) judged.set(pairKey(p, d), false);
    for (const s of asList(r.selected)) if (inSet.has(p) && inSet.has(s)) judged.set(pairKey(p, s), true);
}
const gold = new Set<string>([...flash.filter(([a, b]) => inSet.has(a) && inSet.has(b)).map(([a, b]) => pairKey(a, b)), ...[...judged].filter(([, v]) => v).map(([k]) => k)]);

const bz = await cached('kanjitester_responses_2010_04_22.yaml.bz2');
const yaml = bz.replace(/\.bz2$/, '');
if (!fs.existsSync(yaml)) {
    const r = spawnSync('bzip2', ['-dk', bz]);
    if (r.status !== 0) throw new Error('bzip2 is needed to unpack the Kanji Tester logs');
}
interface Offer { t: string; o: string; picked: boolean }
const offers: Offer[] = [];
for (const r of yamlRecords(fs.readFileSync(yaml, 'utf-8'))) {
    if (r.question_type !== 'gp') continue;
    const correct = r.correct_response as string, resp = r.user_response as string;
    for (const d of asList(r.distractors)) {
        if (d === correct) continue;
        const A = [...correct], B = [...d];
        if (A.length !== B.length) continue;
        const diff = A.flatMap((c, i) => (c !== B[i] ? [i] : []));
        if (diff.length !== 1 || !inSet.has(A[diff[0]]) || !inSet.has(B[diff[0]])) continue;
        offers.push({ t: A[diff[0]], o: B[diff[0]], picked: resp === d });
    }
}

// ---------- measures ----------
const pct = (n: number, d: number): string => (d ? `${(n / d * 100).toFixed(1)}%` : 'n/a');
const pickRate = (keep: (p: KanjiPair | undefined) => boolean): string => {
    const l = offers.filter(o => keep(pairs.get(pairKey(o.t, o.o))));
    return `${pct(l.filter(o => o.picked).length, l.length)} (${l.filter(o => o.picked).length} / ${l.length})`;
};
const confirmed = (keep: (p: KanjiPair) => boolean): string => {
    let n = 0, y = 0;
    for (const [k, v] of judged) { const p = pairs.get(k); if (p && keep(p)) { n++; if (v) y++; } }
    return `${pct(y, n)} (${y} / ${n})`;
};
const degree = new Map<string, number>();
for (const p of pairs.values()) for (const c of [p.a, p.b]) degree.set(c, (degree.get(c) ?? 0) + 1);
const sizes = [...degree.values()].sort((a, b) => a - b);
const at = (q: number): number => sizes[Math.floor(q * (sizes.length - 1))];
const routes = ['visual', 'identical', 'sharedPart', 'reading'] as const;
const sorted = [...pairs.values()].sort((a, b) => a.mixup - b.mixup);
const third = Math.floor(sorted.length / 3);
const band = (l: KanjiPair[]): string => { const s = new Set(l.map(p => pairKey(p.a, p.b))); return pickRate(p => p !== undefined && s.has(pairKey(p.a, p.b))); };

const md = `# Look-alike benchmark

Generated by \`bun run benchmark:lookalikes\` (scripts/benchmark-lookalikes.ts) for the rule in src/lookalikes/: the figures docs/LOOKALIKES.md quotes for the shipped rule. Not regenerated by the build.

KanjiVG data for ${inputs.length} of ${kanjiList.length} kanji. ${variants.size} variant pairs never listed. All pairs scored in ${(ms / 1000).toFixed(1)} s.

## The pairs

- **Kanji pairs:** ${pairs.size}. ${routes.map(r => `${r} ${[...pairs.values()].filter(p => p.route === r).length}`).join(', ')}. Radical-only: ${[...pairs.values()].filter(p => p.radicalOnly).length}.
- **Kanji with a list:** ${degree.size} (${pct(degree.size, inputs.length)}). List size: median ${at(0.5)}, 90th percentile ${at(0.9)}, maximum ${sizes[sizes.length - 1]}.

## Against the evaluation data

- **Recall** of the ${gold.size} gold pairs (expert flashcards and native-speaker picks): ${pct([...gold].filter(k => pairs.has(k)).length, gold.size)}.
- **Confirmed by raters,** of the kept pairs they judged: ${confirmed(() => true)}.
- **Learner pick rate** (Kanji Tester, a wrong option one kanji away from the answer): kept pairs ${pickRate(p => p !== undefined)}, all others ${pickRate(p => p === undefined)}.

| route | confirmed by raters | learner pick rate |
|---|---|---|
${routes.map(r => `| ${r} | ${confirmed(p => p.route === r)} | ${pickRate(p => p?.route === r)} |`).join('\n')}
| radical-only | ${confirmed(p => p.radicalOnly)} | ${pickRate(p => p?.radicalOnly === true)} |

**Learner pick rate by mixup third:** lowest ${band(sorted.slice(0, third))}, middle ${band(sorted.slice(third, 2 * third))}, highest ${band(sorted.slice(2 * third))}.

**Highest mixup:** ${[...pairs.values()].sort((a, b) => b.mixup - a.mixup).slice(0, 20).map(p => `${p.a} / ${p.b} ${p.mixup}`).join(', ')}.
`;
fs.writeFileSync(OUT, md);
console.log(`[benchmark:lookalikes] ${pairs.size} pairs -> ${OUT}`);
