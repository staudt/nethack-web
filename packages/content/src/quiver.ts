// The quiver (uquiver): the hero's stack readied for firing.
// ref: src/wield.c setuqwep(), uqwepgone(); src/worn.c setworn() W_QUIVER; src/objnam.c
// doname_base() W_QUIVER
//
// Core's `EquipSlot` has no quiver, so the item's id lives in `modData.nh.uquiver` (JSON, saved;
// absent = nothing readied), the one owner of that key being this module. It is a leaf (core
// types only) so items.ts can clear it where an object leaves the hero's inventory
// (removeFromInventory(): C's setuqwep(NULL) in dropx()/dropz()/freeinv() callers), and a stale
// id (the stack was used up) never matches a carried item. Unlike the alternate weapon the quiver
// is "not really worn": a cursed quivered stack comes away freely and does not count as worn.
import type { Entity, EntityId, GameState, ObjectDef } from '@nh/core';

interface QuiverData {
  uquiver?: EntityId;
}

const qdata = (state: Readonly<GameState>): QuiverData | undefined => {
  const d = state.modData['nh'];
  return typeof d === 'object' && d !== null && !Array.isArray(d)
    ? (d as unknown as QuiverData)
    : undefined;
};

/** The id `modData.nh.uquiver` holds (it may be stale: see uquiver()), or null. */
export const uquiverId = (state: Readonly<GameState>): EntityId | null =>
  qdata(state)?.uquiver ?? null;

/** Whether `item` is the hero's quivered stack (doname's W_QUIVER). Read-only. */
export function isQuiver(state: Readonly<GameState>, item: Entity): boolean {
  return qdata(state)?.uquiver === item.id && item.c.item?.carriedBy === state.playerId;
}

/** The hero's quivered stack, or null (uquiver). */
export function uquiver(ctx: { readonly state: Readonly<GameState> }): Entity | null {
  const id = qdata(ctx.state)?.uquiver;
  if (id === undefined) return null;
  const e = ctx.state.entities[String(id)];
  return e?.c.item?.carriedBy === ctx.state.playerId ? e : null;
}

/** ref: src/wield.c setuqwep() (null: uqwepgone()); the id of a carried item, or null. */
export function setuqwep(ctx: { readonly state: GameState }, id: EntityId | null): void {
  const md = ctx.state.modData;
  let d = qdata(ctx.state);
  if (!d) {
    if (id === null) return;
    // ref: src/nhlua.c: gl.lastinvnr = 51 (items.ts nhData() makes the table the same way)
    d = { lastinvnr: 51 } as QuiverData;
    md['nh'] = d as unknown as (typeof md)[string];
  }
  if (id === null) delete d.uquiver;
  else d.uquiver = id;
}

/**
 * The quiver's doname suffix: bow ammo is " (in quiver)", other ammo, rings, amulets, wands,
 * coins and gems " (in quiver pouch)", anything else (daggers, darts...) " (at the ready)".
 * ref: src/objnam.c doname_base() W_QUIVER Qtyp
 */
export function quiverSuffixKey(def: ObjectDef): string {
  switch (def.class) {
    case 'weapon':
      return def.weapon?.role !== 'ammo'
        ? 'obj.at_the_ready'
        : def.weapon.skill !== 'bow'
          ? 'obj.in_quiver_pouch'
          : 'obj.in_quiver';
    case 'ring':
    case 'amulet':
    case 'wand':
    case 'coin':
    case 'gem':
      return 'obj.in_quiver_pouch';
    default:
      return 'obj.at_the_ready';
  }
}

/**
 * ref: src/dothrow.c throwing_weapon(): missiles (darts), spears, daggers and knives (pierce
 * blades that are not swords) and the aklys are meant to be thrown. (We have no war hammers.)
 */
export function throwingWeapon(def: ObjectDef): boolean {
  const skill = def.weapon?.skill;
  return (
    def.weapon?.role === 'missile' ||
    skill === 'spear' ||
    skill === 'dagger' ||
    skill === 'knife' ||
    def.id === 'nh:aklys'
  );
}

/** ref: include/obj.h is_launcher() */
export const isLauncher = (def: ObjectDef): boolean => def.weapon?.role === 'launcher';
/** ref: include/obj.h is_ammo(): arrows, bolts and sling stones */
export const isAmmo = (def: ObjectDef): boolean => def.weapon?.role === 'ammo';
/** ref: include/obj.h is_missile(): darts */
export const isMissile = (def: ObjectDef): boolean => def.weapon?.role === 'missile';
/** ref: include/obj.h matching_launcher(): the launcher shoots ammo of its own skill */
export const matchingLauncher = (ammo: ObjectDef, launcher: ObjectDef | null): boolean =>
  launcher !== null &&
  isLauncher(launcher) &&
  ammo.weapon !== undefined &&
  launcher.weapon?.skill === ammo.weapon.skill;
/** ref: include/obj.h ammo_and_launcher() */
export const ammoAndLauncher = (ammo: ObjectDef, launcher: ObjectDef | null): boolean =>
  isAmmo(ammo) && matchingLauncher(ammo, launcher);
