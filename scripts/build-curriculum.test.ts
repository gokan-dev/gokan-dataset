import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import type { GrammarChapter, GrammarContrastIndex, GrammarPoint, GrammarTeachingOrder } from '../src/models/grammar.model';
import type { TextByLanguage } from '../src/models/text.model';
import { labelsOf, proseOf, valueText } from '../src/text/renderings';
import { familyChapterWords } from './build-curriculum';

/** The English the app reads: a chapter's title, a point's labels and prose. */
const chapterTitle = (chapter: GrammarChapter): string | undefined => labelsOf(chapter.text, 'en', { field: 'title' })[0];
const derivesOf = (point: GrammarPoint): string | undefined => labelsOf(point.text, 'en', { field: 'derives' })[0];
/** Every text value an entity carries, in every language. */
const textValues = (text: TextByLanguage): string[] =>
    Object.values(text).flatMap(t => t.renderings.flatMap(r => ('value' in r ? [valueText(r.value)] : [])));

/**
 * Invariant tests over the COMPILED curriculum output, rather than unit tests of
 * build-curriculum.ts's internals. The valuable properties here are all
 * whole-dataset ones ("every point is introduced exactly once", "no alias
 * dangles"), and a bug in any of them is invisible at runtime - a point missing
 * from the order is simply never taught, and nothing errors.
 *
 * Skips itself when compiled/grammar is absent, so a fresh clone that hasn't run
 * `bun run build:grammar` yet doesn't fail the suite.
 */
const POINTS_DIR = './build/assembled/grammar/points';
const ORDER_PATH = './build/assembled/grammar/index/teaching-order.json';
const ALIASES_PATH = './build/assembled/grammar/index/aliases.json';
const CONTRASTS_PATH = './build/assembled/grammar/index/contrasts.json';
const built = fs.existsSync(ORDER_PATH) && fs.existsSync(POINTS_DIR);

