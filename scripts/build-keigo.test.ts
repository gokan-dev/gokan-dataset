import fs from 'fs';
import { describe, expect, it } from 'vitest';
import type { KeigoKind } from '../src/models/keigo.model';
import type { Vocabulary } from '../src/models/vocabulary.model';
import { buildKeigo, keigoWord, keigoWordIds, readKeigo, type KeigoWord, type RawKeigo, type RawKeigoEntry } from './build-keigo';

const word = (headword: string, tags: string[][], forms: Partial<KeigoWord['forms']> = {}): KeigoWord => ({
    headword,
    forms: { w: [headword], r: [headword], ...forms },
    senses: tags.map(t => ({ tags: t })),
});

/** いる, 来る, いらっしゃる, 見える (honorific in its second sense only), 母 and お母さん. */
const words = (): Map<string, KeigoWord> => new Map([
    ['iru', word('いる', [[], []], { pos: ['v1'], u: true })],
    ['kuru', word('来る', [[]], { r: ['くる'], pos: ['vk'] })],
    ['irassharu', word('いらっしゃる', [['hon'], ['hon']], { pos: ['v5aru'] })],
    ['mieru', word('見える', [[], ['hon']], { r: ['みえる'], pos: ['v1'] })],
    ['haha', word('母', [['hum']], { r: ['はは'] })],
    ['okaasan', word('お母さん', [['hon'], ['hon']], { r: ['おかあさん'] })],
]);

const entries = (): RawKeigoEntry[] => [
    { id: 'irassharu', word: 'いらっしゃる', senses: [0], kind: 'sonkeigo', plain: [{ id: 'iru', word: 'いる', senses: [0] }, { id: 'kuru', word: '来る', senses: [0] }] },
    { id: 'irassharu', word: 'いらっしゃる', senses: [1], kind: 'sonkeigo', plain: [{ id: 'iru', word: 'いる', senses: [1] }] },
    { id: 'mieru', word: '見える', senses: [1], kind: 'sonkeigo', plain: [{ id: 'kuru', word: '来る', senses: [0] }] },
    { id: 'haha', word: '母', senses: [0], kind: 'kenjougo', pair: [{ id: 'okaasan', word: 'お母さん', senses: [0] }] },
    { id: 'okaasan', word: 'お母さん', senses: [0], kind: 'sonkeigo', pair: [{ id: 'haha', word: '母', senses: [0] }] },
];
const raw = (): RawKeigo => ({ entries: entries(), notKeigo: [{ id: 'okaasan', word: 'お母さん', senses: [1], why: 'A husband calling his wife by her role.' }] });

