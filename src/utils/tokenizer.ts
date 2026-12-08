import type { IpadicFeatures, Tokenizer } from 'kuromoji';

export interface TokenMatch {
    start: number;
    length: number;
    reading?: string;
}

export interface TokenSpan {
    start: number;
    end: number;
    pos: string;
}

export function katakanaToHiragana(katakana: string): string {
    return katakana.replace(/[\u30A1-\u30F6]/g, function (match) {
        return String.fromCharCode(match.charCodeAt(0) - 0x60);
    });
}

/** A noun that names a way, so that 道を行く is "to go along the road", not "to conduct a road". */
const PATH_NOUN = /(道|通り|廊下|路|坂|橋|ホーム)$/;

/**
 * Which verb a 行っ token is, 行く or 行う, from its own clause. Both verbs make their te and ta
 * forms on the same stem (行って, 行った), and kuromoji's choice between them follows its cost
 * table, not the meaning: it reads 私はそこへ1度行った and 私が行っても as 行う (おこなっ), but
 * 学校に行った as 行く. 行う takes an object, 行く a destination, so the nearest marker back to
 * the start of the clause decides: を means 行う, except after a way (道を行って); に, へ or まで
 * means 行く; no marker means 行く, by far the more common verb. Scored against the hand-made
 * annotation of the 1,313 Tatoeba sentences that have one, this resolves 1,297 as the annotation
 * does, where kuromoji alone resolves 1,141. What it still gets wrong is a relative clause with
 * no object (大統領が行った演説, 一人で行った).
 */
function goVerbOf(tokens: readonly IpadicFeatures[], at: number): '行く' | '行う' {
    for (let k = at - 1; k >= 0; k--) {
        const t = tokens[k];
        const clauseEnds = t.pos === '記号' || t.pos === '動詞' || t.pos === '助動詞' || t.pos === '形容詞'
            || (t.pos === '助詞' && t.pos_detail_1 === '接続助詞');
        if (clauseEnds) break;
        if (t.pos !== '助詞') continue;
        if (t.surface_form === 'まで' || (t.pos_detail_1 === '格助詞' && (t.surface_form === 'に' || t.surface_form === 'へ'))) return '行く';
        if (t.surface_form === 'を') return PATH_NOUN.test(tokens[k - 1]?.surface_form ?? '') ? '行く' : '行う';
    }
    return '行く';
}

const GO_VERB = {
    行く: { reading: 'イッ', conjugated_type: '五段・カ行促音便' },
    行う: { reading: 'オコナッ', conjugated_type: '五段・ワ行促音便' },
} as const;

/**
 * The tokens with every 行っ given the verb its clause means (goVerbOf), with that verb's
 * dictionary form and reading, so the word a sentence links to and its furigana agree.
 */
export function correctGoVerb(tokens: IpadicFeatures[]): IpadicFeatures[] {
    return tokens.map((token, i) => {
        if (token.surface_form !== '行っ' || token.pos !== '動詞' || (token.basic_form !== '行く' && token.basic_form !== '行う')) return token;
        const verb = goVerbOf(tokens, i);
        if (verb === token.basic_form) return token;
        const { reading, conjugated_type } = GO_VERB[verb];
        return { ...token, basic_form: verb, reading, pronunciation: reading, conjugated_type };
    });
}

/** The tokenizer with correctGoVerb applied to everything it tokenizes. */
export function correctedTokenizer(tokenizer: Tokenizer<IpadicFeatures>): Tokenizer<IpadicFeatures> {
    return { ...tokenizer, tokenize: text => correctGoVerb(tokenizer.tokenize(text)) };
}

export class SentenceTokenizer {
    private tokenizer: Tokenizer<IpadicFeatures>;
    private last?: { text: string; tokens: IpadicFeatures[] };

    constructor(tokenizer: Tokenizer<IpadicFeatures>) {
        this.tokenizer = correctedTokenizer(tokenizer);
    }

