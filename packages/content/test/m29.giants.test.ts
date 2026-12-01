// m29 step 1: giants and boulders (monsters). Rock throwers (throws_rocks()) step onto boulder
// squares (ALLOW_ROCK), pick boulders up (likerock; any number, weightless for them), throw them
// (select_rwep(), m_throw(): the boulder lands where it stops, filling a pit), snatch a rolling
// boulder 2 times in 3, are spared when a boulder fills their pit, and are no first-try random
// monster in Sokoban. Outcomes on pinned monsters; the snatch is checked both ways over seeds.
// ref: src/mon.c mfndpos(), mon_allowflags(), curr_mon_load(), can_carry(); src/monmove.c
// mon_would_take_item(); src/weapon.c select_rwep(); src/mthrowu.c m_throw(); src/trap.c
// launch_obj(); src/do.c flooreffects(); src/makemon.c makemon(); src/teleport.c goodpos()
import {
  cellRules,
  getPlayer,
  inventoryOf,
  itemsAt,
  type Ctx,
  type DefId,
  type EntityId,
  type GameEvent,
  type GameState,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { mongets } from '../src/index';
import { BOULDER } from '../src/boulder';
import { pmToCham } from '../src/chamstate';
import { boulderFlooreffects } from '../src/flooreffects';
import { goodposDef, makemon, rndmonst } from '../src/generation';
import { levelDifficulty } from '../src/levdiff';
import { mondied } from '../src/mondeath';
import { throwsRocks } from '../src/mondata';
import { canCarry, currMonLoad, monWouldTakeItem, mpickstuff } from '../src/mongear';
import { mfndpos } from '../src/monmove';
import { mThrowOne, selectRwep, thrwmu } from '../src/mthrowu';
import { launchObj } from '../src/rollboulder';
import { TRAP } from '../src/trap';
import { isMtrapped, setMtrapped } from '../src/trapstate';
import { mksobj } from '../src/items';
import { addMon, setup } from './helpers';
import { ctxFor, defs, obj, render } from './itemHelpers';

const ROOM = [
  '-'.repeat(22),
  `|@${'.'.repeat(19)}|`,
  `|${'.'.repeat(20)}|`,
  `|${'.'.repeat(20)}|`,
  '-'.repeat(22),
];
const mctx = (state: GameState): Ctx =>
  Object.assign(ctxFor(state), {
    interrupt: () => {},
    removeTrap: (levelId: string, p: { x: number; y: number }) => {
      const lv = state.levels[levelId]!;
      lv.traps = lv.traps.filter((t) => t.x !== p.x || t.y !== p.y);
    },
  }) as unknown as Ctx;
const evs = (c: Ctx): GameEvent[] => (c as unknown as { events: GameEvent[] }).events;
const text = (ev: readonly GameEvent[]): string[] =>
  ev.flatMap((e) =>
    e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
  );
const boulderOn = (ctx: Ctx, x: number, y: number): EntityId =>
  mksobj(ctx, obj(BOULDER), { init: false, at: { level: 'dlvl1', x, y } });
const floorBoulders = (s: GameState, x: number, y: number): number =>
  itemsAt(defs, s, 'dlvl1', x, y).filter((e) => e.def === BOULDER).length;
const carried = (s: GameState, id: EntityId): number =>
  inventoryOf(s, id).filter((e) => e.def === BOULDER).length;
/** A hostile monster of kind `def` at (x, y) with `hp` hit points, holding `boulders` boulders. */
function mon(ctx: Ctx, def: string, x: number, y: number, boulders = 0, hp = 60): EntityId {
  const id = addMon(ctx.state, def, x, y);
  const e = ctx.state.entities[String(id)]!;
  e.c.hp = { cur: hp, max: hp };
  e.c.monster!.level = 8;
  for (let i = 0; i < boulders; i++) mongets(ctx, id, 'nh:boulder');
  return id;
}

describe('throws_rocks()', () => {
  test('the giants throw rocks; an ettin, a minotaur and a hill orc do not', () => {
    for (const g of ['nh:hill_giant', 'nh:stone_giant', 'nh:fire_giant', 'nh:storm_giant'])
      expect(throwsRocks(defs.monster(g as DefId))).toBe(true);
    for (const g of ['nh:ettin', 'nh:minotaur', 'nh:hill_orc'])
      expect(throwsRocks(defs.monster(g as DefId))).toBe(false);
  });
});

describe('giants step onto boulders (ALLOW_ROCK)', () => {
  test('a boulder square is a move for a hill giant, not for a hill orc', () => {
    const t = setup(ROOM, 2);
    const ctx = mctx(t.state);
    boulderOn(ctx, 11, 2);
    const rules = cellRules(t.level, defs);
    const hero = getPlayer(t.state).c.pos!;
    const g = mon(ctx, 'nh:hill_giant', 10, 2);
    expect(mfndpos(ctx, t.level, rules, g, hero).some((c) => c.x === 11 && c.y === 2)).toBe(true);
    const o = mon(ctx, 'nh:hill_orc', 12, 3);
    expect(mfndpos(ctx, t.level, rules, o, hero).some((c) => c.x === 11 && c.y === 2)).toBe(false);
    // goodpos(): a giant may be put on a boulder, others not
    expect(goodposDef(ctx, t.level, 11, 2, defs.monster('nh:hill_giant' as DefId))).toBe(true);
    expect(goodposDef(ctx, t.level, 11, 2, defs.monster('nh:hill_orc' as DefId))).toBe(false);
  });

  test('a hostile hill giant walks onto a nearby boulder and picks it up', () => {
    const t = setup(ROOM, 7);
    const ctx = mctx(t.state);
    boulderOn(ctx, 17, 3);
    const g = mon(ctx, 'nh:hill_giant', 15, 3);
    let held = false;
    for (let i = 0; i < 6 && !held; i++) {
      t.wait();
      held = carried(t.state, g) === 1;
    }
    expect(held).toBe(true);
    expect(floorBoulders(t.state, 17, 3)).toBe(0);
  });
});

describe('giants carry boulders (likerock, can_carry(), curr_mon_load())', () => {
  test('picks up one boulder after another; they weigh nothing for it', () => {
    const t = setup(ROOM, 3);
    const ctx = mctx(t.state);
    const g = mon(ctx, 'nh:hill_giant', 6, 2);
    boulderOn(ctx, 6, 2);
    expect(mpickstuff(ctx, g)).toBe(true);
    expect(text(evs(ctx))).toContain('The hill giant picks up a boulder.');
    boulderOn(ctx, 6, 2);
    expect(mpickstuff(ctx, g)).toBe(true);
    expect(carried(t.state, g)).toBe(2);
    expect(currMonLoad(ctx, g)).toBe(0);
    const third = boulderOn(ctx, 6, 2);
    expect(canCarry(ctx, g, t.state.entities[String(third)]!)).toBe(1);
    // a hill orc neither wants nor could carry one
    const o = mon(ctx, 'nh:hill_orc', 7, 2);
    expect(monWouldTakeItem(ctx, o, t.state.entities[String(third)]!)).toBe(false);
    expect(canCarry(ctx, o, t.state.entities[String(third)]!)).toBe(0);
    // not on a level with Sokoban's rules
    t.level.sokoban = true;
    expect(monWouldTakeItem(ctx, g, t.state.entities[String(third)]!)).toBe(false);
  });
});

describe('giants throw boulders (select_rwep(), m_throw())', () => {
  test('a hill giant lined up with her throws its boulder; it ends on her square', () => {
    const t = setup(ROOM, 5);
    const ctx = mctx(t.state);
    const g = mon(ctx, 'nh:hill_giant', 6, 1, 1);
    expect(selectRwep(ctx, g).obj?.def).toBe(BOULDER);
    const hp0 = getPlayer(t.state).c.hp!.cur;
    thrwmu(ctx, g, () => true, null);
    const said = text(evs(ctx));
    expect(said).toContain('The hill giant throws a boulder!');
    expect(carried(t.state, g)).toBe(0);
    // hit or missed, it stops on her square (she never catches a boulder)
    expect(floorBoulders(t.state, 1, 1)).toBe(1);
    const hit = said.some((s) => s.startsWith('You are hit by a boulder'));
    expect(getPlayer(t.state).c.hp!.cur < hp0).toBe(hit);
  });

  test('a thrown boulder landing on a pit fills it', () => {
    const t = setup(ROOM, 5);
    const ctx = mctx(t.state);
    t.level.traps.push({ def: TRAP.pit, x: 14, y: 3, seen: true });
    const g = mon(ctx, 'nh:hill_giant', 10, 3, 1);
    const stack = inventoryOf(t.state, g).find((e) => e.def === BOULDER)!;
    mThrowOne(ctx, g, 1, 0, 4, stack.id);
    expect(text(evs(ctx))).toContain('The boulder fills a pit.');
    expect(t.level.traps.some((x) => x.x === 14 && x.y === 3)).toBe(false);
    expect(floorBoulders(t.state, 14, 3)).toBe(0);
  });
});

describe('a boulder filling the pit a giant is trapped in (flooreffects())', () => {
  function trappedIn(def: string) {
    const t = setup(ROOM, 4);
    const ctx = mctx(t.state);
    t.level.traps.push({ def: TRAP.pit, x: 8, y: 2, seen: true });
    const m = mon(ctx, def, 8, 2, 0, 100);
    setMtrapped(ctx, m, true);
    const b = t.state.entities[String(boulderOn(ctx, 8, 2))]!;
    delete b.c.pos; // falling
    expect(boulderFlooreffects(ctx, b, 8, 2, 'fall', false, true)).toBe(true);
    return { t, ctx, m };
  }
  test('a hill giant is not hit, only let out; the pit is filled', () => {
    const { t, ctx, m } = trappedIn('nh:hill_giant');
    expect(t.state.entities[String(m)]!.c.hp!.cur).toBe(100);
    expect(isMtrapped(ctx, m)).toBe(false);
    expect(t.level.traps.length).toBe(0);
  });
  test('a hill orc is hit', () => {
    const { t, m } = trappedIn('nh:hill_orc');
    expect(t.state.entities[String(m)]!.c.hp!.cur).toBeLessThan(100);
    expect(t.level.traps.length).toBe(0);
  });
  test('a giant dying in a pit: its boulder fills it', () => {
    const t = setup(ROOM, 4);
    const ctx = mctx(t.state);
    t.level.traps.push({ def: TRAP.pit, x: 8, y: 2, seen: true });
    const g = mon(ctx, 'nh:hill_giant', 8, 2, 1);
    setMtrapped(ctx, g, true);
    mondied(ctx, g);
    expect(t.level.traps.length).toBe(0);
    expect(floorBoulders(t.state, 8, 2)).toBe(0);
  });
});

describe('a giant snatches a rolling boulder (launch_obj())', () => {
  test('2 times in 3 into its pack, the roll ends; else it is hit or missed', () => {
    let snatched = 0;
    let not = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const t = setup(ROOM, seed);
      const ctx = mctx(t.state);
      boulderOn(ctx, 3, 2);
      const g = mon(ctx, 'nh:hill_giant', 8, 2, 0, 200);
      t.state.entities[String(g)]!.c.monster!.asleep = true;
      launchObj(ctx, 3, 2, 18, 2, {});
      const said = text(evs(ctx));
      if (said.includes('The hill giant snatches the boulder.')) {
        snatched++;
        expect(carried(t.state, g)).toBe(1);
        expect(itemsAt(defs, t.state, 'dlvl1', 8, 2).length).toBe(0);
        expect(t.state.entities[String(g)]!.c.hp!.cur).toBe(200);
      } else {
        not++;
        expect(carried(t.state, g)).toBe(0);
      }
    }
    expect(snatched).toBeGreaterThan(0);
    expect(not).toBeGreaterThan(0);
  });

  test('a hill orc never snatches it', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const t = setup(ROOM, seed);
      const ctx = mctx(t.state);
      boulderOn(ctx, 3, 2);
      const o = mon(ctx, 'nh:hill_orc', 8, 2, 0, 200);
      launchObj(ctx, 3, 2, 18, 2, {});
      expect(text(evs(ctx)).some((s) => s.includes('snatches'))).toBe(false);
      expect(carried(t.state, o)).toBe(0);
    }
  });
});