describe('buildKeigo', () => {
    const map = buildKeigo(raw(), words());

    it('writes each entry on its word, with its kind and its plain words\' forms', () => {
        expect(map.get('irassharu')?.keigo).toEqual([
            { senses: [0], kind: 'sonkeigo', plain: [{ id: 'iru', senses: [0], w: ['いる'], r: ['いる'], pos: ['v1'], u: true }, { id: 'kuru', senses: [0], w: ['来る'], r: ['くる'], pos: ['vk'], others: [expect.objectContaining({ id: 'mieru' })] }] },
            { senses: [1], kind: 'sonkeigo', plain: [{ id: 'iru', senses: [1], w: ['いる'], r: ['いる'], pos: ['v1'], u: true }] },
        ]);
    });

    it('scopes an entry to its senses: 見える is honorific only in its second', () => {
        expect(map.get('mieru')?.keigo?.map(e => e.senses)).toEqual([[1]]);
    });

    it('lists a plain word\'s keigo forms by the senses they stand for', () => {
        expect(map.get('kuru')?.keigoForms).toEqual([{
            senses: [0],
            forms: [
                { id: 'irassharu', senses: [0], kind: 'sonkeigo', w: ['いらっしゃる'], r: ['いらっしゃる'], pos: ['v5aru'] },
                { id: 'mieru', senses: [1], kind: 'sonkeigo', w: ['見える'], r: ['みえる'], pos: ['v1'] },
            ],
        }]);
        expect(map.get('iru')?.keigoForms?.map(g => g.senses)).toEqual([[0], [1]]);
        expect(map.get('iru')?.keigo).toBeUndefined();
    });

    it('gives a plain link the plain word\'s other keigo forms on those senses, not the entry\'s own word', () => {
        // 来る's sense 0 has いらっしゃる and 見える: each one's link to 来る names the other.
        expect(map.get('mieru')?.keigo?.[0].plain?.[0].others).toEqual([
            { id: 'irassharu', senses: [0], kind: 'sonkeigo', w: ['いらっしゃる'], r: ['いらっしゃる'], pos: ['v5aru'] },
        ]);
        expect(map.get('irassharu')?.keigo?.[0].plain?.find(l => l.id === 'kuru')?.others?.map(f => f.id)).toEqual(['mieru']);
        // いる has no keigo form but いらっしゃる: nothing else to name.
        expect(map.get('irassharu')?.keigo?.[0].plain?.find(l => l.id === 'iru')).not.toHaveProperty('others');
    });

    it('gives each side of a pair the other, with the other\'s kind, and neither is plain', () => {
        expect(map.get('haha')?.keigo).toEqual([{ senses: [0], kind: 'kenjougo', pair: [{ id: 'okaasan', senses: [0], kind: 'sonkeigo', w: ['お母さん'], r: ['おかあさん'] }] }]);
        expect(map.get('okaasan')?.keigo?.[0].pair?.[0]).toMatchObject({ id: 'haha', kind: 'kenjougo' });
        expect(map.get('haha')?.keigoForms).toBeUndefined();
    });

    it('lets one sense carry two kinds, as the prefix お does', () => {
        const file = raw();
        file.entries.push({ id: 'iru', word: 'いる', senses: [0], kind: 'kenjougo' }, { id: 'iru', word: 'いる', senses: [0], kind: 'bikago' });
        expect(buildKeigo(file, words()).get('iru')?.keigo?.map(e => e.kind)).toEqual(['kenjougo', 'bikago']);
    });

    const fails = (change: (file: RawKeigo, w: Map<string, KeigoWord>) => void, message: RegExp) => {
        const file = raw(), w = words();
        change(file, w);
        expect(() => buildKeigo(file, w)).toThrow(message);
    };

    it('fails on a tagged sense neither mapped nor listed not keigo', () => {
        fails(file => { file.notKeigo = []; }, /お母さん okaasan sense 1 is tagged hon and neither mapped nor listed not keigo/);
        fails((_, w) => { w.set('kuru', word('来る', [['pol']], { r: ['くる'] })); }, /来る kuru sense 0 is tagged pol/);
    });

    it('fails on an id that is no compiled word, and on a word that is not its headword', () => {
        fails(file => { file.entries[0].plain![0].id = 'gone'; }, /いる gone is not a compiled word/);
        fails(file => { file.entries[0].word = 'いらしゃる'; }, /irassharu is いらっしゃる, not いらしゃる/);
    });

    it('fails on senses out of range, unsorted or empty', () => {
        fails(file => { file.entries[2].senses = [2]; }, /見える has no sense 2/);
        fails(file => { file.entries[0].plain![0].senses = [1, 0]; }, /needs its senses listed once each, in order/);
        fails(file => { file.entries[0].senses = []; }, /needs its senses listed once each, in order/);
    });

    it('fails on a pair one side of which does not list the other', () => {
        fails(file => { delete file.entries[4].pair; }, /pairs お母さん okaasan\[0\], which does not pair it back/);
        fails(file => { file.entries[3].pair![0].senses = [1]; file.notKeigo = []; file.entries.push({ id: 'okaasan', word: 'お母さん', senses: [1], kind: 'sonkeigo' }); }, /which does not pair it back/);
    });

    it('fails on one sense given one kind twice, mapped and not keigo, or linked to its own word', () => {
        fails(file => { file.entries.push({ ...file.entries[2] }); }, /sense 1 is sonkeigo in two entries/);
        fails(file => { file.notKeigo.push({ id: 'mieru', word: '見える', senses: [1], why: 'x' }); }, /sense 1 is also mapped/);
        fails(file => { file.entries[0].plain!.push({ id: 'irassharu', word: 'いらっしゃる', senses: [1] }); }, /a word is not its own plain word/);
        fails(file => { file.entries[0].kind = 'polite' as KeigoKind; }, /unknown kind polite/);
    });

    it('names every word the file links, for build-data to keep', () => {
        expect([...keigoWordIds(raw())].sort()).toEqual(['haha', 'irassharu', 'iru', 'kuru', 'mieru', 'okaasan']);
    });
});

