// Word look-alike pairs (docs/LOOKALIKES.md, D7 and D14): two words whose primary written forms
// have the same length and differ at one position only, where their two kanji are a look-alike
// pair. A word pair keeps its kanji pair's look and the visual terms of its mixup, and replaces the
// kanji's reading and meaning terms with the words' own: reading closeness, near-synonymy, a part
// of speech in common, and the words' frequency.
import { CLOSE_READING, KANJI_MIXUP_WEIGHTS, WORD_EXPOSURE, WORD_MIXUP_WEIGHTS } from './config';
import { exposure, visualMixupTerms, type KanjiPair } from './pairs';
import { Codes, editDistance } from './similarity';
import { pairKey } from './variants';

export interface WordInput {
    id: string;
    /** The primary written form. */
    w: string;
    /** The primary reading. */
    r: string;
    pos: readonly string[];
    /** Frequency rank (kanjiRank); absent or large when rare. */
    rank?: number;
    /** Ids of its listed near-synonyms. */
    synonyms: ReadonlySet<string>;
}

export interface WordPair {
    a: WordInput;
    b: WordInput;
    /** The kanji at the position they differ: a's, then b's. */
    kanji: [string, string];
    look: number;
    mixup: number;
    route: KanjiPair['route'];
    radicalOnly: boolean;
    homophone: boolean;
    closeReading: boolean;
    synonyms: boolean;
    samePos: boolean;
}

const RARE = 999999;
const round3 = (x: number): number => Math.round(x * 1000) / 1000;
const WORD_Z_MAX = KANJI_MIXUP_WEIGHTS.glyph + KANJI_MIXUP_WEIGHTS.stroke + KANJI_MIXUP_WEIGHTS.radicalOnly
    + WORD_MIXUP_WEIGHTS.homophone + WORD_MIXUP_WEIGHTS.synonyms + WORD_MIXUP_WEIGHTS.samePos;

/** Kana edit distance over the longer reading's length: 0 for homophones. */
export function readingDistance(a: string, b: string): number {
    const codes = new Codes();
    const A = codes.encode([...a]), B = codes.encode([...b]);
    const longer = Math.max(A.length, B.length);
    return longer === 0 ? 0 : editDistance(A, B) / longer;
}

export function wordPairs(words: readonly WordInput[], kanji: ReadonlyMap<string, KanjiPair>): WordPair[] {
    const neighbours = new Map<string, string[]>();
    for (const p of kanji.values()) {
        for (const [x, y] of [[p.a, p.b], [p.b, p.a]]) {
            const list = neighbours.get(x);
            if (list) list.push(y); else neighbours.set(x, [y]);
        }
    }
    const byForm = new Map<string, WordInput[]>();
    for (const word of words) {
        const list = byForm.get(word.w);
        if (list) list.push(word); else byForm.set(word.w, [word]);
    }
    const out: WordPair[] = [];
    const seen = new Set<string>();
    for (const [form, here] of byForm) {
        const chars = [...form];
        chars.forEach((ch, i) => {
            for (const other of neighbours.get(ch) ?? []) {
                const swapped = [...chars];
                swapped[i] = other;
                const there = byForm.get(swapped.join(''));
                if (!there) continue;
                const kp = kanji.get(pairKey(ch, other));
                if (!kp) continue;
                for (const a of here) for (const b of there) {
                    if (a.id === b.id) continue;
                    const key = a.id < b.id ? `${a.id} ${b.id}` : `${b.id} ${a.id}`;
                    if (seen.has(key)) continue;
                    seen.add(key);
                    out.push(score(a, b, [ch, other], kp));
                }
            }
        });
    }
    return out.sort((x, y) => (x.a.id + x.b.id < y.a.id + y.b.id ? -1 : 1));
}

function score(a: WordInput, b: WordInput, kanji: [string, string], kp: KanjiPair): WordPair {
    const d = readingDistance(a.r, b.r);
    const homophone = d === 0;
    const closeReading = !homophone && d <= CLOSE_READING;
    const synonyms = a.synonyms.has(b.id) || b.synonyms.has(a.id);
    const samePos = a.pos.some(p => b.pos.includes(p));
    const w = WORD_MIXUP_WEIGHTS;
    const z = visualMixupTerms(kp) + (homophone ? w.homophone : closeReading ? w.closeReading : 0) + (synonyms ? w.synonyms : 0) + (samePos ? w.samePos : 0);
    const rarer = Math.max(a.rank ?? RARE, b.rank ?? RARE);
    return {
        a, b, kanji, look: kp.look, route: kp.route, radicalOnly: kp.radicalOnly,
        mixup: round3(Math.min(1, z * exposure(rarer, WORD_EXPOSURE) / WORD_Z_MAX)),
        homophone, closeReading, synonyms, samePos,
    };
}
