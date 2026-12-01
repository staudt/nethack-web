// Setting traps: applying a beartrap or land mine sets it on her square over a few moves, as an
// occupation she may be interrupted in and resume ("You resume setting your bear trap."); a
// cursed one, or a fumbling hero, may set it off under her. The trap she makes is hers
// (`madeby_u`) and seen. In a shop an unpaid one is hers to pay for ("You set it, you buy it!")
// and the trap is scheduled for removal.
// ref: src/apply.c reset_trapset(), use_trap(), set_trap(), doapply() LAND_MINE/BEARTRAP;
// src/shk.c use_unpaid_trapobj(); src/cmd.c reset_occupations(); src/do.c dodrop(), doddrop(),
// goto_level() reset_trapset(); src/allmain.c stop_occupation()
//
// Module graph: apply.ts dispatches to this module (it does not import apply.ts back).
//
// Not ported: nohands() (doapply() refuses a handless form before use_trap()), being engulfed
// resetting the attempt (gulpmu()'s `reset_occupations()`: she is refused while engulfed anyway). A trap is set only on plain
// floor: core keeps traps off doorways, so there it is "You can't set a trap here!".
import { deaf } from './deafstate';
import {
  NORMAL_SPEED,
  getLevel,
  getPlayer,
  isPlainFloor,
  rnl,
  trapAt,
  type ActionDef,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Json,
  type LevelId,
  type Msg,
  type ModApi,
} from '@nh/core';
import { monsterNearby } from './eat';
import { digests, uswallow } from './engulfstate';
import { undestroyableTrap } from './invocation';
import { dropx } from './itemactions';
import { isAirLevel, isWaterLevel } from './levelflags';
import { shkYour } from './light';
import { isLava, isPool } from './liquid';
import { luckOf } from './luck';
import { useup } from './magic';
import { monNam } from './perception';
import { P, heroHas } from './props';
import { billDummyObject, findObjowner } from './shk';
import { muteshk } from './shkpay';
import { addShopDamage } from './shopdamage';
import { uSteed, unskilledRider } from './steedstate';
import { T, isFurnitureId, isObstructedId, terrainIdAt } from './terrain';
import { TRAP, dotrap, maketrap, seetrap, setTrapData } from './trap';
import { levitating } from './trapstate';
import { uinwater } from './uwater';

/** The occupation's mod action (C's `set_occupation(set_trap, "setting the trap", 0)`). */
export const SETTRAP_ID: DefId = 'nh:settrap';

/** The trap objects. ref: include/objects.h BEARTRAP, LAND_MINE */
export const BEARTRAP_OBJ: DefId = 'nh:beartrap';
export const LAND_MINE_OBJ: DefId = 'nh:land_mine';

/** Whether applying this object sets a trap. ref: src/apply.c doapply() */
export const isTrapObj = (def: DefId): boolean => def === BEARTRAP_OBJ || def === LAND_MINE_OBJ;

/**
 * gt.trapinfo: the trap object being set, where (C keeps only the square: changing level resets
 * it), the moves still needed and whether it is going off under her (`force_bungle`).
 */
export interface TrapSet {
  obj: EntityId;
  level: LevelId;
  x: number;
  y: number;
  time: number;
  bungle: boolean;
}

interface TrapSetData {
  trapset?: TrapSet;
}

function nh(ctx: Pick<Ctx, 'state'>): TrapSetData {
  const md = ctx.state.modData;
  let d = md['nh'] as unknown as TrapSetData | undefined;
  if (typeof d !== 'object' || d === null) {
    d = {};
    md['nh'] = d as unknown as (typeof md)[string];
  }
  return d;
}

/** The trap being set, or null. */
export const trapsetOf = (ctx: Pick<Ctx, 'state'>): TrapSet | null =>
  (ctx.state.modData['nh'] as unknown as TrapSetData | undefined)?.trapset ?? null;

/** ref: src/apply.c reset_trapset() */
export function resetTrapset(ctx: Pick<Ctx, 'state'>): void {
  if (trapsetOf(ctx)) delete nh(ctx).trapset;
}

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/** The trap kind an object sets. ref: `(otmp->otyp == LAND_MINE) ? LANDMINE : BEAR_TRAP` */
const trapOf = (obj: Entity): DefId => (obj.def === LAND_MINE_OBJ ? TRAP.landmine : TRAP.bear);

