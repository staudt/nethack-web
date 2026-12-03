// Bringing corpses back to life: the wand of undead turning hitting a corpse on the floor, under
// her (a down zap), in her pack (zapped at herself) or in a monster's pack.
// ref: src/zap.c revive(), unturn_dead(); src/read.c cant_revive(); src/shk.c shk_your()
//
// A buried zombie's (or troll's, or Rider's) corpse rises where it lies if it can dig itself out,
// clawing out of the ground into a pit; the `nh:zombify_mon` timer turns a corpse into its zombie
// form's first. ref: src/do.c revive_corpse(), revive_mon(), zombify_mon(); src/zap.c
// zombie_can_dig()
//
// m34: a corpse with saved traits (omonst.ts) rises as the monster that died (montraits(): a pet
// tame and wary, named, with its records); cant_revive()'s human zombies and doppelgangers; a
// named corpse names its monster; a cancelled monster's corpse only "twitches feebly" when its
// timer comes (`norevive`, read from the traits).
//
// Not ported (see DEVIATIONS.md "Wand effects"): eggs (nothing hatches yet), corpses inside
// containers, ghosts drawn back into their bodies, eels out of water, `mrevived`'s experience
// and kill-count reductions (it only makes a unicorn's horn crumble).
import { youHear } from './hear';
import { mAt } from './wormstate';
import {
  getLevel,
  getPlayer,
  inRooms,
  trapAt,
  inventoryOf,
  type Ctx,
  type Entity,
  type Json,
  type ModApi,
  type MonsterDef,
  type Msg,
  reindex,
} from '@nh/core';
import { costlySpot, isShopType, shopKeeper } from './eshk';
import { makemon, mnextoPos } from './generation';
import { hungerData } from './hunger';
import { encumberMsg } from './itemactions';
import { eatenStat, placeObject, removeFromInventory, splitStack } from './items';
import { heroSees } from './mongear';
import { isRider, monhpPerLvlMon, nonliving } from './mondata';
import { canseemon } from './invis';
import { inStasis } from './teleport';
import { xnameOf } from './objnam';
import { canSpotMon, monNam } from './perception';
import { setMrevived, setMspeed } from './mstate';
import { billUsedUp, stolenValue } from './shk';
import { buriedLoc, extractBuried } from './buriedstate';
import { riderRevivalTime, rotCorpse, setCorpsenm } from './corpses';
import { cansee, maketrap, TRAP } from './trap';
import { T, terrainIdAt } from './terrain';
import { isGenocided } from './vanquished';
import { ZOMBIFY_MON, zombieForm } from './zombify';
import { objGenderFemale } from './gender';
import {
  applyMtraits,
  cantRevive,
  copyOfMtraits,
  corpseNorevive,
  freeOmonst,
  hasOmonst,
} from './omonst';
import { waryDog } from './mondeath';
import { isMinion } from './emin';
import { chamOf, DOPPELGANGER } from './chamstate';
import { setUndetected } from './hidestate';
import { mappearance, seemimic } from './mimicstate';
import { christenMonst } from './mname';

const CORPSE = 'nh:corpse';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/** A revived monster, and whether revive() said "<corpse> glows iridescently." */
export interface Revived {
  mon: Entity;
  glowed: boolean;
}

/**
 * Whose the object is, for "your jackal corpse", "the jackal corpse", "Izchak's jackal corpse"
 * or "the gnome's jackal corpse" (`cap`: at the start of a sentence). ref: src/shk.c shk_your()
 * (shk_owns(), mon_owns())
 */
export function shkYour(ctx: Ctx, obj: Entity, cap: boolean): Msg {
  const it = obj.c.item;
  const p = obj.c.pos;
  if (it && p && p.level === ctx.state.currentLevel && costlySpot(ctx, p.x, p.y) && !it.noCharge) {
    const shk = shopAt(ctx, p.x, p.y);
    if (shk)
      return { key: cap ? 'zap.owner.Mon' : 'zap.owner.mon', params: { mon: monNam(ctx, shk) } };
  }
  const carrier = it?.carriedBy ?? null;
  if (carrier !== null && carrier !== ctx.state.playerId) {
    const m = ctx.state.entities[String(carrier)];
    if (m) return { key: cap ? 'zap.owner.Mon' : 'zap.owner.mon', params: { mon: monNam(ctx, m) } };
  }
  if (carrier === ctx.state.playerId) return { key: cap ? 'zap.owner.Your' : 'zap.owner.your' };
  return { key: cap ? 'zap.owner.The' : 'zap.owner.the' };
}

