// Digging with the wand of digging (across the level through rock, walls and doors, down: a hole
// she falls through, or a pit where the floor is hard; up: a rock falls on her head) and with a
// pick-axe or mattock (the dig occupation, sideways or down), and the Watch seeing her do it in
// town.
// ref: src/dig.c zap_dig(), dighole(), digactualhole(), dig_check(), furniture_handled(),
// use_pick_axe(), use_pick_axe2(), dig(), dig_typ(), pick_can_reach(), digcheck_fail_message(),
// watch_dig() (in watch.ts); src/hack.c may_dig(); src/do_name.c surface(); src/dungeon.c
// Can_dig_down() (levelflags.ts)
//
// From inside a pit a lateral zap digs one adjacent pit and links the two (conjoined pits), and a
// swing at a pit next to hers clears the debris between them.
// ref: src/dig.c adj_pit_checks()
//
// In a shop, walls and doors dug and holes or pits made are damage its keeper wants paid for and
// repairs (add_damage(), pay_for_damage(), shopdig(): shopdamage.ts, shkpay.ts).
// Axes chop doors and trees (dig_typ(); "You cut down the tree.", its fruit 1 time in 5 and an
// elf's or Ranger's guilt), and digging down into a grave digs it up (dig_up_grave(): a corpse, a
// zombie or a mummy, the grave robber's guilt) (m26 step 6).
// Digging a pit or hole unearths what lies buried there (maketrap(); "something unearthed": what
// is here), and magical digging buries a land mine or bear trap first (cnv_trap_obj()) (m30).
// Not ported (DEVIATIONS "Digging"): statue traps, liquid flowing into
// a pit dug sideways (zap_dig()'s pit_flow()),
// the air/water and Earth levels, engulfing, leashed pets, Flying (no source yet), and pits
// or holes in doorways (core keeps traps on plain floor: "The doorway here is too hard to dig
// in.").
import { isHighAltar } from './highaltar';
import { impactDrop } from './shipobj';
import { destroyDrawbridge } from './dbridge';
import { uinwater } from './uinwater';
import {
  findDrawbridge,
  isDbWall,
  isDrawbridgeWall,
  isLoweredSpan,
  isRaisedSpan,
  setDrawbridgeUnder,
} from './dbstate';
import { setFeatureTerrain } from './levelfeat';
import { fillholetyp, liquidFlow } from './liquidflow';
import { cnvTrapObj } from './untrap';
import { isLava, isPoolOrLava } from './liquid';
import { mAt } from './wormstate';
import {
  DIRS,
  DIR_LIST,
  NORMAL_SPEED,
  getLevel,
  getPlayer,
  inBounds,
  inTown,
  inventoryOf,
  isPlainFloor,
  isVisible,
  itemsAt,
  cellIndex,
  rnl,
  trapAt,
  levelIdFor,
  type ActionDef,
  type Ctx,
  type Dir,
  type Entity,
  type Level,
  type Msg,
  type Offer,
  type PlayerAction,
  type PromptOption,
  type Trap,
} from '@nh/core';
import { uhimKey } from './gender';
import { doAttack } from './actions';
import { digests, isSwallowed, isWhirly, uswallow } from './engulfstate';
import { expels } from './engulf';
import { doorTrapped } from './btrapstate';
import { bTrapped, blowDoor } from './btrapped';
import { ROCK, boulderAt, fractureRock } from './boulder';
import { breakStatue } from './statue';
import { statueAt } from './statuestate';
import { abonU, dbonU } from './combat';
import { DIG_ID, diggingOf, setDigging, stopDigging, type Digging } from './digstate';
import { dmgvalSized } from './dmgval';
import { monsterNearby } from './eat';
import { eshkOf, inAnyShop, uShops } from './eshk';
import { explode } from './explode';
import {
  FTN_WARNED,
  breaksink,
  dogushforth,
  dryup,
  fountainBits,
  setFountainBits,
} from './fountain';
import { setThroneLooted } from './thronestate';
import { confdir, uMaybeImpaired, ustuck } from './hackmove';
import { nextToU } from './leashstate';
import { losehp } from './hp';
import { dropx, lookHere, welded, wieldTool } from './itemactions';
import { mksobj, placeOnFloor } from './items';
import { greatestErosion } from './material';
import { xnameOf } from './objnam';
import {
  canDigDown,
  cavernous,
  isAirLevel,
  isEarthLevel,
  isWaterLevel,
  levelFlags,
  nonDiggable,
} from './levelflags';
import { undestroyableTrap } from './invocation';
import { isAxe, isPick, mayDig, wallDugTo } from './mdig';
import { migrateToLevel } from './migrate';
import { whichArmor } from './mongear';
import { wakeNearto } from './noise';
import { canSpotMon, monNam } from './perception';
import { uSteed } from './steedstate';
import { P, hasProp, heroHas, ringBonus } from './props';
import { setWoundedLegs } from './legs';
import { ceilingKey, hardHelmet } from './read';
import { makeAngryShk } from './shk';
import { payForDamage, shopdig, type DmgStr } from './shkpay';
import {
  SHOP_DOOR_COST,
  SHOP_HOLE_COST,
  SHOP_PIT_COST,
  SHOP_WALL_COST,
  addDamage,
} from './shopdamage';
import { acurrstr } from './stats';
import { maybeFinishSokoban } from './sokoban';
import {
  T,
  isObstructedId,
  isSdoorId,
  isStwallId,
  isWallId,
  setTerrain,
  surfaceKey,
  terrainIdAt,
} from './terrain';
import {
  TRAP,
  dotrap,
  fallToLevel,
  isHole,
  isMagicalTrap,
  isPit,
  maketrap,
  mintrap,
  rlocMon,
  setTrapData,
} from './trap';
import { makemon, mkclass } from './generation';
import {
  clearConjoinedPits,
  conjoinedPits,
  joinPits,
  levitating,
  setUtrap,
  uInAir,
  uInPit,
  utrap,
  xytodir,
} from './trapstate';
import { watchDig } from './watch';
import { buriedBallToPunishment } from './ball';
import { nomulNow } from './hunger';
import { raceIs, roleIs } from './urole';
import { exercise } from './exercise';
import { adjalign, luckOf, uState } from './luck';
import { levelDifficulty } from './levdiff';
import { mkTtObject } from './zoo';
import { TAINT_AGE } from './corpses';
import { delEngrAt, uWipeEngr } from './engr';
import { clearGraveFlags, graveEmpty } from './grave';
import { rndTreefruitAt } from './mkobj';
import { setTreeBits } from './treestate';

export { surfaceKey, DIG_ID, isAxe, isPick, mayDig };

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const hero = (ctx: Pick<Ctx, 'state'>): Entity => getPlayer(ctx.state);

function heroPos(ctx: Ctx): { level: string; x: number; y: number } {
  const p = hero(ctx).c.pos;
  if (!p) throw new Error('The hero is nowhere');
  return p;
}

const blind = (ctx: Ctx): boolean => hasProp(hero(ctx), P.BLINDED);

const cansee = (ctx: Ctx, level: Level, x: number, y: number): boolean =>
  level.id === ctx.state.currentLevel && isVisible(ctx.state, cellIndex(level, x, y));

const isAltarId = (id: string | undefined): boolean => id?.startsWith('nh:altar_') === true;

/** The living monster at (x, y) of `level`, or null. ref: m_at() */
function monAt(ctx: Ctx, level: Level, x: number, y: number): Entity | null {
  return mAt(ctx.state, level.id, x, y); // a worm's tail square holds the worm
}

/** The trap is gone; Sokoban may be solved. ref: src/trap.c delfloortrap() */
function delfloortrap(ctx: Ctx, levelId: string, t: Trap | undefined): void {
  if (!t) return;
  clearConjoinedPits(getLevel(ctx.state, levelId), t); // deltrap()
  ctx.removeTrap(levelId, { x: t.x, y: t.y });
  maybeFinishSokoban(ctx, levelId);
}

/**
 * Fountains, sinks and drawbridges take the dig themselves: a fountain gushes and dries up
 * (warned or not), a sink breaks into a fountain, a lowered drawbridge or its portcullis is
 * destroyed. True when handled. ref: src/dig.c furniture_handled()
 */
function furnitureHandled(ctx: Ctx, level: Level, x: number, y: number, byHero: boolean): boolean {
  const id = terrainIdAt(level, x, y);
  if (id === T.fountain) {
    dogushforth(ctx, false);
    setFountainBits(ctx, level.id, x, y, fountainBits(ctx.state, level.id, x, y) | FTN_WARNED);
    dryup(ctx, x, y, byHero);
    return true;
  }
  if (id === T.sink) {
    breaksink(ctx, x, y);
    return true;
  }
  if (isLoweredSpan(level, x, y) || isDrawbridgeWall(ctx, level, x, y) !== null) {
    // if under the portcullis, the bridge is adjacent
    const db = findDrawbridge(ctx, level, x, y);
    if (db) destroyDrawbridge(ctx, db.x, db.y);
    return true;
  }
  return false;
}

/** ref: grounded(): neither flying, floating nor clinging (every level has a ceiling here) */
const grounded = (ctx: Ctx, mon: Entity): boolean => {
  const f = ctx.defs.monster(mon.def).flags;
  return !f.includes('fly') && !f.includes('float') && !f.includes('cling');
};