describe('makemon(): in Sokoban a giant is not accepted on the first try', () => {
  /** makemon()'s pick against the first two rndmonst() draws, made on a copy of the state. */
  function picks(dungeon: string, n: number) {
    const t = setup(ROOM, 9);
    t.level.dungeon = dungeon as DefId;
    t.level.depth = 30;
    const ctx = mctx(t.state);
    const out: { d1: DefId; d2: DefId; made: DefId }[] = [];
    for (let i = 0; i < n; i++) {
      const copy = structuredClone(t.state);
      const cc = ctxFor(copy);
      const lv = copy.levels['dlvl1']!;
      const diff = levelDifficulty(cc, lv);
      const d1 = rndmonst(cc, diff, 0, 0, lv);
      const d2 = rndmonst(cc, diff, 0, 0, lv);
      const id = makemon(ctx, null, { x: 12, y: 2 }, { nogroup: true });
      if (!d1 || !d2 || id === null) continue;
      out.push({ d1: d1.id, d2: d2.id, made: t.state.entities[String(id)]!.def });
      for (const e of inventoryOf(t.state, id)) delete t.state.entities[String(e.id)];
      delete t.state.entities[String(id)];
    }
    // eels may be refused off water and shapeshifters take another form: not compared
    const plain = (d: DefId): boolean =>
      defs.monster(d).glyph.ch !== ';' && pmToCham(defs.monster(d)) === null;
    return out.filter((p) => plain(p.d1) && plain(p.d2));
  }
  const giant = (d: DefId): boolean => throwsRocks(defs.monster(d));
  test('the main dungeon takes the first draw, giant or not', () => {
    const ps = picks('nh:main', 150);
    expect(ps.some((p) => giant(p.d1))).toBe(true);
    for (const p of ps) expect(p.made).toBe(p.d1);
  });
  test('Sokoban takes the second draw when the first is a giant', () => {
    const ps = picks('nh:sokoban', 150);
    expect(ps.some((p) => giant(p.d1))).toBe(true);
    for (const p of ps) expect(p.made).toBe(giant(p.d1) ? p.d2 : p.d1);
  });
});