/** The shopkeeper of the shop at x,y of her level. ref: shop_keeper(*in_rooms(x, y, SHOPBASE)) */
export function shopAt(ctx: Ctx, x: number, y: number): Entity | null {
  const level = getLevel(ctx.state);
  const room = inRooms(level, x, y).find((r) => isShopType(level.rooms[r]?.type));
  const id = room === undefined ? null : shopKeeper(ctx, level.id, room);
  return id === null ? null : (ctx.state.entities[String(id)] ?? null);
}

/** The object's name as one of it ("jackal corpse"). ref: src/objnam.c cxname_singular() */
export function cxnameSingular(ctx: Ctx, obj: Entity): Msg {
  const it = obj.c.item;
  if (!it || it.quantity === 1) return xnameOf(ctx.state, ctx.defs, obj);
  const q = it.quantity;
  it.quantity = 1;
  const name = xnameOf(ctx.state, ctx.defs, obj);
  it.quantity = q;
  return name;
}

/**
 * Where the object is: the floor, or its carrier's square; with `buriedToo`, where it lies
 * buried. ref: src/zap.c get_obj_location() (BURIED_TOO; no CONTAINED_TOO)
 */
function objLocation(
  ctx: Ctx,
  obj: Entity,
  buriedToo = false,
): { level: string; x: number; y: number } | null {
  if (obj.c.pos) return obj.c.pos;
  const carrier = obj.c.item?.carriedBy;
  if (carrier === undefined || carrier === null)
    return buriedToo ? buriedLoc(ctx.state, obj.id) : null; // contained: not ported
  return ctx.state.entities[String(carrier)]?.c.pos ?? null;
}

/** ref: include/mondata.h is_reviver(): a Rider or a troll */
const isReviver = (def: Readonly<MonsterDef>): boolean => isRider(def) || def.glyph.ch === 'T';

/**
 * Whether a buried zombie at (x, y) can dig itself out: no trap there, and room floor, a
 * corridor or a grave. ref: src/zap.c zombie_can_dig()
 */
export function zombieCanDig(
  ctx: Pick<Ctx, 'state'>,
  levelId: string,
  x: number,
  y: number,
): boolean {
  const level = ctx.state.levels[levelId];
  if (!level || x < 0 || y < 0 || x >= level.width || y >= level.height) return false;
  if (trapAt(level, x, y)) return false;
  const typ = terrainIdAt(level, x, y);
  return typ === T.floor || typ === T.corr || typ === T.grave;
}

/**
 * The monster of a corpse's or statue's saved traits, made at `at` (next to it with
 * `adjacentOk`) as its saved kind without inventory, tail or waiting strategy: back to full hit
 * points (at least the new monster's maximum), a level-drained one maybe regaining levels (so
 * trolls and Riders can't be drained to level 0 and then trivially killed repeatedly), then
 * the saved monster in its place (omonst.ts applyMtraits()), marked revived. Null when none
 * could be made. ref: src/zap.c montraits()
 */
export function montraits(
  ctx: Ctx,
  obj: Entity,
  at: { level: string; x: number; y: number },
  adjacentOk: boolean,
): Entity | null {
  const t = copyOfMtraits(ctx.state, obj.id);
  if (!t || !ctx.defs.isMonster(t.def)) return null;
  const mptr = ctx.defs.monster(t.def);
  if (!((t.c.hp?.max ?? 0) > 0 || isRider(mptr))) return null;
  // NO_MINVENT | MM_NOWAIT | MM_NOCOUNTBIRTH | MM_NOTAIL | MM_NOMSG (| MM_ADJACENTOK)
  const id = makemon(
    ctx,
    mptr,
    { x: at.x, y: at.y },
    {
      level: at.level,
      nogroup: true,
      noInventory: true,
      noWait: true,
      noCountBirth: true,
      noTail: true,
      adjacentOk,
    },
  );
  const mon = id === null ? undefined : ctx.state.entities[String(id)];
  const m = mon?.c.monster;
  if (!mon || !m) return null;
  // heal the monster; lower than normal level might come from adj_lev() but we assume it has
  // come from the monster being level drained before finally killed
  if (m.level < mptr.level) {
    const ltmp = ctx.rng.rnd(mptr.level + 1);
    if (ltmp > m.level) {
      while (m.level < ltmp) {
        m.level++;
        if (mon.c.hp) mon.c.hp.max += monhpPerLvlMon(ctx, mon);
      }
      t.c.monster.level = m.level;
    }
  }
  if (t.c.hp) {
    t.c.hp.max = Math.max(t.c.hp.max, mon.c.hp?.max ?? 0);
    t.c.hp.cur = t.c.hp.max;
  }
  applyMtraits(ctx, mon.id, t);
  setMrevived(ctx, mon.id);
  return mon;
}

