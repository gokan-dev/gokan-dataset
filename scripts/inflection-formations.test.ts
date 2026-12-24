import { describe, it, expect, beforeAll } from 'vitest';
import kuromoji from 'kuromoji';
import { POINT_FORMS } from './build-conjugations';
import { LESSONS_PATH, readAuthoredJson } from './build-grammar';
import { compileSteps, formationText } from '../src/utils/lessonSteps';
import type { AuthoredLesson } from '../src/utils/lessonSteps';
import { formationProblems, kuromojiClassifier } from '../src/utils/formationCheck';
import type { ClassifyWord } from '../src/utils/formationCheck';

/**
 * Every conjugation point's formation, as the build writes it from its lesson (lessons.json),
 * checked against the conjugator by formationProblems. Its results are computed, so what is left
 * to check is that a rule shows every kind of word, and that no rule names a wrong form in words.
 */
function inflectionFormations(classifyWord: ClassifyWord): Record<string, string> {
    const lessons = readAuthoredJson<Record<string, AuthoredLesson>>(LESSONS_PATH);
    return Object.fromEntries(Object.entries(POINT_FORMS).map(([id, form]) => {
        const lesson = lessons[id];
        if (!lesson) throw new Error(`${id} is in POINT_FORMS but has no lesson`);
        return [id, formationText(lesson.steps, compileSteps(id, form, lesson.steps, classifyWord), lesson.note)];
    }));
}

describe('inflection point formations', () => {
    let classifyWord: ClassifyWord;

    beforeAll(async () => {
        const tokenizer = await new Promise<kuromoji.Tokenizer<kuromoji.IpadicFeatures>>((resolve, reject) => {
            kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
                if (err) reject(err); else resolve(t);
            });
        });
        classifyWord = kuromojiClassifier(tokenizer);
    }, 30000);

    it('agree with the conjugator, with a worked example for every class they apply to', () => {
        const problems = Object.entries(inflectionFormations(classifyWord))
            .flatMap(([id, formation]) => formationProblems(id, POINT_FORMS[id], formation, classifyWord));
        expect(problems).toEqual([]);
    });
});
