import fs from 'fs';
import path from 'path';
import { describe, it, expect, beforeAll } from 'vitest';
import kuromoji from 'kuromoji';
import { POINT_FORMS } from './build-conjugations';
import { INFLECTION_POINTS_PATH, LEVEL_FILES, OVERRIDES_PATH, RAW_DIR, readAuthoredJson } from './build-grammar';
import { formationProblems, kuromojiClassifier } from '../src/utils/formationCheck';
import type { ClassifyWord } from '../src/utils/formationCheck';

/**
 * Every inflection point's formation, as the build resolves it (an overrides.json formation, or
 * the formation of the entry it adopts, over the upstream one; an authored point's own), checked
 * against the conjugator by formationProblems. Read from the raw sources, so it runs without a build.
 */
function inflectionFormations(): Record<string, string> {
    const overrides = readAuthoredJson<Record<string, { formation?: string; adopt?: string }>>(OVERRIDES_PATH);
    const authored = readAuthoredJson<Record<string, { formation?: string }>>(INFLECTION_POINTS_PATH);
    const upstream = new Map<string, string>();
    for (const [level, file] of Object.entries(LEVEL_FILES)) {
        const entries = JSON.parse(fs.readFileSync(path.join(RAW_DIR, file), 'utf-8')) as { formation: string }[];
        entries.forEach((entry, i) => upstream.set(`n${level}-${String(i + 1).padStart(3, '0')}`, entry.formation));
    }
    return Object.fromEntries(Object.keys(POINT_FORMS).map(id => {
        const override = overrides[id];
        const formation = override?.formation ?? authored[id]?.formation ?? upstream.get(override?.adopt ?? id);
        if (formation === undefined) throw new Error(`${id} is in POINT_FORMS but has no formation in the raw sources`);
        return [id, formation];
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
        const problems = Object.entries(inflectionFormations())
            .flatMap(([id, formation]) => formationProblems(id, POINT_FORMS[id], formation, classifyWord));
        expect(problems).toEqual([]);
    });
});
