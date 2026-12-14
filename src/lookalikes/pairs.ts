// Kanji look-alike pairs (docs/LOOKALIKES.md, D9 to D14): which pairs qualify, by which route, and
// their two scores. Pure: the build stage (scripts/build-lookalikes.ts) reads the files and writes
// the result.
import { KANJI_EXPOSURE, KANJI_MIXUP_WEIGHTS, ROUTES, SHORT_KANJI_STROKES, STROKE_FLOOR } from './config';
import { baseStrokeType, type KanjiStrokes } from './kanjivg';
import { Codes, glyph, glyphScore, strokeScore } from './similarity';
import { pairKey } from './variants';
import type { LookalikeRoute } from '../models/lookalike.model';

export interface KanjiInput {
    character: string;
    strokes: KanjiStrokes;
    /** On readings (katakana). */
    on: readonly string[];
    /** English meaning labels (KANJIDIC2), for the shared-meaning signal. */
    meanings: readonly string[];
    newspaperFrequency?: number;
}

export interface KanjiPair {
    a: string;
    b: string;
    route: LookalikeRoute;
    stroke: number;
    glyph: number;
    look: number;
    mixup: number;
    radicalOnly: boolean;
    sharedReading: boolean;
    sharedMeaning: boolean;
}

const round3 = (x: number): number => Math.round(x * 1000) / 1000;

/** 1 up to `full`, falling log-linearly to `floor` at `low` and beyond (D13). */
export function exposure(rank: number, e: { full: number; low: number; floor: number }): number {
    if (rank <= e.full) return 1;
    return Math.max(e.floor, 1 - (1 - e.floor) * Math.log10(rank / e.full) / Math.log10(e.low / e.full));
}

const KANJI_Z_MAX = KANJI_MIXUP_WEIGHTS.glyph + KANJI_MIXUP_WEIGHTS.stroke + KANJI_MIXUP_WEIGHTS.radicalOnly
    + KANJI_MIXUP_WEIGHTS.sharedOnReading + KANJI_MIXUP_WEIGHTS.sharedMeaning;

/** The visual part of a pair's mixup sum, which word pairs reuse (D14). */
export function visualMixupTerms(p: Pick<KanjiPair, 'glyph' | 'stroke' | 'radicalOnly'>): number {
    const w = KANJI_MIXUP_WEIGHTS;
    return w.glyph * Math.max(0, p.glyph) + w.stroke * p.stroke + (p.radicalOnly ? w.radicalOnly : 0);
}

const share = (a: readonly string[], b: readonly string[]): boolean => a.some(x => b.includes(x));

/**
 * Every qualifying pair, keyed by `pairKey`. `variants` holds pairs that are one character drawn
 * two ways, never listed.
 */
