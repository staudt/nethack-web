// Objects that leave for another level (a boulder pushed or rolled onto a level teleporter) and
// wait there until the hero arrives, then lie at a random spot. A leaf (core only): the landing is
// handed in by the caller (rloco.ts registerObjDelivery()).
// ref: src/mkobj.c add_to_migration(); src/dokick.c obj_delivery() (MIGR_RANDOM only)
//
// The object is kept as a JSON record in `modData.nh.migrObjs[levelId]` (its def and its item
// component, no id and no place) and its entity removed, so every item stays in exactly one place;
// arriving, it is made again under a fresh id. Only boulders migrate, so a container's contents
// and the records other modules keep by object id (names, light sources) do not go along.
// Not ported: MIGR_* other than random (ship_object(), impact_drop(): DEVIATIONS "Boulders").
import type { Ctx, DefId, Entity, ItemComponent, Json, LevelId } from '@nh/core';

/** An object on its way to another level. ref: struct obj with where == OBJ_MIGRATING */
export interface MigrObj {
  def: DefId;
  item: ItemComponent;
}

type Records = { [levelId: string]: MigrObj[] };

function records(ctx: Pick<Ctx, 'state'>, create: boolean): Records | null {
  let nh = ctx.state.modData['nh'] as { migrObjs?: Records } | undefined;
  if (!nh || typeof nh !== 'object') {
    if (!create) return null;
    nh = {};
    ctx.state.modData['nh'] = nh as Json;
  }
  if (!nh.migrObjs && create) nh.migrObjs = {};
  return nh.migrObjs ?? null;
}

/**
 * The object (on the floor or in flight, never carried) leaves for level `to` (which may not
 * exist yet): it is no longer on the shop's books (the caller has made an unpaid one stolen) and
 * its entity is gone until the hero gets there. ref: src/mkobj.c add_to_migration() with
 * MIGR_RANDOM
 */
export function migrateObj(ctx: Pick<Ctx, 'state' | 'remove'>, obj: Entity, to: LevelId): void {
  const it = obj.c.item;
  if (!it) return;
  const item: ItemComponent = JSON.parse(JSON.stringify(it)) as ItemComponent;
  // obj->no_charge "was only relevant while inside a shop"; unpaid "caller should have changed
  // unpaid item to stolen"
  delete item.noCharge;
  delete item.unpaid;
  delete item.containedIn;
  item.carriedBy = null;
  item.equipped = null;
  const t = records(ctx, true);
  if (t) (t[to] ??= []).push({ def: obj.def, item });
  ctx.remove(obj.id);
}

/** The objects waiting for level `level` (none: an empty list). */
export function migratingObjs(ctx: Pick<Ctx, 'state'>, level: LevelId): readonly MigrObj[] {
  return records(ctx, false)?.[level] ?? [];
}

/**
 * The objects waiting for `level`, the hero's level now, are made again (in the order they left)
 * and each is handed to `land`, which puts it at a random spot (C's rloco() for MIGR_RANDOM).
 * ref: src/dokick.c obj_delivery()
 */
export function objDelivery(ctx: Ctx, level: LevelId, land: (ctx: Ctx, obj: Entity) => void): void {
  const t = records(ctx, false);
  const list = t?.[level];
  if (!t || !list) return;
  delete t[level];
  for (const r of list) {
    const id = ctx.spawn({ def: r.def, c: { item: r.item } });
    const obj = ctx.state.entities[String(id)];
    if (obj) land(ctx, obj);
  }
}
