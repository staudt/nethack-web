// The boulder object and the questions everyone asks about it. A leaf module (core and the
// sokoban.ts leaf only), so monster movement, travel, zapping and reading can all import it.
import {
  cellIndex,
  itemsAt,
  sightBlockers,
  topObjects,
  type Ctx,
  type DefId,
  type Entity,
  type Level,
  type LevelId,
  floorItemsOn,
  inventoryOf,
} from '@nh/core';
import { isSokoban, sokobanGuilt } from './sokoban';

/** ref: include/objects.h BOULDER */
export const BOULDER: DefId = 'nh:boulder';

/**
 * The boulder on top of the pile at (x, y), or null. ref: src/invent.c sobj_at(BOULDER, x, y)
 * (boulders lie on top of their pile, so the first one found is the top one)
 */
export function boulderAt(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  level: LevelId,
  x: number,
  y: number,
): Entity | null {
  return itemsAt(ctx.defs, ctx.state, level, x, y).find((e) => e.def === BOULDER) ?? null;
}

/** ref: include/hack.h invlet_basic: the 52 letters */
const INVLET_BASIC = 52;

/**
 * Whether a giant hero could take a boulder: not on a level with Sokoban's rules, and she has a
 * free letter or no boulder yet (the extra one goes to the overflow slot; boulders never merge).
 * ref: src/hack.c cannot_push() `canpickup`; src/pickup.c lift_object()'s boulder exception
 */
export function boulderSlotFree(ctx: Pick<Ctx, 'state'>, level: Level): boolean {
  const inv = inventoryOf(ctx.state, ctx.state.playerId);
  return (
    !isSokoban(level) &&
    (inv.filter((e) => e.c.item?.letter !== '$').length < INVLET_BASIC || // inv_cnt(FALSE)
      !inv.some((e) => e.def === BOULDER))
  );
}

/** Cell indices of the floor boulders on `level`. */
export function boulderCells(ctx: Pick<Ctx, 'state'>, level: Level): Set<number> {
  const out = new Set<number>();
  for (const e of floorItemsOn(ctx.state, level.id)) {
    const p = e.c.pos;
    if (e.def === BOULDER && p) out.add(cellIndex(level, p.x, p.y));
  }
  return out;
}

/**
 * The cells of `level` that block sight because of an object on them (boulders), for
 * `clearPath()` and `computeVisible()`. ref: src/vision.c does_block()
 */
export const blockersOf = (ctx: Pick<Ctx, 'state' | 'defs'>, level: LevelId): Set<number> =>
  sightBlockers(ctx.defs, ctx.state, level);

/**
 * A boulder that counts as rock for tight diagonal squeezes: only on a level with Sokoban's
 * rules. ref: src/hack.c bad_rock() `Sokoban && sobj_at(BOULDER, x, y)`
 */
export const sokobanBoulder = (
  ctx: Pick<Ctx, 'state' | 'defs'>,
  level: Level,
  x: number,
  y: number,
): boolean => isSokoban(level) && boulderAt(ctx, level.id, x, y) !== null;

/** Whether the hero remembers a boulder at (x, y) (the object glyph shown there). */
export function rememberedBoulder(
  ctx: Pick<Ctx, 'state'>,
  level: Level,
  x: number,
  y: number,
): boolean {
  return ctx.state.objectMemory[level.id]?.[String(cellIndex(level, x, y))] === BOULDER;
}

/**
 * The hero learns what lies on top at (x, y) without seeing it. ref: src/display.c
 * feel_location() / map_object() for the object part (the terrain is remembered already)
 */
export function feelObjects(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  level: Level,
  x: number,
  y: number,
): void {
  const i = cellIndex(level, x, y);
  const mem = (ctx.state.objectMemory[level.id] ??= {});
  const top = topObjects(ctx.defs, ctx.state, level).get(i);
  if (top === undefined) delete mem[String(i)];
  else mem[String(i)] = top;
}

/** ref: include/objects.h ROCK */
export const ROCK: DefId = 'nh:rock';

/**
 * The shop's charge for a boulder or statue the hero fractures (shk.ts fractureShopBill(), above
 * this leaf, handed in at registration).
 */
type FractureBill = (ctx: Ctx, obj: Entity) => void;
let fractureBill: FractureBill | null = null;
export function setFractureBill(fn: FractureBill): void {
  fractureBill = fn;
}

/**
 * A boulder or a statue (statue.ts breakStatue()) becomes 7..66 rocks where it lies, back on top of its pile; no
 * messages (the caller says what was seen or heard). Sight through the square is recomputed with
 * the rest of the view at the end of the step. The hero breaking one (`byYou`) of a shop's goods
 * pays for it ("You fracture Izchak's boulder.", breakobj()'s charge) and breaking a boulder is
 * cheating in Sokoban. ref: src/zap.c fracture_rock()
 */
export function fractureRock(ctx: Ctx, obj: Entity, byYou: boolean): void {
  const it = obj.c.item;
  if (!it) return;
  if (byYou) fractureBill?.(ctx, obj);
  if (byYou && obj.def === BOULDER) sokobanGuilt(ctx);
  obj.def = ROCK;
  delete it.corpseOf; // dealloc_oextra(), and a rock shows no monster
  it.quantity = ctx.rng.rn2(60) + 7; // rn1(60, 7)
  // dknown = bknown = rknown = 0 (`known` is not modelled for objects without it)
  it.known = { buc: false, spe: false };
  // obj_extract_self() + place_object(): back on top of the pile
  if (obj.c.pos) it.placed = ctx.state.seq++;
}
