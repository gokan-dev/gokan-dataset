import { describe, it, expect, beforeAll } from 'vitest';
import kuromoji from 'kuromoji';
import { SentenceTokenizer } from '../src/utils/tokenizer';
import { buildExampleWords, buildVocabLookup, formationToLocate, inflectedWordIn, keptHost, markerInflector } from './build-grammar';
import type { SearchIndex } from '../src/models/index.model';

/**
 * Integration tests for the sentence-matching upgrade (issue: "upgrade the
 * grammar sentence match to the standard sentence match"). Uses a real
 * kuromoji tokenizer (same as kuromoji.test.ts/grammar-pattern-matcher.test.ts)
 * against a small synthetic vocab lookup, rather than the full compiled
 * search index, so these stay fast and self-contained.
 */
describe('buildExampleWords (sentence-matching upgrade)', () => {
    let tokenizer: kuromoji.Tokenizer<kuromoji.IpadicFeatures>;
    let sentenceTokenizer: SentenceTokenizer;

    const searchIndex: SearchIndex = [
        { id: 'v-hayai', w: '早い', r: 'はやい' },
        { id: 'v-kayou', w: '通う', r: 'かよう' },
        { id: 'v-warau', w: '笑う', r: 'わらう' },
        { id: 'v-yomu', w: '読む', r: 'よむ' },
        // A particle-like JMDict entry, to exercise the content-POS rejection guard.
        { id: 'v-wa', w: 'は', r: 'は' },
    ];

    beforeAll(async () => {
        tokenizer = await new Promise((resolve, reject) => {
            kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
                if (err) reject(err);
                else resolve(t);
            });
        });
        sentenceTokenizer = new SentenceTokenizer(tokenizer);
    });

    function build(jp: string, formation: string) {
        const lookup = buildVocabLookup(searchIndex, new Set(searchIndex.map(e => e.id)));
        const vocabSet = new Set(lookup.byWrittenForm.keys());
        return buildExampleWords(tokenizer, sentenceTokenizer, vocabSet, lookup, jp, formation);
    }

    it('reconstructs the original sentence exactly by concatenating every word surface', () => {
        const { words } = build('朝早かろうが夜遅かろうが、いつもバスが遅れる。', '');
        expect(words.map(w => w.surface).join('')).toBe('朝早かろうが夜遅かろうが、いつもバスが遅れる。');
    });

    it('resolves a conjugated form to its dictionary-form vocabId, merged into one word (not split into fragments)', () => {
        const { words } = build('彼は仕事をするかたわら、大学に通っている。', '');
        const match = words.find(w => w.vocabId === 'v-kayou');
        expect(match).toBeDefined();
        expect(match!.surface).toBe('通っている');
        expect(match!.baseForm).toBe('通う');
        expect(match!.reading).toBe('かよっている');
    });

    it('still locates a pattern marker whose literal characters get absorbed into a merged conjugated word (the regression this upgrade could have caused)', () => {
        // わらう's conjugation-extension absorbs "ずにはいられない" onto the same
        // merged word as its own "笑わ" stem, which would hide the formation
        // literal from a naive pattern search run only against the merged
        // output - patternWordIndices must still find it via the separate
        // fine-grained pass (mirrors a real hanabira formation, e.g. n2-065's
        // "Verb-ない form (drop ない) + ずにはいられない").
        const { patternWordIndices, words } = build('彼の話がおかしくて笑わずにはいられない。', 'Verb-ない form + ずにはいられない');
        expect(patternWordIndices.length).toBeGreaterThan(0);
        // Every reported index must be valid against the MERGED output, not the
        // fine-grained one it was originally found against.
        for (const i of patternWordIndices) expect(words[i]).toBeDefined();
    });

    it('refuses a merge that would swallow the pattern anchor (gokan-dev/gokan-dataset#21)', () => {
        // 読みぬく: SentenceTokenizer extends the 読む match over the whole
        // conjugation chain, so ぬく - the point's entire marker - ended up inside
        // one merged word linked to 読む. The blank then asked for the conjugated
        // verb and graded it against 読む's accept-list.
        const { words: out, patternWordIndices } = build('彼は本を読みぬく。', 'Verb-ますstem + ぬく');
        const anchored = patternWordIndices.map(i => out[i].surface).join('');
        expect(anchored).toBe('ぬく');
        expect(out.some(word => word.surface === '読みぬく')).toBe(false);
    });

    it('keeps a merge whose span IS the anchor and nothing more', () => {
        // The guard must only reject merges that reach BEYOND the anchor - a
        // marker the vocab index happens to carry as a word stays linked.
        const { words: out, patternWordIndices } = build('早い方がいい。', 'Adjective + 早い');
        const anchored = patternWordIndices.map(i => out[i].surface).join('');
        expect(anchored).toBe('早い');
        expect(out.find(word => word.surface === '早い')?.vocabId).toBe('v-hayai');
    });

    it('does not resolve a matched particle-only span to a vocabId (content-POS guard)', () => {
        const { words } = build('今日は晴れです。', '');
        const haWord = words.find(w => w.surface === 'は');
        expect(haWord).toBeDefined();
        expect(haWord!.vocabId).toBeNull();
    });
});

