// Objects on their way to another level: falling down the stairs, a ladder, a hole or a trap door
// (shipobj.ts ship_object(), impact_drop()), falling with her through a trap door, or a boulder
// pushed or rolled onto a level teleporter. They wait until the hero gets there (shipobj.ts
// obj_delivery()). A leaf (core only): shipobj.ts lands them, and the late-bound ship_object()
// lets low modules (mthrowu.ts, flooreffects.ts, rollboulder.ts) ship a missile.
// ref: src/mkobj.c add_to_migration(); src/dokick.c obj_delivery()
//
// A migrating object keeps its entity, without a `pos` (C's OBJ_MIGRATING: m35 Q3), and has a
// record in `modData.nh.migrObj[id]`: its destination level, how it travels (C's `owornmask`
// MIGR_* code), the level it left (`omigr_from_dnum/dlevel`) and its place in C's list (`seq`:
// add_to_migration() pushes onto the head, so the newest is delivered first). A container keeps
// its contents and every table keyed by the object's id (names, corpse traits, poison, grease,
// burn records) stays valid. The MIGR_NOBREAK and MIGR_NOSCATTER bits are not kept: only the
// wizkit (allmain.c, not ported) sets them.
import {
  reindex,
  type Ctx,
  type Entity,
  type EntityId,
  type Json,
  type LevelId,
  type LevelRef,
} from '@nh/core';

/**
 * How it travels, C's destination codes: a hole or trap door (MIGR_RANDOM), the down stairs to
 * the up stairs below (MIGR_STAIRS_UP), branch stairs (MIGR_SSTAIRS), a ladder (MIGR_LADDER_UP),
 * or with the falling hero (MIGR_WITH_HERO). ref: include/dungeon.h MIGR_*
 */
export type ObjVia = 'random' | 'stairs_up' | 'sstairs' | 'ladder_up' | 'with_hero';

/** An object on its way to another level. ref: struct obj with where == OBJ_MIGRATING */
export interface MigrObjRec {
  /** Its destination (C's `ox`, `oy` = dnum, dlevel). */
  to: LevelId;
  via: ObjVia;
  /** The level it left (C's `omigr_from_dnum/dlevel`): which stairs it arrives by. */
  from: LevelId;
  /** Its place in C's `migrating_objs` list (the game's `seq` when it left). */
  seq: number;
}

type Records = { [itemId: string]: MigrObjRec };

function records(ctx: Pick<Ctx, 'state'>, create: boolean): Records | null {
  let nh = ctx.state.modData['nh'] as { migrObj?: Records } | undefined;
  if (!nh || typeof nh !== 'object') {
    if (!create) return null;
    nh = {};
    ctx.state.modData['nh'] = nh as Json;
  }
  if (!nh.migrObj && create) nh.migrObj = {};
  return nh.migrObj ?? null;
}

/**
 * The object (on the floor or free: in flight, just dropped; never carried) leaves for level
 * `to` (which may not exist yet) by `via`: it loses its square and is no longer on a shop's
 * books (the caller has made an unpaid one stolen). The entity stays, off every map, until she
 * gets there. ref: src/mkobj.c add_to_migration(), with the callers' `ox = dnum, oy = dlevel,
 * owornmask = toloc`
 */
export function migrateObj(ctx: Pick<Ctx, 'state'>, obj: Entity, to: LevelId, via: ObjVia): void {
  const it = obj.c.item;
  if (!it) return;
  // obj->no_charge "was only relevant while inside a shop"; unpaid "caller should have changed
  // unpaid item to stolen"
  delete it.noCharge;
  delete it.unpaid;
  it.equipped = null;
  delete obj.c.pos; // obj_extract_self()
  reindex(ctx.state, obj);
  const t = records(ctx, true);
  if (t) t[String(obj.id)] = { to, via, from: ctx.state.currentLevel, seq: ctx.state.seq++ };
}

/** Whether the object is on its way to another level (C's `where == OBJ_MIGRATING`). */
export function isMigrating(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  return records(ctx, false)?.[String(id)] !== undefined;
}

/** The migration record of an object, or null. */
export function migrObjRec(ctx: Pick<Ctx, 'state'>, id: EntityId): MigrObjRec | null {
  return records(ctx, false)?.[String(id)] ?? null;
}

/**
 * The objects waiting for `level`, in C's list order (the newest first), each with its record;
 * records whose object is gone (a corpse that rotted away on the way) are dropped.
 */
export function migratingObjs(
  ctx: Pick<Ctx, 'state'>,
  level: LevelId,
): { obj: Entity; rec: MigrObjRec }[] {
  const t = records(ctx, false);
  if (!t) return [];
  const out: { obj: Entity; rec: MigrObjRec }[] = [];
  for (const k of Object.keys(t)) {
    const rec = t[k];
    if (!rec) continue;
    const obj = ctx.state.entities[k];
    if (!obj?.c.item) {
      delete t[k];
      continue;
    }
    if (rec.to === level) out.push({ obj, rec });
  }
  return out.sort((a, b) => b.rec.seq - a.rec.seq);
}

/** The object arrives: its record is gone (C's obj_extract_self() off `migrating_objs`). */
export function endMigration(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = records(ctx, false);
  if (t) delete t[String(id)];
}

// ---------------------------------------------------------------------------------------------
// ship_object(), late-bound for the modules below shipobj.ts

type ShipFn = (ctx: Ctx, obj: Entity, x: number, y: number, shopFloorObj: boolean) => boolean;
type GateFn = (ctx: Ctx, x: number, y: number) => boolean;
type ImpactFn = (ctx: Ctx, x: number, y: number, dlev?: LevelRef) => void;
let shipFn: ShipFn | null = null;
let gateFn: GateFn | null = null;
let impactFn: ImpactFn | null = null;

/** Registers shipobj.ts's shipObject(), downGate() and impactDrop() (at load). */
export function setShipObject(ship: ShipFn, gate: GateFn, impact: ImpactFn): void {
  shipFn = ship;
  gateFn = gate;
  impactFn = impact;
}

/** impact_drop(NULL, x, y, dlev): the objects at x,y may fall (with her to `dlev`). */
export const impactDropLate = (ctx: Ctx, x: number, y: number, dlev?: LevelRef): void =>
  impactFn?.(ctx, x, y, dlev);

/** ship_object(): true when the (free) object fell (or broke) on its way down. */
export const shipObjectLate = (
  ctx: Ctx,
  obj: Entity,
  x: number,
  y: number,
  shopFloorObj = false,
): boolean => shipFn?.(ctx, obj, x, y, shopFloorObj) ?? false;

/** `down_gate(x, y) != MIGR_NOWHERE`. */
export const downGateLate = (ctx: Ctx, x: number, y: number): boolean =>
  gateFn?.(ctx, x, y) ?? false;