/** The hand-authored file as committed: what a learner is taught first must be in it. */
describe('data/raw/vocab/keigo.json', () => {
    const file = readKeigo();
    const has = (keigo: string, kind: KeigoKind, plain: string) =>
        file.entries.some(e => e.id === keigo && e.kind === kind && (e.plain ?? []).some(l => l.id === plain));

    const IRU = '1577980', IKU = '1578850', KURU = '1547720', IU = '1587040', SURU = '1157170', TABERU = '1358280', NOMU = '1169870';
    const MIRU = '1259290', MISERU = '1259210', SHIRU = '1420470', OMOU = '1589350', AU = '1198180', KIKU = '1591110', TAZUNERU = '1518070';
    const AGERU = '1352320', YARU = '1012980', MORAU = '1535910', KURERU = '1269130', ARU = '1296400', KIRU = '1423000', NERU = '1360010';
    /** The special verbs: [plain, keigo form, kind], each with a comment naming the pair. */
    const SPECIAL_VERBS: [string, string, KeigoKind][] = [
        [IRU, '1000940', 'sonkeigo'], [IKU, '1000940', 'sonkeigo'], [KURU, '1000940', 'sonkeigo'], // いらっしゃる
        [IRU, '1001180', 'sonkeigo'], [IKU, '1001180', 'sonkeigo'], [KURU, '1001180', 'sonkeigo'], // おいでになる
        [IKU, '2854003', 'sonkeigo'], [KURU, '2854003', 'sonkeigo'], // お越しになる
        [KURU, '1259140', 'sonkeigo'], [KURU, '1001860', 'sonkeigo'], // 見える, お見えになる
        [IRU, '1577985', 'kenjougo'], // おる
        [IKU, '1302070', 'kenjougo'], [KURU, '1302070', 'kenjougo'], // 参る
        [IKU, '1305700', 'kenjougo'], [TAZUNERU, '1305700', 'kenjougo'], [KIKU, '1305700', 'kenjougo'], // 伺う
        [IU, '1238840', 'sonkeigo'], [IU, '1363090', 'kenjougo'], [IU, '1362950', 'kenjougo'], // おっしゃる, 申す, 申し上げる
        [SURU, '1157090', 'sonkeigo'], [SURU, '1421900', 'kenjougo'], // なさる, いたす
        [TABERU, '1346370', 'sonkeigo'], [NOMU, '1346370', 'sonkeigo'], // 召し上がる
        [TABERU, '1587290', 'kenjougo'], [NOMU, '1587290', 'kenjougo'], // いただく
        [MIRU, '2217040', 'sonkeigo'], [MIRU, '1472270', 'kenjougo'], // ご覧になる, 拝見
        [MISERU, '2267200', 'kenjougo'], [MISERU, '2217030', 'kenjougo'], // お目にかける, ご覧に入れる
        [SHIRU, '1593570', 'sonkeigo'], [SHIRU, '1406140', 'kenjougo'], [SHIRU, '2012040', 'kenjougo'], [OMOU, '1406140', 'kenjougo'], // ご存知, 存じる, 存じ上げる
        [AU, '1535140', 'kenjougo'], // お目にかかる
        [KIKU, '1349440', 'kenjougo'], [KIKU, '1472290', 'kenjougo'], // 承る, 拝聴
        [YARU, AGERU, 'bikago'], [AGERU, '1291270', 'kenjougo'], [YARU, '1291270', 'kenjougo'], // あげる, 差し上げる
        [MORAU, '1587290', 'kenjougo'], [MORAU, '1430230', 'kenjougo'], // いただく, 頂戴
        [KURERU, '1184280', 'sonkeigo'], // くださる
        [ARU, '1270350', 'teineigo'], [ARU, '1612690', 'teineigo'], // ござる, ございます
        [KIRU, '1346450', 'sonkeigo'], [KIRU, '1002130', 'sonkeigo'], // 召す, お召し
        [NERU, '1612680', 'sonkeigo'], // お休み
    ];

    it.each(SPECIAL_VERBS)('%s has %s as %s', (plain, keigo, kind) => {
        expect(has(keigo, kind, plain)).toBe(true);
    });

    it('pairs the family words both ways, own side humble and the other\'s honorific', () => {
        const pairs = file.entries.flatMap(e => (e.pair ?? []).map(l => ({ e, l })));
        expect(pairs.length).toBeGreaterThan(20);
        for (const { e, l } of pairs) {
            const other = file.entries.find(x => x.id === l.id && x.senses.join() === l.senses.join());
            expect(other?.pair?.some(p => p.id === e.id && p.senses.join() === e.senses.join()), `${e.word} / ${l.word}`).toBe(true);
            expect(new Set([e.kind, other?.kind]), `${e.word} / ${l.word}`).toEqual(new Set(['kenjougo', 'sonkeigo']));
        }
        expect(has('1514990', 'kenjougo', '1002650')).toBe(false); // 母 is not plain for お母さん: a pair
    });

    it('gives every not-keigo sense its reason', () => {
        for (const n of file.notKeigo) expect(n.why.trim(), n.word).not.toBe('');
        expect(file.notKeigo.map(n => n.word)).toEqual(expect.arrayContaining(['主人公', '野生', '気持ち', '悪戯', '小屋', '求める']));
    });
});

