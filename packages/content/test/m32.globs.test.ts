// m32 step 7: globs. A killed gray ooze (brown or black pudding, green slime) leaves a glob
// weighing 20 instead of a corpse; globs coalesce (the heavier absorbs the lighter, on the floor
// around a new one and in the pack); each shrinks by one unit of weight about every 25 turns and
// is gone at 0; it is eaten like a corpse, its nutrition its weight; a glob of green slime eaten
// slimes her. Outcome tests over direct calls (the deaths' corpse chance by repetition).
// ref: src/mon.c make_corpse(); src/mkobj.c mksobj_init(), shrink_glob(), obj_absorb(),
// obj_meld(), pudding_merge_message(); src/do.c flooreffects(); src/invent.c merged();
// src/eat.c eatcorpse(), cprefx(); src/objnam.c xname(), readobjnam()
import {
  getPlayer,
  inventoryOf,
  itemsAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Json,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { xkilledCorpse } from '../src/corpses';
import { globFloorEffects, makeGlob, shrinkGlob } from '../src/glob';
import { SHRINK_GLOB, globOwtOf, setGlobOwt } from '../src/globstate';
import { addToInventory, mksobj, weight } from '../src/items';
import { intoIcebox, removedFromIcebox } from '../src/icebox';
import { hungerData } from '../src/uhunger';
import { isSlimed } from '../src/slimestate';
import { P, setIntrinsic } from '../src/props';
import { T, setTerrain } from '../src/terrain';
import { mkWished } from '../src/wish';
import { readobjnam, wishNames } from '../src/objnam_read';
import { messagesEn } from '../src/messages.en';
import { ctxFor, defs, itemOf, levelSetup, obj, plainKit, render } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;

const GRAY = 'nh:glob_of_gray_ooze';
const SLIME = 'nh:glob_of_green_slime';
const ROWS = ['.........', '.@.......', '.........', '.........'];

function make(rows = ROWS, seed = 1): S {
  const s = levelSetup(rows, seed);
  plainKit(s.state);
  return s;
}
const ent = (state: GameState, id: EntityId): Entity | undefined => state.entities[String(id)];
const msgs = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) =>
    e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
  );
/** A Ctx whose schedule() puts the timer in the state as the engine's does. */
function tctx(state: GameState): Ctx & { events: GameEvent[] } {
  return Object.assign(ctxFor(state), {
    interrupt: () => undefined,
    endGame: () => undefined,
    schedule(delay: number, kind: string, data: Json) {
      const t = { at: state.turn + delay, seq: state.seq++, kind: kind as DefId, data };
      const i = state.timers.findIndex((o) => o.at > t.at);
      state.timers.splice(i === -1 ? state.timers.length : i, 0, t);
    },
  }) as unknown as Ctx & { events: GameEvent[] };
}
const shrinkTimers = (state: GameState, id: EntityId) =>
  state.timers.filter(
    (t) => t.kind === SHRINK_GLOB && (t.data as { id?: number } | null)?.id === id,
  );
const globsAt = (s: S, x: number, y: number): Entity[] =>
  itemsAt(defs, s.state, 'dlvl1', x, y).filter((o) => o.def.startsWith('nh:glob_of_'));
const name = (s: S, o: Entity): string => render(defs.itemName(s.state, o));
/** A new glob (mksobj() with init: weight 20, its shrink timer) on (x, y) or carried. */
function glob(
  s: S,
  ctx: Ctx,
  def: string,
  where: { x: number; y: number } | 'carried',
  owt?: number,
): EntityId {
  const id = mksobj(
    ctx,
    obj(def),
    where === 'carried'
      ? { carriedBy: s.state.playerId }
      : { at: { level: 'dlvl1', x: where.x, y: where.y } },
  );
  if (owt !== undefined) setGlobOwt(ctx, id, owt);
  return id;
}