describe('vocab linking precision (the あり -> 蟻 bug)', () => {
    let tokenizer: kuromoji.Tokenizer<kuromoji.IpadicFeatures>;

    beforeAll(async () => {
        tokenizer = await new Promise((resolve, reject) => {
            kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
                if (err) reject(err); else resolve(t);
            });
        });
    }, 30000);

    /**
     * A homophone-rich index, mirroring the real one's shape: 蟻 and 有る both
     * read あり / ある, so a reading-only match would pick whichever comes first.
     * The real index is frequency-ordered, which is why 蟻 ("ant") won and got
     * linked to the あり in あります.
     */
    const searchIndex: SearchIndex = [
        { id: 'v-ari-ant', w: '蟻', r: 'あり' },
        { id: 'v-aru', w: '有る', r: 'ある' },
        { id: 'v-aru2', w: '或', r: 'ある' },
        { id: 'v-naku-cry', w: '泣く', r: 'なく' },
        { id: 'v-shi-death', w: '死', r: 'し' },
        { id: 'v-suru-rub', w: '擦る', r: 'する' },
        { id: 'v-eki', w: '駅', r: 'えき' },
        // An uninflected kana word stored under a kanji written form - the case
        // the reading fallback legitimately exists for.
        { id: 'v-itsumo', w: '何時も', r: 'いつも' },
        // 殺気 "bloodlust" is the ONLY claimant of the reading さっき, so the
        // ambiguity guard cannot stop it - and さっき "a moment ago" is simply
        // absent from the index. See gokan-dev/gokan-dataset#22.
        { id: 'v-sakki-bloodlust', w: '殺気', r: 'さっき' },
    ];

    /**
     * What `buildKanaWritableIds` would return for this index: 何時も / 有る / 或
     * are `uk`-tagged in JMDict and 殺気 is not, which is the whole distinction.
     * Kana-written entries do not need listing - `buildVocabLookup` admits those
     * on its own.
     */
    const KANA_WRITABLE = new Set(['v-itsumo', 'v-aru', 'v-aru2']);

    function link(sentence: string) {
        const lookup = buildVocabLookup(searchIndex, KANA_WRITABLE);
        const vocabSet = new Set(lookup.byWrittenForm.keys());
        const sentenceTokenizer = new SentenceTokenizer(tokenizer);
        const { words } = buildExampleWords(tokenizer, sentenceTokenizer, vocabSet, lookup, sentence, '');
        return words;
    }

    it('never links あります to 蟻', () => {
        // The reported bug: 駅の近くにコンビニがあります。
        const words = link('駅の近くにコンビニがあります。');
        const ari = words.find(w => w.surface === 'あり');
        expect(ari).toBeDefined();
        expect(ari!.vocabId).not.toBe('v-ari-ant');
    });

    it('refuses an ambiguous reading rather than guessing a homophone', () => {
        // ある is claimed by both 有る and 或, so no link is the only honest answer.
        const lookup = buildVocabLookup(searchIndex, KANA_WRITABLE);
        expect(lookup.ambiguousReadings.has('ある')).toBe(true);
        const words = link('駅の近くにコンビニがあります。');
        expect(words.find(w => w.surface === 'あり')!.vocabId).toBeNull();
    });

    it('never looks up a conjugated surface as if it were a dictionary word', () => {
        // なく is ない's stem, not 泣く; し is する's stem, not 死.
        for (const [sentence, surface, wrongId] of [
            ['お金がなくても行きます。', 'なく', 'v-naku-cry'],
            ['勉強しました。', 'し', 'v-shi-death'],
        ] as const) {
            const hit = link(sentence).find(w => w.surface === surface);
            if (hit) expect(hit.vocabId).not.toBe(wrongId);
        }
    });

    it('still links an uninflected kana word with an unambiguous reading', () => {
        // The fallback must not be gutted: いつも is genuinely 何時も.
        const words = link('いつも駅に行きます。');
        const itsumo = words.find(w => w.surface === 'いつも');
        expect(itsumo?.vocabId).toBe('v-itsumo');
    });

    it('never links a kana surface to a kanji word that is not written in kana', () => {
        // さっき ("a moment ago") must not become 殺気 ("bloodlust"). The reading
        // has exactly one claimant, so only the kana-spelling gate rejects it.
        const words = link('さっき駅に行きました。');
        const sakki = words.find(w => w.surface === 'さっき');
        expect(sakki).toBeDefined();
        expect(sakki!.vocabId).toBeNull();
    });

    it('still links words by their written form', () => {
        expect(link('駅の近くにコンビニがあります。').find(w => w.surface === '駅')?.vocabId).toBe('v-eki');
    });
});