/** The compiled files, after build:data (CI runs the tests after the build, as for build-synonyms). */
describe('the keigo map, as built', () => {
    const read = (id: string) => JSON.parse(fs.readFileSync(`./build/assembled/vocab/${id}.json`, 'utf-8')) as Vocabulary;

    it('scopes 見える to its "to come" and "to have an audience" senses', () => {
        const mieru = read('1259140');
        expect(mieru.keigo?.map(e => [e.senses, e.kind])).toEqual([[[2], 'sonkeigo'], [[3], 'kenjougo']]);
    });

    it('names いる\'s other keigo forms on おる\'s link to it, and not おる', () => {
        const oru = read('1577985');
        const others = oru.keigo?.[0].plain?.find(l => l.id === '1577980')?.others?.map(f => f.id) ?? [];
        expect(others).toEqual(expect.arrayContaining(['1000940', '1001180']));
        expect(others).not.toContain('1577985');
    });

    it('embeds forms that match their words, and lists every link back on the other word', () => {
        const file = readKeigo();
        const cache = new Map<string, Vocabulary>();
        const get = (id: string) => cache.get(id) ?? cache.set(id, read(id)).get(id)!;
        for (const id of keigoWordIds(file)) {
            const v = get(id);
            for (const entry of v.keigo ?? []) {
                for (const l of [...(entry.plain ?? []), ...(entry.pair ?? [])]) {
                    const { senses: _s, id: other, kind: _k, others: _o, ...forms } = { kind: undefined, others: undefined, ...l };
                    expect(forms, `${id} -> ${other}`).toEqual(keigoWord(get(other)).forms);
                }
                for (const l of entry.plain ?? []) {
                    for (const f of l.others ?? []) {
                        expect(f.id, `${id} -> ${l.id}: not its own word`).not.toBe(id);
                        const { senses: _s, id: other, kind: _k, ...forms } = f;
                        expect(forms, `${id} -> ${l.id} -> ${other}`).toEqual(keigoWord(get(other)).forms);
                        expect(get(l.id).keigoForms?.some(g => g.forms.some(x => x.id === other && x.kind === f.kind)), `${l.id} lists ${other}`).toBe(true);
                    }
                }
                for (const l of entry.plain ?? []) {
                    const back = get(l.id).keigoForms?.find(g => g.senses.join() === l.senses.join())?.forms.find(f => f.id === id && f.senses.join() === entry.senses.join());
                    expect(back?.kind, `${l.id} lists ${id}`).toBe(entry.kind);
                }
            }
            for (const group of v.keigoForms ?? []) {
                for (const f of group.forms) {
                    const entry = get(f.id).keigo?.find(e => e.senses.join() === f.senses.join() && e.kind === f.kind);
                    expect(entry?.plain?.some(l => l.id === id && l.senses.join() === group.senses.join()), `${f.id} names ${id} as plain`).toBe(true);
                }
            }
        }
    });
});
