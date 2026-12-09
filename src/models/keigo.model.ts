// A word's keigo, as compiled into its core vocab file (scripts/build-keigo.ts builds it from the
// hand-authored data/raw/vocab/keigo.json). Types only, like synonym.model.ts, so a reader's type
// graph never reaches a Node script.
import type { SynonymForms } from './synonym.model';

/**
 * - `sonkeigo`: honorific, raises the person spoken about (いらっしゃる, おっしゃる, お母さん).
 * - `kenjougo`: humble, lowers the speaker and their side (おる, 申す, 母).
 * - `teineigo`: polite, to the listener (ございます, ありがとうございます).
 * - `bikago`: a beautified word, the お/ご of お茶 and お金, said of anyone's.
 */
export type KeigoKind = 'sonkeigo' | 'kenjougo' | 'teineigo' | 'bikago';

/**
 * Another word, named by id and by the senses that take part, with its answerable forms
 * embedded (`w`, `r`, `pos`, `u`, as a near-synonym's), so grading a typed answer never fetches
 * the other word's file.
 */
export interface KeigoLink extends Omit<SynonymForms, 'f'> {
    id: string;
    /** The other word's senses: indices into its JMdict senses, in the order its English text lists them. */
    senses: number[];
}

/** A pair's other side, or a keigo form of a plain word, with its own kind. */
export interface KeigoKindLink extends KeigoLink {
    kind: KeigoKind;
}

/**
 * A plain word a keigo entry stands for, with the plain word's other keigo forms on those senses
 * (gokan-dataset#73): おる's link to いる lists いらっしゃる, おいでになる and ござる, so a quiz on
 * おる tells いらっしゃる typed for it (the wrong register) from a plain miss, from おる alone.
 */
export interface KeigoPlainLink extends KeigoLink {
    /** Absent when the plain word has no other keigo form on any of these senses. */
    others?: KeigoKindLink[];
}

/** The word is keigo in these senses (`Vocabulary.keigo`). */
export interface KeigoEntry {
    /** Its own senses the entry covers: 見える is honorific only in "to come". */
    senses: number[];
    kind: KeigoKind;
    /**
     * The plain words it stands for: いらっしゃる for いる, 行く and 来る, お茶 for 茶. Absent when
     * none is in use (お腹, 陛下, ございます's dated sense).
     */
    plain?: KeigoPlainLink[];
    /**
     * The other side of a pair whose sides are both keigo and neither plain: 母 (kenjougo, one's
     * own mother) and お母さん (sonkeigo, someone else's), 弊社 and 御社. Each side lists the other.
     */
    pair?: KeigoKindLink[];
}

/** A plain word's keigo forms in these senses (`Vocabulary.keigoForms`): the reverse of `KeigoEntry.plain`. */
export interface KeigoForms {
    /** Its own senses the forms stand for: いる's "to be" has いらっしゃる and おる. */
    senses: number[];
    forms: KeigoKindLink[];
}
