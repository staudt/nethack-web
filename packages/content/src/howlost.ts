// How an object left the hero's inventory (C's `obj->how_lost`, m33 Q10): thrown or fired by
// her, dropped by her, stolen from her by a monster, or a burning potion of oil exploding. The
// core item has no such field, so it lives in `modData.nh.howLost` by item id (absent = C's
// LOST_NONE). Autopickup reads it (pickup_thrown, pickup_stolen, dropped_nopick); the hero
// taking the object into her inventory forgets it, a non-tame monster taking it turns thrown
// into stolen and forgets dropped (items.ts addToInventory()), a split stack keeps it and
// mergable() compares it (items.ts); a bones file does not carry it (bonestab.ts: C's
// resetobjs() clears it). A leaf (core only) so that items.ts can import it.
// ref: include/obj.h how_lost, LOST_NONE..LOST_EXPLODING
import type { Ctx, EntityId, GameState, Json } from '@nh/core';

/** LOST_THROWN, LOST_DROPPED, LOST_STOLEN, LOST_EXPLODING. */
export type HowLost = 'thrown' | 'dropped' | 'stolen' | 'exploding';

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

/** obj->how_lost, null for LOST_NONE. */
export function howLost(state: Readonly<GameState>, id: EntityId): HowLost | null {
  const nh = state.modData['nh'];
  const t = isObj(nh) ? nh['howLost'] : undefined;
  const v = isObj(t) ? t[String(id)] : undefined;
  return v === 'thrown' || v === 'dropped' || v === 'stolen' || v === 'exploding' ? v : null;
}

/** Sets obj->how_lost; null is LOST_NONE (the entry goes, and the table when empty). */
export function setHowLost(ctx: Pick<Ctx, 'state'>, id: EntityId, how: HowLost | null): void {
  let nh = ctx.state.modData['nh'];
  if (how === null) {
    const t = isObj(nh) ? nh['howLost'] : undefined;
    if (!isObj(nh) || !isObj(t) || t[String(id)] === undefined) return;
    delete t[String(id)];
    if (Object.keys(t).length === 0) delete nh['howLost'];
    return;
  }
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  let t = nh['howLost'];
  if (!isObj(t)) {
    t = {};
    nh['howLost'] = t;
  }
  t[String(id)] = how;
}