/**
 * Brings a corpse back to life: its monster rises at the corpse's spot, or next to it when
 * someone is there, and the corpse (one of a stack) is used up; a partly eaten corpse gives a
 * wounded monster. `byHero`: "<corpse> glows iridescently." when she sees the spot, and shop
 * goods are charged. A corpse with saved traits rises as the monster that died (montraits()),
 * one cant_revive() refuses as a human zombie or a doppelganger; a cancelled monster's corpse
 * ("norevive") only twitches unless `explicit` (undead turning). Null when nothing rose (the
 * corpse stays). ref: src/zap.c revive()
 */
export function revive(
  ctx: Ctx,
  corpse: Entity,
  byHero: boolean,
  explicit = false,
): Revived | null {
  const it = corpse.c.item;
  const montype = it?.corpseOf;
  if (!it || corpse.def !== CORPSE || !montype || !ctx.defs.isMonster(montype)) return null;
  const mptr = ctx.defs.monster(montype);
  // treat buried auto-reviver (troll, Rider?) like a zombie so that it can dig itself out of the
  // ground if it revives
  const buried = buriedLoc(ctx.state, corpse.id) !== null;
  const isZomb = mptr.glyph.ch === 'Z' || (buried && isReviver(mptr));
  // only for invent, minvent, or floor, or if zombie, buried
  const at = objLocation(ctx, corpse, isZomb);
  // a buried zombie rises on any level (its timers run while she is away: m30 Q9); the rest
  // only on hers
  if (!at || (at.level !== ctx.state.currentLevel && !(isZomb && buried))) return null;
  // if buried zombie cannot dig itself out, do not revive
  if (isZomb && buried && !zombieCanDig(ctx, at.level, at.x, at.y)) return null;
  // prepare for the monster: someone (C's MON_AT, or makemon()'s byyou for her own square) is
  // in the way: the nearest free spot
  const level = getLevel(ctx.state, at.level);
  let pos = { x: at.x, y: at.y };
  if (occupied(ctx, at.level, pos.x, pos.y)) {
    const p = mnextoPos(ctx, level, null, pos);
    if (p) pos = p;
  }
  // m34: a cancelled monster's corpse does not rise (eels out of water are not ported); explicit
  // revival magic overrides it
  if (!explicit && corpseNorevive(ctx.state, corpse.id)) {
    if (cansee(ctx, at.level, at.x, at.y))
      say(ctx, 'revive.twitches', { corpse: cxnameSingular(ctx, corpse) });
    return null;
  }
  // NO_MINVENT | MM_NOWAIT | MM_NOMSG, and the corpse's gender (cgend: MM_MALE or MM_FEMALE)
  // when its traits are not used
  const female = objGenderFemale(ctx.state, corpse.id);
  const mmflags = {
    level: level.id,
    nogroup: true,
    noInventory: true,
    noWait: true,
    ...(female !== undefined ? { female } : {}),
  };
  const traits = hasOmonst(ctx.state, corpse.id);
  const instead = cantRevive(mptr, true, traits);
  let mon: Entity | undefined;
  if (instead !== null) {
    // make a zombie or doppelganger instead
    if (!ctx.defs.isMonster(instead)) return null;
    const id = makemon(ctx, ctx.defs.monster(instead), pos, mmflags);
    mon = id === null ? undefined : ctx.state.entities[String(id)];
    if (mon) {
      freeOmonst(ctx, corpse.id); // skip ghost handling
      if (chamOf(ctx, mon.id) === DOPPELGANGER) {
        // change shape to match the corpse
        newchamFn?.(ctx, mon, mptr);
      } else if (ctx.defs.monster(mon.def).glyph.ch === 'Z' && mon.c.hp) {
        mon.c.hp.cur = mon.c.hp.max = 100;
        setMspeed(ctx, mon.id, 'fast'); // mon_adjust_speed(mtmp, 2, NULL): MFAST, no message
      }
    }
  } else if (traits) {
    // use saved traits
    mon = montraits(ctx, corpse, { level: level.id, ...pos }, false) ?? undefined;
    if (mon && (mon.c.monster?.tame ?? 0) > 0 && !isMinion(ctx.state, mon.id))
      waryDog(ctx, mon, true);
  } else {
    // make a new monster
    const id = makemon(ctx, mptr, pos, { ...mmflags, noCountBirth: true });
    mon = id === null ? undefined : ctx.state.entities[String(id)];
  }
  if (!mon) return null;
  // hiders shouldn't already be re-hidden when they revive
  setUndetected(ctx, mon.id, false);
  if (mappearance(ctx, mon.id)) seemimic(ctx, mon.id);
  setMrevived(ctx, mon.id); // ref: revive(): `mtmp->mrevived = 1`

  // one_of: only one of a stack is revived
  const oneOf = it.quantity > 1;
  let piece = corpse;
  if (oneOf) {
    const sid = splitStack(ctx, corpse.id, 1);
    const split = ctx.state.entities[String(sid)];
    if (split?.c.item) {
      if (corpse.c.pos) placeObject(ctx, sid, corpse.c.pos.level, corpse.c.pos.x, corpse.c.pos.y);
      else {
        split.c.item.carriedBy = it.carriedBy;
        reindex(ctx.state, split);
      }
      piece = split;
    }
  }

  // if this is caused by the hero there might be a shop charge
  let glowed = false;
  if (byHero) {
    const pit = piece.c.item;
    const carried = pit?.carriedBy === ctx.state.playerId;
    const shkp =
      pit && costlySpot(ctx, at.x, at.y) && (carried ? !!pit.unpaid : !pit.noCharge)
        ? shopAt(ctx, at.x, at.y)
        : null;
    if (heroSees(ctx, at)) {
      // "[one of ]<owner> <corpse[s]> glows iridescently."
      if (pit && oneOf) pit.quantity++; // force plural
      const name = xnameOf(ctx.state, ctx.defs, piece);
      if (pit && oneOf) pit.quantity--;
      say(ctx, oneOf ? 'zap.revive.glows_one' : 'zap.revive.glows', {
        owner: shkYour(ctx, piece, !oneOf),
        corpse: name,
      });
      glowed = true;
    } else if (shkp) say(ctx, 'zap.revive.resuscitated');
    // don't charge for the shopkeeper's own corpse if we just revived him
    if (shkp && shkp.id !== mon.id)
      stolenValue(ctx, piece, at.x, at.y, !!shkp.c.monster?.peaceful, false);
  }

  // monster retains its name (the ghost's recorporealization is not ported)
  const cname = piece.c.item?.name;
  if (cname && !ctx.defs.monster(mon.def).genFlags.includes('uniq'))
    christenMonst(ctx, mon.id, cname);
  // partially eaten corpse yields wounded monster
  const eaten = piece.c.item?.eaten;
  if (eaten !== undefined && mon.c.hp)
    mon.c.hp.cur = eatenStat(mon.c.hp.cur, mptr.nutrition, eaten);

  // finally, get rid of the corpse--it's gone now
  extractBuried(ctx, piece.id); // OBJ_BURIED (is_zomb)
  if (piece.c.item?.carriedBy !== null && piece.c.item?.carriedBy !== undefined) {
    const mine = piece.c.item.carriedBy === ctx.state.playerId;
    removeFromInventory(ctx, piece.id);
    if (mine) billUsedUp(ctx, piece);
  }
  ctx.remove(piece.id);
  return { mon, glowed };
}