describe('conjugated stems link to their verb, not a homograph', () => {
    let tokenizer: kuromoji.Tokenizer<kuromoji.IpadicFeatures>;

    beforeAll(async () => {
        tokenizer = await new Promise((resolve, reject) => {
            kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
                if (err) reject(err); else resolve(t);
            });
        });
    }, 30000);

    // 来 "next" (as in 来年) and 教え "teaching" are real entries spelled exactly
    // like the stems of 来る and 教える.
    const searchIndex: SearchIndex = [
        { id: 'v-rai', w: '来', r: 'らい' },
        { id: 'v-kuru', w: '来る', r: 'くる' },
        { id: 'v-oshie', w: '教え', r: 'おしえ' },
        { id: 'v-oshieru', w: '教える', r: 'おしえる' },
        { id: 'v-miru', w: '見る', r: 'みる' },
        { id: 'v-eiga', w: '映画', r: 'えいが' },
        { id: 'v-iu', w: '言う', r: 'いう' },
    ];

    function build(jp: string, formation: string) {
        const lookup = buildVocabLookup(searchIndex, new Set(searchIndex.map(e => e.id)));
        const vocabSet = new Set(lookup.byWrittenForm.keys());
        return buildExampleWords(tokenizer, new SentenceTokenizer(tokenizer), vocabSet, lookup, jp, formation);
    }

    it('links 来 in 見に来ました to 来る, read き (the reported bug)', () => {
        const { words, patternWordIndices } = build('映画を見に来ました。', 'Noun + に + 来ます');
        const ki = words.find(w => w.surface === '来');
        expect(ki).toMatchObject({ vocabId: 'v-kuru', reading: 'き', baseForm: '来る' });
        // The blank is に来まし; its kana must be what the learner types.
        const blank = patternWordIndices.map(i => words[i]);
        expect(blank.map(w => w.surface).join('')).toBe('に来まし');
        expect(blank.map(w => w.reading ?? w.surface).join('')).toBe('にきまし');
    });

    it('links the stem 教え in a conjugation to 教える, not to the noun', () => {
        const { words } = build('日本語を教えてください。', '');
        const stem = words.find(w => w.surface.startsWith('教え'));
        expect(stem?.vocabId).toBe('v-oshieru');
    });

    it('still links an uninflected noun spelled like a stem', () => {
        const { words } = build('先生の教えを守る。', '');
        expect(words.find(w => w.surface === '教え')?.vocabId).toBe('v-oshie');
    });

    it('never anchors a kana marker on a stem whose reading happens to match it', () => {
        // 言い (in 言いたい) reads いい, the marker of ～ばいい.
        const { words, patternWordIndices } = build('何を言いたいのか、どう言えばいいのか分からない。', 'Verb-ば-form + いい');
        expect(patternWordIndices.map(i => words[i].surface)).not.toContain('言い');
    });
});