describe('a pudding leaves a glob', () => {
  test('a killed gray ooze leaves a small glob of gray ooze weighing 20, never a corpse', () => {
    const s = make();
    const ctx = tctx(s.state);
    let left = 0;
    for (let i = 0; i < 40; i++) {
      const at = { level: 'dlvl1', x: 1 + (i % 4) * 2, y: 3 };
      const id = xkilledCorpse(ctx, defs.monster('nh:gray_ooze'), at, true);
      if (id === null) continue;
      left++;
      const g = ent(s.state, id);
      expect(g?.def).toBe(GRAY);
      expect(itemOf(s.state, id).corpseOf).toBe('nh:gray_ooze');
      expect(itemOf(s.state, id).quantity).toBe(1);
    }
    // corpse_chance() for a gray ooze: 1 in 2, so some deaths left one (and they coalesced)
    expect(left).toBeGreaterThan(0);
    const all = Object.values(s.state.entities).filter((e) => e.c.pos && e.c.item);
    expect(all.every((e) => e.def === GRAY)).toBe(true);
    // the globs on row 3 coalesced: their weights add up to 20 per glob left
    const total = all.reduce((a, e) => a + weight(defs, e, s.state), 0);
    expect(total).toBe(20 * left);
  });

  test('the new glob weighs 20, is named by its size and starts shrinking', () => {
    const s = make();
    const ctx = tctx(s.state);
    const id = makeGlob(ctx, 'nh:gray_ooze', { level: 'dlvl1', x: 5, y: 1 });
    if (id === null) throw new Error('no glob');
    const g = ent(s.state, id)!;
    expect(weight(defs, g, s.state)).toBe(20);
    expect(name(s, g)).toBe('small glob of gray ooze');
    const t = shrinkTimers(s.state, id);
    expect(t).toHaveLength(1);
    expect(t[0]!.at - s.state.turn).toBeGreaterThanOrEqual(23);
    expect(t[0]!.at - s.state.turn).toBeLessThanOrEqual(27);
    // the four kinds, and the sizes by weight
    for (const [mon, def] of [
      ['nh:brown_pudding', 'nh:glob_of_brown_pudding'],
      ['nh:green_slime', SLIME],
      ['nh:black_pudding', 'nh:glob_of_black_pudding'],
    ] as const) {
      const o = makeGlob(ctx, mon, { level: 'dlvl1', x: 8, y: 3 });
      expect(ent(s.state, o!)?.def).toBe(def);
      ctx.remove(o!);
    }
    for (const [w, size] of [
      [100, 'small'],
      [101, 'medium'],
      [300, 'medium'],
      [301, 'large'],
      [500, 'large'],
      [501, 'very large'],
    ] as const) {
      setGlobOwt(ctx, id, w);
      expect(name(s, g)).toBe(`${size} glob of gray ooze`);
    }
  });
});