/** A monster, or the hero, stands at x,y. */
function occupied(ctx: Ctx, levelId: string, x: number, y: number): boolean {
  const hp = getPlayer(ctx.state).c.pos;
  if (hp && hp.level === levelId && hp.x === x && hp.y === y) return true;
  return mAt(ctx.state, levelId, x, y) !== null; // a worm's tail square holds the worm
}

/**
 * Tries to revive every corpse `who` (a monster or 'hero') carries; the number that rose.
 * "Your jackal corpse suddenly comes alive!" ("It suddenly comes alive!" after revive()'s glow),
 * "reanimates" for a nonliving one; an unseen carrier's corpse: "<A jackal> suddenly appears!".
 * `byHero` is C's `!context.mon_moving` (false when a monster zapped the wand).
 * ref: src/zap.c unturn_dead() (eggs are not ported)
 */
export function unturnDead(ctx: Ctx, who: Entity | 'hero', byHero = true): number {
  const isU = who === 'hero';
  const owner = isU ? getPlayer(ctx.state) : who;
  const youseeit = isU || (!!owner.c.pos && heroSees(ctx, owner.c.pos));
  let res = 0;
  // each corpse (a stack revives one); the list is taken first, as C's saved next pointer
  const pack = inventoryOf(ctx.state, owner.id).filter((o) => o.def === CORPSE);
  for (const otmp of pack) {
    if (!ctx.state.entities[String(otmp.id)]) continue;
    // save the name; the object is liable to go away
    const it = otmp.c.item;
    if (!it) continue;
    const corpseName = xnameOf(ctx.state, ctx.defs, otmp);
    const ownerMsg: Msg =
      it.quantity > 1
        ? { key: 'zap.owner.one_of', params: { owner: shkYour(ctx, otmp, false) } }
        : shkYour(ctx, otmp, true);
    // norevive applies to revive timer, not to explicit unturn_dead()
    const r = revive(ctx, otmp, byHero, true); // !context.mon_moving
    if (!r) continue;
    res++;
    // a different type (cant_revive()'s zombie) cannot happen here
    const verb = nonliving(ctx.defs.monster(r.mon.def)) ? 'reanimates' : 'comes_alive';
    // after revive()'s "glows iridescently" the corpse is just "It"
    if (youseeit && r.glowed) say(ctx, `zap.unturn.it_${verb}`);
    else if (youseeit) say(ctx, `zap.unturn.${verb}`, { owner: ownerMsg, corpse: corpseName });
    else if (canSpotMon(ctx, r.mon)) say(ctx, 'zap.unturn.appears', { mon: monNam(ctx, r.mon) });
  }
  if (isU && res) encumberMsg(ctx);
  return res;
}