/** The top object's id at (x, y) (C's `level.objects[x][y]`), or null. */
const topObjId = (ctx: Ctx, levelId: string, x: number, y: number): number | null =>
  itemsAt(ctx.defs, ctx.state, levelId, x, y)[0]?.id ?? null;

/**
 * A pit or hole appears at (x, y) of the hero's level, dug by the hero (`byHero`: BY_YOU) or by
 * her broken wand (BY_OBJECT): either way she is to blame (the trap is hers, `madeby_u`, and a
 * shop's damage is hers to pay for). A pit holds her `rn1(4, 2)` turns or traps the monster
 * there; through a hole she falls to the next level (in a shop the keeper may grab her pack
 * first), and a monster there drops to it. ref: src/dig.c digactualhole() (BY_YOU, BY_OBJECT)
 */
export function digactualhole(
  ctx: Ctx,
  x: number,
  y: number,
  byHero: boolean,
  kind: 'pit' | 'hole',
): void {
  const level = getLevel(ctx.state);
  const hp = heroPos(ctx);
  const atU = hp.x === x && hp.y === y;
  const mon = atU ? null : monAt(ctx, level, x, y);
  if (furnitureHandled(ctx, level, x, y, byHero)) return;
  // ref: "digactualhole: can't dig %s on this level."
  if (kind === 'hole' && !canDigDown(ctx, level)) kind = 'pit';
  const oldId = terrainIdAt(level, x, y);
  // IS_FURNITURE(): a grave's pit is dug in the floor ("ground" on the Plane of Earth)
  const surface =
    oldId === T.grave
      ? isEarthLevel(ctx.state, level)
        ? '@surface.ground'
        : '@surface.floor'
      : surfaceKey(ctx, level, x, y);
  // BY_OBJECT means the hero broke a wand, so blame her for it (both callers are hers)
  const herosFault = true;
  const oldDoor = oldId !== undefined && ctx.defs.terrain(oldId).door !== undefined;
  const shopdoor = oldDoor && inAnyShop(level, x, y);
  // maketrap(): schedule the repair of a shop's door or wall (hers to pay for; a hole in the
  // floor is maketrap()'s own)
  if (inAnyShop(level, x, y) && (oldDoor || isWallId(oldId))) addDamage(ctx, x, y, SHOP_HOLE_COST);
  // maketrap(): a door or doorway becomes floor, rock a corridor, a wall a doorway (floor on
  // maze levels, corridor on cavernous ones); only a broken wand of digging reaches these
  if (
    oldId !== undefined &&
    (ctx.defs.terrain(oldId).door !== undefined || isAltarId(oldId) || oldId === T.throne)
  ) {
    setTerrain(level, x, y, T.floor);
    setThroneLooted(ctx, level.id, x, y, false); // clear_flags
  } else if (oldId === T.grave) {
    // IS_ROOM(): the grave becomes floor (dig_up_grave() follows when she dug down into it)
    setTerrain(level, x, y, T.floor);
    clearGraveFlags(ctx, level, x, y); // lev->flags = 0
  } else if (oldId === T.stone || oldId === T.scorr) setTerrain(level, x, y, T.corr);
  else if (isWallId(oldId) || isSdoorId(oldId))
    setTerrain(level, x, y, wallDugTo(ctx, level, x, y));
  // maketrap() refuses the stairs; core keeps traps off doorways (the dug wall stays one, pitless)
  if (!isPlainFloor(ctx.defs, level, x, y)) return;
  const oldobjs = topObjId(ctx, level.id, x, y);
  const t = maketrap(ctx, level.id, x, y, kind === 'pit' ? TRAP.pit : TRAP.hole);
  if (herosFault) setTrapData(t, { madeby_u: true });
  // tseen = 0, then seetrap() if seen or feeltrap() when she dug it
  t.seen = byHero || cansee(ctx, level, x, y);
  const trap = `@${t.def}`;
  if (byHero) {
    if (!atU) say(ctx, 'dig.dig_adjacent', { trap });
    else say(ctx, kind === 'hole' ? 'dig.dig_hole' : 'dig.dig_pit', { surface });
  } else if (cansee(ctx, level, x, y)) {
    say(ctx, isStwallId(oldId) ? 'dig.crumbles' : 'dig.appears', { surface, trap });
  }
  if (kind === 'pit') {
    if (shopdoor && herosFault) payForDamage(ctx, 'ruin', false);
    else if (inAnyShop(level, x, y)) addDamage(ctx, x, y, herosFault ? SHOP_PIT_COST : 0);
    if (byHero) wakeNearto(ctx, hp.x, hp.y, (hero(ctx).c.experience?.level ?? 1) * 20); // wake_nearby()
    if (atU) {
      // wont_fall: a floating or flying hero stays above the pit (reset_utrap(TRUE))
      if (!uInAir(ctx))
        setUtrap(ctx, ctx.rng.rn2(4) + 2, 'pit'); // rn1(4, 2)
      else setUtrap(ctx, 0, 'pit');
      // something unearthed: pickup(1) (autopickup is off: what is here)
      if (oldobjs !== topObjId(ctx, level.id, x, y)) lookHere(ctx);
    } else if (mon) {
      const f = ctx.defs.monster(mon.def).flags;
      if (f.includes('fly') || f.includes('float')) {
        if (canSpotMon(ctx, mon))
          say(ctx, f.includes('fly') ? 'dig.mon_flies_over' : 'dig.mon_floats_over', {
            mon: monNam(ctx, mon),
          });
      } else mintrap(ctx, mon.id);
    }
    return;
  }
  // the objects on the square after maketrap() (C's `newobjs`)
  const newobjs = topObjId(ctx, level.id, x, y);
  if (atU) {
    // a hero held by a monster, or floating or flying (wont_fall), does not fall, nor one a
    // leashed pet that can't fall right now jerks back; floor objects get a chance of falling
    // down (when she falls, fallToLevel() sends them with her)
    let wontFall = uInAir(ctx);
    if (ustuck(ctx) === null && !wontFall && !nextToU(ctx)) {
      say(ctx, 'leash.jerked_back');
      wontFall = true;
    }
    if (ustuck(ctx) !== null || wontFall) {
      if (newobjs !== null) impactDrop(ctx, null, x, y);
      // something unearthed: pickup(1) (autopickup is off: what is here)
      if (oldobjs !== newobjs) lookHere(ctx);
      if (shopdoor && herosFault) payForDamage(ctx, 'ruin', false);
      return;
    }
    if (uShops(ctx).length > 0 && herosFault)
      shopdig(ctx, true); // shk might snatch pack
    else payForDamage(ctx, 'dig into', true); // handle any earlier hero-caused damage
    say(ctx, 'dig.fall_through');
    // "Earlier checks must ensure that the destination level exists and is in the present
    // dungeon": the next level, not the hole's own destination
    fallToLevel(ctx, level, { dungeon: level.dungeon, dlevel: level.dlevel + 1 });
    return;
  }
  if (shopdoor && herosFault) payForDamage(ctx, 'ruin', false);
  if (newobjs !== null) impactDrop(ctx, null, x, y);
  if (!mon) return;
  const size = ctx.defs.monster(mon.def).size;
  if (!grounded(ctx, mon) || size === 'huge' || size === 'gigantic') return;
  if (ustuck(ctx) === mon.id) return; // probably a vortex
  if (!canDigDown(ctx, level)) {
    // Is_botlevel()
    if (canSpotMon(ctx, mon)) say(ctx, 'dig.mon_avoids', { mon: monNam(ctx, mon) });
    return;
  }
  if (eshkOf(ctx, mon.id)) makeAngryShk(ctx, mon.id);
  migrateToLevel(
    ctx,
    mon,
    levelIdFor(ctx.state, { dungeon: level.dungeon, dlevel: level.dlevel + 1 }),
  );
}

/**
 * Digging down at (x, y) (default: under the hero). Refused on undiggable ground ("The floor
 * here is too hard to dig in."), on a throne, an altar or (here) a doorway; a boulder there falls in;
 * a grave is dug up (a pit in the floor, then dig_up_grave());
 * water or lava only sloshes ("The water sloshes furiously for a moment, then subsides."); next to
 * water or lava the hole fills with it (fillholetyp(), liquid_flow());
 * otherwise a pit where the floor cannot be dug through (a hard floor, the bottom of a dungeon,
 * `pitOnly`, an existing other trap there), else a hole. True if something was dug.
 * ref: src/dig.c dighole(), dig_check() (BY_YOU)
 */
