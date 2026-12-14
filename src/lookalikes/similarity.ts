// The two visual measures of the look-alike model (docs/LOOKALIKES.md, D2 and D9):
//
//   - the stroke score: 1 minus the edit distance between two kanji's stroke-type sequences,
//     divided by the longer one (Yencken & Baldwin 2008's stroke edit distance);
//   - the glyph score: the correlation of the two kanji drawn from their KanjiVG strokes on a small
//     grid and blurred, so it sees where strokes are, not only what kind they are.
import { GLYPH_BLUR, GLYPH_GRID } from './config';

/** Levenshtein distance between two integer sequences. */
export function editDistance(a: ArrayLike<number>, b: ArrayLike<number>): number {
    let prev = new Int32Array(b.length + 1);
    let cur = new Int32Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
        cur[0] = i;
        for (let j = 1; j <= b.length; j++) {
            cur[j] = Math.min(prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), prev[j] + 1, cur[j - 1] + 1);
        }
        [prev, cur] = [cur, prev];
    }
    return prev[b.length];
}

/** The stroke score and the raw distance it comes from. */
export function strokeScore(a: ArrayLike<number>, b: ArrayLike<number>): { score: number; distance: number } {
    const longer = Math.max(a.length, b.length);
    if (longer === 0) return { score: 1, distance: 0 };
    const distance = editDistance(a, b);
    return { score: 1 - distance / longer, distance };
}

/** Maps strings to small integers, the same string always to the same number. */
export class Codes {
    private readonly ids = new Map<string, number>();
    of(s: string): number {
        let id = this.ids.get(s);
        if (id === undefined) { id = this.ids.size; this.ids.set(s, id); }
        return id;
    }
    encode(xs: readonly string[]): Int32Array {
        return Int32Array.from(xs, x => this.of(x));
    }
}

type Point = [number, number];

/** Points along an SVG path (M, L, H, V, C, S, Q, Z, absolute or relative): what KanjiVG writes. */
export function pathPoints(d: string): Point[] {
    const tokens = d.match(/[MmLlHhVvCcSsQqZz]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) ?? [];
    const pts: Point[] = [];
    let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0;
    const num = (): number => Number(tokens[i++]);
    const cubic = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): void => {
        for (let k = 1; k <= 16; k++) {
            const t = k / 16, u = 1 - t;
            pts.push([
                u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
                u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
            ]);
        }
        cx = x2; cy = y2; x = x3; y = y3;
    };
    while (i < tokens.length) {
        if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++];
        const rel = cmd === cmd.toLowerCase();
        const ox = rel ? x : 0, oy = rel ? y : 0;
        switch (cmd.toUpperCase()) {
            case 'M': x = ox + num(); y = oy + num(); sx = x; sy = y; cx = x; cy = y; pts.push([x, y]); cmd = rel ? 'l' : 'L'; break;
            case 'L': x = ox + num(); y = oy + num(); cx = x; cy = y; pts.push([x, y]); break;
            case 'H': x = ox + num(); cx = x; pts.push([x, y]); break;
            case 'V': y = oy + num(); cy = y; pts.push([x, y]); break;
            case 'C': { const x1 = ox + num(), y1 = oy + num(), x2 = ox + num(), y2 = oy + num(), x3 = ox + num(), y3 = oy + num(); cubic(x1, y1, x2, y2, x3, y3); break; }
            case 'S': { const x1 = 2 * x - cx, y1 = 2 * y - cy, x2 = ox + num(), y2 = oy + num(), x3 = ox + num(), y3 = oy + num(); cubic(x1, y1, x2, y2, x3, y3); break; }
            case 'Q': { const qx = ox + num(), qy = oy + num(), x3 = ox + num(), y3 = oy + num(); cubic(x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), x3 + 2 / 3 * (qx - x3), y3 + 2 / 3 * (qy - y3), x3, y3); break; }
            case 'Z': x = sx; y = sy; pts.push([x, y]); break;
            default: i++;
        }
    }
    return pts;
}

/**
 * A kanji drawn from its stroke paths on the grid, blurred, centred and scaled to unit length, so
 * the dot product of two glyphs is their correlation.
 */
export function glyph(paths: readonly string[], grid = GLYPH_GRID, blur = GLYPH_BLUR): Float32Array {
    const scale = grid / 109;
    const img = new Float32Array(grid * grid);
    for (const d of paths) {
        const p = pathPoints(d);
        for (let k = 1; k < p.length; k++) {
            const [x0, y0] = p[k - 1], [x1, y1] = p[k];
            const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * scale * 3));
            for (let s = 0; s <= steps; s++) {
                const px = Math.round((x0 + (x1 - x0) * s / steps) * scale);
                const py = Math.round((y0 + (y1 - y0) * s / steps) * scale);
                if (px >= 0 && py >= 0 && px < grid && py < grid) img[py * grid + px] = 1;
            }
        }
    }
    const r = 4;
    const kernel = Array.from({ length: 2 * r + 1 }, (_, k) => Math.exp(-((k - r) ** 2) / (2 * blur * blur)));
    const tmp = new Float32Array(grid * grid);
    const out = new Float32Array(grid * grid);
    for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) {
        let v = 0;
        for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < grid) v += img[y * grid + xx] * kernel[k + r]; }
        tmp[y * grid + x] = v;
    }
    for (let y = 0; y < grid; y++) for (let x = 0; x < grid; x++) {
        let v = 0;
        for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < grid) v += tmp[yy * grid + x] * kernel[k + r]; }
        out[y * grid + x] = v;
    }
    let mean = 0;
    for (const v of out) mean += v;
    mean /= out.length;
    let norm = 0;
    for (let k = 0; k < out.length; k++) { out[k] -= mean; norm += out[k] * out[k]; }
    norm = Math.sqrt(norm) || 1;
    for (let k = 0; k < out.length; k++) out[k] /= norm;
    return out;
}

/** The glyph score of two glyphs: their correlation, -1 to 1. */
export function glyphScore(a: Float32Array, b: Float32Array): number {
    let s = 0;
    for (let k = 0; k < a.length; k++) s += a[k] * b[k];
    return s;
}
