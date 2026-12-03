// Objects falling to the level below: an object dropped, thrown, kicked or fired onto the down
// stairs, a ladder down, or a seen hole or trap door may fall through ("The dagger falls down the
// stairs."), knocking others down with it ("From the impact, another object falls."); objects
// at her feet fall with her through a trap door. They wait (objmigrate.ts) until she gets there:
// at the stairs or ladder up, at her feet, or at a random spot.
// ref: src/dokick.c ship_object(), impact_drop(), down_gate(), drop_to(), obj_delivery(),
// otransit_msg(); src/dothrow.c breaks()
//
// Above shk.ts (stolen_value()), rloco.ts and the breaking code; the low modules that ship a
// missile (mthrowu.ts, flooreffects.ts, rollboulder.ts) reach shipObject() late-bound through
// objmigrate.ts (index.ts registers it).
// Not ported: scatter() on delivery (C's `noscatter = (where & MIGR_WITH_HERO) != 0` is true for
// every destination code but MIGR_RANDOM, whose objects go through rloco(): nothing is ever
// scattered), MIGR_NOBREAK (only the wizkit sets it), the camera's demon and cracking glass
// armor in breaks() (glass armor breaks whole; the port's breaktest() has no camera), sound
// effects.
import {
  cellIndex,
  dungeonLayout,
  getLevel,
  getPlayer,
  isVisible,
  itemsAt,
  levelIdFor,
  trapAt,
  type Ctx,
  type Entity,
  type Level,
  type LevelRef,
  type ModApi,
} from '@nh/core';
import { isUball, isUchain } from './ballstate';
import { ROCK, BOULDER } from './boulder';
import { breakEggs } from './egghit';
import { EGG } from './eggstate';
import { costlySpot, eshkOf, insideShop, shopKeeper, uShops } from './eshk';
import { youHear } from './hear';
import { maybeUnhideAt } from './hide';
import { placeObject, stackobj } from './items';
import { findHell, inEndgame, isQstart, isStronghold } from './levelflags';
import { isPool } from './liquid';
import { changeLuck } from './luck';
import { breakmsg, breaktest } from './material';
import { xnameOf, zorkmids } from './objnam';
import { endMigration, migrateObj, migratingObjs, setShipObject, type ObjVia } from './objmigrate';
import { plname } from './plname';
import { breakPotionVapors } from './potionhit';
import { P, hasProp } from './props';
import { okToQuest } from './questgate';
import { rloco } from './rloco';
import { hotPursuit, pickedContainer, shkname, stolenValue } from './shk';
import { stairwayAt } from './stairs';
import { T, terrainIdAt } from './terrain';
import { isHole } from './trapstate';
import { angryGuards } from './watch';

const say = (ctx: Ctx, key: string, params?: Record<string, unknown>): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params: params as never } : {}) });

const cansee = (ctx: Ctx, x: number, y: number): boolean =>
  isVisible(ctx.state, cellIndex(getLevel(ctx.state), x, y));

/** Water, lava's pools, air and cloud: nothing breaks landing there. ref: include/rm.h IS_SOFT() */
function isSoft(ctx: Ctx, level: Readonly<Level>, x: number, y: number): boolean {
  const t = terrainIdAt(level, x, y);
  return isPool(ctx, level, x, y) || t === T.air || t === T.cloud;
}

/** C's `gate_str`: "down the stairs", "down the ladder", "through the trap door", "... hole". */
export type Gate = 'stairs' | 'ladder' | 'trapdoor' | 'hole';

/**
 * Where objects at x,y of her level fall: the down stairs (to the up stairs below, or a branch's),
 * a ladder down, or a seen hole or trap door (a random spot); null where nothing falls, and on the
 * quest's home level until the leader lets her go on (goto_level()'s own rule).
 * ref: src/dokick.c down_gate()
 */
