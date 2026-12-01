import { accentPattern, type AccentDecision, type AccentPattern } from '../src/audio/accent';
import { COMMITTED_DIR, loadCompiled, readJson } from '../src/audio/compiled';
import { parseVoiceConfig } from '../src/audio/config';
import { VOICE_PATH } from '../src/audio/manifest';
import { planClip } from '../src/audio/plan';
import { wordItem, type AudioItem } from '../src/audio/scope';
import { cachedAnalysis, DEFAULT_ENGINE_URL, Voicevox } from '../src/audio/voicevox';

/**
 * Measures how often VOICEVOX already says a word's accent as the dataset gives it
 * (gokan-srs#269): for every word with an accent, the engine's query for its clip's input
 * (no synthesis), compared as build:audio compares it (decideAccent). Its result, overall and
 * in the 5,000 most frequent words, is in docs/MODIFICATION_LOG.md. Run by hand, with the
 * engine of voice.json running:
 *
 *   bun run measure:accent -- [--engine http://127.0.0.1:50021] [--data compiled] [--examples 8]
 */

const TOP = 5000;
const CONCURRENCY = 8;

function arg(name: string): string | undefined {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 ? process.argv[i + 1] : undefined;
}

type Tally = Record<AccentDecision['kind'], number>;
const emptyTally = (): Tally => ({ agrees: 0, written: 0, split: 0, morae: 0 });
const pct = (n: number, total: number) => `${((100 * n) / Math.max(1, total)).toFixed(1)}%`;

function line(label: string, t: Tally): string {
    const total = t.agrees + t.written + t.split + t.morae;
    return `| ${label} | ${total.toLocaleString('en-US')} | ${t.agrees.toLocaleString('en-US')} (${pct(t.agrees, total)}) | ${t.written.toLocaleString('en-US')} (${pct(t.written, total)}) | ${t.split} | ${t.morae} |`;
}

async function main(): Promise<void> {
    const config = parseVoiceConfig(readJson<unknown>(VOICE_PATH));
    const engine = new Voicevox(arg('engine') ?? DEFAULT_ENGINE_URL);
    const version = await engine.version();
    if (version !== config.engineVersion) throw new Error(`The engine is VOICEVOX ${version}, voice.json says ${config.engineVersion}.`);
    const examples = Number(arg('examples') ?? 8);

    const data = loadCompiled(arg('data') ?? COMMITTED_DIR);
    const rankOf = (v: (typeof data.vocab)[number]) => (v.usuallyKana ? v.frequency.kanaRank ?? v.frequency.kanjiRank : v.frequency.kanjiRank);
    const byRank = [...data.vocab].sort((a, b) => rankOf(a) - rankOf(b));
    const top = new Set(byRank.slice(0, TOP).map(v => v.id));
    const items = byRank.map(v => ({ vocab: v, item: wordItem(v) })).filter((x): x is { vocab: typeof x.vocab; item: AudioItem & { accent: NonNullable<AudioItem['accent']> } } => x.item.accent !== undefined);
    console.log(`${data.vocab.length.toLocaleString('en-US')} words, ${items.length.toLocaleString('en-US')} with an accent for their primary reading. Asking VOICEVOX ${version} for each query...`);

    const analysis = cachedAnalysis(engine, config.styleId);
    const all = emptyTally();
    const inTop = emptyTally();
    const byPattern = new Map<AccentPattern, Tally>();
    const samples = new Map<AccentPattern, string[]>();
    let next = 0;
    let done = 0;
    await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
        while (next < items.length) {
            const { vocab, item } = items[next++];
            const plan = await planClip(item, config.variant, analysis);
            const kind = plan.decision?.kind ?? 'agrees';
            const pattern = accentPattern(item.accent);
            all[kind]++;
            if (top.has(vocab.id)) inTop[kind]++;
            const t = byPattern.get(pattern) ?? emptyTally();
            t[kind]++;
            byPattern.set(pattern, t);
            if (plan.decision?.kind === 'written' && top.has(vocab.id)) {
                const list = samples.get(pattern) ?? [];
                if (list.length < examples) list.push(`${item.text} (${vocab.reading.primary}): dataset ${item.accent.downstep}, engine ${plan.decision.engine}`);
                samples.set(pattern, list);
            }
            if (++done % 2000 === 0) console.log(`  ${done.toLocaleString('en-US')} / ${items.length.toLocaleString('en-US')}`);
        }
    }));

    console.log('\n| Words | With an accent | Engine agrees | Accent written | Several phrases | Other mora count |');
    console.log('|---|---:|---:|---:|---:|---:|');
    console.log(line('All', all));
    console.log(line(`Top ${TOP.toLocaleString('en-US')}`, inTop));
    for (const pattern of ['heiban', 'atamadaka', 'nakadaka', 'odaka'] as const) console.log(line(pattern, byPattern.get(pattern) ?? emptyTally()));
    console.log(`\nWritten, in the top ${TOP.toLocaleString('en-US')}, by the dataset's pattern (to listen to):`);
    for (const [pattern, list] of samples) console.log(`- ${pattern}: ${list.join('; ')}`);
}

main().catch(err => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
});
