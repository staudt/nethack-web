// Greased objects (C's `obj->greased`): a layer of grease from a can of grease (or a throne's
// spray, or a wish) that turns erosion and water aside, makes grabs and wraps slip off worn
// armor and may wear off each time it works. The core item has no such field, so the flag lives
// in `modData.nh.greased` by item id (plan m32 Q2, as poisonstate.ts' `opoisoned`); a split stack
// keeps it and only stacks that agree merge (items.ts splitStack(), mergable()); a bones file
// carries it (bonestab.ts `entity`). A leaf (core only) so that items.ts and objnam.ts can import
// it.
// ref: include/obj.h greased
import type { Ctx, EntityId, GameState, Json } from '@nh/core';

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The can of grease. ref: CAN_OF_GREASE */
export const CAN_OF_GREASE = 'nh:can_of_grease';

/** obj->greased */
export function isGreased(state: Readonly<GameState>, id: EntityId): boolean {
  const nh = state.modData['nh'];
  const t = isObj(nh) ? nh['greased'] : undefined;
  return isObj(t) && t[String(id)] !== undefined;
}

/** Sets or clears obj->greased (the table goes when empty). */
export function setGreased(ctx: Pick<Ctx, 'state'>, id: EntityId, on: boolean): void {
  let nh = ctx.state.modData['nh'];
  if (!on) {
    const t = isObj(nh) ? nh['greased'] : undefined;
    if (!isObj(nh) || !isObj(t) || t[String(id)] === undefined) return;
    delete t[String(id)];
    if (Object.keys(t).length === 0) delete nh['greased'];
    return;
  }
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  let t = nh['greased'];
  if (!isObj(t)) {
    t = {};
    nh['greased'] = t;
  }
  t[String(id)] = 1;
}