/** "<The troll> rises from the dead in a whirl of spectral skulls!": a Rider's own effect. */
const RISE_EFFECT: Readonly<Record<string, string>> = {
  'nh:death': 'revive.effect.death',
  'nh:pestilence': 'revive.effect.pestilence',
  'nh:famine': 'revive.effect.famine',
};

/**
 * Brings a corpse back to life where it is, with the messages of its place: "<The troll> rises
 * from the dead!" ("in a whirl of spectral skulls" and the other Riders' effects), "The troll
 * corpse disappears!" when only the spot is seen; "The troll corpse writhes out of your grasp!" /
 * "You feel squirming in your backpack!" from her pack; "Startled, the gnome drops a troll corpse
 * as it revives!" / "<A troll> suddenly appears!" from a monster's. True when a monster rose (the
 * corpse is gone). ref: src/do.c revive_corpse() (no containers; buried: clawOut())
 */
export function reviveCorpse(ctx: Ctx, body: Entity): boolean {
  const it = body.c.item;
  if (body.def !== CORPSE || !it) return false;
  const carrier = it.carriedBy ?? null;
  const inInvent = carrier === ctx.state.playerId;
  const isUwep = inInvent && it.equipped === 'weapon';
  const chewed = (it.eaten ?? 0) !== 0;
  const cname = cxnameSingular(ctx, body);
  const at = objLocation(ctx, body);
  const buried = buriedLoc(ctx.state, body.id) !== null;
  const id = body.id;
  const v = hungerData(ctx).victual;
  const r = revive(ctx, body, false);
  if (!r) return false;
  // ref: src/eat.c food_disappears(): a meal on this corpse is over
  if (v && v.piece === id && !ctx.state.entities[String(id)]) {
    hungerData(ctx).victual = null;
    ctx.interrupt();
  }
  const mon = r.mon;
  const seen = !!mon.c.pos && heroSees(ctx, mon.c.pos);
  const mname = monNam(ctx, mon);
  if (inInvent) {
    if (isUwep) say(ctx, 'revive.writhes_grasp', { corpse: cname });
    else say(ctx, 'revive.squirming');
    encumberMsg(ctx);
  } else if (carrier !== null) {
    // ref: revive_corpse() OBJ_MINVENT
    const mcarry = ctx.state.entities[String(carrier)];
    if (seen) {
      if (mcarry?.c.pos && heroSees(ctx, mcarry.c.pos))
        say(ctx, canSpotMon(ctx, mon) ? 'revive.startled' : 'revive.startled_gone', {
          mon: monNam(ctx, mcarry),
          corpse: cname,
        });
      else if (canSpotMon(ctx, mon))
        say(ctx, chewed ? 'revive.appears_chewed' : 'revive.appears', { mon: mname });
    }
  } else if (buried) {
    // ref: revive_corpse() OBJ_BURIED (revive() raises a buried corpse only as is_zomb)
    clawOut(ctx, mon);
  } else if (at && (heroSees(ctx, at) || seen)) {
    // ref: revive_corpse() OBJ_FLOOR
    const effect = { key: RISE_EFFECT[mon.def] ?? 'revive.effect.none' };
    if (seen) say(ctx, chewed ? 'revive.rises_chewed' : 'revive.rises', { mon: mname, effect });
    else say(ctx, 'revive.disappears', { corpse: cname, effect });
  }
  return true;
}