export function dighole(
  ctx: Ctx,
  pitOnly: boolean,
  byMagic: boolean,
  at?: { x: number; y: number },
): boolean {
  const level = getLevel(ctx.state);
  const hp = heroPos(ctx);
  const { x, y } = at ?? hp;
  if (!inBounds(level, x, y)) return false;
  const here = x === hp.x && y === hp.y;
  const ut = here ? utrap(ctx) : null;
  if (ut?.type === 'buriedball') buriedBallToPunishment(ctx);
  else if (ut?.type === 'infloor') setUtrap(ctx, 0, 'infloor'); // reset_utrap(FALSE)
  const ttmp = trapAt(level, x, y);
  const id = terrainIdAt(level, x, y);
  const stairs = id !== undefined && ctx.defs.terrain(id).stairs !== undefined;
  const tooHard = isObstructedId(id) && !isSdoorId(id) && nonDiggable(ctx, level, x, y);
  // dig_check(BY_YOU, x, y): which of its results dighole() looks at
  let check:
    'stairs' | 'throne' | 'altar' | 'toohard' | 'cantdig' | 'destroytrap' | 'pitonly' | 'ok' = 'ok';
  if (stairs) check = 'stairs';
  else if (id === T.throne) check = 'throne';
  else if (isAltarId(id)) check = 'altar';
  else if (tooHard) check = 'toohard';
  else if (!canDigDown(ctx, level))
    check = ttmp ? (isHole(ttmp.def) || isPit(ttmp.def) ? 'cantdig' : 'destroytrap') : 'pitonly';
  const nohole = check === 'cantdig' || check === 'toohard';
  const surface = surfaceKey(ctx, level, x, y);
  if ((ttmp && (undestroyableTrap(ttmp.def) || nohole)) || tooHard) {
    say(ctx, here ? 'dig.too_hard_here' : 'dig.too_hard_there', { surface });
    return false;
  }
  if (ttmp && isMagicalTrap(ttmp.def)) {
    explode(ctx, x, y, { trap: true, by: 'hero' }, 20 + ctx.rng.d(3, 6), 'magical');
    if (!ctx.state.gameOver) delfloortrap(ctx, level.id, ttmp); // deltrap()
    return false;
  }
  if (isPoolOrLava(ctx, level, x, y)) {
    say(ctx, 'dig.sloshes', {
      liquid: isLava(ctx, level, x, y) ? '@surface.lava' : '@surface.water',
    });
    wakeNearto(ctx, hp.x, hp.y, (hero(ctx).c.experience?.level ?? 1) * 20); // splashing
    return false;
  }
  // drawbridge_down is the platform crossing the moat when the bridge is extended;
  // drawbridge_wall is the open "doorway" or closed "door" where the portcullis/mechanism is
  if (isLoweredSpan(level, x, y) || isDrawbridgeWall(ctx, level, x, y) !== null) {
    if (pitOnly) {
      say(ctx, 'dig.drawbridge_too_hard');
      return false;
    }
    // if under the portcullis, the bridge is adjacent
    const db = findDrawbridge(ctx, level, x, y);
    if (db) destroyDrawbridge(ctx, db.x, db.y);
    return true;
  }
  const boulder = boulderAt(ctx, level.id, x, y);
  if (boulder) {
    if (ttmp && isPit(ttmp.def) && ctx.rng.rn2(2)) {
      say(ctx, here ? 'dig.boulder_settles' : 'dig.boulder_settles_adjacent');
      ttmp.def = TRAP.pit; // crush spikes
    } else {
      say(ctx, 'dig.kadoom');
      wakeNearto(ctx, hp.x, hp.y, (hero(ctx).c.experience?.level ?? 1) * 20); // wake_nearby()
      delfloortrap(ctx, level.id, ttmp);
    }
    ctx.remove(boulder.id); // delobj()
    return false;
  }
  if (id === T.grave) {
    digactualhole(ctx, x, y, true, 'pit');
    digUpGrave(ctx, x, y);
    return true;
  }
  if (isRaisedSpan(level, x, y)) {
    // must be floor or ice, other cases handled above; dig "pit" and let fluid flow in (if
    // possible)
    const typ = fillholetyp(ctx, level, x, y, false);
    if (typ === null) {
      // we can't dig a hole here since that will destroy the drawbridge; the following is a
      // cop-out. --dlc
      say(ctx, here ? 'dig.too_hard_here' : 'dig.too_hard_there', { surface });
      return false;
    }
    setDrawbridgeUnder(ctx, level, x, y, typ === T.lava ? 'lava' : 'moat');
    liquidFlow(ctx, level, x, y, terrainIdAt(level, x, y) ?? typ, 'dig.hole_fills');
    return true;
  }
  // ref: dighole() IS_THRONE(old_typ), IS_ALTAR(old_typ): "for the wand of digging"
  if (id === T.throne) {
    say(ctx, 'dig.throne_too_hard');
    return false;
  }
  if (isAltarId(id)) {
    say(ctx, 'dig.altar_too_hard');
    return false;
  }
  if (id !== T.fountain && id !== T.sink && !isPlainFloor(ctx.defs, level, x, y)) {
    // a doorway (core keeps traps on plain floor) or the stairs
    say(ctx, here ? 'dig.too_hard_here' : 'dig.too_hard_there', { surface });
    return false;
  }
  // dig a hole and let fluid flow in (if possible)
  const typ = fillholetyp(ctx, level, x, y, false);
  if (typ !== null) {
    liquidFlow(ctx, level, x, y, typ, 'dig.hole_fills');
    return true;
  }
  // magical digging disarms settable traps: the trap becomes a buried object (the pit or hole
  // dug next brings it up)
  if (byMagic && ttmp && (ttmp.def === TRAP.landmine || ttmp.def === TRAP.bear))
    cnvTrapObj(
      ctx,
      level.id,
      ttmp,
      ttmp.def === TRAP.landmine ? 'nh:land_mine' : 'nh:beartrap',
      1,
      true,
    );
  const pit = nohole || pitOnly || check === 'destroytrap' || check === 'pitonly';
  digactualhole(ctx, x, y, true, pit ? 'pit' : 'hole');
  return true;
}

/**
 * Digging up the grave at (x, y), already a pit in the floor: grave robbing abuses Wisdom and
 * costs an Archeologist 3 alignment points ("You feel like a despicable grave-robber!"), a
 * Samurai one ("You disturb the honorable dead!"), a lawful one while her record is above -10
 * ("You have violated the sanctity of this grave!"); then 2 times in 5 "You unearth a corpse."
 * (an old player monster's, mk_tt_object()), 1 in 5 a zombie ("The grave's owner is very
 * upset!") or a mummy ("You've disturbed a tomb!") comes out next to her, else "The grave is
 * unoccupied.  Strange..."; the grave and its epitaph are gone (an empty bones grave would give
 * the last). What mkgrave() buried in it (gold, cursed objects) was unearthed by the pit dug
 * first (digactualhole()'s maketrap()). ref: src/dig.c dig_up_grave()
 */
export function digUpGrave(ctx: Ctx, x: number, y: number): void {
  const level = getLevel(ctx.state);
  // Grave-robbing is frowned upon...
  exercise(ctx, 'wis', false);
  const u = uState(ctx.state);
  if (roleIs(ctx.state, 'archeologist')) {
    adjalign(ctx, -Math.sign(u.alignType) * 3);
    say(ctx, 'dig.grave_robber');
  } else if (roleIs(ctx.state, 'samurai')) {
    adjalign(ctx, -Math.sign(u.alignType));
    say(ctx, 'dig.honorable_dead');
  } else if (u.alignType === 1) {
    if (u.alignRecord > -10) adjalign(ctx, -1);
    say(ctx, 'dig.grave_sanctity');
  }
  const halu = hasProp(hero(ctx), P.HALLUC);
  // -1: force default case for empty grave (as in C, the pit dug first has cleared the bit)
  switch (graveEmpty(ctx, level, x, y) ? -1 : ctx.rng.rn2(5)) {
    case 0:
    case 1: {
      say(ctx, 'dig.unearth_corpse');
      const id = mkTtObject(ctx, 'nh:corpse', { level: level.id, x, y }, false);
      const it = ctx.state.entities[String(id)]?.c.item;
      if (it) it.age = (it.age ?? 0) - (TAINT_AGE + 1); // this is an *OLD* corpse
      break;
    }
    case 2:
      if (!blind(ctx)) say(ctx, halu ? 'dig.living_dead' : 'dig.grave_owner_upset');
      makemon(ctx, mkclass(ctx, 'Z', levelDifficulty(ctx, level)), { x, y }, { adjacentOk: true });
      break;
    case 3:
      if (!blind(ctx)) say(ctx, halu ? 'dig.want_mummy' : 'dig.disturbed_tomb');
      makemon(ctx, mkclass(ctx, 'M', levelDifficulty(ctx, level)), { x, y }, { adjacentOk: true });
      break;
    default:
      // No corpse
      say(ctx, 'dig.grave_unoccupied');
      break;
  }
  if (terrainIdAt(level, x, y) === T.grave) setTerrain(level, x, y, T.floor);
  clearGraveFlags(ctx, level, x, y); // clear 'flags' and 'horizontal'
  delEngrAt(ctx, level, x, y);
}

/**
 * A rock loosened from the ceiling falls on her head: `rnd(2)` with a hard helmet, else `rnd(6)`,
 * and lands at her feet. ref: src/dig.c zap_dig() (u.dz < 0 or on stairs); src/zap.c
 * zap_updown() (striking up)
 */
