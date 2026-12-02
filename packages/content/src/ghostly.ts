// Objects marked as just placed into a bones file (C's `obj->ghostly`): savebones() marks the
// top of every object chain of the dead hero's level (bones.ts), the mark travels in the file
// (bonestab.ts `ghostly`), a split stack keeps it (items.ts splitStack()), and picking the object
// up clears it (itemactions.ts fixGhostlyObj()). Kept in `modData.nh.ghostly` by id. A leaf (core
// only) so that items.ts can import it.
// ref: include/obj.h `ghostly`; src/bones.c set_ghostly_objlist(), fix_ghostly_obj()
import type { Ctx, EntityId, GameState, Json } from '@nh/core';

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Marks the object as ghostly. ref: src/bones.c set_ghostly_objlist() */
export function setGhostly(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  let nh = ctx.state.modData['nh'];
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  let t = nh['ghostly'];
  if (!isObj(t)) {
    t = {};
    nh['ghostly'] = t;
  }
  t[String(id)] = 1;
}

/** The object came from a bones file and has not been picked up since. */
export function isGhostly(state: Readonly<GameState>, id: EntityId): boolean {
  const nh = state.modData['nh'];
  const t = isObj(nh) ? nh['ghostly'] : undefined;
  return isObj(t) && t[String(id)] !== undefined;
}

/** Clears the mark (the table goes when empty). */
export function clearGhostly(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const nh = ctx.state.modData['nh'];
  const t = isObj(nh) ? nh['ghostly'] : undefined;
  if (!isObj(nh) || !isObj(t) || t[String(id)] === undefined) return;
  delete t[String(id)];
  if (Object.keys(t).length === 0) delete nh['ghostly'];
}