export function downGate(ctx: Ctx, x: number, y: number): { via: ObjVia; gate: Gate } | null {
  const level = getLevel(ctx.state);
  // this matches the player restriction in goto_level()
  if (isQstart(ctx.state, level) && !okToQuest(ctx.state)) return null;
  const stway = stairwayAt(level, x, y);
  if (stway && !stway.up && !stway.ladder) {
    const to = stway.to;
    return {
      via: to !== 'out' && to.dungeon === level.dungeon ? 'stairs_up' : 'sstairs',
      gate: 'stairs',
    };
  }
  if (stway && !stway.up && stway.ladder) return { via: 'ladder_up', gate: 'ladder' };
  // hole will always be flagged as seen; trap drop might or might not
  const t = trapAt(level, x, y);
  if (t && t.seen && isHole(t.def))
    return { via: 'random', gate: t.def === 'nh:trap_door' ? 'trapdoor' : 'hole' };
  return null;
}

/**
 * The level objects falling at x,y by `via` go to: the stairway's other end, the Valley from the
 * stronghold's trap doors, else the next level down; null (nowhere) for a hole in the endgame or
 * on the bottom level of its dungeon. ref: src/dokick.c drop_to()
 */
function dropTo(ctx: Ctx, via: ObjVia, x: number, y: number): LevelRef | null {
  const level = getLevel(ctx.state);
  if (via === 'random') {
    // trap door or hole
    if (isStronghold(ctx.state, level)) return findHell(ctx.state);
    const bottom = dungeonLayout(ctx.state, level.dungeon).levels;
    if (inEndgame(ctx.state, level) || bottom === level.dlevel) return null;
  }
  const stway = stairwayAt(level, x, y);
  if (stway && stway.to !== 'out') return stway.to;
  return { dungeon: level.dungeon, dlevel: level.dlevel + 1 };
}

const gateParam = (gate: Gate): string => `@ship.gate.${gate}`;

/**
 * "The dagger falls down the stairs.", "The dagger hits another object and falls through the
 * trap door.", "The dagger rattles your chain." ref: src/dokick.c otransit_msg()
 */
function otransitMsg(
  ctx: Ctx,
  obj: Entity,
  nodrop: boolean,
  chainthere: boolean,
  num: number,
  gate: Gate,
): void {
  const pl = (obj.c.item?.quantity ?? 1) !== 1 ? '_pl' : '';
  const item = xnameOf(ctx.state, ctx.defs, obj);
  if (num || chainthere) {
    // num: other objects are impacted; else the chain-only message
    const what = num ? (num === 1 ? 'hit_another' : 'hit_others') : 'rattles';
    const end = nodrop
      ? '@ship.end'
      : { key: `ship.end_falls${pl}`, params: { gate: gateParam(gate) } };
    say(ctx, `ship.${what}${pl}`, { item, end });
  } else if (!nodrop) say(ctx, `ship.falls${pl}`, { item, gate: gateParam(gate) });
}

/**
 * A free object (just dropped, thrown, kicked, fired or rolled; not on the floor) at x,y may fall
 * to the level below: down a ladder always, else 1 time in 3 (her ball and chain never). A
 * boulder plugs a hole instead (knocking the objects there down first: the caller fills it); one
 * that stays knocks the others there down; shop goods are paid for (`shopFloorObj`: it was the
 * shop's, kicked from `origin`); fragile ones break ("You hear a muffled crash."; a mirror costs 2
 * Luck, her own eggs too). True when it fell or broke.
 * ref: src/dokick.c ship_object()
 */