export function rockOnHead(ctx: Ctx, level: Level, x: number, y: number): void {
  const helm = whichArmor(ctx, ctx.state.playerId, 'helm');
  const dmg = ctx.rng.rnd(helm && hardHelmet(ctx.defs.object(helm.def)) ? 2 : 6);
  losehp(ctx, dmg, '@killer.trap.falling_rock');
  if (ctx.state.gameOver) return;
  const rock = mksobj(ctx, ctx.defs.object(ROCK), { init: false });
  placeOnFloor(ctx, rock, level.id, x, y); // stackobj()
}

/**
 * The wand (or spell) of digging zapped in `dir`. Up, or down on stairs: a rock falls on her
 * head. Down: the Watch may see, then dighole(). Across: `rn1(18, 8)` squares, razing doors
 * (closed and secret ones become empty doorways), turning room walls into doorways (corridor on
 * cavernous levels outside town) and rock into corridor, trees into floor; on a maze level the
 * first wall or rock is dug to floor or corridor, or "glows then fades" when undiggable, and the
 * beam stops there; elsewhere an undiggable square just stops it. Boulders and monsters are not
 * touched. ref: src/dig.c zap_dig()
 */
export function zapDig(ctx: Ctx, dir: Dir | 'up' | 'down'): void {
  // swallowed: a hole in the engulfer (not a whirly one) leaves it almost dead and lets her out
  const sw = uswallow(ctx);
  const engulfer = sw ? ctx.state.entities[String(sw.mon)] : undefined;
  if (engulfer) {
    const edef = ctx.defs.monster(engulfer.def);
    if (!isWhirly(edef)) {
      if (digests(edef)) say(ctx, 'dig.pierce_stomach', { mon: monNam(ctx, engulfer) });
      const ehp = engulfer.c.hp;
      if (ehp) ehp.cur = edef.genFlags.includes('uniq') ? Math.trunc((ehp.cur + 1) / 2) : 1;
      expels(ctx, engulfer, !digests(edef));
    }
    return;
  }
  const level = getLevel(ctx.state);
  const hp = heroPos(ctx);
  if (dir === 'up' || dir === 'down') {
    // nothing on the Planes of Air and Water or under water
    if (isAirLevel(ctx.state, level) || isWaterLevel(ctx.state, level) || uinwater(ctx)) return;
    const hereId = terrainIdAt(level, hp.x, hp.y);
    const onStairs = hereId !== undefined && ctx.defs.terrain(hereId).stairs !== undefined;
    if (dir === 'up' || onStairs) {
      const ceiling = { key: ceilingKey(ctx, level, hp.x, hp.y) };
      if (onStairs)
        say(
          ctx,
          hereId === T.ladder_up || hereId === T.ladder_down
            ? 'dig.bounce_ladder'
            : 'dig.bounce_stairs',
          { ceiling },
        );
      say(ctx, 'dig.loosen_rock', { ceiling });
      say(ctx, 'dig.falls_on_head');
      rockOnHead(ctx, level, hp.x, hp.y);
    } else {
      watchDig(ctx, hp.x, hp.y);
      dighole(ctx, false, true);
    }
    return;
  }
  const maze = levelFlags(ctx, level).maze === true;
  const d = DIRS[dir];
  let zx = hp.x + d.x;
  let zy = hp.y + d.y;
  // 3.6.0: from a PIT: dig one adjacent pit
  const pitdig = uInPit(ctx) && trapAt(level, hp.x, hp.y) !== undefined;
  const diridx = xytodir(d.x, d.y);
  let shopdoor = false;
  let shopwall = false;
  let digdepth = ctx.rng.rn2(18) + 8; // rn1(18, 8)
  while (--digdepth >= 0) {
    if (!inBounds(level, zx, zy)) break;
    const id = terrainIdAt(level, zx, zy);
    const door = id === undefined ? undefined : ctx.defs.terrain(id).door;
    if (pitdig) {
      // we are already in a pit if this is true; a pit already conjoined is passed over
      if (
        diridx >= 0 &&
        !conjoinedPits(ctx, trapAt(level, zx, zy), trapAt(level, hp.x, hp.y), false)
      ) {
        digAdjacentPit(ctx, level, zx, zy, diridx); // limited to the adjacent location only
        break;
      }
    } else if (door === 'closed' || door === 'locked' || isSdoorId(id)) {
      if (inAnyShop(level, zx, zy)) {
        addDamage(ctx, zx, zy, SHOP_DOOR_COST);
        shopdoor = true;
      }
      if (!isSdoorId(id) && cansee(ctx, level, zx, zy)) say(ctx, 'dig.door_razed');
      watchDig(ctx, zx, zy);
      setTerrain(level, zx, zy, T.doorway); // D_NODOOR
      digdepth -= 2;
      if (maze) break;
    } else if (maze) {
      if (isWallId(id)) {
        if (!nonDiggable(ctx, level, zx, zy)) {
          if (inAnyShop(level, zx, zy)) {
            addDamage(ctx, zx, zy, SHOP_WALL_COST);
            shopwall = true;
          }
          setTerrain(level, zx, zy, T.floor);
        } else if (!blind(ctx)) say(ctx, 'dig.wall_glows');
        break;
      } else if (id === T.tree) {
        if (!nonDiggable(ctx, level, zx, zy)) {
          setTerrain(level, zx, zy, T.floor);
          setTreeBits(ctx, level.id, zx, zy, 0); // room->flags = 0
        } else if (!blind(ctx)) say(ctx, 'dig.tree_shudders');
        break;
      } else if (id === T.stone || id === T.scorr) {
        if (!nonDiggable(ctx, level, zx, zy)) setTerrain(level, zx, zy, T.corr);
        else if (!blind(ctx)) say(ctx, 'dig.rock_glows');
        break;
      }
    } else if (isObstructedId(id)) {
      if (!mayDig(ctx, level, zx, zy)) break;
      if (isWallId(id)) {
        if (inAnyShop(level, zx, zy)) {
          addDamage(ctx, zx, zy, SHOP_WALL_COST);
          shopwall = true;
        }
        watchDig(ctx, zx, zy);
        setTerrain(
          level,
          zx,
          zy,
          cavernous(ctx, level) && !inTown(level, zx, zy) ? T.corr : T.doorway,
        );
        digdepth -= 2;
      } else if (id === T.tree) {
        setTerrain(level, zx, zy, T.floor);
        setTreeBits(ctx, level.id, zx, zy, 0); // room->flags = 0
        digdepth -= 2;
      } else {
        // stone or a secret corridor
        setTerrain(level, zx, zy, T.corr);
        digdepth--;
      }
    }
    zx += d.x;
    zy += d.y;
  }
  if (shopdoor || shopwall) payForDamage(ctx, shopdoor ? 'destroy' : 'dig into', false);
}

/**
 * Whether a pit can be dug at (x, y) from inside the hero's pit: true, or the reason it cannot
 * (null: none to give). ref: src/dig.c adj_pit_checks() (no pools, lava or drawbridges)
 */
export function adjPitChecks(ctx: Ctx, level: Level, x: number, y: number): true | Msg | null {
  if (!inBounds(level, x, y)) return null;
  const id = terrainIdAt(level, x, y);
  const msg = (key: string): Msg => ({ key });
  // dighole() isn't prepared to deal with doors
  if (closedDoor(ctx, level, x, y) || isSdoorId(id) || isWallId(id)) return msg('dig.foundation');
  if (id === T.tree) return msg('dig.roots_glow'); // check trees before stone
  if (id === T.stone || id === T.scorr) {
    if (nonDiggable(ctx, level, x, y)) return msg('dig.rock_glows');
    return true;
  }
  if (id === T.iron_bars) return msg('dig.bars_deeper');
  if (id === T.sink) return msg('dig.plumbing');
  if (id === T.ladder_up || id === T.ladder_down) return msg('dig.ladder_unaffected');
  const stairs = id !== undefined && ctx.defs.terrain(id).stairs !== undefined;
  const supporting =
    id === T.fountain
      ? 'fountain'
      : id === T.throne
        ? 'throne'
        : isAltarId(id)
          ? 'altar'
          : stairs
            ? 'stairs'
            : null;
  if (supporting) return msg(`dig.supporting.${supporting}`);
  return true;
}

/**
 * The wand of digging zapped sideways from inside a pit: a pit is dug at (x, y) if there is none
 * (rock there becomes corridor, as maketrap() does), and the two pits are conjoined.
 * ref: src/dig.c zap_dig() pitdig branch
 */
function digAdjacentPit(ctx: Ctx, level: Level, x: number, y: number, diridx: number): void {
  let adjpit = trapAt(level, x, y);
  if (!(adjpit && isPit(adjpit.def))) {
    const r = adjPitChecks(ctx, level, x, y);
    if (r !== true) {
      if (r) ctx.emit({ type: 'msg', ...r });
    } else {
      const id = terrainIdAt(level, x, y);
      if (id === T.stone || id === T.scorr) setTerrain(level, x, y, T.corr);
      dighole(ctx, true, true, { x, y });
      adjpit = trapAt(level, x, y);
    }
  }
  const hp = heroPos(ctx);
  const withU = trapAt(level, hp.x, hp.y);
  if (adjpit && isPit(adjpit.def) && withU) joinPits(withU, adjpit, diridx);
}

// ---------------------------------------------------------------------------------------------
// digging with a pick-axe or mattock

