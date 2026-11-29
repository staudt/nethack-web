// The alternate weapon (uswapwep) and two-weapon combat (u.twoweap).
// ref: src/wield.c setuswapwep(), doswapweapon(), set_twoweap(), untwoweapon(), TWOWEAPOK();
// src/worn.c setworn(), setnotworn()
//
// Core's `EquipSlot` has no alternate slot, so the item's id lives in `modData.nh.uswapwep`
// (JSON, saved). Leaving the inventory clears it (items.ts removeFromInventory(); ref:
// src/do.c dropx()), and a stale id (the item was used up) simply never matches a carried item.
//
// Two-weapon combat is `modData.nh.twoweap`: the id of the wielded weapon it began with. It is
// on only while that item is still wielded and an alternate weapon is still carried, which is
// C's setworn()/setnotworn() clearing u.twoweap whenever either weapon leaves its slot (dropped,
// stolen, used up, destroyed) without a hook at every such site. Readying another weapon or
// changing the alternate slot clears it explicitly (setworn() over an occupied slot).
import type { Ctx, Entity, EntityId, GameState, ObjectDef } from '@nh/core';
import { nhData, type ItemCtx } from './items';

interface TwoweapData {
  uswapwep?: number | null;
  /** u.twoweap: the wielded weapon's id when two-weapon combat began; absent = off */
  twoweap?: number;
}

const wdata = (state: Readonly<GameState>): TwoweapData | undefined =>
  state.modData['nh'] as unknown as TwoweapData | undefined;

/** Whether `item` is the hero's alternate weapon (doname's W_SWAPWEP). Read-only. */
export function isSwapWep(state: Readonly<GameState>, item: Entity): boolean {
  const md = wdata(state);
  return (
    md?.uswapwep === item.id &&
    item.c.item !== undefined &&
    item.c.item.carriedBy === state.playerId
  );
}

/** The hero's alternate weapon, or null. */
export function swapWep(ctx: Pick<ItemCtx, 'state'>): Entity | null {
  const id = nhData(ctx).uswapwep;
  if (id === undefined || id === null) return null;
  const e = ctx.state.entities[String(id)];
  return e?.c.item?.carriedBy === ctx.state.playerId ? e : null;
}

/**
 * ref: src/wield.c setuswapwep() -> src/worn.c setworn(): changing the alternate slot ends
 * two-weapon combat (silently: the callers say what happened).
 */
export function setSwapWep(ctx: Pick<ItemCtx, 'state'>, id: EntityId | null): void {
  const d = nhData(ctx);
  if (d.uswapwep !== id) delete (d as TwoweapData).twoweap;
  d.uswapwep = id;
}

/** u.twoweap: two-weapon combat is on (both weapons still in their slots). Read-only. */
export function uTwoweap(state: Readonly<GameState>): boolean {
  const md = wdata(state);
  const id = md?.twoweap;
  if (id === undefined) return false;
  const wep = state.entities[String(id)]?.c.item;
  if (wep?.equipped !== 'weapon' || wep.carriedBy !== state.playerId) return false;
  const sw = md?.uswapwep;
  return (
    sw !== undefined &&
    sw !== null &&
    state.entities[String(sw)]?.c.item?.carriedBy === state.playerId
  );
}

/** The id `modData.nh.twoweap` holds (the wielded weapon two-weapon combat began with). */
export const twoweapOf = (state: Readonly<GameState>): EntityId | undefined =>
  wdata(state)?.twoweap;

/**
 * ref: src/wield.c set_twoweap(): on (with the wielded weapon `wepId`, as C's u.twoweap with
 * uwep) or off. Also setuwep()'s clearing (worn.c setworn()) when another weapon is readied.
 */
export function setTwoweap(ctx: Pick<ItemCtx, 'state'>, wepId: EntityId | null): void {
  const d = nhData(ctx) as TwoweapData;
  if (wepId === null) delete d.twoweap;
  else d.twoweap = wepId;
}

/**
 * Two-weapon combat ends: "You can no longer wield two weapons at once." ref: src/wield.c
 * untwoweapon()
 */
export function untwoweapon(ctx: Pick<Ctx, 'state' | 'emit'>): void {
  if (!uTwoweap(ctx.state)) return;
  ctx.emit({ type: 'msg', key: 'twoweap.can_no_longer' });
  setTwoweap(ctx, null);
}

/**
 * ref: src/wield.c TWOWEAPOK(): a weapon (not a launcher, ammo or a missile) or a weapon-tool;
 * empty hands and two-handed weapons are handled separately.
 */
export function twoweaponOk(def: ObjectDef): boolean {
  if (def.class === 'weapon') {
    const role = def.weapon?.role;
    return role !== 'launcher' && role !== 'ammo' && role !== 'missile';
  }
  return def.class === 'tool' && def.weapon !== undefined; // is_weptool()
}

let swapCursedFn: ((ctx: Ctx) => void) | null = null;

/** twoweapon.ts hands down drop_uswapwep() (it sits above this module). */
export function setSwapCursed(fn: (ctx: Ctx) => void): void {
  swapCursedFn = fn;
}

/**
 * curse()'s two-weapon rule, for the sites that curse her things: a second weapon of two that
 * became cursed drops at once ("Your left hand spasms and drops your dagger!").
 * ref: src/mkobj.c curse()
 */
export function swapWepCursed(ctx: Ctx, id: EntityId): void {
  if (!uTwoweap(ctx.state) || wdata(ctx.state)?.uswapwep !== id) return;
  if (ctx.state.entities[String(id)]?.c.item?.buc === 'cursed') swapCursedFn?.(ctx);
}
