// Poisoned weapons (C's `obj->opoisoned`): arrows, darts, shuriken and crossbow bolts coated with
// poison. The core item has no such field, so the flag lives in `modData.nh.opoisoned` by item
// id (plan m32 Q2, as m30 kept object genders); a split stack keeps it and only stacks that agree
// merge (items.ts splitStack(), mergable()); a bones file carries it (bonestab.ts `entity`).
// Grimtooth is poisoned whatever the table says (permapoisoned()). A leaf (core only) so that
// items.ts and objnam.ts can import it.
// ref: include/obj.h opoisoned, is_poisonable(); src/artifact.c permapoisoned()
import type { Ctx, Entity, EntityId, GameState, Json, ObjectDef } from '@nh/core';

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The skills of the poisonable weapons: -P_SHURIKEN..-P_BOW (ammo and missiles). */
const POISONABLE_SKILLS: readonly string[] = ['bow', 'sling', 'crossbow', 'dart', 'shuriken'];

/**
 * A weapon of a poisonable kind: ammunition and missiles (arrows, darts, shuriken, crossbow
 * bolts; not the boomerang). ref: include/obj.h is_poisonable() (without its permapoisoned():
 * see isPoisonableObj())
 */
export function isPoisonable(def: Pick<ObjectDef, 'class' | 'weapon'>): boolean {
  const role = def.weapon?.role;
  return (
    def.class === 'weapon' &&
    (role === 'ammo' || role === 'missile') &&
    POISONABLE_SKILLS.includes(def.weapon?.skill ?? '')
  );
}

/** Is the object permanently poisoned (only Grimtooth)? ref: src/artifact.c permapoisoned() */
export const permapoisoned = (item: Entity | null | undefined): boolean =>
  item?.c.item?.artifact === 'nh:grimtooth';

/** ref: include/obj.h is_poisonable(otmp): the kind, or Grimtooth */
export const isPoisonableObj = (item: Entity, def: ObjectDef): boolean =>
  isPoisonable(def) || permapoisoned(item);

/** The table's own flag (obj->opoisoned as written), without Grimtooth's permanent poison. */
export function poisonFlag(state: Readonly<GameState>, id: EntityId): boolean {
  const nh = state.modData['nh'];
  const t = isObj(nh) ? nh['opoisoned'] : undefined;
  return isObj(t) && t[String(id)] !== undefined;
}

/** obj->opoisoned: the flag, or Grimtooth (whose flag C always sets). */
export function isPoisoned(state: Readonly<GameState>, item: Entity | null | undefined): boolean {
  if (!item) return false;
  return permapoisoned(item) || poisonFlag(state, item.id);
}

/** Sets or clears obj->opoisoned (the table goes when empty). */
export function setPoisoned(ctx: Pick<Ctx, 'state'>, id: EntityId, on: boolean): void {
  let nh = ctx.state.modData['nh'];
  if (!on) {
    const t = isObj(nh) ? nh['opoisoned'] : undefined;
    if (!isObj(nh) || !isObj(t) || t[String(id)] === undefined) return;
    delete t[String(id)];
    if (Object.keys(t).length === 0) delete nh['opoisoned'];
    return;
  }
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  let t = nh['opoisoned'];
  if (!isObj(t)) {
    t = {};
    nh['opoisoned'] = t;
  }
  t[String(id)] = 1;
}