/** What digging into a square hits. ref: src/dig.c DIGTYP_* */
export type DigTyp = 'undiggable' | 'rock' | 'statue' | 'boulder' | 'door' | 'tree';

/** use_pick_axe2()'s "%s own %s" (OBJ_NAME()) for each digging tool. */
const OWN_TOOL_KILLER: Readonly<Record<string, string>> = {
  'nh:pick_axe': '@killer.own_pick_axe',
  'nh:dwarvish_mattock': '@killer.own_mattock',
  'nh:axe': '@killer.own_axe',
  'nh:battle_axe': '@killer.own_battle_axe',
};

/** "You start digging." ... ref: use_pick_axe2() d_action[] */
const D_ACTION: Record<DigTyp, string> = {
  undiggable: 'swinging',
  rock: 'digging',
  statue: 'chipping_statue',
  boulder: 'hitting_boulder',
  door: 'chopping_door',
  tree: 'cutting_tree',
};

const closedDoor = (ctx: Pick<Ctx, 'defs'>, level: Level, x: number, y: number): boolean => {
  const id = terrainIdAt(level, x, y);
  const door = id === undefined ? undefined : ctx.defs.terrain(id).door;
  return door === 'closed' || door === 'locked';
};

/**
 * Whether the pick reaches what lies at (x, y): from inside a pit, only what lies in a pit
 * conjoined with hers, or with a two-handed pick what is not in a pit; otherwise a one-handed
 * pick-axe cannot reach down into a seen pit. ref: src/dig.c pick_can_reach() (the hero never
 * flies)
 */
function pickCanReach(ctx: Ctx, pick: Entity, level: Level, x: number, y: number): boolean {
  const t = trapAt(level, x, y);
  const targetInPit = t !== null && t !== undefined && isPit(t.def) && t.seen;
  const bimanual = ctx.defs.object(pick.def).weapon?.bimanual === true;
  if (uInPit(ctx)) {
    const hp = heroPos(ctx);
    return targetInPit ? conjoinedPits(ctx, t, trapAt(level, hp.x, hp.y), false) : bimanual;
  }
  if (bimanual) return true;
  return !targetInPit;
}

/**
 * What digging into (x, y) with `pick` hits: an axe chops doors and trees; a pick reaches a
 * statue, a boulder, a closed door, rock and walls (not trees). ref: src/dig.c dig_typ() (no
 * arboreal levels)
 */
export function digTyp(ctx: Ctx, pick: Entity, level: Level, x: number, y: number): DigTyp {
  const def = ctx.defs.object(pick.def);
  if (!inBounds(level, x, y) || (!isPick(def) && !isAxe(def))) return 'undiggable';
  const id = terrainIdAt(level, x, y);
  if (isAxe(def))
    return closedDoor(ctx, level, x, y) ? 'door' : id === T.tree ? 'tree' : 'undiggable';
  if (statueAt(ctx, level.id, x, y) && pickCanReach(ctx, pick, level, x, y)) return 'statue';
  if (boulderAt(ctx, level.id, x, y) && pickCanReach(ctx, pick, level, x, y)) return 'boulder';
  if (closedDoor(ctx, level, x, y)) return 'door';
  if (id === T.tree) return 'undiggable'; // pick vs tree
  return isObstructedId(id) ? 'rock' : 'undiggable';
}

/** ref: src/dig.c enum digcheck_result */
export type DigCheck =
  | 'passed'
  | 'airlevel'
  | 'waterlevel'
  | 'pitonly'
  | 'destroytrap'
  | 'ladder'
  | 'stairs'
  | 'throne'
  | 'altar'
  | 'toohard'
  | 'cantdig'
  | 'boulder'
  | 'objtrap';

/**
 * Whether she (BY_YOU) or a broken wand (`byObject`, BY_OBJECT: thrones and altars allowed, but
 * not a high altar; an existing trap refused) can dig down at (x, y). ref: src/dig.c dig_check()
 */
export function digCheck(ctx: Ctx, level: Level, x: number, y: number, byObject = false): DigCheck {
  const ttmp = trapAt(level, x, y);
  const id = terrainIdAt(level, x, y);
  if (id === T.ladder_up || id === T.ladder_down) return 'ladder';
  if (id !== undefined && ctx.defs.terrain(id).stairs !== undefined) return 'stairs';
  if (id === T.throne && !byObject) return 'throne';
  if (isAltarId(id) && (!byObject || isHighAltar(ctx, level, x, y))) return 'altar';
  if (isAirLevel(ctx.state, level)) return 'airlevel';
  if (isWaterLevel(ctx.state, level)) return 'waterlevel';
  if (isObstructedId(id) && !isSdoorId(id) && nonDiggable(ctx, level, x, y)) return 'toohard';
  if (ttmp && undestroyableTrap(ttmp.def)) return 'toohard'; // DIGCHECK_FAIL_UNDESTROYABLETRAP
  if (!canDigDown(ctx, level)) {
    if (ttmp) return isHole(ttmp.def) || isPit(ttmp.def) ? 'cantdig' : 'destroytrap';
    return 'pitonly';
  }
  if (boulderAt(ctx, level.id, x, y)) return 'boulder';
  // the block against existing traps is mainly to prevent broken wands from turning holes into pits
  if (byObject && ttmp) return 'objtrap';
  return 'passed';
}

/** ref: src/dig.c digcheck_fail_message() (a pick: "dig in") */
function digcheckFailMessage(ctx: Ctx, r: DigCheck, level: Level, x: number, y: number): void {
  if (r === 'throne') say(ctx, 'dig.throne_too_hard');
  else if (r === 'airlevel') say(ctx, 'dig.cannot_dig_air');
  else if (r === 'waterlevel') say(ctx, 'dig.water_splashes');
  else if (r === 'altar') say(ctx, 'dig.altar_too_hard');
  else if (r === 'boulder') say(ctx, 'dig.no_room');
  else if (r === 'ladder') say(ctx, 'dig.ladder_resists');
  else if (r === 'stairs') say(ctx, 'dig.stairs_too_hard');
  else if (r === 'cantdig' || r === 'toohard')
    say(ctx, 'dig.too_hard_here', { surface: surfaceKey(ctx, level, x, y) });
}
export const digcheckFailed = (r: DigCheck): boolean =>
  r !== 'passed' && r !== 'pitonly' && r !== 'destroytrap';

/** The hero's wielded weapon, or null. */
const uwep = (ctx: Ctx): Entity | null =>
  inventoryOf(ctx.state, ctx.state.playerId).find((o) => o.c.item?.equipped === 'weapon') ?? null;

/** The pick she would dig with: the wielded one, else the first carried. */
export function digPick(ctx: Ctx): Entity | null {
  const w = uwep(ctx);
  if (w && isPick(ctx.defs.object(w.def))) return w;
  return (
    inventoryOf(ctx.state, ctx.state.playerId).find((o) => isPick(ctx.defs.object(o.def))) ?? null
  );
}

const wakeNearby = (ctx: Ctx): void => {
  const p = heroPos(ctx);
  wakeNearto(ctx, p.x, p.y, (hero(ctx).c.experience?.level ?? 1) * 20);
};

/**
 * One turn of digging, the occupation; false when it is over (done, refused, or the pick or
 * the hero moved). Sideways, effort over 100 breaks through: a boulder falls apart, rock becomes
 * corridor, a wall an opening (floor on maze levels, corridor on cavernous ones outside town), a
 * secret or closed door is broken; at a shop's wall or door each swing that does not break
 * through stops ("This wall seems too hard to dig into."), but the effort adds up over swings
 * and breaking through is damage to pay for. Down: a pit after effort 50, a hole through which she falls after 250 (dighole()); a bear
 * trap holding her is hit; where the floor cannot be dug through, another trap is destroyed.
 * A dwarf's effort doubles at each swing. A fumbled welded pick bounces off her steed's legs
 * when she rides ("Your pick-axe bounces and hits the saddled pony!"; the steed's are the wounded
 * legs then). ref: src/dig.c dig() (no Earth level)
 */
