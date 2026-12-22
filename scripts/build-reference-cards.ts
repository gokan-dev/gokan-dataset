import fs from 'fs';
import path from 'path';
import kuromoji from 'kuromoji';
import type { GrammarPoint, GrammarReferenceCards, GrammarTeachingOrder } from '../src/models/grammar.model';
import type { SearchIndex } from '../src/models/index.model';
import type { LanguageTag } from '../src/models/text.model';
import { kuromojiClassifier } from '../src/utils/formationCheck';
import { cardProblems, compileCard } from '../src/utils/referenceCards';
import type { AuthoredReferenceCards } from '../src/utils/referenceCards';
import { correctedTokenizer, SentenceTokenizer } from '../src/utils/tokenizer';
import { POINT_FORMS } from './build-conjugations';
import { buildExampleWords, buildKanaWritableIds, buildVocabLookup } from './build-grammar';

/**
 * Compiles the chapters' reference cards (data/curriculum/reference-cards.json) into
 * compiled/grammar/index/reference-cards.json: the forms from the conjugator, the sentences split
 * into linked words as a grammar example is. After build-curriculum, which decides the chapters.
 *
 * Run: `bun scripts/build.ts reference-cards` (chained from `bun run build:grammar`).
 */

export const CARDS_PATH = './data/curriculum/reference-cards.json';
const POINTS_DIR = './build/assembled/grammar/points';
const ORDER_PATH = './build/assembled/grammar/index/teaching-order.json';
const SEARCH_INDEX_PATH = './build/assembled/index/search.json';
const OUTPUT_PATH = './build/assembled/grammar/index/reference-cards.json';

/** The language the cards are written in. */
const AUTHORED_LANG: LanguageTag = 'en';

const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf-8')) as T;

async function main() {
    console.log('🗃️  Building the chapter reference cards...');
    const authored = readJson<AuthoredReferenceCards>(CARDS_PATH);
    const { chapters } = readJson<GrammarTeachingOrder>(ORDER_PATH);
    const points = fs.readdirSync(POINTS_DIR).sort().map(f => readJson<GrammarPoint>(path.join(POINTS_DIR, f)));

    const problems = cardProblems(authored, { chapters, interchangeable: new Set(points.filter(p => p.family?.axis === 'variant').map(p => p.id)) });
    if (problems.length > 0) throw new Error(`${CARDS_PATH}:\n  ${problems.join('\n  ')}`);

    const tokenizer = await new Promise<kuromoji.Tokenizer<kuromoji.IpadicFeatures>>((resolve, reject) => {
        kuromoji.builder({ dicPath: 'node_modules/kuromoji/dict' }).build((err, t) => {
            if (err) reject(err);
            else resolve(correctedTokenizer(t));
        });
    });
    const searchIndex = readJson<SearchIndex>(SEARCH_INDEX_PATH);
    const lookup = buildVocabLookup(searchIndex, buildKanaWritableIds(searchIndex));
    const vocabSet = new Set(lookup.byWrittenForm.keys());
    const sentenceTokenizer = new SentenceTokenizer(tokenizer);
    const tools = {
        formOf: (id: string) => POINT_FORMS[id],
        classifyWord: kuromojiClassifier(tokenizer),
        wordsOf: (jp: string) => buildExampleWords(tokenizer, sentenceTokenizer, vocabSet, lookup, jp, '').words,
    };

    const cards: GrammarReferenceCards = Object.fromEntries(
        chapters.filter(c => authored.cards[c.id]).map(c => [c.id, compileCard(c.id, authored.cards[c.id], AUTHORED_LANG, tools)]),
    );
    fs.writeFileSync(OUTPUT_PATH, JSON.stringify(cards));
    const sections = Object.values(cards).flatMap(c => c.sections);
    console.log(`✅ ${Object.keys(cards).length} cards for ${chapters.length} chapters written to ${OUTPUT_PATH}`);
    for (const type of ['forms', 'sounds', 'choose', 'dialogue'] as const) console.log(`   - ${type}: ${sections.filter(s => s.type === type).length}`);
}

if (import.meta.main) {
    main().catch(err => {
        console.error(err instanceof Error ? err.message : err);
        process.exit(1);
    });
}
