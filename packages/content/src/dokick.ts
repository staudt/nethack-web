// Kicking. ref: src/dokick.c dokick(), kick_monster(), kickdmg(), kick_object(),
// really_kick_object(), kick_door(), kick_nondoor(), kick_dumb(), kick_ouch(); src/zap.c bhit()
// (KICKED_WEAPON); src/do.c set_wounded_legs()
//
// Martial arts (martial()): Samurai and Monks (m22 step 6), kicking boots or a sasquatch form; not
// riding, not swimming; other polymorphed forms kick as she does (step 4/5 of 7f-d).
// Those branches are not ported; levitating she needs something to brace against,
// misses small monsters wildly, cannot break doors or reach the floor's objects, but is never
// pushed back (no hurtle(), DEVIATIONS.md "Levitation"). Shop goods kicked out of
// a shop are owed (stolen_value()), and a shop door broken by a kick is damage he wants paid for
// (add_damage(), pay_for_damage()); kicked gold out of the shop is a loan (costly_gold()), and
// gold in a box kicked back into it is credit again (donate_gold(), m29 step 2).
// Thrones: kickThrone() (ref: dokick() IS_THRONE); sinks: kickSink() (ref: kick_nondoor() IS_SINK).
// Fountains, graves and iron bars (m26 step 3): kickFountain(), kickGrave() (ref: kick_nondoor());
// boxes and their contents (ref: really_kick_object(), boxdmg.ts container_impact_dmg()); objects
// in a pit or web, stuck in rock or a closed door, in water, on ice and on the Planes of Air and
// Water. Trees (m26 step 6): kickTree() (ref: kick_nondoor() IS_TREE). A greased object slides
// farther (m32 step 8). Also not ported: the bulky-armor clumsiness and the bad-Dex ATEMP penalty of wounded legs.
import { isGreased } from './greasestate';
import { hurtle, youmonstData } from './hurtle';
import { deaf } from './deaf';
import { youHear } from './hear';
import { isDrawbridgeWall } from './dbstate';
import { flooreffects } from './flooreffects';
import { shipObject } from './shipobj';
import { mApType, seemimic } from './mimicstate';
import { EGG } from './eggstate';
import { breakEggs } from './egghit';
import { bareCorpseTouch } from './stonetouch';
import { activateStatueTrap } from './statue';
import { TRAP, dungeonBottom, fallThroughFloor, findTrap, mintrap } from './trap';
import { GLASS_GEMS, REAL_GEMS, gemLedger, rndClass } from './gem';
import { mksobjFull, rndTreefruitAt } from './mkobj';
import { TREE_LOOT, setTreeBits, treeBits } from './treestate';
import { setThroneLooted, throneLooted } from './thronestate';
import { SINK_LOOT, setSinkBits, sinkBits } from './sinkstate';
import { sinkBacksUp } from './sink';
import { polyGender, AMOROUS_DEMON } from './gender';
import { hcolor } from './hcolor';
import { makemon, mnextoPos } from './generation';
import { isGone } from './vanquished';
import {
  DIRS,
  DIR_LIST,
  NORMAL_SPEED,
  cellIndex,
  cellRules,
  getLevel,
  trapAt,
  getPlayer,
  inBounds,
  inRooms,
  inventoryOf,
  itemsAt,
  rnl,
  itemShownId,
  isVisible,
  type ActionDef,
  type Ctx,
  type DefId,
  type Dir,
  type Entity,
  type EntityId,
  type Json,
  type Level,
  type ModApi,
  type Msg,
  type MonsterDef,
  type Offer,
  type PlayerAction,
  type Pos,
  type PromptOption,
  type TerrainDef,
  reindex,
} from '@nh/core';
import { BOULDER, blockersOf, boulderAt } from './boulder';
import { isBallOrChain } from './ballstate';
import { setTerrain } from './actions';
import { doorTrapped } from './btrapstate';
import { bTrapped, blowDoor } from './btrapped';
import { aAlign, altarWrath } from './align';
import { checkCaitiff, findRollToHit, missum, monsterIdAt } from './combat';
import { BARE_HANDED, martialBonus, useSkill } from './skills';
import { damageum } from './hmonas';
import { M_ATTK } from './adtyping';
import {
  nohands,
  nolimbs,
  nonliving as nonlivingDef,
  slithy,
  throwsRocks,
  verysmall,
} from './mondata';
import { getdirImpaired, ustuck } from './hackmove';
import { experienceFor, gainExperience } from './hero';
import { gethungry } from './hunger';
import { losehp } from './hp';
import { isMtrapped, isPit, levitating, utrap } from './trapstate';
import { containerImpactDmg } from './boxdmg';
import { isBoxTrapped } from './btrapstate';
import { chestTrap } from './chesttrap';
import { breakchestlock } from './force';
import { clearGraveFlags, disturbGrave, graveDisturbed } from './grave';
import { isIce, isPool, isPoolOrLava } from './liquid';
import { isAirLevel, isWaterLevel } from './levelflags';
import { isArt } from './artistate';
import { waterDamage } from './water';
import { roleIs } from './urole';
import { theXname, xnameOf } from './objnam';
import { wakeNearto } from './noise';
import { setWoundedLegs } from './legs';

export { wakeNearto, setWoundedLegs };
import { mkgold, mksobj, nhData, placeOnFloor, setLknown, splitStack, weight } from './items';
import { clearPath } from './monmove';
import { monsterDied } from './mondeath';
import { whichArmor } from './mongear';
import { encumberMsg } from './itemactions';
import { needsAttackConfirm, askReallyAttack, setmangry, wakeup } from './peaceful';
import { passive, type PassiveTarget } from './uhitm_passive';
import { isCancelled, isFrozen, isMConfused, isMStunned, mcansee } from './mstate';
import { P, hasProp, heroHas, maybeHalfPhys, ringBonus } from './props';
import { breakmsg, breaktest } from './material';
import { acurrstr, invWeight, nearCapacity, weightCap } from './stats';
import {
  T,
  isLockedSdoorId,
  isObstructedId,
  isSdoorId,
  isVerticalSdoorId,
  surfaceKey,
  terrainIdAt,
} from './terrain';
import { cvtSdoorToDoor, isRogueLevel } from './levelflags';
import { snuffCandle } from './light';
import { thitmonst } from './dothrow';
import { scatter } from './scatter';
import { stuckInWeb } from './web';
import { costlySpot, eshkOf, inAnyShop, isShopType } from './eshk';
import { containedGold } from './price';
import {
  addtobill,
  costlyAdjacent,
  costlyGold,
  donateGold,
  findObjowner,
  heroBreaksFloorObj,
  stolenValue,
  subfrombill,
} from './shk';
import { payForDamage } from './shkpay';
import { SHOP_DOOR_COST, addDamage } from './shopdamage';
import { canSpotMon, monNam, revealUnseenAt } from './perception';
import { riding, uSteed } from './steedstate';
import { kickSteed } from './steed';
import { mapInvisible, markedUnseen, unmapInvisible } from './invis';
import { isUndetected, setUndetected } from './hidestate';
import { engulfingU } from './engulfstate';
import { abuseDog } from './dog';
import { watchmanDoorDamage, watchmanThiefArrest } from './watch';

import { monflee, stopFleeing } from './monflee';
import { adjalign, changeLuck, luckOf, uState } from './luck';
import { heroForm, heroFormId } from './upoly';
import { delEngrAt, uWipeEngr } from './engr';
import { isShade, shadeMiss } from './shade';
import { exercise } from './exercise';
import { impactDisturbsZombies } from './zombify';

export const KICK_ID: DefId = 'nh:kick';

const BLACK_PUDDING: DefId = 'nh:black_pudding';
const KILLER_BEE: DefId = 'nh:killer_bee';

/** The hero's worn boots (uarmf), what a kick's passive response damages. */
const uarmf = (ctx: Ctx): Entity | null => whichArmor(ctx, ctx.state.playerId, 'boots');

/** ref: include/objects.h KICKING_BOOTS */
export const KICKING_BOOTS: DefId = 'nh:kicking_boots';

/**
 * Kicks like a martial artist: a Samurai or Monk (martial_bonus()), wearing kicking boots or
 * polymorphed into a sasquatch (is_bigfoot()). ref: src/dokick.c martial()
 */
const martial = (ctx: Ctx): boolean =>
  martialBonus(ctx.state) ||
  heroFormId(ctx.state) === 'nh:sasquatch' ||
  uarmf(ctx)?.def === KICKING_BOOTS;

const say = (ctx: Ctx, key: string, params?: Record<string, Msg | string | number>): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const DIRECTION_OPTIONS: PromptOption[] = DIR_LIST.map((d) => ({ value: d, key: `dir.${d}` }));

/** ref: include/hack.h SLT_ENCUMBER (Burdened); `near_capacity() > SLT_ENCUMBER` is Stressed+ */
const SLT_ENCUMBER = 1;

const hero = (ctx: Ctx): Entity => getPlayer(ctx.state);
const attr = (ctx: Ctx) => {
  const a = hero(ctx).c.attributes;
  return { str: a?.str ?? 10, dex: a?.dex ?? 10, con: a?.con ?? 10 };
};

