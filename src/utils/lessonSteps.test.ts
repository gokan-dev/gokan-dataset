import { describe, expect, it } from 'vitest';
import type { WordClass } from './conjugator';
import { compileSteps, formationText } from './lessonSteps';
import type { AuthoredStep } from './lessonSteps';

const words: Record<string, { cls: WordClass; reading: string }> = {
    書く: { cls: { kind: 'godan', row: 'ka', teVoiced: false, teKana: 'いて' }, reading: 'かく' },
    食べる: { cls: { kind: 'ichidan' }, reading: 'たべる' },
    する: { cls: { kind: 'irregular', lemma: 'する' }, reading: 'する' },
};
const classify = (word: string) => words[word] ?? null;
const godan = (extra: Partial<AuthoredStep> = {}): AuthoredStep => ({ kind: 'godan', rule: 'Change く to け, then add る.', words: ['書く'], ...extra });

describe('compileSteps', () => {
    it('computes what each word becomes, with its reading', () => {
        expect(compileSteps('p', 'potential', [godan()], classify)).toEqual([
            { kind: 'godan', pairs: [{ from: '書く', fromReading: 'かく', to: '書ける', toReading: 'かける' }] },
        ]);
    });

    it('shows the short form when the step asks for it', () => {
        expect(compileSteps('p', 'causative-passive', [godan({ short: true })], classify)[0].pairs[0].to).toBe('書かされる');
    });

    it('refuses a word filed under another kind, a word it does not know, and a form that does not exist', () => {
        expect(() => compileSteps('p', 'potential', [godan({ words: ['食べる'] })], classify)).toThrow('it is ichidan');
        expect(() => compileSteps('p', 'potential', [godan({ words: ['書け'] })], classify)).toThrow('no dictionary form');
        expect(() => compileSteps('p', 'potential', [{ kind: 'irregular', rule: '', words: ['する'] }], classify)).toThrow('no potential form');
    });
});

describe('formationText', () => {
    it('names each kind of word once, and ends with the note', () => {
        const steps = [godan(), godan({ rule: 'Again.' }), { kind: 'ichidan' as const, rule: 'Drop る, then add られる.', words: ['食べる'] }];
        expect(formationText(steps, compileSteps('p', 'potential', steps, classify), 'Why?')).toBe(
            'Godan verbs: Change く to け, then add る. (書く -> 書ける) Again. (書く -> 書ける) Ichidan verbs: Drop る, then add られる. (食べる -> 食べられる) Why?',
        );
    });
});
