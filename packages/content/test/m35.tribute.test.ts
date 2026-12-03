// m35 step 7: the novel and the leash. Reading a novel shows one of its Discworld passages in a
// text window (none repeated until all were shown), makes her literate, records the achievement
// and gives 20 experience points once; Death notices a novel and quotes the books; the first
// bookstore stocks a novel; wishing for a titled novel, naming, writing, cancelling and soaking
// one. A leashed pet out of reach is pulled next to her before she leaves the level (a cursed
// leash on one that cannot come holds her back), and dog_move()'s kludge pulls one left behind.
// Rolls are searched over seeds; outcomes are asserted.
// ref: src/files.c read_tribute(), choose_passage(), Death_quote(); src/spell.c study_book();
// src/sounds.c domonnoise(); src/shknam.c stock_room(); src/do_name.c lookup_novel(),
// do_oname(); src/zap.c blank_novel(); src/write.c dowrite(); src/apply.c next_to_u();
// src/dogmove.c dog_move()
import {
  createEngine,
  getPlayer,
  inventoryOf,
  itemsAt,
  sortedIds,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { stockShops } from '../src/shknam';
import { hasAchievement } from '../src/achieve';
import { conductOf } from '../src/conduct';
import { initedog } from '../src/dog';
import { dogMove } from '../src/dogmove';
import { paralyzeMonst } from '../src/mstate';
import { leashMon, nextToU } from '../src/leashstate';
import { NOVEL, novelIdx, setNovelIdx } from '../src/noveltitle';
import { isKnown } from '../src/o_init';
import { messagesEn } from '../src/messages.en';
import { readobjnam, wishNames } from '../src/objnam_read';
import { mkWished } from '../src/wish';
import { cancelItem } from '../src/zap';
import { domonnoise } from '../src/chat';
import { TRIBUTE } from '../src/tributetxt';
import { BOULDER } from '../src/boulder';
import { mksobj } from '../src/items';
import { T, setTerrain } from '../src/terrain';
import { addMon, setup } from './helpers';
import { ctxFor, itemOf, levelSetup, obj, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'tr',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'tr:run',
      labelKey: 'tr',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const eng = createEngine([vanillaMod, probeMod]);
const defs = eng.registry;
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return textsOf(eng.step(state, { type: 'mod', action: 'tr:run' as DefId }).events);
}

type S = ReturnType<typeof levelSetup>;
const ROOM = [
  '...............',
  '...............',
  '.......@.......',
  '...............',
  '...............',
];
/** A lit room with the hero at (7, 2), no monsters and an empty pack. */
function make(seed = 1, rows = ROOM): S {
  const s = levelSetup(rows, seed);
  for (const e of inventoryOf(s.state, s.state.playerId)) delete s.state.entities[String(e.id)];
  return s;
}
const ent = (s: S, id: EntityId): Entity => s.state.entities[String(id)]!;
/** A carried uncursed novel of title index `idx`. */
function novel(s: S, idx: number): EntityId {
  const id = s.carry(NOVEL);
  itemOf(s.state, id).buc = 'uncursed';
  run(s.state, (ctx) => setNovelIdx(ctx, id, idx));
  return id;
}
/** Reads it: the window's lines and the messages. */
function read(s: S, id: EntityId): { lines: string[]; msgs: string[] } {
  const r = s.mod('nh:read', { item: id });
  const lines = r.events.flatMap((e) =>
    e.type === 'list' ? e.items.map((m) => render({ key: m.key, params: m.params ?? {} })) : [],
  );
  return { lines, msgs: s.text(r) };
}
const passageNo = (msgs: string[]): number => {
  const m = msgs.map((t) => /; passage #(\d+)\]$/.exec(t)).find((x) => x);
  return m ? Number(m[1]) : 0;
};

describe('reading a novel', () => {
  test('a passage in a window, literate, known, the achievement and 20 experience once', () => {
    const s = make();
    const book = novel(s, 3); // Mort
    const xp0 = getPlayer(s.state).c.experience!.points;
    const { lines, msgs } = read(s, book);
    const n = passageNo(msgs);
    const mort = TRIBUTE['books']!.find((t) => t.title === 'Mort')!;
    expect(n).toBeGreaterThanOrEqual(1);
    expect(lines).toEqual(mort.passages[n - 1]!.split('\n'));
    expect(msgs).toContain(`[Mort, by Terry Pratchett; passage #${n}]`);
    expect(conductOf(s.state, 'literate')).toBe(1);
    expect(isKnown(s.state, defs, NOVEL)).toBe(true);
    expect(hasAchievement(s.state, 'novl')).toBe(true);
    expect(getPlayer(s.state).c.experience!.points).toBe(xp0 + 20);
    read(s, book);
    expect(getPlayer(s.state).c.experience!.points).toBe(xp0 + 20);
    expect(conductOf(s.state, 'literate')).toBe(2);
  });

  test('no passage repeats until all were read; another novel starts afresh', () => {
    const s = make();
    const book = novel(s, 0); // The Colour of Magic: 14 passages
    const seen: number[] = [];
    for (let i = 0; i < 14; i++) seen.push(passageNo(read(s, book).msgs));
    expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
    expect(passageNo(read(s, book).msgs)).toBeGreaterThanOrEqual(1); // the 15th: all again
    const other = novel(s, 33); // Thud!
    const n = passageNo(read(s, other).msgs);
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(7);
  });
});

describe('Death and the novel', () => {
  test('Death notices her novel once, then quotes the books 2 times in 3', () => {
    let quotes = 0;
    let other = 0;
    const all = new Set(
      TRIBUTE['death']![0]!.passages.map((p) => (p ?? '').split('\n')[0]!.toUpperCase()),
    );
    for (let seed = 1; seed <= 12; seed++) {
      const s = make(seed);
      novel(s, 3);
      const death = addMon(s.state, 'nh:death', 8, 2);
      run(s.state, (ctx) => paralyzeMonst(ctx, death, 1000));
      const first = run(s.state, (ctx) => void domonnoise(ctx, death));
      expect(first).toEqual([
        'AH, SO YOU HAVE A COPY OF /MORT/.  I MAY HAVE BEEN MISQUOTED THERE.',
      ]);
      for (let i = 0; i < 3; i++) {
        const m = run(s.state, (ctx) => void domonnoise(ctx, death))[0]!;
        if (all.has(m)) quotes++;
        else {
          other++;
          expect([
            'WHO DO YOU THINK YOU ARE, WAR?',
            'Death is busy reading a copy of Sandman #8.',
          ]).toContain(m);
        }
      }
    }
    expect(quotes).toBeGreaterThan(other);
    expect(other).toBeGreaterThan(0);
  });

  test('Snuff and The Wee Free Men have no Death in them', () => {
    const s = make();
    novel(s, 38); // Snuff
    const death = addMon(s.state, 'nh:death', 8, 2);
    run(s.state, (ctx) => paralyzeMonst(ctx, death, 1000));
    expect(run(s.state, (ctx) => void domonnoise(ctx, death))).toEqual([
      'AH, SO YOU HAVE A COPY OF /SNUFF/.',
    ]);
  });
});

describe('the bookstore novel', () => {
  // a shop (interior 1..5 x 1..3), its doorway at 6,2
  const MAP = ['------- ', '|.....| ', '|.....o.', '|.....| ', '------- '];

  test("the game's first bookstore has one novel; the next has none", () => {
    for (const type of ['nh:book_shop', 'nh:scroll_shop']) {
      const s = setup(MAP, 1);
      const ctx = ctxFor(s.state) as unknown as Ctx;
      s.level.rooms = [{ lx: 1, ly: 1, hx: 5, hy: 3, lit: true, type: type as DefId }];
      const novels = (): number =>
        sortedIds(s.state).filter((id) => {
          const o = s.state.entities[String(id)];
          return o?.def === NOVEL && o.c.pos !== undefined;
        }).length;
      stockShops(ctx, s.level);
      expect(novels()).toBe(1);
      for (const id of sortedIds(s.state))
        if (s.state.entities[String(id)]?.c.monster && id !== s.state.playerId)
          delete s.state.entities[String(id)];
      stockShops(ctx, s.level);
      expect(novels()).toBe(1);
    }
  });
});

describe('wishing, naming, writing, blanking', () => {
  const wish = (s: S, text: string): Entity => {
    const spec = readobjnam(text, wishNames(s.state, defs, messagesEn), { wizard: true });
    if (spec === null || spec === 'nothing') throw new Error(`no spec for ${text}`);
    let id: EntityId | null = null;
    run(s.state, (ctx) => {
      id = mkWished(ctx, spec, { wizard: true });
    });
    return ent(s, id!);
  };

  test('"novel named Thud" is "Thud!"; another name keeps its own title; "paperback"', () => {
    const s = make();
    const thud = wish(s, 'novel named Thud');
    expect(thud.c.item!.name).toBe('Thud!');
    expect(novelIdx(s.state, thud.id)).toBe(33);
    expect(wish(s, 'novel named the colour of magic').c.item!.name).toBe('The Colour of Magic');
    expect(wish(s, 'novel named Color of Magic').c.item!.name).toBe('The Colour of Magic');
    const foo = wish(s, 'novel named Foo');
    expect(foo.c.item!.name).not.toBe('Foo');
    expect(wish(s, 'paperback').def).toBe(NOVEL);
    expect(wish(s, 'paperback book').def).toBe(NOVEL);
  });

  test('naming one: it already has a published name', () => {
    const s = make();
    const book = novel(s, 3);
    const name = itemOf(s.state, book).name;
    s.mod('nh:call');
    const pick = (value: unknown): string[] =>
      s.text(
        s.step({
          type: 'answer',
          promptId: s.state.pendingPrompt!.prompt.id,
          value: value as never,
        }),
      );
    // the call menu: "a particular object in inventory", then the object
    let t = pick('i');
    if (s.state.pendingPrompt) t = pick(book);
    expect(t).toContain('Your paperback book already has a published name.');
    expect(itemOf(s.state, book).name).toBe(name);
  });

  test('cancelling a novel blanks it: no title, no index', () => {
    const s = make();
    const book = novel(s, 3);
    itemOf(s.state, book).name = 'Mort';
    run(s.state, (ctx) => cancelItem(ctx, ent(s, book)));
    expect(ent(s, book).def).toBe('nh:spellbook_of_blank_paper');
    expect(itemOf(s.state, book).name).toBeUndefined();
    expect(novelIdx(s.state, book)).toBe(-1);
  });

  test('a marker cannot write a novel: fan-fiction or no inspiration', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 20 && seen.size < 2; seed++) {
      const s = make(seed);
      const pen = s.carry('nh:magic_marker');
      itemOf(s.state, pen).spe = 50;
      const paper = s.carry('nh:spellbook_of_blank_paper');
      s.mod('nh:apply', { item: pen });
      const answer = (v: unknown): string[] =>
        s.text(
          s.step({
            type: 'answer',
            promptId: s.state.pendingPrompt!.prompt.id,
            value: v as never,
          }),
        );
      answer(paper);
      const t = answer('novel');
      expect(itemOf(s.state, pen).spe).toBe(50); // no ink
      if (t.includes('You tear it up.')) {
        seen.add('tear');
        expect(s.state.entities[String(paper)]).toBeUndefined();
      } else {
        expect(t).toContain('You give up on the idea.');
        seen.add('keep');
      }
    }
    expect(seen.size).toBe(2);
  });
});