/** newcham(), bound by index.ts (newcham.ts sits above this module). */
type NewchamFn = (ctx: Ctx, mon: Entity, form: MonsterDef) => void;
let newchamFn: NewchamFn | null = null;
export function setReviveNewcham(fn: NewchamFn): void {
  newchamFn = fn;
}

/** fill_pit(), bound by index.ts (flooreffects.ts sits above this module). */
type FillPitFn = (ctx: Ctx, x: number, y: number) => void;
let fillPitFn: FillPitFn | null = null;
export function setReviveFillPit(fn: FillPitFn): void {
  fillPitFn = fn;
}

/**
 * A buried zombie rose: it leaves a pit behind (what else lay buried there is unearthed), seen
 * at once when she sees the spot: "A kobold zombie claws itself out of the ground!" ("Something
 * ..." when she cannot spot it), else "You hear scratching noises." within 5 squares; a boulder
 * on the spot then fills the pit. ref: src/do.c revive_corpse() OBJ_BURIED
 */
function clawOut(ctx: Ctx, mon: Entity): void {
  const p = mon.c.pos;
  if (!p) return;
  const ttmp = maketrap(ctx, p.level, p.x, p.y, TRAP.pit);
  const hp = getPlayer(ctx.state).c.pos;
  if (heroSees(ctx, p)) {
    ttmp.seen = true;
    if (canSpotMon(ctx, mon)) say(ctx, 'revive.claws_out', { mon: monNam(ctx, mon) });
    else say(ctx, 'revive.claws_out_something');
  } else if (hp && hp.level === p.level && (hp.x - p.x) ** 2 + (hp.y - p.y) ** 2 < 5 * 5) {
    youHear(ctx, 'revive.scratching');
  }
  if (p.level === ctx.state.currentLevel) fillPitFn?.(ctx, p.x, p.y);
}

/** The late-bound rloc() for a Rider bumping a monster off its corpse (trap.ts registers it). */
type RlocFn = (ctx: Ctx, mon: Entity, domsg: boolean) => boolean;
let rlocFn: RlocFn | null = null;
export function setReviveRloc(fn: RlocFn): void {
  rlocFn = fn;
}

/**
 * A reviving corpse's timer: it rises where it is (reviveCorpse()); a displacer (a Rider) first
 * bumps a monster standing on its corpse to a random spot ("The gnome vanishes.", "...appears.",
 * "...teleports."), unless a wand of stasis holds the level. A corpse that cannot rise (someone
 * else's level, inside a container) rots away instead: "You feel less hassled."; a Rider's
 * usually tries again (98 in 99) after rider_revival_time(), else "You feel much less hassled.".
 * ref: src/do.c revive_mon()
 */