// ---------------------------------------------------------------------------------------------
// small effects

/** ref: src/dokick.c kickstr(): the cause of death */
const killerFor = (what: string): string => `@killer.kick.${what}`;

/**
 * ref: src/dokick.c kick_ouch(): "Ouch! That hurts!" (a drawbridge's portcullis: "The drawbridge
 * is unaffected.", and the killer is kicking a drawbridge), the noise wakes the neighbours, 1
 * time in 3 the leg is hurt, and d3 (d5 with Con 15 or less) damage; floating (levitating or on
 * the Plane of Air) she hurtles back rn1(2, 4) squares ("You hurtle in the opposite direction.").
 */
function kickOuch(ctx: Ctx, x: number, y: number, what: string): void {
  say(ctx, 'kick.ouch');
  exercise(ctx, 'dex', false);
  exercise(ctx, 'str', false);
  const level = getLevel(ctx.state);
  if (inBounds(level, x, y)) {
    if (isDrawbridgeWall(ctx, level, x, y) !== null) {
      say(ctx, 'kick.drawbridge_unaffected');
      what = 'drawbridge'; // maploc now refers to the drawbridge
    }
    wakeNearto(ctx, x, y, 5 * 5);
  }
  if (ctx.rng.rn2(3) === 0) setWoundedLegs(ctx, 5 + ctx.rng.rnd(5));
  const dmg = ctx.rng.rnd(attr(ctx).con > 15 ? 3 : 5);
  losehp(ctx, maybeHalfPhys(ctx.state, dmg), killerFor(what));
  if (ctx.state.gameOver) return;
  if (isAirLevel(ctx.state) || levitating(ctx)) {
    const d = kickDelta(ctx, x, y);
    hurtle(ctx, -d.x, -d.y, ctx.rng.rn2(2) + 4, true); // assume it's heavy
  }
}

/** The kick's direction (C's u.dx, u.dy): the kicked square is next to her. */
function kickDelta(ctx: Ctx, x: number, y: number): { x: number; y: number } {
  const p = hero(ctx).c.pos;
  return p ? { x: Math.sign(x - p.x), y: Math.sign(y - p.y) } : { x: 0, y: 0 };
}

/**
 * ref: src/dokick.c kick_dumb(): "You kick at empty space", or (Dex under 16, 1 in 3) "Dumb move!
 * You strain a muscle." and the leg is hurt for 5 + d5 turns; floating, 1 time in 2 she floats a
 * square back ("You float in the opposite direction.").
 */
function kickDumb(ctx: Ctx, x: number, y: number): void {
  exercise(ctx, 'dex', false);
  if (attr(ctx).dex >= 16 || ctx.rng.rn2(3) !== 0) {
    say(ctx, 'kick.empty_space');
  } else {
    say(ctx, 'kick.dumb_move');
    exercise(ctx, 'str', false);
    setWoundedLegs(ctx, 5 + ctx.rng.rnd(5));
  }
  if ((isAirLevel(ctx.state) || levitating(ctx)) && ctx.rng.rn2(2)) {
    const d = kickDelta(ctx, x, y);
    hurtle(ctx, -d.x, -d.y, 1, true);
  }
}

// ---------------------------------------------------------------------------------------------
// doors and other terrain

const terrainAt = (ctx: Ctx, x: number, y: number): TerrainDef => {
  const level = getLevel(ctx.state);
  const id = level.palette[level.cells[cellIndex(level, x, y)] ?? 0];
  if (id === undefined) throw new Error('Unknown terrain');
  return ctx.defs.terrain(id);
};

/**
 * ref: src/dokick.c kick_door(). An open door or a doorway is kicked at "empty space". A closed
 * or locked door gives way when `rnl(35) < (Str + Dex + Con) / 3`: with Str over 18 one time in 5
 * it shatters, otherwise it crashes open; both leave a doorway here (D_NODOOR and D_BROKEN are
 * the same square). Otherwise "Thwack!!" (1 in 3) or "Whammm!!". In town a watchman in sight
 * arrests the hero for a broken door, and warns her (then arrests her) for a damaged one; a
 * floating hero has not enough leverage ("Ouch!"). A trapped door that gives way blows up ("You
 * kick the door.", b_trapped()). Not ported: shop doors.
 */
function kickDoor(ctx: Ctx, x: number, y: number, avrg: number): void {
  const t = terrainAt(ctx, x, y);
  if (t.door !== 'closed' && t.door !== 'locked') {
    kickDumb(ctx, x, y);
    return; // uses a turn
  }
  // not enough leverage to kick open doors while levitating
  if (levitating(ctx)) {
    kickOuch(ctx, x, y, 'door');
    return;
  }
  exercise(ctx, 'dex', true);
  if (rnl(ctx.rng, 35, luckOf(ctx.state)) < avrg) {
    const level = getLevel(ctx.state);
    const shopdoor = inAnyShop(level, x, y);
    // break the door
    if (doorTrapped(ctx, level.id, x, y)) {
      say(ctx, 'kick.kick_the_door'); // flags.verbose
      exercise(ctx, 'str', false);
      blowDoor(ctx, level, x, y);
      bTrapped(ctx, 'door', true); // FOOT
      if (ctx.state.gameOver) return;
    } else {
      if (attr(ctx).str > 18 && ctx.rng.rn2(5) === 0 && !shopdoor) say(ctx, 'kick.door_shatters');
      else say(ctx, 'kick.door_crashes');
      exercise(ctx, 'str', true);
      setTerrain(level, x, y, T.doorway);
      ctx.emit({ type: 'doorOpened', pos: { x, y } });
    }
    if (shopdoor) {
      addDamage(ctx, x, y, SHOP_DOOR_COST);
      payForDamage(ctx, 'break', false);
    }
    watchmanThiefArrest(ctx, x, y); // in town
  } else {
    exercise(ctx, 'str', true);
    // "Whammm" has a strong connotation of noise that a deaf hero shouldn't hear
    say(ctx, deaf(ctx.state) || ctx.rng.rn2(3) === 0 ? 'kick.door_thwack' : 'kick.door_whammm');
    watchmanDoorDamage(ctx, x, y); // in town
  }
}

/**
 * Kicking a throne: with bad Luck or once looted, 1 time in 3 it is destroyed ("CRASH!  You
 * destroy the throne.") leaving `rnd(200)` gold; with good Luck 1 time in 3 (not looted) it gives
 * `rn1(201, 300)` gold and `min(Luck + 1, 6)` gems or glass ("You kick loose some ornamental
 * coins and gems!") and is looted from then on; else 1 time in 4 the floor opens under her (above
 * a dungeon's last level), otherwise it hurts. Floating, she kicks at empty space.
 * ref: src/dokick.c dokick() IS_THRONE
 */
function kickThrone(ctx: Ctx, x: number, y: number): void {
  if (levitating(ctx)) {
    kickDumb(ctx, x, y);
    return;
  }
  const level = getLevel(ctx.state);
  const at = { level: level.id, x, y };
  const luck = luckOf(ctx.state);
  const blind = hasProp(hero(ctx), P.BLINDED);
  const looted = throneLooted(ctx.state, level.id, x, y);
  if ((luck < 0 || looted) && !ctx.rng.rn2(3)) {
    setThroneLooted(ctx, level.id, x, y, false); // don't leave loose ends..
    setTerrain(level, x, y, T.floor);
    mkgold(ctx, ctx.rng.rnd(200), at);
    say(ctx, blind ? 'kick.throne_destroyed_blind' : 'kick.throne_destroyed');
    exercise(ctx, 'dex', true);
    return;
  }
  if (luck > 0 && !ctx.rng.rn2(3) && !looted) {
    mkgold(ctx, ctx.rng.rn2(201) + 300, at); // rn1(201, 300)
    const gems = [...REAL_GEMS, ...GLASS_GEMS]; // rnd_class(DILITHIUM_CRYSTAL, LUCKSTONE - 1)
    for (let i = Math.min(luck + 1, 6); i > 0; i--) {
      const id = rndClass(ctx.rng, ctx.defs, gems, gemLedger(ctx.state, level.id));
      mksobjFull(ctx, ctx.defs.object(id), { init: false, at });
    }
    say(ctx, blind ? 'kick.something_loose' : 'kick.throne_loot');
    // prevent endless milking
    setThroneLooted(ctx, level.id, x, y, true);
    return;
  }
  if (!ctx.rng.rn2(4)) {
    if (level.dlevel < dungeonBottom(ctx.state, level)) fallThroughFloor(ctx);
    else kickOuch(ctx, x, y, 'throne');
    return;
  }
  kickOuch(ctx, x, y, 'throne');
}

/**
 * Kicking a sink: 4 times in 5 "Klunk!  The pipes vibrate noisily."; else, once per sink, 1 time
 * in 3 a black pudding gushes up from the drain ("A black ooze gushes up from the drain!"), else
 * once 1 time in 3 the dish washer returns (an amorous demon of her opposite gender, either
 * when she has none), else 1 time in 3 the sink backs up (sink_backs_up(): its ring once);
 * otherwise it hurts. Floating, she kicks at empty space. ref: src/dokick.c kick_nondoor()
 * IS_SINK
 */