const carried = (ctx: Ctx, obj: Entity | undefined): obj is Entity =>
  obj?.c.item?.carriedBy === ctx.state.playerId && obj.c.item.containedIn === undefined;

/** u_at(tx, ty) on the level she started on. */
function atSpot(ctx: Pick<Ctx, 'state'>, ts: TrapSet): boolean {
  const p = getPlayer(ctx.state).c.pos;
  return !!p && p.level === ts.level && p.x === ts.x && p.y === ts.y;
}

/**
 * Why she cannot set a trap where she is ("while stunned", "on the stairs", "here"...), or null.
 * ref: src/apply.c use_trap()
 */
function cantSetWhy(ctx: Ctx): string | null {
  const p = getPlayer(ctx.state).c.pos;
  if (!p) return 'here';
  const level = getLevel(ctx.state, p.level);
  const sw = uswallow(ctx);
  const engulfer = sw ? ctx.state.entities[String(sw.mon)] : undefined;
  if (heroHas(ctx.state, P.STUNNED)) return 'stunned';
  if (engulfer) return digests(ctx.defs.monster(engulfer.def)) ? 'swallowed' : 'engulfed';
  if (uinwater(ctx)) return 'underwater';
  if (levitating(ctx)) return 'levitating';
  if (isPool(ctx, level, p.x, p.y)) return 'water';
  if (isLava(ctx, level, p.x, p.y)) return 'lava';
  const id = terrainIdAt(level, p.x, p.y);
  if (id !== undefined && ctx.defs.terrain(id).stairs !== undefined)
    return id === T.ladder_up || id === T.ladder_down ? 'ladder' : 'stairs';
  if (
    isFurnitureId(ctx.defs, id) ||
    isObstructedId(id) ||
    id === T.door_closed ||
    id === T.door_locked ||
    trapAt(level, p.x, p.y)
  )
    return 'here';
  if (isAirLevel(ctx.state, level) || isWaterLevel(ctx.state, level))
    return id === T.air ? 'midair' : id === T.cloud ? 'cloud' : 'place';
  // core keeps traps on plain floor only (doorways, iron bars...)
  if (!isPlainFloor(ctx.defs, level, p.x, p.y)) return 'here';
  return null;
}

/** "your bear trap", "Izchak's land mine". ref: shk_your(buf, otmp), trapname(ttyp, FALSE) */
const yourTrap = (ctx: Ctx, obj: Entity): Msg['params'] => ({
  your: shkYour(ctx, obj, false),
  trap: `@${trapOf(obj)}`,
});

/** set_occupation(set_trap): its moves are `continue`s (the apply itself takes this one). */
function startOccupation(ctx: Ctx): void {
  ctx.state.occupation = { action: { type: 'mod', action: SETTRAP_ID }, data: null };
}

/**
 * An unpaid trap object she starts setting in a shop is hers: "You set it, you buy it!" and a
 * used-up copy goes on her bill. ref: src/shk.c use_unpaid_trapobj()
 */
function useUnpaidTrapobj(ctx: Ctx, obj: Entity, x: number, y: number): void {
  if (!obj.c.item?.unpaid) return;
  if (!deaf(ctx.state)) {
    const shk = findObjowner(ctx, obj, x, y);
    if (shk !== null && !muteshk(ctx, shk)) say(ctx, 'settrap.you_buy_it');
  }
  billDummyObject(ctx, obj, false);
}

/** "You begin setting your bear trap." and the occupation. */
function beginSetting(ctx: Ctx, obj: Entity): number {
  say(ctx, 'settrap.begin', yourTrap(ctx, obj));
  const p = getPlayer(ctx.state).c.pos;
  if (p) useUnpaidTrapobj(ctx, obj, p.x, p.y);
  startOccupation(ctx);
  return NORMAL_SPEED;
}

/** The steed question's data. */
interface SteedAsk {
  /** rnl() came up: a land mine goes off, a bear trap is dropped. */
  chance: boolean;
}