export function dig(ctx: Ctx): boolean {
  const d = diggingOf(ctx);
  const pick = uwep(ctx);
  const hp = heroPos(ctx);
  if (!d || !pick) return false;
  const pdef = ctx.defs.object(pick.def);
  // perhaps a nymph stole your pick-axe while you were busy digging, or you teleported away
  if (
    isSwallowed(ctx) ||
    (!isPick(pdef) && !isAxe(pdef)) ||
    d.level !== hp.level ||
    (d.down
      ? d.x !== hp.x || d.y !== hp.y
      : Math.max(Math.abs(d.x - hp.x), Math.abs(d.y - hp.y)) !== 1)
  )
    return false;
  const level = getLevel(ctx.state);
  let dcresult: DigCheck = 'passed';
  if (d.down) {
    dcresult = digCheck(ctx, level, hp.x, hp.y);
    if (digcheckFailed(dcresult)) {
      digcheckFailMessage(ctx, dcresult, level, hp.x, hp.y);
      return false;
    }
  } else {
    const id = terrainIdAt(level, d.x, d.y);
    if (isObstructedId(id) && !mayDig(ctx, level, d.x, d.y)) {
      if (id === T.tree && digTyp(ctx, pick, level, d.x, d.y) === 'tree') {
        say(ctx, 'dig.petrified_tree');
        return false;
      }
      if (digTyp(ctx, pick, level, d.x, d.y) === 'rock') {
        say(ctx, isDbWall(level, d.x, d.y) ? 'dig.drawbridge_too_hard_into' : 'dig.wall_too_hard');
        return false;
      }
    }
  }
  if (heroHas(ctx.state, P.FUMBLING) && !ctx.rng.rn2(3)) {
    const item = xnameOf(ctx.state, ctx.defs, pick);
    switch (ctx.rng.rn2(3)) {
      case 0:
        if (!welded(ctx, pick)) {
          say(ctx, 'dig.fumble_drop', { item });
          dropx(ctx, pick);
        } else {
          const steed = uSteed(ctx.state);
          if (steed) say(ctx, 'dig.bounce_hit_steed', { item, mon: monNam(ctx, steed) });
          else say(ctx, 'dig.bounce_hit', { item });
          setWoundedLegs(ctx, 5 + ctx.rng.rnd(5));
        }
        break;
      case 1:
        say(ctx, 'dig.bang', { item });
        wakeNearby(ctx);
        break;
      default:
        say(ctx, 'dig.swing_misses');
        break;
    }
    return false;
  }
  d.effort +=
    10 +
    ctx.rng.rn2(5) +
    abonU(ctx) +
    (pick.c.item?.spe ?? 0) -
    greatestErosion(pick) +
    ringBonus(ctx.state, 'nh:ring_of_increase_damage');
  if (raceIs(ctx.state, 'dwarf')) d.effort *= 2;
  if (d.down) return digDown(ctx, d, pick, level, dcresult);

  if (d.effort > 100) {
    const id = terrainIdAt(level, d.x, d.y);
    const typ = digTyp(ctx, pick, level, d.x, d.y);
    const boulder = boulderAt(ctx, level.id, d.x, d.y);
    let digtxt: string | null;
    let params: Msg['params'] | undefined;
    const trapped = doorTrapped(ctx, level.id, d.x, d.y);
    const shopedge = inAnyShop(level, d.x, d.y);
    let dmgtxt: DmgStr | null = null;
    const statue = typ === 'statue' ? statueAt(ctx, level.id, d.x, d.y) : null;
    if (statue) {
      // false: it was a statue trap; break_statue() said what happened
      digtxt = breakStatue(ctx, statue) ? 'statue.shatters' : null;
    } else if (typ === 'boulder' && boulder) {
      fractureRock(ctx, boulder, true);
      // another boulder here goes back on top of the pile
      const other = boulderAt(ctx, level.id, d.x, d.y);
      if (other?.c.item) other.c.item.placed = ctx.state.seq++;
      digtxt = 'dig.boulder_falls_apart';
    } else if (id === T.stone || id === T.scorr || id === T.tree) {
      // the Plane of Earth: a blessed pick 1 time in 3 opens a cave around her, a cursed one 1
      // time in 4 (an uncursed one 1 time in 6) brings the ceiling down around her
      if (isEarthLevel(ctx.state, level)) {
        const buc = pick.c.item?.buc;
        if (buc === 'blessed' && !ctx.rng.rn2(3)) return digCleanup(ctx, d, level, false);
        if ((buc === 'cursed' && !ctx.rng.rn2(4)) || (buc !== 'blessed' && !ctx.rng.rn2(6)))
          return digCleanup(ctx, d, level, true);
      }
      if (typ === 'tree') {
        digtxt = 'dig.cut_tree';
        setTerrain(level, d.x, d.y, T.floor);
        setTreeBits(ctx, level.id, d.x, d.y, 0); // lev->flags = 0
        if (!ctx.rng.rn2(5)) rndTreefruitAt(ctx, { level: level.id, x: d.x, y: d.y });
        if (raceIs(ctx.state, 'elf') || roleIs(ctx.state, 'ranger')) adjalign(ctx, -1);
      } else {
        setTerrain(level, d.x, d.y, T.corr);
        digtxt = 'dig.cut_rock';
      }
    } else if (isWallId(id)) {
      if (shopedge) {
        const a = hero(ctx).c.attributes;
        addDamage(ctx, d.x, d.y, 10 * acurrstr(a?.str ?? 10)); // SHOP_WALL_DMG
        dmgtxt = 'damage';
      }
      setTerrain(level, d.x, d.y, wallDugTo(ctx, level, d.x, d.y)); // DOOR, D_NODOOR
      digtxt = 'dig.wall_opening';
    } else if (isSdoorId(id)) {
      setTerrain(level, d.x, d.y, T.doorway); // cvt_sdoor_to_door(), D_BROKEN
      digtxt = 'dig.secret_door';
    } else if (closedDoor(ctx, level, d.x, d.y)) {
      if (shopedge) {
        addDamage(ctx, d.x, d.y, SHOP_DOOR_COST);
        dmgtxt = 'break';
      }
      setTerrain(level, d.x, d.y, T.doorway); // D_BROKEN
      digtxt = 'dig.door_broken';
      params = { pick: xnameOf(ctx.state, ctx.defs, pick) };
    } else return false; // statue or boulder got taken
    if (digtxt && !d.quiet) say(ctx, digtxt, params);
    if (dmgtxt) payForDamage(ctx, dmgtxt, false);
    // the Plane of Earth: 1 time in 3 "The debris from your digging comes to life!" (an earth
    // elemental or a xorn)
    if (isEarthLevel(ctx.state, level) && !ctx.rng.rn2(3)) {
      const kind = ctx.rng.rn2(2) ? 'nh:earth_elemental' : 'nh:xorn';
      if (
        ctx.defs.isMonster(kind) &&
        makemon(ctx, ctx.defs.monster(kind), { x: d.x, y: d.y }) !== null
      )
        say(ctx, 'dig.debris_alive');
    }
    // a trapped door (kept closed by C until now) goes off. ref: dig() `IS_DOOR && D_TRAPPED`
    if (trapped) {
      blowDoor(ctx, level, d.x, d.y);
      bTrapped(ctx, 'door'); // NO_PART
    }
    d.lastdigtime = ctx.state.turn;
    d.quiet = false;
    d.level = ''; // done: the next attempt starts afresh
    return false;
  }
  // not enough effort has been spent yet
  const target = digTyp(ctx, pick, level, d.x, d.y);
  const id = terrainIdAt(level, d.x, d.y);
  if (isWallId(id) || target === 'door') {
    if (inAnyShop(level, d.x, d.y)) {
      // "This door seems too hard to chop through." with an axe
      const verb = isPick(pdef) ? '' : '_chop';
      say(ctx, target === 'door' ? `dig.shop_door_too_hard${verb}` : 'dig.shop_wall_too_hard');
      return false;
    }
  } else if (target === 'undiggable' || (target === 'rock' && !isObstructedId(id))) {
    return false; // statue or boulder got taken
  }
  if (!d.didmsg) {
    say(ctx, 'dig.hit_with_might', { target: { key: `dig.target.${target}` } });
    wakeNearby(ctx);
    d.didmsg = true;
  }
  return true;
}

/** dig()'s digging-down half, after the effort was added. */
function digDown(ctx: Ctx, d: Digging, pick: Entity, level: Level, dc: DigCheck): boolean {
  const ttmp = trapAt(level, d.x, d.y);
  if (d.effort > 250 || ttmp?.def === TRAP.hole) {
    dighole(ctx, false, false);
    setDigging(ctx, null);
    return false; // done with digging
  }
  if (d.effort <= 50 || (ttmp && (ttmp.def === TRAP.trapdoor || isPit(ttmp.def)))) return true;
  if (ttmp?.def === TRAP.landmine || (ttmp?.def === TRAP.bear && !utrap(ctx))) {
    // digging onto a set object trap triggers it; hero should have used #untrap first
    dotrap(ctx, ttmp, { force: true });
    setDigging(ctx, null); // restart completely from scratch if we resume digging
    return false;
  }
  if (ttmp?.def === TRAP.bear) {
    if (rnl(ctx.rng, 7, luckOf(ctx.state)) > (heroHas(ctx.state, P.FUMBLING) ? 1 : 4)) {
      let dmg = dmgvalSized(ctx.rng, pick, ctx.defs.object(pick.def), false) + dbonU(ctx);
      if (dmg < 1) dmg = 1;
      else if (whichArmor(ctx, ctx.state.playerId, 'boots')) dmg = Math.trunc((dmg + 1) / 2);
      say(ctx, 'dig.hit_foot');
      losehp(ctx, dmg, uhimKey(ctx.state, '@killer.chopping_foot'));
    } else {
      say(ctx, 'dig.destroy_bear_trap', { pick: xnameOf(ctx.state, ctx.defs, pick) });
      delfloortrap(ctx, level.id, ttmp);
      setUtrap(ctx, 0, 'beartrap'); // reset_utrap()
    }
    d.effort = 0; // we haven't made any progress toward a pit yet
    return false;
  }
  if (ttmp && dc === 'destroytrap') {
    if (isPick(ctx.defs.object(pick.def)))
      say(ctx, ttmp.seen ? 'dig.destroy_trap_seen' : 'dig.destroy_trap', {
        trap: `@${ttmp.def}`,
        pick: xnameOf(ctx.state, ctx.defs, pick),
      });
    delfloortrap(ctx, level.id, ttmp);
    d.effort = 0; // we haven't made any progress toward a pit yet
    return false;
  }
  // (an altar is refused by dig_check(): no altar_wrath() here)
  if (dighole(ctx, true, false)) d.level = ''; // make pit at <u.ux,u.uy>
  return false;
}