function kickSink(ctx: Ctx, x: number, y: number): void {
  const gend = polyGender(ctx.state);
  if (levitating(ctx)) {
    kickDumb(ctx, x, y);
    return;
  }
  if (ctx.rng.rn2(5)) {
    say(ctx, deaf(ctx.state) ? 'kick.sink_klunk_deaf' : 'kick.sink_klunk');
    exercise(ctx, 'dex', true);
    return;
  }
  const level = getLevel(ctx.state);
  const bits = (): number => sinkBits(ctx.state, level.id, x, y);
  const blind = hasProp(hero(ctx), P.BLINDED);
  if (!(bits() & SINK_LOOT.S_LPUDDING) && !ctx.rng.rn2(3) && !isGone(ctx.state, BLACK_PUDDING)) {
    if (blind) {
      if (!deaf(ctx.state)) youHear(ctx, 'kick.sink_gushing');
    } else say(ctx, 'kick.sink_ooze', { color: hcolor(ctx, 'black') });
    makemon(ctx, ctx.defs.monster(BLACK_PUDDING), { x, y });
    exercise(ctx, 'dex', true);
    setSinkBits(ctx, level.id, x, y, bits() | SINK_LOOT.S_LPUDDING);
    return;
  }
  if (!(bits() & SINK_LOOT.S_LDWASHER) && !ctx.rng.rn2(3) && !isGone(ctx.state, AMOROUS_DEMON)) {
    // can't resist...
    say(ctx, blind ? 'kick.sink_something_returns' : 'kick.sink_dish_washer');
    const male = gend === 1 || (gend === 2 && ctx.rng.rn2(2) !== 0);
    makemon(ctx, ctx.defs.monster(AMOROUS_DEMON), { x, y }, { female: !male });
    setSinkBits(ctx, level.id, x, y, bits() | SINK_LOOT.S_LDWASHER);
    exercise(ctx, 'dex', true);
    return;
  }
  if (!ctx.rng.rn2(3)) {
    sinkBacksUp(ctx, x, y);
    return;
  }
  kickOuch(ctx, x, y, 'sink');
}

/**
 * Kicking a fountain: "You kick the fountain."; 1 time in 3 it hurts, else her boots (2 times in
 * 3) get wet ("Your boots get wet." unless they rust, water_damage() as "metal boots") and Dex
 * is exercised. Floating, she kicks at empty space. ref: src/dokick.c kick_nondoor()
 * IS_FOUNTAIN
 */
function kickFountain(ctx: Ctx, x: number, y: number): void {
  if (levitating(ctx)) {
    kickDumb(ctx, x, y);
    return;
  }
  say(ctx, hasProp(hero(ctx), P.BLINDED) ? 'kick.something' : 'kick.fountain');
  if (!ctx.rng.rn2(3)) {
    kickOuch(ctx, x, y, 'fountain');
    return;
  }
  // make metal boots rust
  const boots = uarmf(ctx);
  if (boots && ctx.rng.rn2(3)) {
    if (
      waterDamage(ctx, boots, { key: 'kick.metal_boots' }, true, { ostrPlural: true }) === 'nothing'
    )
      say(ctx, 'kick.boots_wet'); // could cause short-lived fumbling here
  }
  exercise(ctx, 'dex', true);
}

/**
 * Kicking a grave: 3 times in 4 it hurts; else, half the time while it is undisturbed, the undead
 * are disturbed (disturb_grave(): a ghoul, once); else the headstone topples over and breaks
 * ("The headstone topples over and breaks!", blind "Crack!  Something broke!"): Wisdom abused, an
 * Archeologist, a Samurai or a lawful in good standing loses `sgn(alignment)` alignment record,
 * the grave becomes floor with a rock on it and its epitaph is gone (its unmade contents with
 * it). Floating, she kicks at empty space. ref: src/dokick.c kick_nondoor() IS_GRAVE
 */
function kickGrave(ctx: Ctx, x: number, y: number): void {
  const level = getLevel(ctx.state);
  if (levitating(ctx)) {
    kickDumb(ctx, x, y);
  } else if (ctx.rng.rn2(4)) {
    // minor injury
    kickOuch(ctx, x, y, 'headstone');
  } else if (!graveDisturbed(ctx, level, x, y) && !ctx.rng.rn2(2)) {
    // disturb the grave: summon a ghoul (once only), same as when engraving
    disturbGrave(ctx, x, y);
  } else {
    // destroy the headstone, implicitly destroying any not-yet-created contents (including
    // zombie or mummy)
    exercise(ctx, 'wis', false);
    const u = uState(ctx.state);
    if (
      roleIs(ctx.state, 'archeologist') ||
      roleIs(ctx.state, 'samurai') ||
      (u.alignType === 1 && u.alignRecord > -10)
    )
      adjalign(ctx, -Math.sign(u.alignType));
    clearGraveFlags(ctx, level, x, y); // clear 'flags' and 'horizontal'
    setTerrain(level, x, y, T.floor);
    mksobjFull(ctx, ctx.defs.object('nh:rock'), { init: true, at: { level: level.id, x, y } });
    delEngrAt(ctx, level, x, y);
    say(ctx, hasProp(hero(ctx), P.BLINDED) ? 'kick.something_broke' : 'kick.headstone_breaks');
  }
}

/**
 * Kicking a tree ("nothing, fruit or trouble? 75:23.5:1.5%"): 2 times in 3 it hurts (with "You
 * hear a low buzzing." 1 time in 6 while its killer bees have not swarmed and are not gone);
 * else, 14 times in 15 once per tree, `8 - rnl(7)` of a random tree fruit fall and scatter
 * (`scatter(.., 2, MAY_HIT)`; the ones that do not leave the tree "got caught in the branches"),
 * exercising Dex and Wisdom; else, once per tree, `rnl(4) + 2` angry killer bees come out around
 * it ("You've attracted the tree's former occupants!", or "You smell stale honey." when none
 * could); otherwise it hurts. ref: src/dokick.c kick_nondoor() IS_TREE
 */
function kickTree(ctx: Ctx, x: number, y: number): void {
  const level = getLevel(ctx.state);
  const bits = (): number => treeBits(ctx.state, level.id, x, y);
  // nothing, fruit or trouble? 75:23.5:1.5%
  if (ctx.rng.rn2(3)) {
    if (!ctx.rng.rn2(6) && !isGone(ctx.state, KILLER_BEE) && !(bits() & TREE_LOOT.SWARM))
      youHear(ctx, 'kick.tree_buzzing'); // a warning
    kickOuch(ctx, x, y, 'tree');
    return;
  }
  if (ctx.rng.rn2(15) && !(bits() & TREE_LOOT.LOOTED)) {
    const fruit = rndTreefruitAt(ctx, { level: level.id, x, y });
    const it = fruit.c.item;
    const nfruit = 8 - rnl(ctx.rng, 7, luckOf(ctx.state));
    if (it) it.quantity = nfruit;
    const item = xnameOf(ctx.state, ctx.defs, fruit);
    say(ctx, nfruit > 1 ? 'kick.tree_fruit_fall' : 'kick.tree_fruit_falls', { item });
    const nfall = scatter(ctx, x, y, 2, { mayHit: true }, fruit);
    if (nfall !== nfruit) {
      // scatter left some in the tree: they are named through a new object of the kind, made
      // (with its draws) and thrown away as C's dealloc_obj()
      const tmp = mksobj(ctx, ctx.defs.object(fruit.def), { init: true, artif: false });
      const te = ctx.state.entities[String(tmp)];
      if (te?.c.item) te.c.item.quantity = nfruit - nfall;
      const caught = te ? xnameOf(ctx.state, ctx.defs, te) : item;
      ctx.remove(tmp);
      say(ctx, 'kick.tree_caught', { n: nfruit - nfall, item: caught });
    }
    exercise(ctx, 'dex', true);
    exercise(ctx, 'wis', true); // discovered a new food source!
    setTreeBits(ctx, level.id, x, y, bits() | TREE_LOOT.LOOTED);
    return;
  }
  if (!(bits() & TREE_LOOT.SWARM)) {
    const bee = ctx.defs.monster(KILLER_BEE);
    let cnt = rnl(ctx.rng, 4, luckOf(ctx.state)) + 2;
    let made = 0;
    let mm: Pos = { x, y };
    while (cnt--) {
      const p = mnextoPos(ctx, level, null, mm, bee); // enexto() moves mm
      if (!p) continue;
      mm = p;
      if (makemon(ctx, bee, p, { angry: true }) !== null) made++; // MM_ANGRY | MM_NOMSG
    }
    say(ctx, made ? 'kick.tree_swarm' : 'kick.tree_stale_honey');
    setTreeBits(ctx, level.id, x, y, bits() | TREE_LOOT.SWARM);
    return;
  }
  kickOuch(ctx, x, y, 'tree');
}

/**
 * ref: src/dokick.c kick_nondoor(): secret doors and corridors open up with `rn2(30) < avrg`
 * ("Crash!"), an altar angers its god (altar_wrath()), a fountain or grave has its own kick
 * (kickFountain(), kickGrave()), walls, rock and iron bars hurt, the up stairs hurt
 * and the down stairs are "dumb", and anything else is empty space. Floating, she never opens a
 * secret door or passage and kicks at the air above an altar.
 */