describe.skipIf(!built)('compiled teaching order', () => {
    let order: GrammarTeachingOrder;
    let points: Map<string, GrammarPoint>;
    let aliases: Record<string, string>;

    beforeAll(() => {
        order = JSON.parse(fs.readFileSync(ORDER_PATH, 'utf-8'));
        aliases = JSON.parse(fs.readFileSync(ALIASES_PATH, 'utf-8'));
        points = new Map();
        for (const file of fs.readdirSync(POINTS_DIR)) {
            if (!file.endsWith('.json')) continue;
            const point: GrammarPoint = JSON.parse(fs.readFileSync(path.join(POINTS_DIR, file), 'utf-8'));
            points.set(point.id, point);
        }
    });

    it('introduces every non-variant point exactly once', () => {
        const seen = new Set<string>();
        const duplicated: string[] = [];
        for (const id of order.order) {
            if (seen.has(id)) duplicated.push(id);
            seen.add(id);
        }
        expect(duplicated).toEqual([]);

        // Realization variants are deliberately absent: the canonical member
        // carries the chapter slot and the SRS entry.
        const teachable = [...points.values()].filter(p => !p.variantOf);
        const missing = teachable.filter(p => !seen.has(p.id)).map(p => p.id).sort();
        expect(missing).toEqual([]);
        expect(order.order).toHaveLength(teachable.length);
    });

    it('keeps realization variants out of the order entirely', () => {
        const inOrder = new Set(order.order);
        const leaked = [...points.values()].filter(p => p.variantOf && inOrder.has(p.id)).map(p => p.id);
        expect(leaked).toEqual([]);
    });

    it('keeps every variant canonical IN the order', () => {
        // A group whose canonical was dropped would make the whole rule unteachable.
        const inOrder = new Set(order.order);
        const orphaned = [...points.values()]
            .filter(p => p.variantOf && !inOrder.has(p.variantOf))
            .map(p => `${p.id} -> ${p.variantOf}`);
        expect(orphaned).toEqual([]);
    });

    it('never points a variant at another variant, or at a missing point', () => {
        const byId = new Map([...points.values()].map(p => [p.id, p]));
        for (const p of points.values()) {
            if (!p.variantOf) continue;
            const canonical = byId.get(p.variantOf);
            expect(canonical, `${p.id} points at missing ${p.variantOf}`).toBeDefined();
            expect(canonical!.variantOf, `${p.id} -> ${p.variantOf} is a chain`).toBeUndefined();
            expect(p.variantRelation, `${p.id} has no named relation`).toBeTruthy();
        }
    });

    it('orders only ids that actually resolve to a point', () => {
        expect(order.order.filter(id => !points.has(id))).toEqual([]);
    });

    it('flattens chapters into exactly the order array', () => {
        expect(order.chapters.flatMap(c => c.points)).toEqual(order.order);
    });

    it('gives every chapter a unique id and at least one point', () => {
        const ids = order.chapters.map(c => c.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(order.chapters.filter(c => c.points.length === 0)).toEqual([]);
    });

    it('never aliases a dropped id to another dropped id, or to a missing point', () => {
        for (const [dropped, canonical] of Object.entries(aliases)) {
            expect(points.has(dropped), `${dropped} is aliased but still emitted`).toBe(false);
            expect(points.has(canonical), `${dropped} aliases missing point ${canonical}`).toBe(true);
            expect(aliases[canonical], `${dropped} -> ${canonical} is a chain`).toBeUndefined();
        }
    });

    it('teaches the structural particles before the discourse connectives', () => {
        // The regression this whole curriculum exists to prevent: the upstream
        // alphabetical order put seven near-synonymous "but"/"well then"
        // connectives first and は/を/て at positions 40+.
        const at = (id: string) => order.order.indexOf(id);
        const wa = at('n5-040');   // Noun は
        const wo = at('n5-043');   // Noun を
        expect(wa).toBeGreaterThanOrEqual(0);
        expect(wo).toBeGreaterThanOrEqual(0);
        expect(wa).toBeLessThan(10);
        // を sits a little later than the raw particle order would put it because
        // the base-conjugation chapters (copula, polite ます) are deliberately
        // taught first - still early, and nowhere near the 40+ regression.
        expect(wo).toBeLessThan(25);
        // でも / しかし / けれども must all come after the case particles.
        for (const connective of ['n5-008', 'n5-003', 'n5-002']) {
            expect(at(connective)).toBeGreaterThan(wo);
        }
    });

    it('only ever pulls a register sibling forward, never a constraint one', () => {
        // A chapter may legitimately contain harder points than its own level,
        // but only where the point adds nothing but formality. A 'constraint'
        // sibling carries a restriction that needs its own exposure and must
        // stay at its own level.
        const offenders: string[] = [];
        for (const chapter of order.chapters) {
            for (const id of chapter.points) {
                const point = points.get(id)!;
                if (point.jlptLevel >= chapter.jlptLevel) continue;
                if (point.family?.axis !== 'register') {
                    offenders.push(`${id} (N${point.jlptLevel}, axis=${point.family?.axis ?? 'none'}) in ${chapter.id} (N${chapter.jlptLevel})`);
                }
            }
        }
        expect(offenders).toEqual([]);
    });

    it('has no alphabetical "Further patterns" bucket left', () => {
        // The fallback still exists in build-curriculum.ts, deliberately, so a
        // point added upstream is visibly unthemed rather than silently dropped.
        // It should be empty against the dataset as it stands: 42% of the points
        // sitting in alphabetical buckets of 20 is what themes.json replaced.
        const buckets = order.chapters.filter(c => /-more-\d+$/.test(c.id));
        expect(buckets.map(c => `${c.id} (${c.points.length})`)).toEqual([]);
    });

    it('keeps every chapter small enough to study in one sitting', () => {
        const oversized = order.chapters
            .filter(c => c.points.length > 12)
            .map(c => `${c.id} (${c.points.length})`);
        expect(oversized).toEqual([]);
    });

    it('absorbs a cross-level family only when it is a small, pure register ladder', () => {
        // The absorb-vs-level-gate rule. A chapter holding members from more
        // than one level, where every member shares one family, is an absorbed
        // ladder - so it may not contain a constraint member, and may not be
        // larger than the ladder cap. Anything bigger or mixed is level-gated
        // instead: one chapter per level.
        const offenders: string[] = [];
        for (const chapter of order.chapters) {
            const members = chapter.points.map(id => points.get(id)!);
            const families = new Set(members.map(p => p.family?.id));
            const levels = new Set(members.map(p => p.jlptLevel));
            if (families.size !== 1 || [...families][0] === undefined || levels.size < 2) continue;
            if (chapter.jlptLevel >= 4) continue; // tier-1 N5/N4 spine, governed by its own absorb directive
            if (members.length > 6) offenders.push(`${chapter.id}: ${members.length} members`);
            const constraint = members.filter(p => p.family?.axis === 'constraint').map(p => p.id);
            if (constraint.length > 0) offenders.push(`${chapter.id}: constraint member(s) ${constraint.join(', ')}`);
        }
        expect(offenders).toEqual([]);
    });

    it('gives every chapter its own title, a family taught one level at a time included', () => {
        // Three chapters all titled "Concession (Even Though / Although /
        // Despite)" are indistinguishable in a chapter list.
        const byTitle = new Map<string, string[]>();
        for (const chapter of order.chapters) {
            const title = chapterTitle(chapter) ?? '';
            byTitle.set(title, [...(byTitle.get(title) ?? []), chapter.id]);
        }
        const collisions = [...byTitle].filter(([, ids]) => ids.length > 1).map(([title, ids]) => `${title}: ${ids.join(', ')}`);
        expect(collisions).toEqual([]);
    });
});

describe('the hand-written words of the family chapters', () => {
    const words = { title: 'Instead of', summary: 'かわりに is one thing instead of another.' };

    it('gives a chapter the words written for it', () => {
        const family = familyChapterWords({ 'n3-fam-instead-of': words });
        const text = family.textOf('n3-fam-instead-of');
        expect(labelsOf(text, 'en', { field: 'title' })).toEqual([words.title]);
        expect(family.problems()).toEqual([]);
    });

    it('names a chapter nobody wrote, and words whose chapter is gone', () => {
        const family = familyChapterWords({ 'n3-fam-old': words });
        family.textOf('n3-fam-new');
        expect(family.problems()).toEqual(['"n3-fam-new" has no title and introduction', '"n3-fam-old" is not a chapter any more']);
    });
});

describe.skipIf(!built)('contrast lessons against the teaching order', () => {
    let order: GrammarTeachingOrder;
    let contrasts: GrammarContrastIndex;
    let position: Map<string, number>;
    let chapterOf: Map<string, string>;

    beforeAll(() => {
        order = JSON.parse(fs.readFileSync(ORDER_PATH, 'utf-8'));
        contrasts = JSON.parse(fs.readFileSync(CONTRASTS_PATH, 'utf-8'));
        position = new Map(order.order.map((id, i) => [id, i]));
        chapterOf = new Map();
        for (const chapter of order.chapters) for (const id of chapter.points) chapterOf.set(id, chapter.id);
    });

    it('never teaches a focus that is introduced before one of its vs siblings', () => {
        // The one invariant a contrast lesson has to satisfy: it teaches which
        // of several KNOWN forms to reach for, so every sibling it names must
        // already have been met by the time the focus arrives.
        const offenders: string[] = [];
        for (const [familyId, family] of Object.entries(contrasts)) {
            for (const lesson of family.lessons) {
                for (const case_ of lesson.cases) {
                    for (const sibling of case_.vs) {
                        if (position.get(sibling)! > position.get(case_.focus)!) {
                            offenders.push(`${familyId}/${lesson.id}: ${case_.focus} before ${sibling}`);
                        }
                    }
                }
            }
        }
        expect(offenders).toEqual([]);
    });

    it('anchors every lesson to the chapter of its last-introduced member', () => {
        const offenders: string[] = [];
        for (const [familyId, family] of Object.entries(contrasts)) {
            for (const lesson of family.lessons) {
                const last = lesson.points.reduce((a, b) => (position.get(a)! >= position.get(b)! ? a : b));
                if (lesson.taughtInChapterId !== chapterOf.get(last)) {
                    offenders.push(`${familyId}/${lesson.id}: anchored to ${lesson.taughtInChapterId}, last member ${last} is in ${chapterOf.get(last)}`);
                }
            }
        }
        expect(offenders).toEqual([]);
    });

    it('never names an interchangeable member in a lesson', () => {
        // A 'variant' sibling has no differentiator, so a lesson about it would
        // be inventing one. build-grammar.ts enforces this at compile time; this
        // re-checks it against the emitted index, where both lists coexist.
        const offenders: string[] = [];
        for (const [familyId, family] of Object.entries(contrasts)) {
            const interchangeable = new Set(family.interchangeable ?? []);
            for (const lesson of family.lessons) {
                for (const id of lesson.points) {
                    if (interchangeable.has(id)) offenders.push(`${familyId}/${lesson.id}: ${id}`);
                }
            }
        }
        expect(offenders).toEqual([]);
    });
});

describe.skipIf(!built)('point kinds', () => {
    let points: GrammarPoint[];

    beforeAll(() => {
        points = fs.readdirSync(POINTS_DIR)
            .filter(f => f.endsWith('.json'))
            .map(f => JSON.parse(fs.readFileSync(path.join(POINTS_DIR, f), 'utf-8')));
    });

    it('gives every point a kind', () => {
        expect(points.filter(p => !p.kind).map(p => p.id)).toEqual([]);
    });

    it('only uses known kinds', () => {
        const known = new Set(['construction', 'inflection', 'lexical']);
        expect(points.filter(p => !known.has(p.kind)).map(p => p.id)).toEqual([]);
    });

    it('gives every inflection point a `derives`', () => {
        // The transformation quiz keys off `derives`; an inflection without one
        // is classified but unteachable.
        const missing = points.filter(p => p.kind === 'inflection' && !derivesOf(p)).map(p => p.id);
        expect(missing).toEqual([]);
    });

    it('never puts `derives` on a non-inflection point', () => {
        expect(points.filter(p => p.kind !== 'inflection' && derivesOf(p)).map(p => p.id)).toEqual([]);
    });

    it('classifies the load-bearing derivations as inflection', () => {
        // Regression guard on the specific points that motivated the field. If any
        // of these silently becomes a 'construction', it goes back to being drilled
        // by blanking a fixed kana instead of asking for the conjugation.
        const byId = new Map(points.map(p => [p.id, p]));
        for (const id of ['n5-046', 'n4-021', 'n4-063', 'n4-020', 'n4-906']) {
            expect(byId.get(id)?.kind, `${id} should be an inflection`).toBe('inflection');
        }
    });

    it('keeps points that merely CONSUME a form as constructions', () => {
        // The distinction the field exists to make: `Verb たほうがいい` presupposes
        // the past tense but its answer key is always ほうがいい.
        const byId = new Map(points.map(p => [p.id, p]));
        for (const id of ['n4-025', 'n5-047', 'n5-049', 'n4-029']) {
            expect(byId.get(id)?.kind, `${id} should be a construction`).toBe('construction');
        }
    });
});

describe.skipIf(!built)('banned glyphs', () => {
    /**
     * The em dash and the Unicode arrows render inconsistently across the app's
     * fonts and are banned from every user-facing value project-wide. The
     * upstream snapshot uses both freely, so `sanitizeGlyphs` strips them at
     * build time - this asserts the output, which is what actually reaches the
     * UI, rather than trusting the transform.
     */
    const BANNED = /[—→←↑↓⇒]/;

    it('leaves none in the title, the romaji or any text of any compiled point', () => {
        const offenders: string[] = [];
        for (const file of fs.readdirSync(POINTS_DIR)) {
            if (!file.endsWith('.json')) continue;
            const point: GrammarPoint = JSON.parse(fs.readFileSync(path.join(POINTS_DIR, file), 'utf-8'));
            for (const value of [point.title, point.romaji ?? '', ...textValues(point.text)]) {
                if (BANNED.test(value)) offenders.push(`${point.id}: ${value}`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('leaves none in a chapter title or summary', () => {
        const order: GrammarTeachingOrder = JSON.parse(fs.readFileSync(ORDER_PATH, 'utf-8'));
        const offenders = order.chapters
            .filter(c => textValues(c.text).some(value => BANNED.test(value)))
            .map(c => c.id);
        expect(offenders).toEqual([]);
        // Not vacuous: every chapter has its English title and summary.
        expect(order.chapters.filter(c => !chapterTitle(c) || !proseOf(c.text, 'en', 'summary')).map(c => c.id)).toEqual([]);
    });
});

describe.skipIf(!built)('upstream corrections', () => {
    /**
     * overrides.json corrects the vendored snapshot at build time rather than by
     * editing it. Both operations fail silently if they stop applying - a
     * `removeExamples` entry that no longer matches leaves the bad sentence in
     * place, and a `formation` override that is ignored leaves locatePattern
     * anchoring against the wrong attachment. The build throws on drift; this
     * asserts the output.
     */
    const OVERRIDES_PATH = './data/raw/grammar/overrides.json';
    const hasOverrides = fs.existsSync(OVERRIDES_PATH);
    let overrides: [string, { formation?: string; removeExamples?: string[] }][];
    let points: Map<string, GrammarPoint>;

    beforeAll(() => {
        const raw: Record<string, { formation?: string; removeExamples?: string[] }> =
            hasOverrides ? JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf-8')) : {};
        overrides = Object.entries(raw).filter(([id]) => !id.startsWith('_'));
        points = new Map();
        for (const file of fs.readdirSync(POINTS_DIR)) {
            if (!file.endsWith('.json')) continue;
            const point: GrammarPoint = JSON.parse(fs.readFileSync(path.join(POINTS_DIR, file), 'utf-8'));
            points.set(point.id, point);
        }
    });

    it.skipIf(!hasOverrides)('targets only points that actually survive to the output', () => {
        // An override on a point dropped by duplicates.json can never apply.
        expect(overrides.filter(([id]) => !points.has(id)).map(([id]) => id)).toEqual([]);
    });

    it.skipIf(!hasOverrides)('removes every example it says it removes', () => {
        const survivors: string[] = [];
        for (const [id, entry] of overrides) {
            for (const jp of entry.removeExamples ?? []) {
                if (points.get(id)!.examples.some(ex => ex.jp === jp)) survivors.push(`${id}: ${jp}`);
            }
        }
        expect(survivors).toEqual([]);
    });

    it.skipIf(!hasOverrides)('uses the corrected formation, not the upstream one', () => {
        for (const [id, entry] of overrides) {
            if (!entry.formation) continue;
            // Compared after glyph sanitisation, which also runs on formation.
            expect((proseOf(points.get(id)!.text, 'en', 'formation') ?? '').replace(/\s+/g, ' '))
                .toBe(entry.formation.replace(/\s+/g, ' '));
        }
    });

    it('never leaves a point with fewer than two examples', () => {
        // Removals are the only thing that can drive a point below its upstream
        // four, and one example means the same sentence forever.
        //
        // Authored inflection points (base-paradigm / mood / conditional forms in
        // inflection-points.json) are the one exception: they carry no examples by
        // design, because they are drilled from the conjugator, not taught from
        // sentences. Every example-BEARING point still must have >= 2.
        const thin = [...points.values()]
            .filter(p => p.examples.length < 2)
            .filter(p => !(p.kind === 'inflection' && p.examples.length === 0))
            .map(p => `${p.id} (${p.examples.length})`);
        expect(thin).toEqual([]);
    });
});

describe.skipIf(!built)('contrast merges', () => {
    /**
     * A 'contrast' entry in duplicates.json collapses a pair that is NOT the
     * same pattern - た vs る, affirmative vs negative, destination vs purpose -
     * on the grounds that the cloze blanks a byte-identical string in both, so
     * the difference is never the thing being asked. That trade is only safe if
     * two things hold, and neither is visible at runtime if it breaks: the
     * dropped side's examples must survive on the canonical (they are the only
     * place the other setting appears at all), and the canonical must state the
     * difference outright.
     */
    const DUPLICATES_PATH = './data/raw/grammar/duplicates.json';
    let contrast: [string, { canonical: string; differentiator?: string }][];
    let points: Map<string, GrammarPoint>;

    beforeAll(() => {
        const map: Record<string, { canonical: string; relation?: string; differentiator?: string }> =
            JSON.parse(fs.readFileSync(DUPLICATES_PATH, 'utf-8'));
        contrast = Object.entries(map).filter(([, e]) => e.relation === 'contrast') as typeof contrast;
        points = new Map();
        for (const file of fs.readdirSync(POINTS_DIR)) {
            if (!file.endsWith('.json')) continue;
            const point: GrammarPoint = JSON.parse(fs.readFileSync(path.join(POINTS_DIR, file), 'utf-8'));
            points.set(point.id, point);
        }
    });

    it('has at least one, so the rest of this block is not vacuous', () => {
        expect(contrast.length).toBeGreaterThan(0);
    });

    it('keeps every canonical, and drops every donor', () => {
        for (const [donor, entry] of contrast) {
            expect(points.has(entry.canonical), `${donor}'s canonical ${entry.canonical} is missing`).toBe(true);
            expect(points.has(donor), `${donor} was absorbed but still emitted`).toBe(false);
        }
    });

    it('absorbs the donated examples rather than discarding them', () => {
        // Four per raw entry upstream, so a canonical with one donor carries 8.
        const donorsPerCanonical = new Map<string, number>();
        for (const [, entry] of contrast) {
            donorsPerCanonical.set(entry.canonical, (donorsPerCanonical.get(entry.canonical) ?? 0) + 1);
        }
        for (const [canonicalId, donors] of donorsPerCanonical) {
            const point = points.get(canonicalId)!;
            expect(point.examples.length, `${canonicalId} absorbed ${donors} donor(s)`)
                .toBeGreaterThan(4 * donors);
        }
    });

    it('states the differentiator on the surviving point', () => {
        for (const [donor, entry] of contrast) {
            expect(entry.differentiator, `${donor} has no differentiator`).toBeTruthy();
            const note = proseOf(points.get(entry.canonical)?.text, 'en', 'usageNote') ?? '';
            expect(note, `${entry.canonical} does not carry ${donor}'s differentiator`)
                .toContain(entry.differentiator!);
        }
    });

    it('never uses a banned glyph in a differentiator', () => {
        // usageNote renders in the app, and em dashes / arrow glyphs are banned
        // in user-facing values.
        for (const [donor, entry] of contrast) {
            expect(entry.differentiator!, `${donor}`).not.toMatch(/[—→←↑↓⇒]/);
        }
    });
});

describe.skipIf(!fs.existsSync('./build/assembled/grammar/index/browse.json'))('browse index', () => {
    let browse: {
        points: { id: string; kind: string; orderIndex: number | null; variantOf?: string; jlptLevel: number }[];
        stats: Record<string, unknown> & { points: number; introduced: number; variants: number; byKind: Record<string, number> };
    };
    let pointIds: Set<string>;

    beforeAll(() => {
        browse = JSON.parse(fs.readFileSync('./build/assembled/grammar/index/browse.json', 'utf-8'));
        pointIds = new Set(fs.readdirSync(POINTS_DIR).filter(f => f.endsWith('.json')).map(f => f.replace('.json', '')));
    });

    it('has exactly one row per compiled point', () => {
        expect(browse.points).toHaveLength(pointIds.size);
        const ids = new Set(browse.points.map(p => p.id));
        expect(ids.size).toBe(browse.points.length);
        expect([...pointIds].filter(id => !ids.has(id))).toEqual([]);
    });

    it('agrees with the teaching order about what is introduced', () => {
        // The browse page shows "not introduced" from this field, so a drift here
        // would misreport the dataset rather than merely look wrong.
        const order: GrammarTeachingOrder = JSON.parse(fs.readFileSync(ORDER_PATH, 'utf-8'));
        const introduced = browse.points.filter(p => p.orderIndex !== null);
        expect(introduced).toHaveLength(order.order.length);

        for (const row of browse.points) {
            if (row.orderIndex === null) continue;
            expect(order.order[row.orderIndex], `${row.id} claims order index ${row.orderIndex}`).toBe(row.id);
        }
    });

    it('marks exactly the realization variants as excluded from the order', () => {
        const excluded = browse.points.filter(p => p.orderIndex === null).map(p => p.id).sort();
        const variants = browse.points.filter(p => p.variantOf).map(p => p.id).sort();
        expect(excluded).toEqual(variants);
    });

    it('reports stats that match its own rows', () => {
        expect(browse.stats.points).toBe(browse.points.length);
        expect(browse.stats.introduced).toBe(browse.points.filter(p => p.orderIndex !== null).length);
        expect(browse.stats.variants).toBe(browse.points.filter(p => p.variantOf).length);

        const kindCounts: Record<string, number> = {};
        for (const row of browse.points) kindCounts[row.kind] = (kindCounts[row.kind] ?? 0) + 1;
        expect(browse.stats.byKind).toEqual(kindCounts);
    });

    it('is sorted introduction-order first, variants last', () => {
        const firstNull = browse.points.findIndex(p => p.orderIndex === null);
        if (firstNull === -1) return;
        expect(browse.points.slice(firstNull).every(p => p.orderIndex === null)).toBe(true);
    });
});