/** The direction prompt: the eight directions, yourself, up ('<') and down ('>'). */
const DIG_DIRECTIONS: readonly PromptOption[] = [
  ...DIR_LIST.map((x) => ({ value: x, key: `dir.${x}` })),
  { value: 'self', key: 'zap.dir.self' },
  { value: 'up', key: 'zap.dir.up' },
  { value: 'down', key: 'zap.dir.down' },
];

/** Where she digs: a direction, herself, up or down. */
export type DigDir = Dir | 'self' | 'up' | 'down';

const digDirOf = (v: unknown): DigDir | undefined =>
  v === 'self' || v === 'up' || v === 'down' ? v : DIR_LIST.find((x) => x === v);

/**
 * Applying a pick: wielding it first takes the move (the direction is asked on the next one,
 * as C queues the apply again); stuck in a web: "Unfortunately, you can't dig while entangled in
 * a web."; else "In what direction do you want to dig?".
 * ref: src/dig.c use_pick_axe() (every direction is listed)
 */
export function usePickAxe(ctx: Ctx, pick: Entity): number {
  if (uwep(ctx)?.id !== pick.id) {
    if (!wieldTool(ctx, pick, 'swing')) return 0;
    // we're now wielding it. next turn, apply to dig.
    ctx.state.occupation = {
      action: { type: 'mod', action: DIG_ID, args: { item: pick.id } },
      data: null,
    };
    return NORMAL_SPEED;
  }
  const chop = !isPick(ctx.defs.object(pick.def)); // verb = ispick ? "dig" : "chop"
  if (utrap(ctx)?.type === 'web') {
    say(ctx, chop ? 'dig.entangled_chop' : 'dig.entangled'); // (res == 0: no prior message)
    return 0;
  }
  ctx.ask(
    {
      id: 'dig-direction',
      kind: 'direction',
      key: chop ? 'dig.direction_chop' : 'dig.direction',
      options: [...DIG_DIRECTIONS],
    },
    DIG_ID,
    { item: pick.id },
  );
  return 0;
}

/**
 * The pick swung toward `dir`: up (no leverage while floating, else the ceiling is out of reach),
 * at herself (`rnd(2) + dbon() + spe`), at a monster (do_attack()), sideways (the dig starts or
 * continues if diggable, else what it hit) or down (a seen pit she stands at the edge of first
 * takes her in; floating, the floor is out of reach). ref: src/dig.c use_pick_axe2() after
 * getdir() (under water "Turbulence torpedoes your digging attempts."; a web there entangles the pick and holds her `d(2, 2)` turns; iron bars'
 * "Clang!" is kept; the debris between two pits is cleared, conjoining them)
 */
export function usePickAxe2(ctx: Ctx, pick: Entity, dir: DigDir): number {
  const level = getLevel(ctx.state);
  const hp = heroPos(ctx);
  // swallowed: the swing attacks the engulfer, whatever the direction
  const sw = uswallow(ctx);
  const engulfer = sw ? ctx.state.entities[String(sw.mon)] : undefined;
  if (engulfer) {
    const r = doAttack(ctx, engulfer, 'nh:move');
    if (r !== null) return r;
  }
  if (uinwater(ctx)) {
    say(
      ctx,
      isPick(ctx.defs.object(pick.def)) ? 'dig.turbulence_digging' : 'dig.turbulence_chopping',
    );
    return NORMAL_SPEED;
  }
  if (dir === 'up') {
    if (levitating(ctx)) say(ctx, 'dig.no_leverage');
    else
      say(ctx, 'dig.cant_reach_ceiling', { ceiling: { key: ceilingKey(ctx, level, hp.x, hp.y) } });
    return NORMAL_SPEED;
  }
  if (dir === 'self') {
    let dam = ctx.rng.rnd(2) + dbonU(ctx) + (pick.c.item?.spe ?? 0);
    if (dam <= 0) dam = 1;
    say(ctx, 'dig.hit_yourself', { pick: xnameOf(ctx.state, ctx.defs, pick) });
    losehp(ctx, dam, uhimKey(ctx.state, OWN_TOOL_KILLER[pick.def] ?? '@killer.own_pick_axe'));
    return NORMAL_SPEED;
  }
  if (dir !== 'down') {
    const flat = uMaybeImpaired(ctx) ? confdir(ctx) : dir; // confdir(FALSE)
    const rx = hp.x + DIRS[flat].x;
    const ry = hp.y + DIRS[flat].y;
    if (!inBounds(level, rx, ry)) {
      say(ctx, 'dig.clash');
      return NORMAL_SPEED;
    }
    const mon = monAt(ctx, level, rx, ry);
    if (mon) {
      const cost = doAttack(ctx, mon, 'nh:move');
      if (cost !== null) return cost;
    }
    const target = digTyp(ctx, pick, level, rx, ry);
    if (target === 'undiggable') {
      const id = terrainIdAt(level, rx, ry);
      const trapHere = trapAt(level, hp.x, hp.y);
      const trapThere = trapAt(level, rx, ry);
      if (trapThere?.def === TRAP.web) {
        if (!trapThere.seen) {
          trapThere.seen = true; // seetrap()
          say(ctx, 'dig.web_there');
        }
        say(ctx, 'dig.web_entangled', { pick: xnameOf(ctx.state, ctx.defs, pick) });
        // you ought to be able to let go; tough luck
        nomulNow(ctx, ctx.rng.d(2, 2), 'helpless.web', { key: 'dig.pull_free' });
      } else if (id === T.iron_bars) {
        say(ctx, 'dig.clang');
        wakeNearby(ctx);
      } else if (id === T.tree) say(ctx, 'dig.need_axe');
      else if (isObstructedId(id)) say(ctx, 'dig.need_pick');
      else if (boulderAt(ctx, level.id, rx, ry) || statueAt(ctx, level.id, rx, ry)) {
        // if both boulders and statues are present, the topmost boulder is the target
        const what = boulderAt(ctx, level.id, rx, ry) ? 'boulder' : 'statue';
        if (!isPick(ctx.defs.object(pick.def))) {
          const vibrate = !ctx.rng.rn2(3);
          say(ctx, `dig.sparks_${what}${vibrate ? '_vibrate' : ''}`);
          if (vibrate) losehp(ctx, 2, '@killer.axing_hard'); // Maybe_Half_Phys(2)
          wakeNearby(ctx);
        } else say(ctx, `dig.cant_reach_${what}`);
      } else if (
        uInPit(ctx) &&
        trapThere &&
        trapHere &&
        isPit(trapThere.def) &&
        !conjoinedPits(ctx, trapThere, trapHere, false)
      ) {
        const idx = xytodir(rx - hp.x, ry - hp.y);
        if (idx >= 0) {
          joinPits(trapHere, trapThere, idx);
          say(ctx, 'dig.clear_debris');
        }
      } else if (uInPit(ctx) && trapHere) {
        say(ctx, 'dig.rubble', { pick: xnameOf(ctx.state, ctx.defs, pick) });
      } else say(ctx, 'dig.thin_air', { pick: xnameOf(ctx.state, ctx.defs, pick) });
      return NORMAL_SPEED;
    }
    const d = diggingOf(ctx);
    const act = { key: `dig.act.${D_ACTION[target]}` };
    if (!d || d.x !== rx || d.y !== ry || d.level !== level.id || d.down) {
      setDigging(ctx, {
        level: level.id,
        x: rx,
        y: ry,
        down: false,
        effort: 0,
        warned: false,
        quiet: false,
        lastdigtime: d?.lastdigtime ?? 0,
        didmsg: false,
      });
      say(ctx, 'dig.start', { act });
    } else {
      d.quiet = false;
      d.didmsg = false;
      say(ctx, 'dig.continue', { act });
    }
    ctx.state.occupation = { action: { type: 'mod', action: DIG_ID }, data: null };
    return NORMAL_SPEED;
  }
  // down
  const surface = surfaceKey(ctx, level, hp.x, hp.y);
  if (isAirLevel(ctx.state, level) || isWaterLevel(ctx.state, level)) {
    // it must be air -- water checked above
    say(ctx, 'dig.thin_air', { pick: xnameOf(ctx.state, ctx.defs, pick) });
    return NORMAL_SPEED;
  }
  if (levitating(ctx)) {
    say(ctx, 'lev.cant_reach_floor', { surface });
    return NORMAL_SPEED;
  }
  const trap = trapAt(level, hp.x, hp.y);
  if (trap && isPit(trap.def) && trap.seen && !uInPit(ctx)) {
    // uteetering_at_seen_pit(): FORCEBUNGLE takes her in
    dotrap(ctx, trap, { force: true });
    // might escape trap and still be teetering at brink
    if (!utrap(ctx)) say(ctx, 'pickup.cant_reach_pit');
    return NORMAL_SPEED;
  }
  if (
    !isPick(ctx.defs.object(pick.def)) &&
    // can only dig down with an axe when doing so will trigger or disarm a trap here
    (!trap || (trap.def !== TRAP.landmine && trap.def !== TRAP.bear))
  ) {
    say(ctx, 'dig.merely_scratches', { pick: xnameOf(ctx.state, ctx.defs, pick), surface });
    uWipeEngr(ctx, 3);
    return NORMAL_SPEED;
  }
  const verbing = isPick(ctx.defs.object(pick.def)) ? '' : '_chop';
  const d = diggingOf(ctx);
  if (!d || d.x !== hp.x || d.y !== hp.y || d.level !== level.id || !d.down) {
    setDigging(ctx, {
      level: level.id,
      x: hp.x,
      y: hp.y,
      down: true,
      effort: 0,
      warned: false,
      quiet: false,
      lastdigtime: d?.lastdigtime ?? 0,
      didmsg: false,
    });
    say(ctx, `dig.start_down${verbing}`);
    if (uShops(ctx).length > 0) {
      shopdig(ctx, false);
      addDamage(ctx, hp.x, hp.y, SHOP_PIT_COST);
    }
  } else {
    d.didmsg = false;
    say(ctx, `dig.continue_down${verbing}`);
  }
  ctx.state.occupation = { action: { type: 'mod', action: DIG_ID }, data: null };
  return NORMAL_SPEED;
}