function kickNondoor(ctx: Ctx, x: number, y: number, avrg: number): void {
  const level = getLevel(ctx.state);
  const id = level.palette[level.cells[cellIndex(level, x, y)] ?? 0];
  if (isSdoorId(id)) {
    if (!levitating(ctx) && ctx.rng.rn2(30) < avrg) {
      // cvt_sdoor_to_door(): a locked one is uncovered (still locked), a closed one kicked open,
      // a trapped one blows up; on the Rogue level it is a doorway (no lock, no trap)
      const rogue = isRogueLevel(level);
      const locked = !rogue && isLockedSdoorId(id);
      const vertical = isVerticalSdoorId(id);
      const trapped = !rogue && doorTrapped(ctx, level.id, x, y);
      say(ctx, locked && !trapped ? 'kick.uncovers_door' : 'kick.kicks_open_door');
      exercise(ctx, 'dex', true);
      if (rogue) setTerrain(level, x, y, cvtSdoorToDoor(level, id));
      else if (trapped) {
        blowDoor(ctx, level, x, y);
        bTrapped(ctx, 'door', true); // FOOT
      } else
        setTerrain(level, x, y, locked ? T.door_locked : vertical ? T.door_open_v : T.door_open_h);
    } else kickOuch(ctx, x, y, 'wall');
    return;
  }
  if (id === T.scorr) {
    if (!levitating(ctx) && ctx.rng.rn2(30) < avrg) {
      say(ctx, 'kick.kicks_open_passage');
      exercise(ctx, 'dex', true);
      setTerrain(level, x, y, T.corr);
    } else kickOuch(ctx, x, y, 'rock');
    return;
  }
  if (id === T.throne) {
    kickThrone(ctx, x, y);
    return;
  }
  if (aAlign(ctx, x, y) !== null) {
    if (levitating(ctx)) {
      kickDumb(ctx, x, y);
      return;
    }
    // ref: kick_nondoor() IS_ALTAR: "You kick the altar.", altar_wrath(), 1 in 3 it hurts
    say(ctx, hasProp(hero(ctx), P.BLINDED) ? 'kick.something' : 'kick.altar');
    altarWrath(ctx, x, y);
    if (ctx.rng.rn2(3) === 0) kickOuch(ctx, x, y, 'altar');
    else exercise(ctx, 'dex', true);
    return;
  }
  if (id === T.fountain) {
    kickFountain(ctx, x, y);
    return;
  }
  if (id === T.grave) {
    kickGrave(ctx, x, y);
    return;
  }
  if (id === T.iron_bars) {
    kickOuch(ctx, x, y, 'bars');
    return;
  }
  if (id === T.tree) {
    kickTree(ctx, x, y);
    return;
  }
  if (id === T.sink) {
    kickSink(ctx, x, y);
    return;
  }
  const t = terrainAt(ctx, x, y);
  if (t.stairs === 'down') kickDumb(ctx, x, y);
  else if (t.stairs === 'up') kickOuch(ctx, x, y, t.id === T.ladder_up ? 'ladder' : 'stairs');
  else if (!t.passable && t.door === undefined)
    kickOuch(ctx, x, y, t.id === 'nh:stone' ? 'rock' : 'wall');
  else kickDumb(ctx, x, y);
}

// ---------------------------------------------------------------------------------------------
// objects

/** ref: include/rm.h closed_door() */
const closedDoor = (ctx: Ctx, x: number, y: number): boolean => {
  const d = terrainAt(ctx, x, y).door;
  return d === 'closed' || d === 'locked';
};

/** The shop room x,y is in (its floor, walls or door). ref: `*in_rooms(x, y, SHOPBASE)` */
const shopRoomAt = (level: Level, x: number, y: number): number | undefined =>
  inRooms(level, x, y).find((r) => isShopType(level.rooms[r]?.type));

/** The weight of one object of a stack. ref: src/dokick.c really_kick_object() k_owt */
function unitWeight(ctx: Ctx, e: Entity): number {
  const it = e.c.item;
  if (!it || it.quantity <= 1) return weight(ctx.defs, e, ctx.state);
  return weight(ctx.defs, { ...e, c: { ...e.c, item: { ...it, quantity: 1 } } }, ctx.state);
}

/**
 * Flies the (detached) object `dist` squares from the cell (x, y) in direction `dir`; it stops
 * before a wall or closed door, on a monster, in a web 1 time in 3, in water or lava or on a sink,
 * and a coin stops on a square that holds objects; elsewhere it may fall down the stairs or a seen
 * hole (`shipped`).
 * ref: src/zap.c bhit() with KICKED_WEAPON: "object starts one square in front of player"
 */
function bhitKicked(
  ctx: Ctx,
  objId: EntityId,
  from: Pos,
  dir: Dir,
  range: number,
): { pos: Pos; mon: EntityId | null; shipped: boolean } {
  const level = getLevel(ctx.state);
  const rules = cellRules(level, ctx.defs);
  const obj = ctx.state.entities[String(objId)];
  const coin = obj !== undefined && ctx.defs.object(obj.def).class === 'coin';
  const d = DIRS[dir];
  let x = from.x;
  let y = from.y;
  let mon: EntityId | null = null;
  let shipped = false;
  const path: Pos[] = [];
  range--;
  while (range-- > 0) {
    x += d.x;
    y += d.y;
    if (!inBounds(level, x, y)) {
      x -= d.x;
      y -= d.y;
      break;
    }
    if (!rules.passable[level.cells[cellIndex(level, x, y)] ?? 0]) {
      x -= d.x;
      y -= d.y;
      break;
    }
    if (isVisible(ctx.state, cellIndex(level, x, y))) path.push({ x, y });
    let m = monsterIdAt(ctx, { x, y }, level.id);
    // ref: bhit(): a shade it passes harmlessly through does not stop it
    const me = m === null ? undefined : ctx.state.entities[String(m)];
    if (me && obj && shadeMiss(ctx, hero(ctx), me, obj, true, true)) m = null;
    // ref: bhit(): an unseen monster that stops it on a seen square is remembered as `I`; an
    // `I` with nothing there is forgotten
    revealUnseenAt(ctx, m === null ? null : ctx.state.entities[String(m)], x, y);
    if (m !== null) {
      mon = m;
      break;
    }
    if (obj && stuckInWeb(ctx, level, x, y, obj)) break;
    if (coin && itemsAt(ctx.defs, ctx.state, level.id, x, y).length > 0) break;
    // down the stairs or a seen hole (ship_object() bills a shop's own goods kicked from `from`)
    if (obj && shipObject(ctx, obj, x, y, costlySpot(ctx, x, y), from)) {
      shipped = true;
      break;
    }
    // kicked objects fall in pools; physical objects fall onto sink
    if (isPoolOrLava(ctx, level, x, y) || terrainIdAt(level, x, y) === T.sink) break;
  }
  if (path.length > 0 && obj)
    ctx.emit({ type: 'projectile', g: itemShownId(ctx.defs, ctx.state, obj), path });
  return { pos: { x, y }, mon, shipped };
}

/**
 * Kicks the top object of the pile; false means nothing came of it (then the hero hurts herself).
 * ref: src/dokick.c really_kick_object(). An object in a pit or web cannot be kicked ("You can't
 * kick something that's in a pit!", the trap found). The range is `Str / 2 - weight / 40`, a
 * third plus 1 in water, `rnd(3)` more on ice ("Whee!") or the Planes of Air and Water, 1 for
 * Mjollnir; it is 1 when the next square is a wall or closed door. An object in rock or a closed
 * door may come loose onto her square (`rn2(20) > Dex` it doesn't). A box takes the impact
 * (containerImpactDmg(), "THUD!" when it will not move) and a locked one's lock breaks 1 time in
 * 5 ("You break open the lock!"), an unlocked one's lid slams open 1 time in 3 (martial arts: 1
 * in 2 more), either setting off its trap. A range under 2 is "Thump!" (and a bruise 2 times in 3).
 * Potions and glass shatter. A single coin stack scatters its coins ("Thwwpingg!") 19 times in 20
 * (`scatter(x, y, rnd(3), VIS_EFFECTS | MAY_HIT)`); a kicked stack sends one object. The object flies and hits a monster
 * with thitmonst().
 */
