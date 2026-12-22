import fs from 'fs';
import path from 'path';
import { describe, it, expect } from 'vitest';
import { AUTHORED_POINTS_PATH, LESSONS_PATH, LEVEL_FILES, OVERRIDES_PATH, RAW_DIR, readAuthoredJson } from './build-grammar';
import { GENERATED_CHAPTERS } from './build-curriculum';
import type { AuthoredLesson } from '../src/utils/lessonSteps';
import { plainFormation } from '../src/utils/plainFormation';
import { hardWordsIn } from '../src/utils/plainWords';

/**
 * A lesson is written in plain words (docs/GRAMMAR_TEACHING_MODEL.md, D7). Checked over the raw
 * sources, so it runs without a build: every text Gokan wrote for a learner, the explanations of
 * every point at every level as the build resolves them (an override over the upstream text), and
 * every construction's formation, in its plain version.
 */

type Text = [where: string, text: string | undefined];
interface Explained { short_explanation: string; long_explanation: string; formation: string }

const raw = <T>(name: string): Record<string, T> => {
    const entries = Object.entries(readAuthoredJson<Record<string, T>>(path.join(RAW_DIR, name)));
    return Object.fromEntries(entries.filter(([id]) => !id.startsWith('_')));
};
const authored = <T>(file: string): [string, T][] =>
    Object.entries(readAuthoredJson<Record<string, T>>(file)).filter(([id]) => !id.startsWith('_'));

/** The texts of the lessons and chapters, held to the writing rules of a finished lesson. */
function lessonTexts(): Text[] {
    const lessons = authored<AuthoredLesson>(LESSONS_PATH).flatMap(([id, l]): Text[] => [
        [`${id} name`, l.name], [`${id} meaning`, l.meaning], [`${id} more`, l.more], [`${id} note`, l.note],
        ...l.steps.map((s, i): Text => [`${id} step ${i + 1}`, s.rule]),
    ]);
    const points = authored<Explained>(AUTHORED_POINTS_PATH).flatMap(([id, p]): Text[] => [[`${id} meaning`, p.short_explanation], [`${id} more`, p.long_explanation]]);
    const curriculum = (file: string, key: 'chapters' | 'themes'): Text[] => {
        const list = (JSON.parse(fs.readFileSync(`data/curriculum/${file}`, 'utf-8')) as Record<string, { id: string; title: string; summary: string }[]>)[key];
        return list.flatMap((c): Text[] => [[`${c.id} title`, c.title], [`${c.id} summary`, c.summary]]);
    };
    const templates = GENERATED_CHAPTERS.en;
    const generated = [templates.ladder('Family'), templates.levelGated('N3', 'Family', 3), templates.family('N3', 'Family', 3), templates.further('N3', 1, 2)];
    return [...lessons, ...points, ...curriculum('chapters.json', 'chapters'), ...curriculum('themes.json', 'themes').filter(([where]) => where.startsWith('n3')), ...generated.map((g, i): Text => [`generated chapter ${i}`, g.summary])];
}

interface Correction { adopt?: string; formation?: string; shortExplanation?: string; longExplanation?: string; examples?: { jp: string; en: string }[] }

/** Every imported construction, at every level, with what overrides.json says of it. */
function constructions(): { id: string; upstream: Explained; override: Correction }[] {
    const overrides = raw<Correction>('overrides.json');
    const duplicates = raw<unknown>('duplicates.json');
    const lessons = new Set(authored<AuthoredLesson>(LESSONS_PATH).map(([id]) => id));
    return Object.entries(LEVEL_FILES).flatMap(([level, file]) =>
        (JSON.parse(fs.readFileSync(path.join(RAW_DIR, file), 'utf-8')) as Explained[])
            .map((upstream, i) => ({ id: `n${level}-${String(i + 1).padStart(3, '0')}`, upstream }))
            .filter(({ id }) => !(id in duplicates) && !lessons.has(id))
            .map(({ id, upstream }) => ({ id, upstream, override: overrides[id] ?? {} })));
}

/** The explanations of every construction, and the sentences Gokan chose for some. */
function constructionTexts(): Text[] {
    return constructions().flatMap(({ id, upstream, override }): Text[] => [
        [`${id} meaning`, override.shortExplanation ?? upstream.short_explanation],
        [`${id} more`, override.longExplanation ?? upstream.long_explanation],
        ...(override.examples ?? []).flatMap((e, i): Text[] => [[`${id} sentence ${i + 1}`, e.jp], [`${id} translation ${i + 1}`, e.en]]),
    ]);
}

/** Every other text a learner reads. */
function otherTexts(): Text[] {
    const duplicates = raw<unknown>('duplicates.json');
    const formations = constructions().map(({ id, upstream, override }): Text => [`${id} formation`, plainFormation(override.formation ?? upstream.formation)]);
    const notes = Object.entries(raw<{ usageNote?: string; family?: { name: string } }>('formality.json'))
        .filter(([id]) => !(id in duplicates))
        .flatMap(([id, e]): Text[] => [[`${id} usage note`, e.usageNote], [`${id} family`, e.family?.name]]);
    const cases = Object.entries(raw<{ lessons?: { id: string; cases: { situation: string; guidance: string }[] }[] }>('contrasts.json'))
        .flatMap(([family, f]) => (f.lessons ?? []).flatMap(l => l.cases.flatMap((c): Text[] => [[`${family}/${l.id} situation`, c.situation], [`${family}/${l.id} guidance`, c.guidance]])));
    const themes = (JSON.parse(fs.readFileSync('data/curriculum/themes.json', 'utf-8')) as { themes: { id: string; title: string; summary: string }[] }).themes
        .flatMap((t): Text[] => [[`${t.id} title`, t.title], [`${t.id} summary`, t.summary]]);
    return [...formations, ...notes, ...cases, ...themes];
}

const problems = (texts: Text[], check: (text: string) => string[]): string[] =>
    texts.flatMap(([where, text]) => (text === undefined ? [] : check(text).map(p => `${where}: ${p}`)));

describe('plain words', () => {
    it('no text for a learner uses a grammar term where plain words or an example would do', () => {
        const texts = [...lessonTexts(), ...constructionTexts(), ...otherTexts()];
        expect(texts.length).toBeGreaterThan(2500);
        expect(problems(texts, hardWordsIn)).toEqual([]);
    });

    it('a lesson or a chapter introduction has no semicolon and no long dash', () => {
        expect(problems([...lessonTexts(), ...constructionTexts()], text => (/[;；\u2014]/.test(text) ? [`"${text}"`] : []))).toEqual([]);
    });

    it('every meaning is short enough to read at a glance', () => {
        const meanings = [...lessonTexts(), ...constructionTexts()].filter(([where]) => where.endsWith(' meaning'));
        expect(problems(meanings, text => (text.length > 150 ? [String(text.length)] : []))).toEqual([]);
    });

    it('every construction is explained by Gokan, with a Japanese example in its meaning', () => {
        const bare = constructions().filter(({ override }) => !override.adopt && !/[ぁ-んァ-ヶ一-龯]{2}/.test(override.shortExplanation ?? '')).map(({ id }) => id);
        expect(bare).toEqual([]);
    });

    it('reads the overrides the build reads', () => {
        expect(OVERRIDES_PATH).toBe(`${RAW_DIR}/overrides.json`);
    });
});
