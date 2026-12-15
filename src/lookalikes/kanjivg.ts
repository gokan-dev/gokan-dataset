// KanjiVG (Ulrich Apel, CC BY-SA 3.0): each kanji's strokes, in order, with their type and path,
// grouped into the parts it is drawn from. The look-alike model reads three things from it: the
// stroke-type sequence (the stroke score), the paths (the glyph score) and the top-level parts
// with their position, name and radical flag (the layout check and the shared-part route).

/** One top-level part: where it sits, what KanjiVG names it, whether it is the radical, its strokes. */
export interface KanjiPart {
    /** left, right, top, bottom, tare, nyo, kamae...; '' when KanjiVG gives none. */
    position: string;
    /** The element KanjiVG names it (㑒, 木); '' when it names none, so it can match nothing. */
    element: string;
    radical: boolean;
    /** Stroke count of the part. */
    strokes: number;
}

/** The overall structure, from the top-level parts' positions (D3, D9). */
export type KanjiLayout = 'lr' | 'tb' | 'enc' | 'whole';

export interface KanjiStrokes {
    character: string;
    /** Stroke types in stroke order, as KanjiVG writes them (㇐a, ㇒/㇔). */
    types: string[];
    /** SVG path data per stroke, in the same order, on KanjiVG's 109 x 109 canvas. */
    paths: string[];
    layout: KanjiLayout;
    /** The parts at the level the layout is read from; empty for a 'whole' kanji. */
    parts: KanjiPart[];
}

interface Group {
    attrs: Record<string, string>;
    children: Group[];
    /** Stroke indices drawn directly in this group. */
    strokes: number[];
}

const attrsOf = (s: string): Record<string, string> =>
    Object.fromEntries([...s.matchAll(/([\w:]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));

function strokeCount(g: Group): number {
    return g.strokes.length + g.children.reduce((n, c) => n + strokeCount(c), 0);
}

/** The group whose children carry positions, descending through single wrapper groups. */
function layoutGroup(g: Group | undefined): Group | undefined {
    if (!g) return undefined;
    if (g.children.some(c => c.attrs['kvg:position'])) return g;
    if (g.children.length === 1 && g.strokes.length === 0) return layoutGroup(g.children[0]);
    return undefined;
}

export function layoutOf(positions: string[]): KanjiLayout {
    if (positions.some(p => p === 'left' || p === 'right')) return 'lr';
    if (positions.some(p => p === 'top' || p === 'bottom')) return 'tb';
    if (positions.some(p => /^(tare|nyo|kamae|⿵|⿶)/.test(p))) return 'enc';
    return 'whole';
}

/** Parses one `<kanji>` element's content (KanjiVG's combined file, or one kanji's SVG group). */
export function parseKanji(character: string, xml: string): KanjiStrokes {
    const root: Group = { attrs: {}, children: [], strokes: [] };
    const stack = [root];
    const types: string[] = [];
    const paths: string[] = [];
    for (const m of xml.matchAll(/<g\b([^>]*)>|<\/g>|<path\b([^>]*?)\/?>/g)) {
        if (m[0].startsWith('</g')) { stack.pop(); continue; }
        const top = stack[stack.length - 1];
        if (m[0].startsWith('<g')) {
            const g: Group = { attrs: attrsOf(m[1]), children: [], strokes: [] };
            top.children.push(g);
            stack.push(g);
            continue;
        }
        const a = attrsOf(m[2] ?? '');
        top.strokes.push(types.length);
        types.push(a['kvg:type'] ?? '');
        paths.push(a.d ?? '');
    }
    const kanjiGroup = root.children[0];
    const lg = layoutGroup(kanjiGroup);
    const layout = lg ? layoutOf(lg.children.map(c => c.attrs['kvg:position'] ?? '')) : 'whole';
    const parts: KanjiPart[] = layout === 'whole' || !lg ? [] : lg.children.filter(c => strokeCount(c) > 0).map(c => ({
        position: c.attrs['kvg:position'] ?? '',
        element: c.attrs['kvg:element'] ?? '',
        radical: c.attrs['kvg:radical'] !== undefined,
        strokes: strokeCount(c),
    }));
    return { character, types, paths, layout, parts };
}

/**
 * Every kanji in KanjiVG's combined file (kanjivg-<date>.xml), keyed by character. Variant
 * drawings (ids with a suffix, such as Kaisho) are skipped: the model compares standard forms.
 */
export function parseKanjiVg(xml: string): Map<string, KanjiStrokes> {
    const out = new Map<string, KanjiStrokes>();
    for (const block of xml.split('<kanji id="kvg:kanji_').slice(1)) {
        const hex = block.slice(0, block.indexOf('"'));
        if (hex.includes('-')) continue;
        const character = String.fromCodePoint(parseInt(hex, 16));
        out.set(character, parseKanji(character, block));
    }
    return out;
}

/** A stroke type without its sub-variant letter or alternative (㇐a and ㇐ count alike). */
export const baseStrokeType = (t: string): string => t.split('/')[0].replace(/[a-z]+$/, '');
