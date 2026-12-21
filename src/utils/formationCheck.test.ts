import { describe, it, expect, beforeAll } from 'vitest';
import kuromoji from 'kuromoji';
import { classesShownBy, formationProblems, kuromojiClassifier, workedExamples } from './formationCheck';
import type { ClassifyWord } from './formationCheck';

describe('workedExamples', () => {
    it('reads both arrows, inside and outside brackets', () => {
        expect(workedExamples('Godan: a-row + せる (書く → 書かせる, 買う -> 買わせる).')).toEqual([
            { from: '書く', to: '書かせる' },
            { from: '買う', to: '買わせる' },
        ]);
    });

    it('stops a word at a full stop, a slash or a Japanese comma', () => {
        expect(workedExamples('する -> させる、くる -> こさせる / 食べる→食べさせる。')).toEqual([
            { from: 'する', to: 'させる' },
            { from: 'くる', to: 'こさせる' },
            { from: '食べる', to: '食べさせる' },
        ]);
    });

    it('finds nothing in a rule stated in prose', () => {
        expect(workedExamples('Group 1 Verbs: Change the last hiragana to ～せる')).toEqual([]);
    });
});

describe('classesShownBy', () => {
    it('asks a verb form for all three verb classes, an adjective form for its own', () => {
        expect(classesShownBy('causative')).toEqual(['godan', 'ichidan', 'irregular']);
        expect(classesShownBy('i-adj-te')).toEqual(['i-adjective']);
        expect(classesShownBy('na-adj-past')).toEqual(['na-adjective']);
    });
});

describe('formationProblems', () => {
    let classifyWord: ClassifyWord;

    beforeAll(async () => {
        const tokenizer = await new Promise<kuromoji.Tokenizer<kuromoji.IpadicFeatures>>((resolve, reject) => {
            kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
                if (err) reject(err); else resolve(t);
            });
        });
        classifyWord = kuromojiClassifier(tokenizer);
    }, 30000);

    it('passes a formation whose worked examples agree and cover every class', () => {
        const formation = 'Godan: a-row + せる (書く → 書かせる, 買う → 買わせる). Ichidan: drop る + させる (食べる → 食べさせる). する → させる, 来る → 来させる (くる → こさせる).';
        expect(formationProblems('n4-021', 'causative', formation, classifyWord)).toEqual([]);
    });

    it('fails the upstream causative, which states the godan rule in prose only (書せる)', () => {
        const upstream = 'Group 1 Verbs: Change the last hiragana to ～せる, Group 2 Verbs: Remove ～る and add ～させる, Group 3 Verbs: する -> させる, くる -> こさせる';
        expect(formationProblems('n4-021', 'causative', upstream, classifyWord))
            .toEqual(['n4-021: the formation shows no worked example for godan, ichidan']);
    });

    it('fails a worked example the conjugator disagrees with, which then shows nothing', () => {
        const problems = formationProblems('n4-021', 'causative', '書く → 書せる, 食べる → 食べさせる, する → させる', classifyWord);
        expect(problems).toHaveLength(2);
        expect(problems[0]).toContain('"書く -> 書せる" disagrees with the conjugator, which makes 書かせる');
        expect(problems[1]).toContain('no worked example for godan');
    });

    it('accepts a stem, the start of the form', () => {
        expect(formationProblems('n5-901', 'masu', '書く → 書き, 食べる → 食べ, する → します', classifyWord)).toEqual([]);
    });

    it('accepts an alternative the conjugator lists (the short causative-passive)', () => {
        expect(formationProblems('n4-020', 'causative-passive', '待つ → 待たされる, 食べる → 食べさせられる, する → させられる', classifyWord)).toEqual([]);
    });

    it('fails the short causative-passive of a す-ending verb', () => {
        const problems = formationProblems('n4-020', 'causative-passive', '話す → 話さされる, 食べる → 食べさせられる, する → させられる', classifyWord);
        expect(problems[0]).toContain('"話す -> 話さされる" disagrees');
    });

    it('fails a worked example that does not start from a dictionary form', () => {
        const problems = formationProblems('n5-905', 'plain-past', '書いて → 書いた, 食べる → 食べた, する → した', classifyWord);
        expect(problems).toHaveLength(2);
        expect(problems[0]).toContain('starts from "書いて", which is not a dictionary form');
        expect(problems[1]).toContain('no worked example for godan');
    });

    it('checks an adjective form against its own class only', () => {
        expect(formationProblems('n5-909', 'i-adj-past', '高い → 高かった, いい → よかった', classifyWord)).toEqual([]);
        expect(formationProblems('n5-912', 'na-adj-past', '静か → 静かだった', classifyWord)).toEqual([]);
    });
});
