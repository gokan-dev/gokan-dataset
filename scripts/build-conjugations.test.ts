import fs from 'fs';
import { describe, it, expect } from 'vitest';
import type { GrammarConjugations } from '../src/models/grammar.model';
import { placeTraps, trapsFor, TRAP_VERBS } from './build-conjugations';

describe('trap verbs', () => {
    it('gives each drill two, rotating so every trap verb is used', () => {
        expect(trapsFor(0, 'te')).toEqual(['帰る', '入る']);
        expect(trapsFor(1, 'te')).toEqual(['走る', '知る']);
        expect(trapsFor(2, 'te')).toEqual(['切る', '帰る']);
        const used = new Set([0, 1, 2].flatMap(i => trapsFor(i, 'plain-negative')));
        expect([...used].sort()).toEqual([...TRAP_VERBS].sort());
    });

    it('never gives the potential a verb whose potential is another word (知れる, 入れる)', () => {
        const used = new Set(Array.from({ length: 10 }, (_, i) => trapsFor(i, 'potential')).flat());
        expect(used.has('知る')).toBe(false);
        expect(used.has('入る')).toBe(false);
    });

    it('moves the traps to fixed places, once each', () => {
        const pool = ['言う', '行く', '帰る', '待つ', '出す', '呼ぶ', '死ぬ', '飲む', '急ぐ'].map(lemma => ({ lemma }));
        const placed = placeTraps(pool, [{ lemma: '帰る' }, { lemma: '切る' }]).map(c => c.lemma);
        expect(placed).toEqual(['言う', '行く', '帰る', '待つ', '出す', '呼ぶ', '死ぬ', '切る', '飲む', '急ぐ']);
    });
});

/** Over the built drills; skips itself without a build, like the other compiled-output tests. */
const CONJUGATIONS_PATH = './build/assembled/grammar/conjugations.json';

describe.skipIf(!fs.existsSync(CONJUGATIONS_PATH))('built drills', () => {
    const drills = (): GrammarConjugations => JSON.parse(fs.readFileSync(CONJUGATIONS_PATH, 'utf-8'));

    it('carry two trap verbs in every drill that asks godan verbs', () => {
        const short = Object.entries(drills())
            .filter(([, d]) => d.items.some(item => item.wordClass === 'godan'))
            .filter(([, d]) => d.items.filter(item => item.looksIchidan).length < 2)
            .map(([id]) => id);
        expect(short).toEqual([]);
    });

    it('mark exactly the trap verbs', () => {
        const items = Object.values(drills()).flatMap(d => d.items);
        expect(items.filter(item => item.looksIchidan && !TRAP_VERBS.includes(item.lemma))).toEqual([]);
        expect(items.filter(item => !item.looksIchidan && TRAP_VERBS.includes(item.lemma))).toEqual([]);
    });
});