    /**
     * Finds matches for a given vocabulary within a Japanese sentence.
     * @param text The full Japanese sentence
     * @param vocabularies An array or Set of known vocabulary words to search for
     * @returns A map of vocab words to their match positions in the sentence
     */
    public extractMatches(text: string, vocabularies: string[] | Set<string>): Record<string, TokenMatch[]> {
        const matches: Record<string, TokenMatch[]> = {};
        const vocabSet = vocabularies instanceof Set ? vocabularies : new Set(vocabularies);
        const tokens = this.tokenize(text);

        for (let i = 0; i < tokens.length; i++) {
            const token = tokens[i];

            // 1. Direct dictionary form matching
            const targetTerm = token.basic_form && token.basic_form !== '*' ? token.basic_form : token.surface_form;

            if (vocabSet.has(targetTerm)) {
                if (!matches[targetTerm]) matches[targetTerm] = [];
                const startPos = token.word_position - 1;

                let extendedLength = token.surface_form.length;
                let extendedReading = token.reading || "";

                // Look ahead for verb/adjective conjugations (auxiliary verbs, non-independent verbs, connection particles)
                if (token.pos === '動詞' || token.pos === '形容詞') {
                    for (let k = i + 1; k < tokens.length; k++) {
                        const nextToken = tokens[k];
                        const isAux = nextToken.pos === '助動詞';
                        const isNonIndepVerb = nextToken.pos === '動詞' && nextToken.pos_detail_1 === '非自立'; // e.g., て[いる], て[おく], て[みる]
                        const isConjParticle = nextToken.pos === '助詞' && nextToken.pos_detail_1 === '接続助詞'; // e.g., [出]て, [食べ]れば
                        const isSuffix = nextToken.pos === '名詞' && nextToken.pos_detail_1 === '接尾'; // e.g., 楽し[さ]

                        if (isAux || isNonIndepVerb || isConjParticle || isSuffix) {
                            extendedLength += nextToken.surface_form.length;
                            extendedReading += nextToken.reading || "";
                        } else {
                            break;
                        }
                    }
                }

                if (!matches[targetTerm].some(m => m.start === startPos)) {
                    matches[targetTerm].push({
                        start: startPos,
                        length: extendedLength,
                        reading: extendedReading ? katakanaToHiragana(extendedReading) : undefined
                    });
                }
            }

            // 2. Sliding window compound matching
            let surfaceWindow = "";
            let readingWindow = "";
            const startPos = token.word_position - 1;

            for (let j = 0; j < 5 && (i + j) < tokens.length; j++) {
                surfaceWindow += tokens[i + j].surface_form;
                readingWindow += tokens[i + j].reading || "";

                const readingHiragana = readingWindow ? katakanaToHiragana(readingWindow) : undefined;

                if (vocabSet.has(surfaceWindow)) {
                    if (!matches[surfaceWindow]) matches[surfaceWindow] = [];
                    if (!matches[surfaceWindow].some(m => m.start === startPos && m.length === surfaceWindow.length)) {
                        matches[surfaceWindow].push({
                            start: startPos,
                            length: surfaceWindow.length,
                            reading: readingHiragana
                        });
                    }
                }

                if (surfaceWindow.endsWith("かい")) {
                    const deinflectedHiragana = surfaceWindow.slice(0, -2) + "かう";
                    if (vocabSet.has(deinflectedHiragana)) {
                        if (!matches[deinflectedHiragana]) matches[deinflectedHiragana] = [];
                        if (!matches[deinflectedHiragana].some(m => m.start === startPos && m.length === surfaceWindow.length)) {
                            matches[deinflectedHiragana].push({
                                start: startPos,
                                length: surfaceWindow.length,
                                reading: readingHiragana
                            });
                        }
                    }

                    const deinflectedKanji = surfaceWindow.slice(0, -2) + "買う";
                    if (vocabSet.has(deinflectedKanji)) {
                        if (!matches[deinflectedKanji]) matches[deinflectedKanji] = [];
                        if (!matches[deinflectedKanji].some(m => m.start === startPos && m.length === surfaceWindow.length)) {
                            matches[deinflectedKanji].push({
                                start: startPos,
                                length: surfaceWindow.length,
                                reading: readingHiragana
                            });
                        }
                    }
                }
            }
        }

        return matches;
    }

    /** Where the sentence's tokens start and end, as character offsets (0 and its length included). */
    public tokenBoundaries(text: string): Set<number> {
        return new Set([0, ...this.tokenSpans(text).map(span => span.end)]);
    }

    /** Each token's span (character offsets) and part of speech (IPADIC's: 動詞, 助詞...). */
    public tokenSpans(text: string): TokenSpan[] {
        return this.tokenize(text).map(token => {
            const start = token.word_position - 1;
            return { start, end: start + token.surface_form.length, pos: token.pos };
        });
    }

    /** The sentence's tokens as kuromoji gives them, for a word's patterns (src/utils/wordPatterns.ts). */
    public tokens(text: string): readonly IpadicFeatures[] {
        return this.tokenize(text);
    }

    /** The last sentence's tokens are kept, so asking its boundaries after its matches tokenizes it once. */
    private tokenize(text: string): IpadicFeatures[] {
        if (this.last?.text !== text) this.last = { text, tokens: this.tokenizer.tokenize(text) };
        return this.last.tokens;
    }
}