function reallyKickObject(ctx: Ctx, pile: Entity, x: number, y: number, dir: Dir): boolean {
  // a boulder (or her ball or chain) does not move: the kick hurts (kick_ouch())
  if (pile.def === BOULDER || isBallOrChain(ctx.state, pile.id)) return false;
  const trap = trapAt(getLevel(ctx.state), x, y);
  if (trap) {
    // ("You can't kick something that's in a pit!"; a wall-walking form reaches into it)
    if ((isPit(trap.def) && !heroForm(ctx)?.flags.includes('wallwalk')) || trap.def === TRAP.web) {
      if (!trap.seen) findTrap(ctx, trap);
      const where = hasProp(hero(ctx), P.HALLUC) ? 'tizzy' : trap.def === TRAP.web ? 'web' : 'pit';
      say(ctx, 'kick.in_trap', { where: { key: `kick.in_trap.${where}` } });
      return true;
    }
    // a statue trap there sets its statue off instead
    if (trap.def === TRAP.statue) {
      activateStatueTrap(ctx, ctx.state.currentLevel, trap, false);
      return true;
    }
  }
  if (heroHas(ctx.state, P.FUMBLING) && !ctx.rng.rn2(3)) {
    say(ctx, 'kick.clumsy_missed');
    return true;
  }
  const it = pile.c.item;
  const pos = hero(ctx).c.pos;
  if (!it || !pos) return false;
  // kicking a cockatrice corpse barefoot (a life-saved hero kicks it anyway)
  bareCorpseTouch(ctx, pile, 'kick');
  if (ctx.state.gameOver) return true;
  const level = getLevel(ctx.state);
  const od = ctx.defs.object(pile.def);
  const isgold = od.class === 'coin';
  const d = DIRS[dir];

  let range = Math.trunc(acurrstr(attr(ctx).str) / 2) - Math.trunc(unitWeight(ctx, pile) / 40);
  if (martial(ctx)) range += ctx.rng.rnd(3);
  let slide = false;
  if (isPool(ctx, level, x, y)) {
    // you're in the water too; significantly reduce range
    range = Math.trunc(range / 3) + 1; // {1,2}=>1, {3,4,5}=>2, {6,7,8}=>3
  } else if (isAirLevel(ctx.state) || isWaterLevel(ctx.state)) {
    // you're in air, since is_pool did not match
    range += ctx.rng.rnd(3);
  } else {
    if (isIce(ctx, level, x, y)) {
      range += ctx.rng.rnd(3);
      slide = true;
    }
    if (isGreased(ctx.state, pile.id)) {
      range += ctx.rng.rnd(3);
      slide = true;
    }
  }
  // Mjollnir is magically too heavy to kick
  if (isArt(pile, 'nh:mjollnir')) range = 1;
  // the object has no place to move into
  const nx = x + d.x;
  const ny = y + d.y;
  const rules = cellRules(level, ctx.defs);
  if (!inBounds(level, nx, ny) || !rules.passable[level.cells[cellIndex(level, nx, ny)] ?? 0])
    range = 1;

  // ref: really_kick_object(): the shop the object lies in cares about it
  const shk = findObjowner(ctx, pile, x, y);
  const costly =
    shk !== null && (costlySpot(ctx, x, y) || (costlyAdjacent(ctx, shk, x, y) && !!it.unpaid));

  // "You kick a dagger." (one of the stack)
  const one =
    it.quantity > 1 && !isgold ? { ...pile, c: { ...pile.c, item: { ...it, quantity: 1 } } } : pile;
  say(ctx, 'kick.you_kick_obj', { item: ctx.defs.itemName(ctx.state, one) });

  // stuck in rock or in a closed door: it may come loose onto her square
  if (isObstructedId(terrainIdAt(level, x, y)) || closedDoor(ctx, x, y)) {
    const blind = hasProp(hero(ctx), P.BLINDED);
    const plural = it.quantity > 1 ? '_pl' : '';
    const item = theXname(ctx.state, ctx.defs, pile);
    if (
      (!martial(ctx) && ctx.rng.rn2(20) > attr(ctx).dex) ||
      isObstructedId(terrainIdAt(level, pos.x, pos.y)) ||
      closedDoor(ctx, pos.x, pos.y)
    ) {
      if (blind) say(ctx, 'kick.it_doesnt_come_loose');
      else say(ctx, `kick.doesnt_come_loose${plural}`, { item });
      return ctx.rng.rn2(3) === 0 || martial(ctx);
    }
    if (blind) say(ctx, 'kick.it_comes_loose');
    else say(ctx, `kick.comes_loose${plural}`, { item });
    delete pile.c.pos; // obj_extract_self()
    if (
      costly &&
      (!costlySpot(ctx, pos.x, pos.y) ||
        shopRoomAt(level, pos.x, pos.y) !== shopRoomAt(level, x, y))
    ) {
      if (!it.noCharge) addtobill(ctx, pile, false, false, false);
      else delete it.noCharge; // don't leave no_charge set when outside shop
    }
    if (!flooreffects(ctx, pile, pos.x, pos.y, 'fall')) {
      impactDisturbsZombies(ctx, pile, pos.x, pos.y, true);
      placeOnFloor(ctx, pile.id, level.id, pos.x, pos.y);
    }
    return true;
  }

  // a box gets a chance of breaking open here
  if (ctx.defs.object(pile.def).container?.box === true) {
    const otrp = isBoxTrapped(ctx.state, pile.id);
    if (range < 2) say(ctx, 'kick.thud');
    containerImpactDmg(ctx, pile, x, y, true);
    if (it.locked) {
      if (!ctx.rng.rn2(5) || (martial(ctx) && !ctx.rng.rn2(2))) {
        say(ctx, 'kick.break_open_lock');
        breakchestlock(ctx, pile, false);
        if (otrp) chestTrap(ctx, pile, 'leg', false);
        return true;
      }
    } else if (!ctx.rng.rn2(3) || (martial(ctx) && !ctx.rng.rn2(2))) {
      say(ctx, 'kick.lid_slams');
      setLknown(ctx, pile.id, true);
      if (otrp) chestTrap(ctx, pile, 'leg', false);
      return true;
    }
    if (range < 2) return true;
    // else let it fall through to the next cases...
  }

  // ref: hero_breaks(): fragile objects should not be kicked (breaktest(), with its 1% resistance:
  // potions, eggs, cream pies, melons and glass but gems); breakmsg(), then breakobj() (a shop's
  // goods are charged for, and kicked from outside the shop anger him)
  if (breaktest(ctx, pile)) {
    breakmsg(ctx, pile, !hasProp(hero(ctx), P.BLINDED));
    if (pile.def === EGG) {
      heroBreaksFloorObj(ctx, pile, x, y);
      breakEggs(ctx, pile, true);
      return true;
    }
    // breakobj(): a mirror she breaks costs 2 Luck
    if (pile.def === 'nh:mirror') changeLuck(ctx, -2);
    heroBreaksFloorObj(ctx, pile, x, y);
    ctx.remove(pile.id);
    return true;
  }

  // too heavy to move
  if (range < 2) {
    say(ctx, 'kick.thump');
    return ctx.rng.rn2(3) === 0 || martial(ctx);
  }

  let id = pile.id;
  if (it.quantity > 1) {
    if (!isgold) {
      id = splitStack(ctx, pile.id, 1);
    } else if (ctx.rng.rn2(20) !== 0) {
      // the coins fly off in all directions
      if (!deaf(ctx.state)) say(ctx, 'kick.thwwpingg');
      say(ctx, `kick.coins_scatter.${ctx.rng.rn2(3)}`); // ROLL_FROM(flyingcoinmsg)
      scatter(ctx, x, y, ctx.rng.rnd(3), { visEffects: true, mayHit: true }, pile);
      return true;
    } else if (it.quantity > 300) {
      say(ctx, 'kick.thump');
      return ctx.rng.rn2(3) === 0 || martial(ctx);
    }
  }
  const obj = ctx.state.entities[String(id)];
  if (!obj) return false;
  if (slide && !hasProp(hero(ctx), P.BLINDED)) {
    say(ctx, obj.c.item && obj.c.item.quantity > 1 ? 'kick.whee_pl' : 'kick.whee', {
      item: ctx.defs.itemName(ctx.state, obj),
      surface: surfaceKey(ctx, level, x, y),
    });
  }
  delete obj.c.pos; // obj_extract_self()
  snuffCandle(ctx, obj);

  const { pos: land, mon, shipped } = bhitKicked(ctx, id, { x, y }, dir, range);
  // the object might have fallen down a hole; ship_object() will have taken care of shop billing
  if (shipped) return true;
  if (mon !== null) {
    if (isgold) {
      // ref: dokick.c ghitm(): a monster that does not want gold is woken (and angered) by the
      // blow; greedy monsters catching it are not ported
      wakeup(ctx, mon);
    } else if (thitmonst(ctx, mon, id, { i: 1, n: 1 })) {
      return true; // used up
    }
  }
  // the object lands where it stopped (on the monster's square if one was hit, even a dead one)
  if (!ctx.state.entities[String(id)]) return true;
  let inside = false;
  if (costly && shk !== null) {
    const peaceful = !!ctx.state.entities[String(shk)]?.c.monster?.peaceful;
    if (
      !costlySpot(ctx, land.x, land.y) ||
      shopRoomAt(level, x, y) !== shopRoomAt(level, land.x, land.y)
    ) {
      // kicked from inside shop to somewhere outside shop
      if (isgold) costlyGold(ctx, x, y, obj.c.item?.quantity ?? 0, false);
      else stolenValue(ctx, obj, x, y, peaceful, false);
    } else inside = true; // must be inside shop
  }
  // flooreffects(): water or lava where it lands
  if (flooreffects(ctx, obj, land.x, land.y, 'fall', { thrown: true })) return true;
  if (inside && shk !== null && eshkOf(ctx, shk)) {
    if (obj.c.item?.unpaid) subfrombill(ctx, obj, shk);
    // if billed for contained gold during kick, get a refund now
    const gtg = containedGold(ctx.state, ctx.defs, obj);
    if (gtg > 0) donateGold(ctx, gtg, shk, false);
  }
  impactDisturbsZombies(ctx, obj, land.x, land.y, true);
  placeOnFloor(ctx, id, level.id, land.x, land.y);
  return true;
}