/** The hero's item with this id, or null. */
function heroItem(ctx: Ctx, id: unknown): Entity | null {
  if (typeof id !== 'number') return null;
  const e = ctx.state.entities[String(id)];
  return e?.c.item?.carriedBy === ctx.state.playerId ? e : null;
}

/**
 * The direction answer (getdir() randomises a flat one, or herself, when she is impaired) and the
 * swing. ref: src/cmd.c getdir() confdir(FALSE), then use_pick_axe2()
 */
function swing(ctx: Ctx, pick: Entity, dir: DigDir): number {
  let to = dir;
  if (to !== 'up' && to !== 'down' && uMaybeImpaired(ctx)) to = confdir(ctx);
  return usePickAxe2(ctx, pick, to);
}

/** The pick or axe to dig with from an action's args: carried and a digging tool. */
function pickArg(ctx: Ctx, args: unknown): Entity | null {
  const pick = heroItem(ctx, (args as { item?: unknown } | undefined)?.item);
  if (!pick) return null;
  const def = ctx.defs.object(pick.def);
  return isPick(def) || isAxe(def) ? pick : null;
}

/**
 * The pick or axe that digs into (x, y) (dig_typ() not undiggable): the wielded one first, then
 * the carried ones in inventory order; null when none does.
 */
function digToolFor(ctx: Ctx, level: Level, x: number, y: number): Entity | null {
  const w = uwep(ctx);
  const tools = [
    ...(w ? [w] : []),
    ...inventoryOf(ctx.state, ctx.state.playerId).filter((o) => o.id !== w?.id),
  ];
  for (const t of tools) {
    const def = ctx.defs.object(t.def);
    if ((isPick(def) || isAxe(def)) && digTyp(ctx, t, level, x, y) !== 'undiggable') return t;
  }
  return null;
}

/**
 * Digging without the apply menu: "Dig" on an adjacent square a pick would dig into ("Chop" for
 * an axe's door or tree) and "Dig down" on herself while she carries a pick-axe or mattock (the
 * wielded one first); they wield it first if needed, as applying does. With no args the action is
 * the occupation's next turn.
 */
const digAction: ActionDef = {
  id: DIG_ID,
  labelKey: 'action.nh:dig',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    const p = heroPos(ctx);
    if (target.kind === 'self') {
      const pick = digPick(ctx);
      if (!pick || levitating(ctx)) return [];
      return [
        {
          action: { type: 'mod', action: DIG_ID, args: { item: pick.id, dir: 'down' } },
          labelKey: 'action.nh:dig_down',
        },
      ];
    }
    if (target.kind !== 'cell') return [];
    const dir = DIR_LIST.find(
      (x) => DIRS[x].x === target.pos.x - p.x && DIRS[x].y === target.pos.y - p.y,
    );
    if (!dir) return [];
    const tool = digToolFor(ctx, getLevel(ctx.state), target.pos.x, target.pos.y);
    if (!tool) return [];
    return [
      {
        action: { type: 'mod', action: DIG_ID, args: { item: tool.id, dir } },
        labelKey: isPick(ctx.defs.object(tool.def)) ? 'action.nh:dig' : 'action.nh:chop',
      },
    ];
  },
  perform(ctx, action) {
    if (action.type !== 'mod') return 0;
    if (action.args === undefined) {
      // the occupation: one more turn of digging
      if (!diggingOf(ctx)) {
        ctx.state.occupation = null;
        return 0;
      }
      if (!dig(ctx)) ctx.state.occupation = null;
      return NORMAL_SPEED;
    }
    ctx.state.occupation = null;
    const pick = pickArg(ctx, action.args);
    if (!pick) return 0;
    const dir = digDirOf((action.args as { dir?: unknown }).dir);
    if (dir === undefined) return usePickAxe(ctx, pick); // after wielding it: ask
    if (uwep(ctx)?.id !== pick.id) {
      if (!wieldTool(ctx, pick, 'swing')) return 0;
      // the swing comes on the next move
      ctx.state.occupation = {
        action: JSON.parse(JSON.stringify(action)) as PlayerAction,
        data: null,
      };
      return NORMAL_SPEED;
    }
    return swing(ctx, pick, dir);
  },
  answer(ctx, value, data) {
    const pick = pickArg(ctx, data);
    const dir = digDirOf(value);
    if (!pick || dir === undefined || uwep(ctx)?.id !== pick.id) return 0;
    return swing(ctx, pick, dir);
  },
  continues: (ctx) => continuesDigging(ctx),
};

/**
 * Whether the occupation goes on: a swing waiting for the pick to be wielded, or a dig in
 * progress with no hostile monster next to her (which stops it: "You stop digging.").
 * ref: src/allmain.c moveloop_core() `if (go.occupation && monster_nearby()) stop_occupation()`
 */
function continuesDigging(ctx: Ctx): boolean {
  const occ = ctx.state.occupation?.action;
  if (occ?.type !== 'mod' || occ.action !== DIG_ID) return false;
  if (occ.args !== undefined) return true;
  if (!diggingOf(ctx)) return false;
  if (monsterNearby(ctx)) {
    stopDigging(ctx);
    return false;
  }
  return true;
}

export const DIG_ACTIONS: readonly ActionDef[] = [digAction];

/**
 * mkcavearea() and dig()'s `goto cleanup`: "Crash!  The ceiling collapses around you!" (`rockit`:
 * the squares around her become rock, monsters there that cannot pass walls moved away; not over
 * a trap or obstructed squares) or "A mysterious force creates a cave around you!" ("extends the
 * cave" off a corridor: room floor around her, lit, and under her). Two rings, the first five
 * squares wide and three high, the second seven wide. ref: src/dig.c mkcavearea(), mkcavepos()
 * (no `waslit`)
 */
function digCleanup(ctx: Ctx, d: Digging, level: Level, rockit: boolean): false {
  const hp = heroPos(ctx);
  say(
    ctx,
    rockit
      ? 'dig.ceiling_collapses'
      : terrainIdAt(level, hp.x, hp.y) === T.corr
        ? 'dig.force_creates_cave'
        : 'dig.force_extends_cave',
  );
  const cavepos = (x: number, y: number, dist: number): void => {
    if (!inBounds(level, x, y)) return;
    const id = terrainIdAt(level, x, y);
    if (rockit) {
      if (isObstructedId(id)) return;
      if (trapAt(level, x, y)) return; // don't cover the portal
      const mon = monAt(ctx, level, x, y); // make sure crucial monsters survive
      if (mon && !ctx.defs.monster(mon.def).flags.includes('wallwalk')) rlocMon(ctx, mon, false);
    } else if (id === T.floor) return;
    if (dist < 3) level.lit[y * level.width + x] = rockit ? 0 : 1;
    if (id === T.tree) setTreeBits(ctx, level.id, x, y, 0); // lev->flags = 0
    setFeatureTerrain(ctx, level, x, y, rockit ? T.stone : T.floor); // C sets typ directly
  };
  let [xmin, xmax, ymin, ymax] = [hp.x, hp.x, hp.y, hp.y];
  for (let dist = 1; dist <= 2; dist++) {
    xmin--;
    xmax++;
    // top and bottom: the area is wider than it is high
    if (dist < 2) {
      ymin--;
      ymax++;
      for (let i = xmin + 1; i < xmax; i++) {
        cavepos(i, ymin, dist);
        cavepos(i, ymax, dist);
      }
    }
    // left and right
    for (let i = ymin; i <= ymax; i++) {
      cavepos(xmin, i, dist);
      cavepos(xmax, i, dist);
    }
  }
  if (!rockit && terrainIdAt(level, hp.x, hp.y) === T.corr) setTerrain(level, hp.x, hp.y, T.floor);
  d.lastdigtime = ctx.state.turn;
  d.quiet = false;
  d.level = '';
  return false;
}