/** A tame pet at (x, y) that cannot move (paralysed, unless not), leashed with `buc`. */
function leashed(
  s: S,
  x: number,
  y: number,
  buc: 'uncursed' | 'cursed' = 'uncursed',
  paralysed = true,
): { pet: EntityId; leash: EntityId } {
  const pet = addMon(s.state, 'nh:kitten', x, y);
  const leash = s.carry('nh:leash');
  itemOf(s.state, leash).buc = buc;
  run(s.state, (ctx) => {
    ent(s, pet).c.monster!.tame = 10;
    initedog(ctx, pet, true);
    if (paralysed) paralyzeMonst(ctx, pet, 1000);
    const nh = (ctx.state.modData['nh'] ??= {}) as Record<string, unknown>;
    nh['leash'] = { [String(leash)]: pet };
  });
  return { pet, leash };
}
const dist2 = (s: S, id: EntityId): number => {
  const p = ent(s, id).c.pos!;
  const h = getPlayer(s.state).c.pos!;
  return (p.x - h.x) ** 2 + (p.y - h.y) ** 2;
};

describe('next_to_u()', () => {
  test('a leashed pet out of reach is pulled next to her', () => {
    const s = make();
    const { pet, leash } = leashed(s, 11, 2);
    let ok = false;
    expect(run(s.state, (ctx) => void (ok = nextToU(ctx)))).toEqual([]);
    expect(ok).toBe(true);
    expect(dist2(s, pet)).toBeLessThan(3);
    expect(leashMon({ state: s.state }, leash)).toBe(pet);
  });

  test('one that cannot come: a cursed leash holds her back, else it goes slack', () => {
    // her square walled in; the pet two squares off, beyond the rock
    for (const buc of ['cursed', 'uncursed'] as const) {
      const s = make(1, ['   ', ' @ ', '   ', '...']);
      const level = s.state.levels['dlvl1']!;
      setTerrain(level, 1, 1, T.stairs_down);
      level.down = { x: 1, y: 1 };
      const { leash } = leashed(s, 1, 3, buc);
      if (buc === 'cursed') {
        expect(s.text(s.mod('nh:down'))).toEqual(['You are held back by your pet!']);
        expect(s.state.currentLevel).toBe('dlvl1');
        expect(leashMon({ state: s.state }, leash)).not.toBeNull();
      } else {
        let ok = false;
        const t = run(s.state, (ctx) => void (ok = nextToU(ctx)));
        expect(ok).toBe(true);
        expect(t).toContain('You feel the leash go slack.');
        expect(leashMon({ state: s.state }, leash)).toBeNull();
      }
    }
  });

  test('going downstairs with a leashed pet out of reach brings it along', () => {
    const s = make(1, [
      ...Array<string>(2).fill('.'.repeat(20)),
      '.......@............',
      ...Array<string>(9).fill('.'.repeat(20)),
    ]);
    const level = s.state.levels['dlvl1']!;
    setTerrain(level, 7, 2, T.stairs_down);
    level.down = { x: 7, y: 2 };
    // (a pet that can move: keepdogs() leaves a helpless one behind)
    const { pet, leash } = leashed(s, 11, 2, 'uncursed', false);
    expect(dist2(s, pet)).toBe(16);
    s.mod('nh:down');
    expect(s.state.currentLevel).toBe('dlvl2');
    expect(ent(s, pet).c.pos?.level).toBe('dlvl2');
    expect(dist2(s, pet)).toBeLessThan(3);
    expect(leashMon({ state: s.state }, leash)).toBe(pet);
  });
});

describe("dog_move()'s kludge", () => {
  test('a leashed pet that does not move, out of reach, is put next to her', () => {
    const s = make();
    const pet = addMon(s.state, 'nh:kitten', 9, 3);
    const leash = s.carry('nh:leash');
    run(s.state, (ctx) => {
      ent(s, pet).c.monster!.tame = 10;
      initedog(ctx, pet, true);
      const nh = (ctx.state.modData['nh'] ??= {}) as Record<string, unknown>;
      nh['leash'] = { [String(leash)]: pet };
      // boulders on the squares it could step to within reach of her (and on the one the kludge
      // tries first): 8,2 8,3 8,4 9,2 hem it in; 8,1 is the next one around
      for (const [x, y] of [
        [8, 2],
        [8, 3],
        [8, 4],
        [9, 2],
      ] as const)
        mksobj(ctx, obj(BOULDER), { init: false, at: { level: 'dlvl1', x, y } });
    });
    expect(dist2(s, pet)).toBe(5);
    run(s.state, (ctx) => void dogMove(ctx, pet));
    expect(ent(s, pet).c.pos).toMatchObject({ x: 8, y: 1 });
    expect(itemsAt(defs, s.state, 'dlvl1', 8, 1)).toEqual([]);
  });
});