export function shipObject(
  ctx: Ctx,
  obj: Entity,
  x: number,
  y: number,
  shopFloorObj: boolean,
  origin?: { x: number; y: number },
): boolean {
  const it = obj.c.item;
  if (!it) return false;
  const gate = downGate(ctx, x, y);
  if (!gate) return false;
  const dest = dropTo(ctx, gate.via, x, y);
  if (!dest) return false;
  const level = getLevel(ctx.state);
  // objects other than attached iron ball always fall down ladder, but have a chance of staying
  // otherwise
  const nodrop =
    isUball(ctx.state, obj.id) ||
    isUchain(ctx.state, obj.id) ||
    (gate.via !== 'ladder_up' && ctx.rng.rn2(3) !== 0);
  const unpaid = !!it.unpaid;
  let chainthere = false;
  let n = 0;
  for (const o of itemsAt(ctx.defs, ctx.state, level.id, x, y)) {
    if (isUchain(ctx.state, o.id)) chainthere = true;
    else if (o.id !== obj.id) n += o.c.item?.quantity ?? 1;
  }
  const impact = n > 0;
  // boulders never fall through trap doors, but they might knock other things down before
  // plugging the hole
  const t = trapAt(level, x, y);
  if (obj.def === BOULDER && t && isHole(t.def)) {
    if (impact) impactDrop(ctx, obj, x, y);
    return false; // let caller finish the drop
  }
  if (cansee(ctx, x, y)) otransitMsg(ctx, obj, nodrop, chainthere, n, gate.gate);
  if (nodrop) {
    if (impact) {
      impactDrop(ctx, obj, x, y);
      maybeUnhideAt(ctx, level.id, x, y);
    }
    return false;
  }
  if (unpaid || shopFloorObj) {
    const hp = getPlayer(ctx.state).c.pos;
    if (unpaid) stolenValue(ctx, obj, hp?.x ?? x, hp?.y ?? y, true, false);
    else {
      const ox = origin?.x ?? x;
      const oy = origin?.y ?? y;
      stolenValue(ctx, obj, ox, oy, heroInShopOf(ctx, ox, oy), false);
    }
    // set otmp->no_charge to 0
    pickedContainer(ctx, obj); // happens to do the right thing
    if (ctx.defs.object(obj.def).class !== 'coin') delete it.noCharge;
  }
  // some things break rather than ship
  if (breaktest(ctx, obj)) {
    const od = ctx.defs.object(obj.def);
    let result: 'crash' | 'splat';
    if (od.material === 'glass' || obj.def === 'nh:expensive_camera') {
      if (obj.def === 'nh:mirror') changeLuck(ctx, -2);
      result = 'crash';
    } else result = 'splat';
    if (obj.def === EGG) {
      // penalty for breaking eggs laid by you
      youHear(ctx, `ship.hear_${result}`);
      breakEggs(ctx, obj, true);
      return true;
    }
    youHear(ctx, `ship.hear_${result}`);
    ctx.remove(obj.id); // obfree()
    return true;
  }
  migrateObj(ctx, obj, levelIdFor(ctx.state, dest), gate.via);
  if (impact) {
    // the objs impacted may be in a shop other than the one in which the hero is located;
    // impact_drop() looks for its own shopkeeper
    impactDrop(ctx, obj, x, y);
  }
  return true;
}

/** `costly_spot(u.ux, u.uy) && strchr(u.urooms, *in_rooms(x, y, SHOPBASE))` */
function heroInShopOf(ctx: Ctx, x: number, y: number): boolean {
  const hp = getPlayer(ctx.state).c.pos;
  const room = insideShop(getLevel(ctx.state), x, y);
  return !!hp && costlySpot(ctx, hp.x, hp.y) && room !== null && uShops(ctx).includes(room);
}

/**
 * The hero or a missile (`missile`, which stays) hits x,y: the objects there may fall through
 * (each 1 time in 3, a boulder 1 in 30, never her ball and chain, never a boulder hit by a rock).
 * `dlev`: she is falling to that level herself, and they go with her (at her feet there).
 * "From the impact, another object falls.", "All the adjacent objects fall down the stairs."; shop
 * goods are stolen: "You removed 20 zorkmids worth of goods!" (an angry or robbed keeper comes
 * after her) or "You owe Izchak 20 zorkmids for goods lost.". ref: src/dokick.c impact_drop()
 */
