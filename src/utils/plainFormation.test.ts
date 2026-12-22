import { describe, expect, it } from 'vitest';
import { plainFormation } from './plainFormation';

describe('plainFormation', () => {
    it('gives each form one name, whatever the source called it', () => {
        for (const stem of ['Verb-ますstem', 'Verb-stem', 'Verb-masu-stem', 'Verb stem', 'Verb-ます stem', 'Verb (ます-stem)']) {
            expect(plainFormation(`${stem} + にくい`)).toBe('Verb (without ます) + にくい');
        }
        for (const te of ['Verb-て form', 'Verb-てform', 'Verb-te form', 'Verb-て-form']) expect(plainFormation(`${te} + ある`)).toBe('Verb て-form + ある');
        for (const ta of ['Verb-た form', 'Verb-casual-past', 'Verb-ta', 'Verb-past']) expect(plainFormation(`${ta} + あとで`)).toBe('Verb た-form + あとで');
        for (const nai of ['Verb-negative', 'Verb-ない-form', 'Verb-ないform']) expect(plainFormation(`${nai} + でください`)).toBe('Verb ない-form + でください');
        expect(plainFormation('Verb-ないstem + ずとも')).toBe('Verb ない-form (without ない) + ずとも');
        expect(plainFormation('Verb-ない form (without ない) + ないと')).toBe('Verb ない-form (without ない) + ないと');
    });

    it('changes only the names of forms, never the pattern', () => {
        expect(plainFormation('Verb-casual + かもしれない, い-Adjective + かもしれない')).toBe('Verb (casual form) + かもしれない, い-Adjective + かもしれない');
        expect(plainFormation('Verb + たら, Noun + だったら')).toBe('Verb + たら, Noun + だったら');
        expect(plainFormation('Noun + に + なります')).toBe('Noun + に + なります');
    });

    it('says sentence and description, not clause and predicate', () => {
        expect(plainFormation('Clause A + でも + Clause B')).toBe('Sentence A + でも + Sentence B');
    });
});