// ---------------------------------------------------------------------------------------------
// monsters

/** ref: include/mondata.h bigmonst() */
const bigmonst = (def: MonsterDef): boolean =>
  def.size === 'large' || def.size === 'huge' || def.size === 'gigantic';

/** ref: include/mondata.h thick_skinned(): M1_THICK_HIDE */
const thickSkinned = (def: MonsterDef): boolean => def.flags.includes('thick_hide');

/**
 * A monster that dodges the kick moves next to the hero. ref: src/mon.c maybe_mnexto() (enexto():
 * the nearest free squares around the hero, without a boulder unless it throws rocks (goodpos()),
 * a random one of the first ring that has any; it must
 * be in her line of sight, and a grid bug not diagonal to where it was). May leave it in place.
 */
function maybeMnexto(ctx: Ctx, monId: EntityId): void {
  const mon = ctx.state.entities[String(monId)];
  const hp = hero(ctx).c.pos;
  const mp = mon?.c.pos;
  if (!mon || !hp || !mp) return;
  const level = getLevel(ctx.state);
  const rules = cellRules(level, ctx.defs);
  const diagok = mon.def !== 'nh:grid_bug';
  const rockthrow = throwsRocks(ctx.defs.monster(mon.def));
  // enexto(): the free squares of the first ring around the hero that has any
  const ring: Pos[] = [];
  for (let r = 1; r < 8 && ring.length === 0; r++) {
    for (let xx = hp.x - r; xx <= hp.x + r; xx++) {
      for (let yy = hp.y - r; yy <= hp.y + r; yy++) {
        if (Math.max(Math.abs(xx - hp.x), Math.abs(yy - hp.y)) !== r) continue;
        if (!inBounds(level, xx, yy)) continue;
        if (!rules.passable[level.cells[cellIndex(level, xx, yy)] ?? 0]) continue;
        // goodpos(): `sobj_at(BOULDER, x, y) && !throws_rocks(mdat)` is no place for it
        if (boulderAt(ctx, level.id, xx, yy) && !rockthrow) continue;
        const there = monsterIdAt(ctx, { x: xx, y: yy }, level.id);
        if (there === null || there === monId) ring.push({ x: xx, y: yy });
      }
    }
  }
  let tries = 20;
  while (ring.length > 0 && tries-- > 0) {
    const cand = ring[ctx.rng.rn2(ring.length)];
    if (
      cand &&
      clearPath(level, rules.opaque, hp.x, hp.y, cand.x, cand.y, blockersOf(ctx, level.id)) &&
      (diagok || cand.x === mp.x || cand.y === mp.y)
    ) {
      if (cand.x !== mp.x || cand.y !== mp.y) {
        const from = { x: mp.x, y: mp.y };
        mp.x = cand.x;
        mp.y = cand.y;
        reindex(ctx.state, ctx.state.entities[String(monId)]);
        ctx.emit({ type: 'moved', id: monId, from, to: { x: cand.x, y: cand.y } });
      }
      return;
    }
  }
}

/**
 * ref: src/dokick.c kickdmg() for a hero who is not polymorphed: kicking boots add 5 and, as
 * martial arts, `rn2(Dex / 2 + 1)` (a kick of more than 1 trains martial arts), and 1 time in 3
 * send a small monster reeling a square back ("The jackal reels from the blow."), onto any trap
 * there; a Knight's or Samurai's conduct is checked (checkCaitiff())
 */
function kickdmg(ctx: Ctx, monId: EntityId, clumsy: boolean, dir: { x: number; y: number }): void {
  const target = ctx.state.entities[String(monId)];
  const mon = target?.c.monster;
  if (!target || !mon || !target.c.pos) return;
  const def = ctx.defs.monster(target.def);
  const a = attr(ctx);
  let dmg = Math.trunc((acurrstr(a.str) + a.dex + a.con) / 15);
  if (uarmf(ctx)?.def === KICKING_BOOTS) dmg += 5;
  if (clumsy) dmg = Math.trunc(dmg / 2); // excessive weight affects Dex, so it affects damage
  if (thickSkinned(def)) dmg = 0; // kicking a dragon or an elephant will not harm it
  // attacking a shade is normally useless (no blessed or silver boots: special_dmgval()); it
  // doesn't exercise skill or abuse alignment or frighten pet, and shades have no passive
  // counterattack
  if (isShade(def)) {
    say(ctx, 'shade.kick_passes');
    return;
  }
  if (mApType(ctx, monId) !== null) seemimic(ctx, monId); // ref: kickdmg()
  checkCaitiff(ctx, target);
  // "squeeze some guilt feelings...": a kicked pet is abused and runs off
  if (mon.tame) {
    abuseDog(ctx, monId);
    if (mon.tame) monflee(ctx, monId, dmg ? ctx.rng.rnd(dmg) : 1, false, false);
    else stopFleeing(ctx, monId);
  }
  let kickSkill = false;
  if (dmg > 0) {
    // convert potential damage to actual damage
    dmg = ctx.rng.rnd(dmg);
    if (martial(ctx)) {
      if (dmg > 1) kickSkill = true; // P_MARTIAL_ARTS
      dmg += ctx.rng.rn2(Math.trunc(a.dex / 2) + 1);
    }
    // a good kick exercises your dex
    exercise(ctx, 'dex', true);
  }
  // boots: `dmg += uarmf->spe`
  const boots = inventoryOf(ctx.state, ctx.state.playerId).find(
    (o) => o.c.item?.equipped === 'boots',
  );
  dmg += boots?.c.item?.spe ?? 0;
  dmg += ringBonus(ctx.state, 'nh:ring_of_increase_damage'); // add ring(s) of increase damage
  const snap: PassiveTarget = {
    id: monId,
    def,
    level: mon.level,
    pos: { ...target.c.pos },
    mcan: isCancelled(ctx, monId),
  };
  const hp = target.c.hp;
  if (dmg > 0 && hp) hp.cur -= dmg;
  let trapkilled = false;
  if (
    hp &&
    hp.cur >= 1 &&
    martial(ctx) &&
    !bigmonst(def) &&
    ctx.rng.rn2(3) === 0 &&
    !isFrozen(ctx, monId) &&
    ustuck(ctx) !== monId &&
    !isMtrapped(ctx, monId)
  ) {
    // see if the monster has a place to move into
    const p = target.c.pos;
    const to = { level: p.level, x: p.x + dir.x, y: p.y + dir.y };
    if (reelGoodpos(ctx, target, to)) {
      say(ctx, 'kick.reels', { mon: monNam(ctx, target) });
      const from = { x: p.x, y: p.y };
      target.c.pos = to;
      reindex(ctx.state, target);
      ctx.emit({ type: 'moved', id: monId, from, to: { x: to.x, y: to.y } });
      if (mintrap(ctx, monId) === 'killed') trapkilled = true;
    }
  }
  const dead = !hp || hp.cur < 1 || !ctx.state.entities[String(monId)]?.c.monster;
  // ref: passive(mon, uarmf, TRUE, !DEADMONSTER(mon), AT_KICK, FALSE)
  passive(ctx, snap, true, !dead, uarmf(ctx), 'kick');
  if (dead && !trapkilled) {
    // ref: src/mon.c killed() -> xkilled(): "You kill/destroy it!"
    say(ctx, nonlivingDef(def) ? 'combat.you_destroy' : 'combat.you_kill', {
      mon: monNam(ctx, target),
    });
    monsterDied(ctx, monId, true);
    // life-saved: no experience
    if (!ctx.state.entities[String(monId)]?.c.monster)
      gainExperience(ctx, ctx.state.playerId, experienceFor(def, mon.level, ctx.state));
  }
  // may bring up a dialog, so put this after all messages: exercise proficiency
  if (kickSkill) useSkill(ctx, BARE_HANDED, 1);
}

/**
 * goodpos() for a monster sent reeling: a square in bounds it could stand on, with no other
 * creature and no boulder (unless it throws rocks). ref: src/teleport.c goodpos()
 */
function reelGoodpos(ctx: Ctx, mon: Entity, p: { level: string; x: number; y: number }): boolean {
  const level = getLevel(ctx.state, p.level);
  if (!inBounds(level, p.x, p.y)) return false;
  if (!cellRules(level, ctx.defs).passable[level.cells[cellIndex(level, p.x, p.y)] ?? 0])
    return false;
  const hp = hero(ctx).c.pos;
  if (hp && hp.level === p.level && hp.x === p.x && hp.y === p.y) return false;
  if (monsterIdAt(ctx, { x: p.x, y: p.y }, p.level) !== null) return false;
  return !boulderAt(ctx, p.level, p.x, p.y) || throwsRocks(ctx.defs.monster(mon.def));
}