export function impactDrop(
  ctx: Ctx,
  missile: Entity | null,
  x: number,
  y: number,
  dlev?: LevelRef,
): void {
  const level = getLevel(ctx.state);
  const pile = itemsAt(ctx.defs, ctx.state, level.id, x, y);
  if (pile.length === 0) return;
  const gate = downGate(ctx, x, y);
  const to = gate ? dropTo(ctx, gate.via, x, y) : null;
  if (!gate || !to) return;
  // send objects next to player falling through trap door; checked in obj_delivery()
  const via: ObjVia = dlev ? 'with_hero' : gate.via;
  const dest = levelIdFor(ctx.state, dlev ?? to);

  const costly = costlySpot(ctx, x, y);
  let price = 0;
  let debit = 0;
  let robbed = 0;
  let angry = false;
  let shk: number | null = null;
  // if 'costly', we must keep a record of the shopkeeper's books before they change through the
  // (silent) stolen_value() calls
  if (costly) {
    const room = insideShop(level, x, y);
    shk = room === null ? null : shopKeeper(ctx, level.id, room);
    const e = shk === null ? null : eshkOf(ctx, shk);
    if (e && shk !== null) {
      debit = e.debit;
      robbed = e.robbed;
      angry = !ctx.state.entities[String(shk)]?.c.monster?.peaceful;
    }
  }
  const isrock = missile?.def === ROCK;
  let oct = 0;
  let dct = 0;
  for (const obj of pile) {
    if (obj.id === missile?.id) continue;
    const q = obj.c.item?.quantity ?? 1;
    // number of objects in the pile
    oct += q;
    if (isUball(ctx.state, obj.id) || isUchain(ctx.state, obj.id)) continue;
    // boulders can fall too, but rarely & never due to rocks
    if ((isrock && obj.def === BOULDER) || ctx.rng.rn2(obj.def === BOULDER ? 30 : 3)) continue;
    if (costly) {
      price += stolenValue(ctx, obj, x, y, heroInShopOf(ctx, x, y), true);
      // set obj->no_charge to 0
      pickedContainer(ctx, obj); // does the right thing
      if (ctx.defs.object(obj.def).class !== 'coin') delete obj.c.item?.noCharge;
    }
    migrateObj(ctx, obj, dest, via);
    // number of fallen objects
    dct += q;
  }
  if (dct && cansee(ctx, x, y)) {
    // at least one object fell
    if (missile)
      say(
        ctx,
        `ship.impact.${dct === oct ? (dct === 1 ? 'the_one' : 'the') : dct === 1 ? 'one' : 'some'}`,
      );
    else {
      const which = oct === dct ? (dct === 1 ? 'the_one' : 'all') : dct === 1 ? 'one' : 'some';
      say(ctx, `ship.adjacent.${which}`, { gate: gateParam(gate.gate) });
    }
  }
  const e = shk === null ? null : eshkOf(ctx, shk);
  if (costly && shk !== null && e && price) {
    if (e.robbed > robbed) {
      say(ctx, 'ship.removed', { n: price, zm: zorkmids(price) });
      const sp = ctx.state.entities[String(shk)]?.c.pos;
      if (sp && cansee(ctx, sp.x, sp.y)) {
        e.customer = true;
        if (angry) say(ctx, 'ship.infuriated', { shk: shkname(ctx, e) });
        else say(ctx, 'ship.thief', { name: plname(ctx) });
      } else youHear(ctx, 'ship.hear_thief');
      hotPursuit(ctx, shk);
      angryGuards(ctx, false);
      return;
    }
    if (e.debit > debit) {
      const amt = e.debit - debit;
      say(ctx, 'ship.owe', { shk: shkname(ctx, e), n: amt, zm: zorkmids(amt) });
    }
  }
}

/**
 * The object breaks landing at x,y: "The potion shatters!" ("You hear something shatter!"),
 * "Splat!"; a potion's vapors reach her next to it. True when it broke.
 * ref: src/dothrow.c breaks(), breakobj() (not hero-caused)
 */