export function kanjiPairs(kanji: readonly KanjiInput[], variants: ReadonlySet<string>): Map<string, KanjiPair> {
    const n = kanji.length;
    const codes = new Codes();
    const seq = kanji.map(k => codes.encode(k.strokes.types.map(baseStrokeType)));
    const len = seq.map(s => s.length);
    const glyphs = kanji.map(k => glyph(k.strokes.paths));
    const layoutOk = (a: number, b: number): boolean => {
        const x = kanji[a].strokes.layout, y = kanji[b].strokes.layout;
        return x === y || x === 'whole' || y === 'whole';
    };

    // Candidates: stroke neighbours (pruned exactly: the edit distance is at least the length
    // difference), and pairs sharing a named part in the same position (same layout and part count).
    const candidates = new Map<number, { score: number; distance: number } | null>();
    const ck = (a: number, b: number): number => (a < b ? a * n + b : b * n + a);
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
        const longer = Math.max(len[a], len[b]);
        if (Math.abs(len[a] - len[b]) > (1 - STROKE_FLOOR) * longer) continue;
        const s = strokeScore(seq[a], seq[b]);
        if (s.score >= STROKE_FLOOR) candidates.set(ck(a, b), s);
    }
    const byPart = new Map<string, number[]>();
    kanji.forEach((k, a) => {
        const { layout, parts } = k.strokes;
        if (layout === 'whole') return;
        for (const p of parts) {
            if (!p.element) continue;
            const key = `${layout}|${parts.length}|${p.position}|${p.element}`;
            // A kanji can hold two parts of one name in one position: list it once.
            const list = byPart.get(key);
            if (!list) byPart.set(key, [a]); else if (list[list.length - 1] !== a) list.push(a);
        }
    });
    const sharedParts = new Set<number>();
    for (const list of byPart.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const k = ck(list[i], list[j]);
        sharedParts.add(k);
        if (!candidates.has(k)) candidates.set(k, null);
    }

    /** The share of each kanji's strokes in parts both have that are not the radical, the smaller of the two; and whether any part is shared. */
    const partShare = (a: number, b: number): { nonRadical: number; any: boolean } => {
        const pa = kanji[a].strokes.parts, pb = kanji[b].strokes.parts;
        if (!sharedParts.has(ck(a, b)) || pa.length !== pb.length) return { nonRadical: 0, any: false };
        let nonRadical = 0, any = false;
        for (let i = 0; i < pa.length; i++) {
            if (!pa[i].element || pa[i].element !== pb[i].element || pa[i].position !== pb[i].position) continue;
            any = true;
            if (!pa[i].radical && !pb[i].radical) nonRadical += pa[i].strokes;
        }
        return { nonRadical: Math.min(nonRadical / len[a], nonRadical / len[b]), any };
    };

    const out = new Map<string, KanjiPair>();
    for (const [k, s0] of candidates) {
        const a = Math.floor(k / n), b = k % n;
        const ca = kanji[a].character, cb = kanji[b].character;
        if (variants.has(pairKey(ca, cb)) || !layoutOk(a, b)) continue;
        const { score: stroke, distance } = s0 ?? strokeScore(seq[a], seq[b]);
        if (Math.max(len[a], len[b]) <= SHORT_KANJI_STROKES && distance > 0) continue;
        const g = glyphScore(glyphs[a], glyphs[b]);
        const parts = partShare(a, b);
        const sharedReading = share(kanji[a].on, kanji[b].on);
        let route: LookalikeRoute | undefined;
        if (distance === 0 && g >= ROUTES.identical.glyph) route = 'identical';
        else if (stroke >= ROUTES.visual.stroke && g >= ROUTES.visual.glyph) route = 'visual';
        else if (parts.nonRadical >= ROUTES.sharedPart.nonRadicalShare && g >= ROUTES.sharedPart.glyph) route = 'sharedPart';
        else if (sharedReading && g >= ROUTES.reading.glyph && (stroke >= ROUTES.reading.stroke || parts.any)) route = 'reading';
        if (!route) continue;
        const radicalOnly = parts.any && parts.nonRadical === 0;
        const sharedMeaning = share(kanji[a].meanings, kanji[b].meanings);
        const w = KANJI_MIXUP_WEIGHTS;
        const z = visualMixupTerms({ glyph: g, stroke, radicalOnly }) + (sharedReading ? w.sharedOnReading : 0) + (sharedMeaning ? w.sharedMeaning : 0);
        const rarer = Math.max(kanji[a].newspaperFrequency ?? KANJI_EXPOSURE.low, kanji[b].newspaperFrequency ?? KANJI_EXPOSURE.low);
        out.set(pairKey(ca, cb), {
            a: ca, b: cb, route,
            stroke: round3(stroke), glyph: round3(g),
            look: round3(Math.max(0, (stroke + g) / 2)),
            mixup: round3(Math.min(1, z * exposure(rarer, KANJI_EXPOSURE) / KANJI_Z_MAX)),
            radicalOnly, sharedReading, sharedMeaning,
        });
    }
    return out;
}