/**
 * ref: src/dokick.c kick_monster(): the monster is angered; a heavily loaded hero may do no damage
 * or kick clumsily; a quick, able monster may block the kick or jump out of the way; otherwise
 * kickdmg(). (There is no to-hit roll.)
 */
function kickMonster(ctx: Ctx, monId: EntityId, x: number, y: number): void {
  const target = ctx.state.entities[String(monId)];
  const mon = target?.c.monster;
  if (!target || !mon) return;
  const def = ctx.defs.monster(target.def);
  let name = monNam(ctx, target);
  const snap: PassiveTarget | null = target.c.pos
    ? { id: monId, def, level: mon.level, pos: { ...target.c.pos }, mcan: isCancelled(ctx, monId) }
    : null;
  const passiveMiss = (): void => {
    if (snap) passive(ctx, snap, false, true, uarmf(ctx), 'kick');
  };
  // anger target even if wild miss will occur
  setmangry(ctx, monId, true);

  if (
    levitating(ctx) &&
    ctx.rng.rn2(3) === 0 &&
    def.size === 'tiny' && // verysmall()
    !def.flags.includes('fly')
  ) {
    say(ctx, 'kick.miss_wildly');
    exercise(ctx, 'dex', false);
    passiveMiss();
    return;
  }

  // reveal hidden target even if kick ends up missing (note: being hidden doesn't affect chance
  // to hit so neither does this reveal)
  const kap = mApType(ctx, monId);
  if (isUndetected(ctx, monId) || (kap !== null && kap !== 'monster')) {
    if (kap !== null) seemimic(ctx, monId);
    setUndetected(ctx, monId, false);
    if (!canSpotMon(ctx, target)) mapInvisible(ctx, x, y);
    if (canSpotMon(ctx, target)) say(ctx, 'hide.there_is_here', { mon: monNam(ctx, target) });
    else say(ctx, 'hide.something_hidden_here');
    name = monNam(ctx, target);
  }

  // Kick attacks by kicking monsters are normal attacks, not special: a polymorphed hero with
  // kicks makes all of them, each with its own roll
  const form = heroForm(ctx);
  if (form?.attacks.some((a) => a.at === 'kick')) {
    const tmp = findRollToHit(ctx, monId, 'kick', null);
    for (const uattk of form.attacks) {
      // first of two kicks might have provoked counterattack that has incapacitated the hero
      // (ie, floating eye)
      if (hero(ctx).c.helpless || ctx.state.gameOver) break;
      // we only care about kicking attacks here
      if (uattk.at !== 'kick') continue;
      const kickdieroll = ctx.rng.rnd(20);
      const cur = ctx.state.entities[String(monId)];
      if (!cur?.c.monster) break;
      // (no blessed or silver boots: special_dmgval()) doesn't matter whether it would have hit
      // or missed, and shades have no passive counterattack
      if (isShade(def)) {
        say(ctx, 'shade.your_kick', { mon: monNam(ctx, cur) });
        break; // skip any additional kicks
      } else if (tmp > kickdieroll) {
        say(ctx, 'kick.you_kick_mon', { mon: monNam(ctx, cur) });
        const sum = damageum(ctx, cur, uattk, 0);
        if (snap)
          passive(ctx, snap, sum !== M_ATTK.MISS, !(sum & M_ATTK.DEF_DIED), uarmf(ctx), 'kick');
        if (sum & M_ATTK.DEF_DIED) break; // Defender died
      } else {
        missum(ctx, monId, uattk);
        passiveMiss();
      }
    }
    return;
  }

  // ref: "What the following confusing if statements mean": over 70% of capacity
  const i = -invWeight(ctx.state, ctx.defs, ctx.state.playerId);
  const j = weightCap(ctx.state, ctx.defs, ctx.state.playerId);
  let clumsy = false;
  let doit = false;
  if (i < Math.trunc((j * 3) / 10)) {
    if (ctx.rng.rn2(i < Math.trunc(j / 10) ? 2 : i < Math.trunc(j / 5) ? 3 : 4) === 0) {
      if (martial(ctx))
        doit = true; // goto doit
      else {
        say(ctx, 'kick.clumsy_no_damage');
        passiveMiss();
        return;
      }
    }
    if (doit) {
      // skips the clumsiness checks
    } else if (i < Math.trunc(j / 10)) clumsy = true;
    else if (ctx.rng.rn2(i < Math.trunc(j / 5) ? 2 : 3) === 0) clumsy = true;
  }
  // (bulky body armor would also make the kick clumsy: no armor is oc_bulky here)
  if (!doit && heroHas(ctx.state, P.FUMBLING)) clumsy = true;

  say(ctx, 'kick.you_kick_mon', { mon: name });
  if (
    ctx.rng.rn2(clumsy ? 3 : 4) === 0 &&
    (clumsy || !bigmonst(def)) &&
    mcansee(ctx, monId) &&
    !isMtrapped(ctx, monId) &&
    !thickSkinned(def) &&
    def.glyph.ch !== ';' && // S_EEL
    !def.flags.includes('noeyes') &&
    !isFrozen(ctx, monId) && // mcanmove
    !isMStunned(ctx, monId) &&
    !isMConfused(ctx, monId) &&
    !mon.asleep &&
    def.speed >= 12
  ) {
    if (!nohands(def) && ctx.rng.rn2(martial(ctx) ? 5 : 3) === 0) {
      say(ctx, clumsy ? 'kick.blocks_clumsy' : 'kick.blocks', { mon: name });
      passiveMiss();
      return;
    }
    maybeMnexto(ctx, monId);
    const at = ctx.state.entities[String(monId)]?.c.pos;
    if (at && (at.x !== x || at.y !== y)) {
      const verb = def.flags.includes('fly')
        ? 'swoops'
        : def.flags.includes('nolimbs')
          ? 'slides'
          : 'jumps';
      say(ctx, 'kick.evades', {
        mon: name,
        verb: { key: `kick.verb.${verb}` },
        how: { key: clumsy ? 'kick.easily' : 'kick.nimbly' },
        kick: { key: clumsy ? 'kick.clumsy_kick' : 'kick.kick' },
      });
      passiveMiss();
      return;
    }
  }
  const hp = hero(ctx).c.pos;
  kickdmg(ctx, monId, clumsy, hp ? { x: x - hp.x, y: y - hp.y } : { x: 0, y: 0 });
}

// ---------------------------------------------------------------------------------------------
// the command

/**
 * The first checks of dokick(), before the steed's: a form with no legs or a tiny one cannot
 * kick (no time passes). ref: src/dokick.c dokick()
 */
function formCanKick(ctx: Ctx): boolean {
  const form = heroForm(ctx);
  if (form && (nolimbs(form) || slithy(form))) {
    say(ctx, 'kick.no_legs');
    return false;
  }
  if (form && verysmall(form)) {
    say(ctx, 'kick.too_small');
    return false;
  }
  return true;
}

/**
 * The checks at the top of dokick() after the steed's; false means the hero cannot kick (no time
 * passes). ref: src/dokick.c dokick(): wounded legs, `near_capacity() > SLT_ENCUMBER`, a lizard
 * form, a bear trap
 */
function canKick(ctx: Ctx): boolean {
  const form = heroForm(ctx);
  if (hasProp(hero(ctx), P.WOUNDED_LEGS)) {
    say(ctx, 'kick.legs_no_shape');
    return false;
  }
  if (nearCapacity(ctx.state, ctx.defs, ctx.state.playerId) > SLT_ENCUMBER) {
    say(ctx, 'kick.too_heavy');
    return false;
  }
  if (form?.glyph.ch === ':') {
    // S_LIZARD
    say(ctx, 'kick.legs_ineffective');
    return false;
  }
  // ref: dokick(): `u.utrap` TT_PIT -> "There's not enough room to kick down here.",
  // TT_BEARTRAP -> "You can't move your leg!"
  const u = utrap(ctx);
  if (u) {
    say(ctx, u.type === 'pit' ? 'kick.no_room_pit' : 'kick.cant_move_leg');
    return false;
  }
  // ref: dokick(): squeezed onto a boulder
  const pos = hero(ctx).c.pos;
  if (pos && boulderAt(ctx, pos.level, pos.x, pos.y)) {
    say(ctx, 'kick.no_room');
    return false;
  }
  return true;
}