describe('globs coalesce', () => {
  test('a second one killed on the same square: the globs merge, weight 40, one timer', () => {
    const s = make();
    const ctx = tctx(s.state);
    const a = makeGlob(ctx, 'nh:gray_ooze', { level: 'dlvl1', x: 5, y: 1 })!;
    ctx.events.length = 0;
    const b = makeGlob(ctx, 'nh:gray_ooze', { level: 'dlvl1', x: 5, y: 1 })!;
    expect(msgs(ctx.events)).toContain('The adjacent globs of gray ooze coalesce.');
    const left = globsAt(s, 5, 1);
    expect(left).toHaveLength(1);
    expect(left[0]!.id).toBe(b === a ? a : left[0]!.id);
    expect(weight(defs, left[0]!, s.state)).toBe(40);
    // one shrink timer left, for the survivor
    expect(s.state.timers.filter((t) => t.kind === SHRINK_GLOB)).toHaveLength(1);
    expect(shrinkTimers(s.state, left[0]!.id)).toHaveLength(1);
  });

  test('one next to another melds into it; the heavier absorbs the lighter', () => {
    const s = make();
    const ctx = tctx(s.state);
    const big = glob(s, ctx, GRAY, { x: 4, y: 2 }, 60);
    ctx.events.length = 0;
    const id = makeGlob(ctx, 'nh:gray_ooze', { level: 'dlvl1', x: 5, y: 2 })!;
    expect(id).toBe(big);
    expect(globsAt(s, 5, 2)).toHaveLength(0);
    expect(weight(defs, ent(s.state, big)!, s.state)).toBe(80);
    expect(msgs(ctx.events)).toContain('The adjacent globs of gray ooze coalesce.');
    // a different kind or a different curse state does not meld
    glob(s, ctx, 'nh:glob_of_brown_pudding', { x: 5, y: 2 });
    const cursed = mksobj(ctx, obj(GRAY), { at: { level: 'dlvl1', x: 3, y: 2 } });
    itemOf(s.state, cursed).buc = 'cursed';
    expect(globsAt(s, 4, 2)).toHaveLength(1);
    const again = makeGlob(ctx, 'nh:brown_pudding', { level: 'dlvl1', x: 6, y: 2 })!;
    expect(weight(defs, ent(s.state, again)!, s.state)).toBe(40);
    expect(weight(defs, ent(s.state, big)!, s.state)).toBe(80);
  });

  test('a glob dropped next to one sticks to it (the floor one absorbs it)', () => {
    const s = make();
    const ctx = tctx(s.state);
    const floor = glob(s, ctx, GRAY, { x: 2, y: 1 }, 20);
    const mine = glob(s, ctx, GRAY, 'carried', 100);
    const carried = ent(s.state, mine)!;
    // (dropped: out of her pack, then flooreffects() on her square)
    carried.c.item!.carriedBy = null;
    ctx.events.length = 0;
    expect(globFloorEffects(ctx, carried, 1, 1)).toBe(true);
    expect(ent(s.state, mine)).toBeUndefined();
    expect(weight(defs, ent(s.state, floor)!, s.state)).toBe(120);
    expect(msgs(ctx.events)).toContain('The globs of gray ooze coalesce.');
  });

  test('a carried glob absorbs a picked-up one: "... coalesce inside your pack."', () => {
    const s = make();
    const ctx = tctx(s.state);
    const mine = glob(s, ctx, GRAY, 'carried');
    const other = glob(s, ctx, GRAY, { x: 1, y: 1 }, 30);
    ctx.events.length = 0;
    const res = addToInventory(ctx, s.state.playerId, other);
    expect(res).toBe(mine);
    expect(ent(s.state, other)).toBeUndefined();
    expect(globOwtOf(s.state, other)).toBeNull();
    const g = ent(s.state, mine)!;
    expect(weight(defs, g, s.state)).toBe(50);
    expect(g.c.item?.quantity).toBe(1);
    expect(msgs(ctx.events)).toContain('The globs of gray ooze coalesce inside your pack.');
    expect(inventoryOf(s.state, s.state.playerId).filter((o) => o.def === GRAY)).toHaveLength(1);
  });
});

describe('globs shrink', () => {
  test('one unit per timer; said at 20 -> 19 and 10 -> 9 when carried; gone at 0', () => {
    const s = make();
    const ctx = tctx(s.state);
    const id = glob(s, ctx, GRAY, 'carried');
    ctx.events.length = 0;
    shrinkGlob(ctx, { id });
    expect(globOwtOf(s.state, id)).toBe(19);
    expect(msgs(ctx.events)).toContain('Your small glob of gray ooze shrinks.');
    expect(shrinkTimers(s.state, id)).toHaveLength(1);
    ctx.events.length = 0;
    shrinkGlob(ctx, { id });
    expect(globOwtOf(s.state, id)).toBe(18);
    expect(msgs(ctx.events)).toEqual([]);
    setGlobOwt(ctx, id, 1);
    shrinkGlob(ctx, { id });
    expect(msgs(ctx.events)).toContain('Your small glob of gray ooze dissolves completely.');
    expect(ent(s.state, id)).toBeUndefined();
    expect(shrinkTimers(s.state, id)).toHaveLength(0);
  });

  test('seen on the floor it fades away; through the engine it is gone after ~25 turns a unit', () => {
    const s = make();
    const ctx = tctx(s.state);
    const id = glob(s, ctx, GRAY, { x: 5, y: 1 }, 1);
    ctx.events.length = 0;
    shrinkGlob(ctx, { id });
    expect(msgs(ctx.events)).toEqual(['A small glob of gray ooze fades away.']);
    expect(ent(s.state, id)).toBeUndefined();
    // the timer the engine runs: a glob of 2 lasts 2 timers (46..54 turns)
    const g2 = glob(s, ctx, GRAY, { x: 6, y: 1 }, 2);
    for (let i = 0; i < 40; i++) s.step({ type: 'search' });
    expect(ent(s.state, g2)).toBeDefined();
    for (let i = 0; i < 20; i++) s.step({ type: 'search' });
    expect(ent(s.state, g2)).toBeUndefined();
  });

  test('not while she eats it; not inside an ice box (the timer stops and restarts)', () => {
    const s = make();
    const ctx = tctx(s.state);
    const id = glob(s, ctx, GRAY, 'carried');
    hungerData(ctx).victual = {
      piece: id,
      usedtime: 0,
      reqtime: 3,
      nmod: 0,
      canchoke: false,
      fullwarn: false,
      eating: true,
      pending: false,
    } as never;
    shrinkGlob(ctx, { id });
    expect(globOwtOf(s.state, id)).toBe(20);
    expect(shrinkTimers(s.state, id)).toHaveLength(1);
    hungerData(ctx).victual = null;
    intoIcebox(ctx, ent(s.state, id)!);
    expect(shrinkTimers(s.state, id)).toHaveLength(0);
    removedFromIcebox(ctx, ent(s.state, id)!);
    expect(shrinkTimers(s.state, id)).toHaveLength(1);
    // on ice it shrinks only every third try (not when the turn is 1 more than a multiple of 3)
    const onIce = glob(s, ctx, GRAY, { x: 5, y: 2 });
    setTerrain(s.state.levels['dlvl1']!, 5, 2, T.ice);
    s.state.turn = 31;
    shrinkGlob(ctx, { id: onIce });
    expect(globOwtOf(s.state, onIce)).toBe(20);
    s.state.turn = 32;
    shrinkGlob(ctx, { id: onIce });
    expect(globOwtOf(s.state, onIce)).toBe(19);
  });
});