function breaks(ctx: Ctx, obj: Entity, x: number, y: number): boolean {
  const inView = !hasProp(getPlayer(ctx.state), P.BLINDED) && cansee(ctx, x, y);
  if (!breaktest(ctx, obj)) return false;
  breakmsg(ctx, obj, inView);
  if (obj.def === EGG) {
    breakEggs(ctx, obj, false);
    return true;
  }
  if (ctx.defs.object(obj.def).class === 'potion') breakPotionVapors(ctx, obj, x, y, 'other');
  if (ctx.state.entities[String(obj.id)]) ctx.remove(obj.id); // delobj()
  return true;
}

/**
 * Where objects arriving by the stairs or a ladder land: the stairway of this level that leads
 * back to the level they left, or null. ref: src/stairs.c stairway_find_from()
 */
function stairwayFrom(
  ctx: Ctx,
  level: Readonly<Level>,
  from: string,
  ladder: boolean,
): { x: number; y: number } | null {
  const spots = [level.branch?.pos ?? null, level.up, level.down];
  for (const p of spots) {
    if (!p) continue;
    const s = stairwayAt(level, p.x, p.y);
    if (s && s.to !== 'out' && s.ladder === ladder && levelIdFor(ctx.state, s.to) === from)
      return { x: p.x, y: p.y };
  }
  return null;
}

/**
 * The objects that left for her new level land: by the stairs or ladder up from the level they
 * left, at her feet (with her through a trap door; they may break there: breaks()), or at a
 * random spot (rloco()); a fragile one landing on hard ground broke "before player arrived, no
 * messages". C's test `!near_hero ^ (where == MIGR_WITH_HERO)` delivers the objects that fell
 * with her in the first call (`near_hero` FALSE, before the pets) and the rest in the second.
 * ref: src/dokick.c obj_delivery()
 */
export function objDelivery(ctx: Ctx, nearHero: boolean): void {
  const level = getLevel(ctx.state);
  for (const { obj, rec } of migratingObjs(ctx, level.id)) {
    if (!nearHero !== (rec.via === 'with_hero')) continue;
    endMigration(ctx, obj.id);
    let at: { x: number; y: number } | null = null;
    if (rec.via === 'with_hero') {
      const hp = getPlayer(ctx.state).c.pos;
      at = hp ? { x: hp.x, y: hp.y } : null;
    } else if (rec.via !== 'random')
      at = stairwayFrom(ctx, level, rec.from, rec.via === 'ladder_up');
    if (at) {
      placeObject(ctx, obj.id, level.id, at.x, at.y);
      if (!isSoft(ctx, level, at.x, at.y)) {
        if (rec.via === 'with_hero') {
          if (breaks(ctx, obj, at.x, at.y)) continue;
        } else if (breaktest(ctx, obj)) {
          // assume it broke before player arrived, no messages
          ctx.remove(obj.id);
          continue;
        }
      }
      stackobj(ctx, obj.id);
    } else if (rloco(ctx, obj) && breaktest(ctx, obj)) {
      // random location; assume it broke before player arrived, no messages
      ctx.remove(obj.id);
    }
  }
}

/**
 * On her arrival on a level: goto_level()'s `obj_delivery(FALSE)` (after placebc(), before the
 * pets follow) and `obj_delivery(TRUE)` (after the room entrance messages:
 * {@link registerObjDeliveryLate}). ref: src/do.c goto_level()
 */
export function registerObjDelivery(api: ModApi): void {
  setShipObject(
    (ctx, obj, x, y, shopFloorObj) => shipObject(ctx, obj, x, y, shopFloorObj),
    (ctx, x, y) => downGate(ctx, x, y) !== null,
    (ctx, x, y, dlev) => impactDrop(ctx, null, x, y, dlev),
  );
  api.on('levelChange', (ctx, change) => {
    if (change.from === null || change.from === change.to) return;
    objDelivery(ctx, false);
  });
}

/** goto_level()'s `obj_delivery(TRUE)`, after check_special_room(FALSE). */
export function registerObjDeliveryLate(api: ModApi): void {
  api.on('levelChange', (ctx, change) => {
    if (change.from === null || change.from === change.to) return;
    objDelivery(ctx, true);
  });
}