/** ref: src/dokick.c dokick() after the direction is known; `confirmed` skips the peaceful query */
function kickDir(ctx: Ctx, dir: Dir, confirmed: boolean): number {
  const pos = hero(ctx).c.pos;
  if (!pos) return 0;
  const level = getLevel(ctx.state, pos.level);
  const d = DIRS[dir];
  const x = pos.x + d.x;
  const y = pos.y + d.y;
  // "doors can be opened while levitating, so they must be reachable for bracing purposes"
  if (levitating(ctx)) {
    const xx = pos.x - d.x;
    const yy = pos.y - d.y;
    if (inBounds(level, xx, yy)) {
      const id = terrainIdAt(level, xx, yy);
      if (!isObstructedId(id) && (id === undefined || ctx.defs.terrain(id).door === undefined)) {
        say(ctx, 'kick.no_brace');
        return 0;
      }
    }
  }
  // KMH -- Kicking boots always succeed
  const a = attr(ctx);
  const avrg =
    uarmf(ctx)?.def === KICKING_BOOTS ? 99 : Math.trunc((acurrstr(a.str) + a.dex + a.con) / 3);

  const mtmp = inBounds(level, x, y) ? monsterIdAt(ctx, { x, y }, pos.level) : null;
  if (mtmp !== null) {
    // ref: maybe_kick_monster(): attack_checks() and overexertion()
    if (!confirmed && needsAttackConfirm(ctx, mtmp)) {
      askReallyAttack(ctx, mtmp, KICK_ID, { step: 'confirm', dir });
      return 0;
    }
    gethungry(ctx);
    if (hero(ctx).c.helpless || ctx.state.gameOver) return NORMAL_SPEED;
  }

  wakeNearto(ctx, pos.x, pos.y, (hero(ctx).c.experience?.level ?? 1) * 20);
  uWipeEngr(ctx, 2); // ref: dokick()
  if (!inBounds(level, x, y)) {
    kickOuch(ctx, x, y, 'nothing');
    return NORMAL_SPEED;
  }
  if (mtmp !== null) {
    const kicked = ctx.state.entities[String(mtmp)];
    const mweight = kicked ? ctx.defs.monster(kicked.def).weight : 0; // mdat->cwt
    kickMonster(ctx, mtmp, x, y);
    if (ctx.state.gameOver) return NORMAL_SPEED;
    // ref: dokick(): "see comment in attack_checks()": an unseen monster that lives on and did
    // not evade the kick is remembered as `I`
    const m = ctx.state.entities[String(mtmp)];
    const mp = m?.c.pos;
    if (
      m?.c.monster &&
      mp &&
      !canSpotMon(ctx, m) &&
      mp.x === x &&
      mp.y === y &&
      !markedUnseen(ctx, x, y) &&
      !engulfingU(ctx, mtmp)
    )
      mapInvisible(ctx, x, y);
    // recoil if floating: 3 * its weight / (her form's weight + what she carries)
    if (isAirLevel(ctx.state) || levitating(ctx)) {
      const h = hero(ctx);
      let range =
        youmonstData(ctx).weight +
        (weightCap(ctx.state, ctx.defs, h.id) + invWeight(ctx.state, ctx.defs, h.id));
      if (range < 1) range = 1; // divide by zero avoidance
      range = Math.trunc((3 * mweight) / range);
      if (range < 1) range = 1;
      hurtle(ctx, -d.x, -d.y, range, true);
    }
    return NORMAL_SPEED;
  }
  unmapInvisible(ctx, x, y); // ref: dokick(): nothing there
  // monsters, pools, objects, non-doors, doors -- in that order
  const pile = itemsAt(ctx.defs, ctx.state, level.id, x, y);
  const top = pile[0];
  // floating, only a boulder's top is in reach (`!Levitation || sobj_at(BOULDER, x, y)`)
  if (
    top &&
    (!levitating(ctx) ||
      isAirLevel(ctx.state) ||
      isWaterLevel(ctx.state) ||
      pile.some((e) => e.def === BOULDER))
  ) {
    // kickstr(): killer_xname() of the top object; only a boulder gets its own name here
    if (reallyKickObject(ctx, top, x, y, dir)) {
      if (isAirLevel(ctx.state) && !ctx.state.gameOver) hurtle(ctx, -d.x, -d.y, 1, true); // assume it's light
    } else kickOuch(ctx, x, y, top.def === BOULDER ? 'boulder' : 'object');
    return NORMAL_SPEED;
  }
  if (terrainAt(ctx, x, y).door !== undefined) kickDoor(ctx, x, y, avrg);
  else kickNondoor(ctx, x, y, avrg);
  return NORMAL_SPEED;
}

/** getdir(): an impaired hero kicks in a random direction. ref: src/cmd.c getdir() -> confdir() */
const getdirKick = (ctx: Ctx, dir: Dir): number => kickDir(ctx, getdirImpaired(ctx, dir), false);

/**
 * Riding, #kick kicks the steed: "You kick the pony.", then kick_steed() (one turn).
 * ref: src/dokick.c dokick() (`else if (u.usteed)`)
 */
function kickYourSteed(ctx: Ctx): number {
  const steed = uSteed(ctx.state);
  if (!steed) return 0;
  say(ctx, 'kick.steed', { mon: monNam(ctx, steed) });
  kickSteed(ctx);
  return NORMAL_SPEED;
}

const steedArg = (action: PlayerAction): boolean =>
  action.type === 'mod' && (action.args as { steed?: unknown } | undefined)?.steed === true;

const dirArg = (action: PlayerAction): Dir | null => {
  if (action.type !== 'mod') return null;
  const a = action.args as { dir?: unknown } | undefined;
  return DIR_LIST.find((d) => d === a?.dir) ?? null;
};

/** The remembered terrain next to her that has its own "Kick the ..." offer. */
const KICK_OFFERS: Readonly<Record<DefId, string>> = {
  [T.door_closed]: 'action.nh:kick_door',
  [T.sink]: 'action.nh:kick_sink',
  [T.fountain]: 'action.nh:kick_fountain',
  [T.grave]: 'action.nh:kick_grave',
  [T.iron_bars]: 'action.nh:kick_bars',
  [T.tree]: 'action.nh:kick_tree',
};

// ref: src/dokick.c dokick(), the #kick command (^D)
const kick: ActionDef = {
  id: KICK_ID,
  labelKey: 'action.nh:kick',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    // riding, #kick only kicks the steed (m28 Q5): "Kick your steed" on herself, nothing else
    if (riding(ctx.state))
      return target.kind === 'self'
        ? [
            {
              action: { type: 'mod', action: KICK_ID, args: { steed: true } },
              labelKey: 'action.nh:kick_steed',
            },
          ]
        : [];
    if (target.kind === 'self')
      return [{ action: { type: 'mod', action: KICK_ID }, labelKey: 'action.nh:kick' }];
    if (target.kind !== 'cell') return [];
    const pos = hero(ctx).c.pos;
    if (!pos) return [];
    const dx = target.pos.x - pos.x;
    const dy = target.pos.y - pos.y;
    const dir = DIR_LIST.find((k) => DIRS[k].x === dx && DIRS[k].y === dy);
    if (!dir) return [];
    // a closed (or locked: it looks the same) door, a sink, a fountain, a grave, iron bars or a
    // tree the hero knows of
    const known = ctx.query.describe(target.pos).terrain;
    const labelKey = known ? KICK_OFFERS[known] : undefined;
    if (labelKey === undefined) return [];
    return [{ action: { type: 'mod', action: KICK_ID, args: { dir } }, labelKey }];
  },
  perform(ctx, action) {
    if (!formCanKick(ctx)) return 0;
    if (riding(ctx.state)) {
      // the offer stands for the answer "y"; the command asks "Kick your steed?"
      if (steedArg(action)) return kickYourSteed(ctx);
      ctx.ask(
        { id: 'kick-steed', kind: 'yn', key: 'kick.steed_confirm', cancellable: true },
        KICK_ID,
        { step: 'steed' },
      );
      return 0;
    }
    if (!canKick(ctx)) return 0;
    const dir = dirArg(action);
    if (dir) return getdirKick(ctx, dir);
    ctx.ask(
      {
        id: 'kick-direction',
        kind: 'direction',
        key: 'kick.direction',
        options: DIRECTION_OPTIONS,
      },
      KICK_ID,
      { step: 'dir' },
    );
    return 0;
  },
  answer(ctx, value: Json, raw: Json) {
    const step = (raw as { step?: unknown } | null)?.step;
    // "Kick your steed?": no means no time (ECMD_OK)
    if (step === 'steed') return value === true && riding(ctx.state) ? kickYourSteed(ctx) : 0;
    // m33: autounlock's "Kick it?" at a locked door: yes is the #kick in that direction
    // (ref: src/lock.c doopen_indir() cmdq_add_ec(CQ_CANNED, dokick), cmdq_add_dir())
    if (step === 'auto') {
      const dir = DIR_LIST.find((d) => d === (raw as { dir?: unknown }).dir);
      if (value !== true || !dir || !formCanKick(ctx) || !canKick(ctx)) return 0;
      return getdirKick(ctx, dir);
    }
    if (step === 'confirm') {
      const dir = DIR_LIST.find((d) => d === (raw as { dir?: unknown }).dir);
      // declining the query costs nothing (context.move = 0)
      return value === true && dir ? kickDir(ctx, dir, true) : 0;
    }
    const dir = DIR_LIST.find((d) => d === value);
    if (!dir) return 0; // cancelled (ECMD_CANCEL)
    return getdirKick(ctx, dir);
  },
};

export const KICK_ACTIONS: readonly ActionDef[] = [kick];

/** Heals the leg's encumbrance message once the timer has run out (src/do.c heal_legs()). */
export function registerKick(api: ModApi): void {
  api.on('endOfTurn', (ctx) => {
    const d = nhData(ctx) as unknown as { legsHurt?: boolean };
    if (d.legsHurt && !hasProp(hero(ctx), P.WOUNDED_LEGS)) {
      d.legsHurt = false;
      encumberMsg(ctx);
    }
  });
}