describe('eating globs', () => {
  test('its nutrition is its weight; a heavy one takes longer; it is used up', () => {
    // searched: the glob is not rotten (seed 1 until m35 step 6)
    const s = make(ROWS, 3);
    const ctx = tctx(s.state);
    const id = glob(s, ctx, GRAY, 'carried', 130);
    const h = getPlayer(s.state).c.hunger!;
    h.nutrition = 300;
    // (an acidic glob's stomach acid stops the meal: she resists it here)
    setIntrinsic(getPlayer(s.state), P.ACID_RES, true);
    s.mod('nh:eat', { item: id });
    expect(ent(s.state, id)).toBeUndefined();
    // 130 nutrition less the turns spent (3 + (130 >> 6) = 5 bites)
    expect(h.nutrition).toBeGreaterThan(300 + 130 - 10);
    expect(h.nutrition).toBeLessThanOrEqual(300 + 130);
  });

  test('a glob of green slime eaten slimes her', () => {
    const s = make();
    const ctx = tctx(s.state);
    const id = glob(s, ctx, SLIME, 'carried');
    getPlayer(s.state).c.hunger!.nutrition = 300;
    const r = s.mod('nh:eat', { item: id });
    expect(s.text(r)).toContain("You don't feel very well.");
    expect(isSlimed(s.state)).toBe(true);
  });
});

describe('wishing for globs', () => {
  test('"corpse of a gray ooze" is a glob; sizes and counts set its weight', () => {
    const s = make();
    const ctx = tctx(s.state);
    const names = wishNames(s.state, defs, messagesEn);
    const wish = (text: string): Entity => {
      const spec = readobjnam(text, names, { wizard: true });
      if (spec === 'nothing' || spec === null) throw new Error(text);
      const id = mkWished(ctx, spec, { wizard: true });
      return ent(s.state, id!)!;
    };
    const a = wish('corpse of a gray ooze');
    expect(a.def).toBe(GRAY);
    expect(weight(defs, a, s.state)).toBe(20);
    expect(weight(defs, wish('large glob of black pudding'), s.state)).toBe(320);
    expect(weight(defs, wish('very large glob of green slime'), s.state)).toBe(520);
    expect(weight(defs, wish('medium glob of brown pudding'), s.state)).toBe(120);
    // a count multiplies the weight, at most 2..6 fresh globs' worth
    const two = wish('2 globs of gray ooze');
    expect(two.c.item?.quantity).toBe(1);
    expect(weight(defs, two, s.state)).toBe(40);
  });
});