/**
 * Applying a beartrap or land mine: refused where no trap can be set ("You can't set a trap on
 * the stairs!"); the same object on the same square resumes ("You resume setting your bear
 * trap."); else the moves needed by Dexterity (2 to 5; twice as many blind; a bear trap 1 to 4
 * more below 18 Strength) and "You begin setting your bear trap.". An unskilled rider is asked
 * first whether to go on ("You aren't very skilled at reaching from the saddled pony."). Returns the time
 * taken (0 while the question is open). ref: src/apply.c use_trap()
 */
export function useTrap(ctx: Ctx, obj: Entity): number {
  const why = cantSetWhy(ctx);
  if (why !== null) {
    say(ctx, 'settrap.cant', { where: { key: `settrap.where.${why}` } });
    resetTrapset(ctx);
    return NORMAL_SPEED;
  }
  const ts = trapsetOf(ctx);
  if (ts?.obj === obj.id && atSpot(ctx, ts)) {
    say(ctx, 'settrap.resume', yourTrap(ctx, obj));
    startOccupation(ctx);
    return NORMAL_SPEED;
  }
  const h = getPlayer(ctx.state);
  const p = h.c.pos;
  if (!p) return 0;
  const dex = h.c.attributes?.dex ?? 10; // ACURR(A_DEX)
  let time = dex > 17 ? 2 : dex > 12 ? 3 : dex > 7 ? 4 : 5;
  if (heroHas(ctx.state, P.BLINDED)) time *= 2;
  const str = h.c.attributes?.str ?? 10; // ACURR(A_STR)
  if (trapOf(obj) === TRAP.bear && str < 18) time += str > 12 ? 1 : str > 7 ? 2 : 4;
  nh(ctx).trapset = { obj: obj.id, level: p.level, x: p.x, y: p.y, time, bungle: false };
  // fumbling and/or confusion and/or cursed object check(s) should be incorporated here
  // instead of in set_trap
  const steed = uSteed(ctx.state);
  if (steed && unskilledRider(ctx.state)) {
    const luck = luckOf(ctx.state);
    const chance =
      heroHas(ctx.state, P.FUMBLING) || obj.c.item?.buc === 'cursed'
        ? rnl(ctx.rng, 10, luck) > 3
        : rnl(ctx.rng, 10, luck) > 5;
    say(ctx, 'settrap.not_very_skilled', { mon: monNam(ctx, steed) });
    ctx.ask(
      {
        id: 'settrap-continue',
        kind: 'yn',
        key: 'settrap.continue_q',
        params: { trap: `@${trapOf(obj)}` },
        cancellable: true,
      },
      SETTRAP_ID,
      { chance } satisfies SteedAsk as unknown as Json,
    );
    return 0;
  }
  return beginSetting(ctx, obj);
}

/**
 * The unskilled rider's answer: no ends the attempt; yes goes on, unless the reach failed: a land
 * mine is set off at once (FORCEBUNGLE), a bear trap is dropped unarmed ("You drop the bear
 * trap!"). ref: src/apply.c use_trap() after `y_n(buf)`
 */
function answerTrapSet(ctx: Ctx, value: Json, data: Json): number {
  const ts = trapsetOf(ctx);
  const obj = ts ? ctx.state.entities[String(ts.obj)] : undefined;
  if (value !== true || !ts || !carried(ctx, obj)) {
    resetTrapset(ctx);
    return NORMAL_SPEED;
  }
  if ((data as unknown as SteedAsk).chance) {
    if (trapOf(obj) === TRAP.landmine) {
      // set it off
      ts.time = 0;
      ts.bungle = true;
    } else {
      // drop it without arming it
      resetTrapset(ctx);
      say(ctx, 'settrap.drop', { trap: `@${trapOf(obj)}` });
      dropx(ctx, obj);
      return NORMAL_SPEED;
    }
  }
  return beginSetting(ctx, obj);
}

/**
 * One move of the occupation: the object must still be hers and she on the square; when the
 * time is up the trap is made, hers and seen ("You finish arming the bear trap."), scheduled
 * for removal in a shop, and the object used up. A cursed object or a fumbling hero sets it off
 * under her 4 times in 10 at Luck 0 (rnl(10) > 5), and a bungled reach always (no message, no
 * escape). False when the occupation is over. ref: src/apply.c set_trap()
 */
