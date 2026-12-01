import fs from 'fs';
import path from 'path';
import type { GrammarExample, GrammarPoint } from '../models/grammar.model';
import type { Sentence } from '../models/sentence.model';
import type { Vocabulary } from '../models/vocabulary.model';

export const COMPILED_DIR = './build/assembled';
export const VOCAB_DIR = path.join(COMPILED_DIR, 'vocab');
export const SENTENCES_DIR = path.join(COMPILED_DIR, 'sentences');
export const GRAMMAR_POINTS_DIR = path.join(COMPILED_DIR, 'grammar', 'points');
export const GRAMMAR_MINED_DIR = path.join(COMPILED_DIR, 'grammar', 'mined');

export function readJson<T>(file: string): T {
    // Compiled output of this repo's own build, already typed by it.
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
}

function jsonFiles(dir: string): string[] {
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort() : [];
}

export interface CompiledData {
    vocab: Vocabulary[];
    sentencesByVocab: Map<string, Sentence[]>;
    grammarExamples: GrammarExample[];
}

/**
 * The committed output, as CI built it. The scripts run by hand with the engine (build:audio,
 * measure:accent) read it: the dataset is never built locally, so a checkout has no build/.
 * Its words, sentences and grammar examples hold every field they read.
 */
export const COMMITTED_DIR = './compiled';

/** The compiled words, their sentences, and every grammar example (authored and mined), under `root`. */
export function loadCompiled(root: string = COMPILED_DIR): CompiledData {
    const vocabDir = path.join(root, 'vocab');
    const sentencesDir = path.join(root, 'sentences');
    const pointsDir = path.join(root, 'grammar', 'points');
    const minedDir = path.join(root, 'grammar', 'mined');
    if (!fs.existsSync(vocabDir)) throw new Error(`${vocabDir} not found`);
    const vocab = jsonFiles(vocabDir).map(f => readJson<Vocabulary>(path.join(vocabDir, f)));
    const sentencesByVocab = new Map<string, Sentence[]>();
    for (const f of jsonFiles(sentencesDir)) sentencesByVocab.set(path.basename(f, '.json'), readJson<Sentence[]>(path.join(sentencesDir, f)));
    const grammarExamples: GrammarExample[] = [];
    for (const f of jsonFiles(pointsDir)) grammarExamples.push(...readJson<GrammarPoint>(path.join(pointsDir, f)).examples);
    for (const f of jsonFiles(minedDir)) grammarExamples.push(...readJson<GrammarExample[]>(path.join(minedDir, f)));
    return { vocab, sentencesByVocab, grammarExamples };
}