describe('markers the sentence conjugates (gokan-dev/gokan-dataset#25)', () => {
    let tokenizer: kuromoji.Tokenizer<kuromoji.IpadicFeatures>;
    let sentenceTokenizer: SentenceTokenizer;

    beforeAll(async () => {
        tokenizer = await new Promise((resolve, reject) => {
            kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
                if (err) reject(err);
                else resolve(t);
            });
        });
        sentenceTokenizer = new SentenceTokenizer(tokenizer);
    });

    function anchored(jp: string, formation: string): string {
        const lookup = buildVocabLookup([], new Set());
        const { words, patternWordIndices } = buildExampleWords(
            tokenizer, sentenceTokenizer, new Set(), lookup, jp, formation, '', markerInflector(tokenizer));
        return patternWordIndices.map(i => words[i].surface).join('+');
    }

    // The six examples that were unanchored: kuromoji gives each conjugated marker
    // no dictionary form or the wrong one (みたい as "like", 切れ as 切れる, ぶっ as ぶつ).
    it.each([
        ['映画を見てみたいです。', 'Verb-て form + みる', 'みたい'],
        ['先生に質問に答えてもらえますか？', 'Verb-て form + もらう', 'もらえ'],
        ['彼女は常にお嬢様ぶっている。', 'Noun / (Adjective stem) + ぶる', 'ぶっ+て'],
        ['友達と喧嘩して、何も言い切れなかった。', 'Verb-stem + 切る', '切れ'],
        ['彼女は忙しくて遊びすぎはしない。', 'Verb-stem + すぎる', 'すぎ'],
        ['お母さんにチョコレートをあげたいです。', 'Receiver + に + Object + を + あげます', 'に+を+あげ'],
    ])('anchors %s', (jp, formation, expected) => {
        expect(anchored(jp, formation)).toBe(expected);
    });

    it('keeps the blank on the marker, not its tense (させ, not させました)', () => {
        expect(anchored('先生が生徒に宿題をさせました。', 'Group 3 Verbs: する -> させる')).toBe('さ+せ');
    });

    it('offers nothing for a marker that does not end in a verb', () => {
        expect(markerInflector(tokenizer)('のいかんで')).toEqual([]);
    });
});