function setTrap(ctx: Ctx): boolean {
  const ts = trapsetOf(ctx);
  const obj = ts ? ctx.state.entities[String(ts.obj)] : undefined;
  if (!ts || !carried(ctx, obj) || !atSpot(ctx, ts)) {
    // trap object might have been stolen or hero teleported
    resetTrapset(ctx);
    return false;
  }
  if (--ts.time > 0) return true; // still busy
  const ttyp = trapOf(obj);
  const level = getLevel(ctx.state, ts.level);
  const old = trapAt(level, ts.x, ts.y);
  if ((old && undestroyableTrap(old.def)) || !isPlainFloor(ctx.defs, level, ts.x, ts.y)) {
    // this shouldn't happen
    say(ctx, 'settrap.fails');
  } else {
    const t = maketrap(ctx, ts.level, ts.x, ts.y, ttyp);
    setTrapData(t, { madeby_u: true });
    seetrap(t); // feeltrap()
    addShopDamage(ctx, ts.x, ts.y, 0); // schedule removal
    if (!ts.bungle) say(ctx, 'settrap.finish', { trap: `@${ttyp}` });
    const cursed = obj.c.item?.buc === 'cursed';
    if (
      ((cursed || heroHas(ctx.state, P.FUMBLING)) && rnl(ctx.rng, 10, luckOf(ctx.state)) > 5) ||
      ts.bungle
    )
      dotrap(ctx, t, { forceBungle: ts.bungle });
  }
  if (carried(ctx, ctx.state.entities[String(obj.id)])) useup(ctx, obj.id);
  resetTrapset(ctx);
  return false;
}

/**
 * Whether the occupation goes on: no hostile monster came next to her ("You stop setting the
 * trap."). ref: src/allmain.c moveloop_core() `if (monster_nearby()) stop_occupation()`
 */
function continuesSetting(ctx: Ctx): boolean {
  const occ = ctx.state.occupation?.action;
  if (occ?.type !== 'mod' || occ.action !== SETTRAP_ID || !trapsetOf(ctx)) return false;
  if (monsterNearby(ctx)) {
    say(ctx, 'settrap.stop');
    ctx.interrupt();
    return false;
  }
  return true;
}

/** Whether `state.occupation` is setting a trap (for apply.ts's `continues`). */
export const isSettingTrap = (ctx: Pick<Ctx, 'state'>): boolean => {
  const occ = ctx.state.occupation?.action;
  return occ?.type === 'mod' && occ.action === SETTRAP_ID;
};

/** The occupation's next move ('continue'). ref: src/apply.c set_trap() as set_occupation() */
export const setTrapAction: ActionDef = {
  id: SETTRAP_ID,
  labelKey: 'action.nh:settrap',
  handles: 'mod',
  offer: () => [],
  perform(ctx) {
    if (!trapsetOf(ctx)) {
      ctx.state.occupation = null;
      return 0;
    }
    if (!setTrap(ctx)) ctx.state.occupation = null;
    return NORMAL_SPEED;
  },
  answer: answerTrapSet,
  continues: (ctx) => continuesSetting(ctx),
};

const DROPS: readonly DefId[] = ['nh:drop', 'nh:drop_many'];

/**
 * reset_occupations() and goto_level()'s reset_trapset(): the attempt is forgotten once she
 * has moved off its square (domove()), dropped something (dodrop(), doddrop()), changed level,
 * or no longer carries the object.
 */
export function registerSetTrap(api: ModApi): void {
  api.defineAction(setTrapAction);
  api.on('afterAction', (ctx, a) => {
    const ts = trapsetOf(ctx);
    if (!ts) return;
    const obj = ctx.state.entities[String(ts.obj)];
    if (!atSpot(ctx, ts) || !carried(ctx, obj) || (a.type === 'mod' && DROPS.includes(a.action)))
      resetTrapset(ctx);
  });
  api.on('levelChange', (ctx) => resetTrapset(ctx));
}