function reviveMon(ctx: Ctx, data: Json): void {
  const id = (data as { id?: unknown } | null)?.id;
  if (typeof id !== 'number') return;
  const body = ctx.state.entities[String(id)];
  const it = body?.c.item;
  if (!body || body.def !== CORPSE || !it) return; // eaten or gone
  const mptr =
    it.corpseOf && ctx.defs.isMonster(it.corpseOf) ? ctx.defs.monster(it.corpseOf) : null;
  // corpse will revive somewhere else if there is a monster in the way; Riders get a chance to
  // try to bump the obstacle out of their way
  const p = body.c.pos;
  if (mptr?.flags.includes('displaces') && p && !inStasis(ctx.state, p.level)) {
    const mtmp = mAt(ctx.state, p.level, p.x, p.y);
    const m = mtmp === null ? undefined : ctx.state.entities[String(mtmp)];
    if (m && rlocFn) {
      const noticeIt = canseemon(ctx, m); // before rloc()
      const monname = monNam(ctx, m);
      if (rlocFn(ctx, m, false)) {
        const q = m.c.pos;
        if (noticeIt && !canseemon(ctx, m)) say(ctx, 'revive.mon_vanishes', { mon: monname });
        else if (!noticeIt && canseemon(ctx, m))
          say(ctx, 'revive.mon_appears', { mon: monNam(ctx, m) });
        else if (noticeIt && q && (q.x - p.x) ** 2 + (q.y - p.y) ** 2 > 2)
          say(ctx, 'revive.mon_teleports', { mon: monname }); // saw it and still see it
      }
    }
  }
  // if we succeed, the corpse is gone
  if (reviveCorpse(ctx, body)) return;
  if (isRider(mptr) && ctx.rng.rn2(99)) {
    // Rider usually tries again
    const when = riderRevivalTime(ctx, mptr?.id ?? '', true);
    if (!hasTimer(ctx, id, 'nh:revive_mon')) ctx.schedule(when, 'nh:revive_mon', { id });
    return;
  }
  // rot this corpse away (a zombified corpse already has its rot timer: set_corpsenm())
  const rotting = hasTimer(ctx, id, 'nh:rot_corpse');
  if (!rotting) say(ctx, isRider(mptr) ? 'revive.much_less_hassled' : 'revive.less_hassled');
  const when = ctx.rng.d(5, 50) - (ctx.state.turn - (it.age ?? 0));
  if (!rotting) ctx.schedule(Math.max(when, 1), 'nh:rot_corpse', { id });
}

/** obj_has_timer(body, kind). */
const hasTimer = (ctx: Pick<Ctx, 'state'>, id: number, kind: string): boolean =>
  ctx.state.timers.some((t) => t.kind === kind && (t.data as { id?: unknown } | null)?.id === id);

/**
 * A corpse's zombify timer: it becomes its zombie form's corpse (the rot timer of that kind
 * restarted, set_corpsenm()) and rises as revive_mon() would, a buried one only where it can
 * dig itself out; it rots instead when there is no zombie form or that kind is genocided.
 * ref: src/do.c zombify_mon()
 */
function zombifyMon(ctx: Ctx, data: Json): void {
  const id = (data as { id?: unknown } | null)?.id;
  if (typeof id !== 'number') return;
  const body = ctx.state.entities[String(id)];
  const it = body?.c.item;
  if (!body || body.def !== CORPSE || !it) return; // eaten or gone
  const mptr =
    it.corpseOf && ctx.defs.isMonster(it.corpseOf) ? ctx.defs.monster(it.corpseOf) : null;
  const zmon = mptr ? zombieForm(ctx, mptr) : null;
  if (zmon !== null && !isGenocided(ctx.state, zmon)) {
    freeOmonst(ctx, id); // (a zombie rises, not the monster that died)
    setCorpsenm(ctx, id, zmon);
    reviveMon(ctx, data);
  } else rotCorpse(ctx, data);
}

export function registerRevive(api: ModApi): void {
  api.defineTimer({ id: 'nh:revive_mon', fire: reviveMon });
  api.defineTimer({ id: ZOMBIFY_MON, fire: zombifyMon });
}