describe('the host word a pattern attaches to (gokan-dev/gokan-dataset#59)', () => {
    let tokenizer: kuromoji.Tokenizer<kuromoji.IpadicFeatures>;
    let sentenceTokenizer: SentenceTokenizer;

    beforeAll(async () => {
        tokenizer = await new Promise((resolve, reject) => {
            kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
                if (err) reject(err);
                else resolve(t);
            });
        });
        sentenceTokenizer = new SentenceTokenizer(tokenizer);
    });

    const searchIndex: SearchIndex = [
        { id: 'v-taberu', w: '食べる', r: 'たべる' },
        { id: 'v-hayai', w: '速い', r: 'はやい' },
    ];

    /** The host as the learner meets it: what is given, and what is typed with the pattern. */
    function host(jp: string, formation: string, kind: 'construction' | 'inflection' = 'construction'): string | null {
        const lookup = buildVocabLookup(searchIndex, new Set(searchIndex.map(e => e.id)));
        const located = buildExampleWords(
            tokenizer, sentenceTokenizer, new Set(lookup.byWrittenForm.keys()), lookup, jp, formation, '', markerInflector(tokenizer));
        const kept = keptHost(located, { kind, formation });
        if (!kept) return null;
        const typed = [...new Set([...kept.wordIndices, ...located.patternWordIndices])].sort((a, b) => a - b);
        return `${kept.lemma} -> ${typed.map(i => located.words[i].surface).join('')}`;
    }

    it.each([
        ['宿題をしてから、遊びます。', 'Verb-て form + から', 'する -> してから'],
        ['朝ご飯を食べないで学校へ行きました。', 'Verb-ない-form + で', '食べる -> 食べないで'],
        ['ここで待たせてください。', 'Verb-causative form + ください', '待つ -> 待たせてください'],
    ])('marks the conjugated word before the marker in %s', (jp, formation, expected) => {
        expect(host(jp, formation)).toBe(expected);
    });

    it('marks nothing where the formation demands no form', () => {
        expect(host('雨が降ったから、行きません。', 'Verb-casual + から')).toBeNull();
    });

    it('marks nothing where the marker follows a noun', () => {
        expect(host('三日にわたって雨が降った。', 'Noun + にわたって')).toBeNull();
    });

    it('keeps an inflection point\'s host whatever its formation says', () => {
        expect(host('宿題をしてから、遊びます。', 'する -> して', 'inflection')).toBeNull();
        expect(host('朝ご飯を食べないで学校へ行きました。', 'Verb + で', 'inflection')).toBe('食べる -> 食べないで');
        expect(host('朝ご飯を食べないで学校へ行きました。', 'Verb + で')).toBeNull();
    });

    it('locates a conjugated word as an inflection point\'s blank: pattern and host are one', () => {
        const jp = '彼は速く走りました。';
        const lookup = buildVocabLookup(searchIndex, new Set(searchIndex.map(e => e.id)));
        const { words } = buildExampleWords(tokenizer, sentenceTokenizer, new Set(lookup.byWrittenForm.keys()), lookup, jp, '');
        const start = jp.indexOf('速く');
        const inflected = inflectedWordIn(words, tokenizer.tokenize(jp), { start, end: start + 2, lemma: '速い' });
        expect(inflected?.host).toEqual({ wordIndices: inflected?.patternWordIndices, lemma: '速い', reading: 'はやく' });
        expect(inflected?.patternWordIndices.map(i => words[i].surface).join('')).toBe('速く');
        // A form that ends inside a word of the sentence is not one of its words.
        expect(inflectedWordIn(words, tokenizer.tokenize(jp), { start, end: start + 1, lemma: '速い' })).toBeNull();
    });

    it('keeps the host contiguous with the pattern and inside the sentence', () => {
        const lookup = buildVocabLookup(searchIndex, new Set(searchIndex.map(e => e.id)));
        const located = buildExampleWords(
            tokenizer, sentenceTokenizer, new Set(lookup.byWrittenForm.keys()), lookup, '宿題をしてから、遊びます。', 'Verb-て form + から');
        const kept = keptHost(located, { kind: 'construction', formation: 'Verb-て form + から' });
        expect(kept).toBeDefined();
        expect(kept!.wordIndices[kept!.wordIndices.length - 1]).toBe(located.patternWordIndices[0] - 1);
    });

    it('locates an inflection point against its upstream formation, not the one written for a learner', () => {
        // n3-025's corrected formation names ない ("ずに replaces ない") and worked examples, each a
        // literal the matcher would take for the pattern: in this sentence, the ない of 良くない.
        const upstream = 'Verb-ない form (Remove ない) + ずに';
        const corrected = 'Verb ない-form without ない, + ずに. Godan verbs take the あ-row (書く -> 書かず, so 書かずに). Ichidan verbs drop る (食べる -> 食べず). ずに replaces ない, so 書かないずに is wrong.';
        const jp = '食べずに寝るのは良くないです。';
        const lookup = buildVocabLookup(searchIndex, new Set(searchIndex.map(e => e.id)));
        const located = buildExampleWords(tokenizer, sentenceTokenizer, new Set(lookup.byWrittenForm.keys()), lookup, jp,
            formationToLocate('n3-025', upstream, corrected), '～ずに (〜zu ni)', markerInflector(tokenizer));
        expect(located.patternWordIndices.map(i => located.words[i].surface).join('')).toBe('ずに');
        // A construction's corrected formation is still the one read: it fixes the anchor too.
        expect(formationToLocate('n4-072', 'upstream', 'corrected')).toBe('corrected');
        expect(formationToLocate('n4-072', 'upstream', undefined)).toBe('upstream');
    });
});
