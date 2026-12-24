import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeAll } from 'vitest';
import kuromoji from 'kuromoji';
import type { GrammarPoint, GrammarTeachingOrder } from '../src/models/grammar.model';
import { POINT_FORMS } from './build-conjugations';
import { hostProblems, orderProblems } from '../src/utils/buildingBlocks';
import { kuromojiClassifier } from '../src/utils/formationCheck';
import type { ClassifyWord } from '../src/utils/formationCheck';

/**
 * The building blocks (data/raw/grammar/building-blocks.json) against the built points: a base
 * is checked against what the examples write, so a base named by mistake shows up as a host word
 * that does not take it. Skips itself without a build, like build-curriculum.test.ts.
 */
const POINTS_DIR = './build/assembled/grammar/points';
const ORDER_PATH = './build/assembled/grammar/index/teaching-order.json';
const built = fs.existsSync(ORDER_PATH) && fs.existsSync(POINTS_DIR);

/**
 * Examples whose host is recorded under another word than the one that takes the base, with why.
 * Each one is a fault of the host's recording, not of the base.
 */
const KNOWN_HOST_EXCEPTIONS: Record<string, string> = {
    '雨が降り始めたとたん、みんなが傘をさした。': 'the host is the compound 降り始める, recorded as 降る',
    '彼が無事に帰ってきますように。': 'the host is the compound 帰ってくる, recorded as 帰る',
};

describe.skipIf(!built)('building blocks, as built', () => {
    let points: GrammarPoint[];
    let classify: ClassifyWord;

    beforeAll(async () => {
        points = fs.readdirSync(POINTS_DIR).filter(f => f.endsWith('.json'))
            .map(f => JSON.parse(fs.readFileSync(path.join(POINTS_DIR, f), 'utf-8')) as GrammarPoint);
        const tokenizer = await new Promise<kuromoji.Tokenizer<kuromoji.IpadicFeatures>>((resolve, reject) => {
            kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
                if (err) reject(err); else resolve(t);
            });
        });
        classify = kuromojiClassifier(tokenizer);
    }, 30000);

    it('names a base every example host takes', () => {
        const excused = (ex: GrammarPoint['examples'][number]) => ex.words.map(w => w.surface).join('') in KNOWN_HOST_EXCEPTIONS;
        const problems = points.flatMap(p => (p.builtOn && p.kind !== 'inflection'
            ? hostProblems(p.id, p.builtOn, p.examples.filter(ex => !excused(ex)), id => POINT_FORMS[id], classify)
            : []));
        expect(problems).toEqual([]);
    });

    it('lists only exceptions that still occur', () => {
        const sentences = new Set(points.flatMap(p => p.examples.map(ex => ex.words.map(w => w.surface).join(''))));
        expect(Object.keys(KNOWN_HOST_EXCEPTIONS).filter(jp => !sentences.has(jp))).toEqual([]);
    });

    it('introduces no point before what it is built on', () => {
        const order: GrammarTeachingOrder = JSON.parse(fs.readFileSync(ORDER_PATH, 'utf-8'));
        const builtOn = Object.fromEntries(points.flatMap(p => (p.builtOn ? [[p.id, p.builtOn]] : [])));
        expect(orderProblems(builtOn, order.order)).toEqual([]);
    });
});
