// Wands: zapping (z), immediate beams, rays with bounce and reflection, and zapping yourself;
// the spells that duplicate wands (force bolt, sleep, healing, magic missile, knock, drain life,
// ...: spell.c spelleffects()) go through the same code with a spell source (C's pseudo
// spellbook object), sharing their wand's `case` (TWIN). ref: src/zap.c dozap(), zappable(), backfire(), weffects(), zapnodir(), bhit(), bhitm(),
// bhito(), bhitpile(), zapyourself(), learnwand(), probe_monster(), cancel_monst(), cancel_item(),
// resist(), dobuzz(), zhitm(), zhitu(), zap_hit(), bounce_dir(), zap_over_floor(), burn_floor_objects(),
// flashburn(); src/lock.c doorlock(), boxlock(), obstructed(); src/trap.c openholdingtrap(),
// closeholdingtrap(), openfallingtrap(); src/detect.c findit(), findone(), openit(), openone(); src/makemon.c
// create_critters(); src/mhitm.c sleep_monst(), slept_monst();
// src/potion.c speed_up(); src/mhitu.c u_slow_down() (mon_adjust_speed() is in mstate.ts)
//
// Teleportation: monsters (u_teleport_mon()), objects (rloco.ts) and the zapper (tele()); the
// wand of stasis stops it on the level for a while (teleport.ts setStasis()).
// Digging (dig.ts zapDig()) and zapping up or down (zap_updown(): probing, opening, locking and
// striking at what is under her, then the objects there; rays hit her own square).
// Wishing (makewish() through wish.ts; the prompt's answer comes back to the zap action), the
// death ray (buzz.ts), cancellation of monsters (`mcan`, mstate.ts), objects and the hero
// (cancel_monst(), cancel_item()). Undead turning hurts undead and revives corpses (revive.ts
// revive(), unturnDead()); enlightenment shows the attribute list (enlightenment.ts).
//
// A down zap hits the engraving under her (zap_map()'s `u.dz > 0` block), or from the saddle
// her steed (zap_steed()); engraving with a wand is engrave.ts, which uses zappable() and
// zapnodir().
// Not ported (see DEVIATIONS.md): breaking (applying) wands, the wands
// outside the subset, monster reflection (no monster can reflect yet), lightning blinding
// monsters, the Half_spell_damage/engulfing cases, mimics, shops,
// the ray animation. Opening, locking, striking and their spells work drawbridges (zap_map(),
// zap_updown(): dbridge.ts). Striking and force bolt break statues
// (statue.ts breakStatue()) or set off a statue trap under them; probing lists what a statue
// holds. Stone to flesh (stoneflesh.ts) turns stone objects to meat and statues to monsters,
// cures her stoning and hits her pack when cast at herself (no golems or mimics to affect).
import { deaf } from './deaf';
import { youHear } from './hear';
import { bumpConduct } from './conduct';
import { setDiluted } from './dilute';
import { chamOf, isVampshifter, normalShape } from './chamstate';
import { closeDrawbridge, destroyDrawbridge, openDrawbridge } from './dbridge';
import { findDrawbridge, isDbWall, isDrawbridgeWall, isLoweredSpan, isRaisedSpan } from './dbstate';
import { loseAbon } from './dowear';
import { uinwater } from './uinwater';
import {
  DIRS,
  DIR_LIST,
  NORMAL_SPEED,
  cellIndex,
  cellRules,
  contents,
  getLevel,
  getPlayer,
  inBounds,
  inventoryOf,
  isContainer,
  itemsAt,
  type ActionDef,
  type Ctx,
  type DefId,
  type Dir,
  type Entity,
  type EntityId,
  type Json,
  type Level,
  type Msg,
  type ObjectDef,
  type Offer,
  type PlayerAction,
  type Pos,
  type PromptOption,
  type TerrainDef,
  type Trap,
} from '@nh/core';
import { figBucChanged } from './figurinestate';
import { mleashed } from './leashstate';
import { burnAwaySlime } from './slimestate';
import { uhimKey } from './gender';
import { MELON, breakmsg, breaktest } from './material';
import { EGG, attachEggHatchTimeout, deadSpecies } from './eggstate';
import { breakEggs } from './egghit';
import { bypassObj, clearBypasses, isBypassed } from './bypass';
import { LONG_WORM, mAt } from './wormstate';
import { setTerrain } from './actions';
import { openDoorAt } from './door';
import { doorTrapped, setDoorTrapped } from './btrapstate';
import { unaware } from './aware';
import { bTrapped, blowDoor, mbTrapped } from './btrapped';
import { BOULDER, blockersOf, fractureRock } from './boulder';
import { activateStatueTrap, breakStatue } from './statue';
import { stoneToFleshObj } from './stoneflesh';
import { newcham } from './newcham';
import {
  createPolymon,
  doOsshock,
  objShudders,
  objUnpolyable,
  polyObj,
  zapsetup,
  zapwrapup,
} from './polyobj';
import { fillPit, flooreffects } from './flooreffects';
import { STATUE } from './statuestate';
import { clearPath } from './clearpath';
import { destroyItems, erodeArmor } from './erode';
import { igniteItems } from './light';
import { createCritters } from './seffect';
import { mRespond } from './mrespond';
import { confdir, getdirImpaired, setUstuck, uMaybeImpaired, ustuck } from './hackmove';
import { digests, engulfingU, isSwallowed, uswallow } from './engulfstate';
import { expels } from './engulf';
import { losehp } from './hp';
import { nomulNow } from './hunger';
import { checkCapacity, useupall } from './magic';
import { heroSees, minvent } from './mongear';
import {
  isCancelled,
  isFrozen,
  isMConfused,
  isMStunned,
  mcansee,
  monAdjustSpeed,
  mspeed,
  setCancelled,
  setMblinded,
} from './mstate';
import { M_SEEN, mcureblindness, monstseesu, monstunseesu } from './musestate';
import { wakeNearto } from './noise';
import { discover, isKnown } from './o_init';
import { moreExperienced } from './urexp';
import { doname, xnameOf } from './objnam';
import { golemhp, isGolem } from './golem';
import { monkilled } from './mondeath';
import { ugolemeffects } from './golemfx';
import { msize, nohands, nonliving } from './mondata';
import { mIsSteadfast, mhurtle } from './mhurtle';
import { abuseDog } from './dog';
import { drainItem, resistsBlnd, resistsDrli } from './adtyping';
import { losexp } from './exper';
import { heroForm, heroFormId, polymonLate, rehumanize, upolyd } from './upoly';
import { wakeup } from './peaceful';
import {
  buzzFrom,
  flashburn,
  killedByHero,
  resist,
  resistsMagm,
  sleepMonst,
  sleptMonst,
  wakeGently,
  type Ray,
} from './buzz';
import { explode } from './explode';
import { eshkOf, inAnyShop } from './eshk';
import { setmangry } from './peaceful';
import { adjalign, uState } from './luck';
import { polyself } from './polyself';
import { healup, speedUp } from './potion';
import { canSpotMon, monNam, rndmonnam, yMonnam } from './perception';
import { releaseAnchor, unpunish } from './ball';
import { isUball, isUchain, punished } from './ballstate';
import { P, hasIntrinsic, hasProp, incrItimeout, timeoutLeft, uSlowDown, wornIn } from './props';
import { ceilingKey, clearArea, litroom } from './read';
import { rockOnHead, surfaceKey, zapDig } from './dig';
import { SPELL_INFO, spellDamageBonus } from './spellcalc';
import { findAc, findMac } from './stats';
import { T, isFurnitureId, isSdoorId, isWallId } from './terrain';
import {
  cvtSdoorToDoor,
  invocationLev,
  isAirLevel,
  isQstart,
  isRogueLevel,
  isWaterLevel,
} from './levelflags';
import { isLadder } from './ladder';
import { okToQuest } from './questgate';
import { draftMessage } from './mdig';
import { rloco } from './rloco';
import { rewardUntrap } from './untrap';
import { TRAP, dotrap, isMagicalTrap, mintrap, tele, teleControlled, uTeleportMon } from './trap';
import { rlocEngr, setStasis } from './teleport';
import { delEngrAt, engrAt, makeEngrAt, wipeEngrAt } from './engr';
import { randomEngraving } from './rndengr';
import { isMtrapped, levitating, setMtrapped, setUtrap, utrap } from './trapstate';
import { fixPetrification, isStoned } from './stonestate';
import { merged, placeOnFloor, removeFromInventory, wornSaddle } from './items';
import { dismountSteed, isSteed, riding, uSteed, withSteedAt } from './steedstate';
import { steedLegKey } from './steedparts';
import { checkUnpaid, costlyAlteration, heroBreaksFloorObj, plname } from './shk';
import { payForDamage } from './shkpay';
import { SHOP_DOOR_COST, addDamage, addShopDamage } from './shopdamage';
import { askWish, answerWish, type WishData } from './wish';
import { luckOf } from './luck';
import { alignStr } from './align';
import { abon, acurrClamp, addAbon, rawAttr, setRawAttr, type Attr } from './attrib';
import { BLANK_PAPER } from './spell';
import { NOVEL, blankNovel } from './noveltitle';
import { done } from './end';
import { monflee } from './monflee';
import { cxnameSingular, revive, unturnDead } from './revive';
import { getMtraits } from './omonst';
import { doEnlightenmentEffect } from './enlightenment';
import {
  canseemon,
  heroInvisBlocked,
  heroInvisible,
  knownInvisible,
  mapInvisible,
  markedUnseen,
  monInvisible,
  selfInvisMessage,
  setMinvis,
  unmapInvisible,
} from './invis';
import { undestroyableTrap } from './invocation';
import { roleIs } from './urole';
import { exercise } from './exercise';
import { uHave } from './uhave';
import { gainExperience } from './hero';
import { buriedAt } from './buriedstate';

export const ZAP_ID: DefId = 'nh:zap';

/** The wands of the subset. ref: include/objects.h WAND() */
export const WAN = {
  light: 'nh:wand_of_light',
  secretDoor: 'nh:wand_of_secret_door_detection',
  enlightenment: 'nh:wand_of_enlightenment',
  createMonster: 'nh:wand_of_create_monster',
  wishing: 'nh:wand_of_wishing',
  stasis: 'nh:wand_of_stasis',
  nothing: 'nh:wand_of_nothing',
  striking: 'nh:wand_of_striking',
  makeInvisible: 'nh:wand_of_make_invisible',
  slow: 'nh:wand_of_slow_monster',
  speed: 'nh:wand_of_speed_monster',
  undeadTurning: 'nh:wand_of_undead_turning',
  polymorph: 'nh:wand_of_polymorph',
  cancellation: 'nh:wand_of_cancellation',
  teleportation: 'nh:wand_of_teleportation',
  opening: 'nh:wand_of_opening',
  locking: 'nh:wand_of_locking',
  probing: 'nh:wand_of_probing',
  digging: 'nh:wand_of_digging',
  magicMissile: 'nh:wand_of_magic_missile',
  fire: 'nh:wand_of_fire',
  cold: 'nh:wand_of_cold',
  sleep: 'nh:wand_of_sleep',
  death: 'nh:wand_of_death',
  lightning: 'nh:wand_of_lightning',
} as const;

/** The spells that zap like wands (weffects()). ref: include/objects.h SPELL() */
export const SPE = {
  dig: 'nh:spellbook_of_dig',
  magicMissile: 'nh:spellbook_of_magic_missile',
  fireball: 'nh:spellbook_of_fireball',
  coneOfCold: 'nh:spellbook_of_cone_of_cold',
  sleep: 'nh:spellbook_of_sleep',
  fingerOfDeath: 'nh:spellbook_of_finger_of_death',
  light: 'nh:spellbook_of_light',
  healing: 'nh:spellbook_of_healing',
  knock: 'nh:spellbook_of_knock',
  forceBolt: 'nh:spellbook_of_force_bolt',
  drainLife: 'nh:spellbook_of_drain_life',
  slowMonster: 'nh:spellbook_of_slow_monster',
  wizardLock: 'nh:spellbook_of_wizard_lock',
  detectUnseen: 'nh:spellbook_of_detect_unseen',
  extraHealing: 'nh:spellbook_of_extra_healing',
  turnUndead: 'nh:spellbook_of_turn_undead',
  polymorph: 'nh:spellbook_of_polymorph',
  teleportAway: 'nh:spellbook_of_teleport_away',
  cancellation: 'nh:spellbook_of_cancellation',
  stoneToFlesh: 'nh:spellbook_of_stone_to_flesh',
} as const;

/**
 * The wand whose `case` a spell shares in zap.c's switches (`case WAN_OPENING: case SPE_KNOCK:`
 * ...); the code that differs for the spell tests the spell's own otyp. Force bolt, sleep and
 * polymorph keep their explicit cases.
 */
const TWIN: Readonly<Record<string, DefId>> = {
  [SPE.dig]: WAN.digging,
  [SPE.magicMissile]: WAN.magicMissile,
  [SPE.coneOfCold]: WAN.cold,
  [SPE.fingerOfDeath]: WAN.death,
  [SPE.light]: WAN.light,
  [SPE.knock]: WAN.opening,
  [SPE.slowMonster]: WAN.slow,
  [SPE.wizardLock]: WAN.locking,
  [SPE.detectUnseen]: WAN.secretDoor,
  [SPE.turnUndead]: WAN.undeadTurning,
  [SPE.teleportAway]: WAN.teleportation,
  [SPE.cancellation]: WAN.cancellation,
  // zapyourself()'s `case FIRE_HORN:` and `case FROST_HORN:` (do_improvisation() at herself)
  'nh:fire_horn': WAN.fire,
  'nh:frost_horn': WAN.cold,
};

/** The `case` an object type takes in zap.c's switches: a spell's twin wand, else itself. */
const caseOf = (otyp: DefId): DefId => TWIN[otyp] ?? otyp;

/**
 * What is zapped: a wand entity, or a spell (C's pseudo spellbook object: `blessed` when the
 * hero is Skilled in healing, never cursed). The wand code takes it in place of the wand.
 */
export type ZapSource =
  { kind: 'wand'; item: Entity } | { kind: 'spell'; otyp: DefId; blessed: boolean };

/** The object type zapped (otmp->otyp). */
const otypOf = (src: ZapSource): DefId => (src.kind === 'wand' ? src.item.def : src.otyp);

/** ref: include/monflag.h MZ_HUMAN */
const MZ_HUMAN = 2;

/** ref: include/hack.h WAND_BACKFIRE_CHANCE, WAND_WREST_CHANCE; BOLT_LIM */
const WAND_BACKFIRE_CHANCE = 100;
const WAND_WREST_CHANCE = 121;

const RAY_OF: Readonly<Record<string, Ray>> = {
  [WAN.magicMissile]: 'magic_missile',
  [WAN.fire]: 'fire',
  [WAN.cold]: 'cold',
  [WAN.sleep]: 'sleep',
  [WAN.death]: 'death',
  [WAN.lightning]: 'lightning',
  [SPE.magicMissile]: 'magic_missile',
  [SPE.fireball]: 'fire',
  [SPE.coneOfCold]: 'cold',
  [SPE.sleep]: 'sleep',
  [SPE.fingerOfDeath]: 'death',
};

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const hero = (ctx: Pick<Ctx, 'state'>): Entity => getPlayer(ctx.state);
const blind = (ctx: Pick<Ctx, 'state'>): boolean => hasProp(hero(ctx), P.BLINDED);
const ent = (ctx: Ctx, id: EntityId): Entity | undefined => ctx.state.entities[String(id)];
const alive = (ctx: Ctx, id: EntityId): boolean => ent(ctx, id)?.c.monster !== undefined;
/** ref: Antimagic. Nothing in the subset confers magic resistance yet. */
const antimagic = (ctx: Ctx): boolean => hasProp(hero(ctx), P.ANTIMAGIC);
/** ref: exclam(): "." for force <= 4, else "!" */
const exclam = (force: number): string => (force < 0 ? '?' : force <= 4 ? '.' : '!');

function heroPos(ctx: Ctx): { level: string; x: number; y: number } {
  const p = hero(ctx).c.pos;
  if (!p) throw new Error('The hero is nowhere');
  return p;
}

function levelOf(ctx: Ctx): Level {
  const l = ctx.state.levels[heroPos(ctx).level];
  if (!l) throw new Error('The hero is on no level');
  return l;
}

function terrainAt(ctx: Ctx, level: Level, x: number, y: number): TerrainDef {
  const id = level.palette[level.cells[cellIndex(level, x, y)] ?? 0];
  if (id === undefined) throw new Error('Unknown terrain');
  return ctx.defs.terrain(id);
}

/** ref: ZAP_POS(typ): terrain a zap passes over (closed doors included; see closedDoor) */
const zapPos = (t: TerrainDef): boolean => t.passable || t.door !== undefined;
/** ref: closed_door() */
const closedDoor = (t: TerrainDef): boolean => t.door === 'closed' || t.door === 'locked';
const isSdoor = (id: DefId | undefined): boolean => isSdoorId(id);
const cellId = (level: Level, x: number, y: number): DefId | undefined =>
  level.palette[level.cells[cellIndex(level, x, y)] ?? 0];

/** The monster at (x, y) of the hero's level, or null. ref: m_at() */
function monAt(ctx: Ctx, x: number, y: number): Entity | null {
  return mAt(ctx.state, heroPos(ctx).level, x, y); // a worm's tail square holds the worm
}

const cansee = (ctx: Ctx, x: number, y: number): boolean =>
  heroSees(ctx, { level: heroPos(ctx).level, x, y });
/** The objects at (x, y) of the hero's level. */
const itemsHere = (ctx: Ctx, x: number, y: number): Entity[] =>
  itemsAt(ctx.defs, ctx.state, heroPos(ctx).level, x, y);
const CORPSE: DefId = 'nh:corpse';
export { clearBypasses };
const trapHere = (level: Level, x: number, y: number): Trap | undefined =>
  level.traps.find((t) => t.x === x && t.y === y);

// ---------------------------------------------------------------------------------------------
// shared helpers

/**
 * The wand's effect was observed: discover its type. ref: src/zap.c learnwand() (objects are
 * always dknown here, so only an already known type is left alone)
 */
export function learnwand(ctx: Ctx, wand: Entity): void {
  if (!isKnown(ctx.state, ctx.defs, wand.def)) discover(ctx, wand.def);
}

/** learnwand() for a source: spells are suppressed, so casting never discovers a book. */
function learn(ctx: Ctx, src: ZapSource): void {
  if (src.kind === 'wand') learnwand(ctx, src.item);
}

/**
 * learn(), with 10 points of score when the wand's type was unknown: zapnodir()'s `known` and
 * weffects()' `disclose` with `was_unkn`. ref: src/zap.c zapnodir(), weffects()
 */
function learnScored(ctx: Ctx, src: ZapSource): void {
  if (src.kind === 'wand' && !isKnown(ctx.state, ctx.defs, src.item.def))
    moreExperienced(ctx, 0, 10);
  learn(ctx, src);
}

// ---------------------------------------------------------------------------------------------
// traps that hold or drop their victim

/** Her steed counts as her for the holding and falling traps (`if (mon == u.usteed) ishero`). */
const heroOrMon = (ctx: Ctx, mon: Entity | null): Entity | null =>
  mon && isSteed(ctx.state, mon.id) ? null : mon;

/**
 * ref: src/trap.c openholdingtrap(): frees the hero from a bear trap, web or pit ("The saddled
 * pony is released from the bear trap." when she rides), a monster from a bear trap or web (an
 * adjacent one may be grateful, 1 in 2: reward_untrap())
 */
function openholdingtrap(ctx: Ctx, target: Entity | null): { done: boolean; noticed: boolean } {
  const mon = heroOrMon(ctx, target);
  if (!mon) {
    const u = utrap(ctx);
    if (!u) return { done: false, noticed: false };
    const steed = uSteed(ctx.state);
    if (u.type === 'buriedball') {
      releaseAnchor(ctx, steed ? yMonnam(ctx, steed) : null);
      return { done: true, noticed: true };
    }
    // defsyms[S_web], [S_pit] or [S_bear_trap].explanation: "pit" even for a spiked pit
    say(ctx, steed ? 'zap.steed_released_trap' : 'zap.you_released_trap', {
      ...(steed ? { mon: monNam(ctx, steed) } : {}),
      trap:
        u.type === 'lava'
          ? '@liquid.name.lava'
          : u.type === 'infloor'
            ? '@liquid.ground'
            : `@${u.type === 'web' ? TRAP.web : u.type === 'pit' ? TRAP.pit : TRAP.bear}`,
    });
    setUtrap(ctx, 0, u.type); // reset_utrap()
    return { done: true, noticed: true };
  }
  const p = mon.c.pos;
  const t = p ? trapHere(levelOf(ctx), p.x, p.y) : undefined;
  if (!t || (t.def !== TRAP.bear && t.def !== TRAP.web) || !isMtrapped(ctx, mon.id))
    return { done: false, noticed: false };
  setMtrapped(ctx, mon.id, false);
  let noticed = false;
  if (canSpotMon(ctx, mon)) {
    noticed = true;
    say(ctx, t.seen ? 'zap.mon_released_seen' : 'zap.mon_released', {
      mon: monNam(ctx, mon),
      trap: `@${t.def}`,
    });
  } else if (cansee(ctx, t.x, t.y) && t.seen) {
    noticed = true;
    say(ctx, t.def === TRAP.web ? 'zap.something_released' : 'zap.trap_opens', {
      trap: `@${t.def}`,
    });
  }
  // might pacify monster if adjacent
  const hp = heroPos(ctx);
  if (ctx.rng.rn2(2) && p && Math.max(Math.abs(p.x - hp.x), Math.abs(p.y - hp.y)) <= 1)
    rewardUntrap(ctx, t, mon);
  return { done: true, noticed };
}

/**
 * ref: src/trap.c closeholdingtrap(): a bear trap or web here catches the hero or monster (her
 * steed's web is left out when she rides: NOWEBMSG)
 */
function closeholdingtrap(ctx: Ctx, target: Entity | null): { done: boolean; noticed: boolean } {
  const mon = heroOrMon(ctx, target);
  const p = mon ? mon.c.pos : heroPos(ctx);
  const t = p ? trapHere(levelOf(ctx), p.x, p.y) : undefined;
  if (!t || (t.def !== TRAP.bear && t.def !== TRAP.web)) return { done: false, noticed: false };
  if (!mon) {
    if (utrap(ctx)) return { done: false, noticed: false };
    // dotrap calls mintrap when mounted hero encounters a web
    dotrap(ctx, t, { force: true, ...(riding(ctx.state) ? { noWebMsg: true } : {}) });
    return { done: utrap(ctx) !== null, noticed: true };
  }
  if (isMtrapped(ctx, mon.id)) return { done: false, noticed: false };
  const noticed = cansee(ctx, t.x, t.y) || canSpotMon(ctx, mon);
  return { done: mintrap(ctx, mon.id, { force: true }) !== 'finished', noticed };
}

/**
 * ref: src/trap.c openfallingtrap(): a trap door (or rock trap) opens; with `trapdoorOnly` false
 * (a down zap) a hole or pit goes off too
 */
function openfallingtrap(
  ctx: Ctx,
  target: Entity | null,
  trapdoorOnly = true,
): { done: boolean; noticed: boolean } {
  const mon = heroOrMon(ctx, target);
  const p = mon ? mon.c.pos : heroPos(ctx);
  const t = p ? trapHere(levelOf(ctx), p.x, p.y) : undefined;
  if (
    !t ||
    (t.def !== TRAP.trapdoor &&
      t.def !== TRAP.rock &&
      (trapdoorOnly || (t.def !== TRAP.hole && t.def !== TRAP.pit && t.def !== TRAP.spikedPit)))
  )
    return { done: false, noticed: false };
  if (!mon) {
    if (utrap(ctx)) return { done: false, noticed: false };
    dotrap(ctx, t, { force: true });
    return { done: utrap(ctx) !== null, noticed: true };
  }
  if (isMtrapped(ctx, mon.id)) return { done: false, noticed: false };
  const noticed = cansee(ctx, t.x, t.y) || canSpotMon(ctx, mon);
  wakeup(ctx, mon.id); // the monster is angered; mintrap doesn't handle that
  return { done: mintrap(ctx, mon.id, { force: true }) !== 'finished', noticed };
}

/**
 * ref: src/zap.c release_hold(): an engulfer opens up ("The purple worm opens its mouth!" for a
 * digester) and lets her out; a holder lets go (the hero is never sticky here)
 */
export function releaseHold(ctx: Ctx): void {
  const id = ustuck(ctx);
  const mon = id === null ? undefined : ent(ctx, id);
  if (mon && isSwallowed(ctx)) {
    if (digests(ctx.defs.monster(mon.def))) {
      if (!hasProp(hero(ctx), P.BLINDED)) say(ctx, 'zap.opens_mouth', { mon: monNam(ctx, mon) });
      else say(ctx, 'zap.rush_of_air');
    }
    // gives "you get regurgitated" or "you get expelled from <mon>"
    expels(ctx, mon, true);
    return;
  }
  setUstuck(ctx, null);
  if (mon) say(ctx, 'zap.released_grasp', { mon: monNam(ctx, mon) });
}

// ---------------------------------------------------------------------------------------------
// probing

/**
 * A short status line: level, HP, AC and the states we track; her steed is ", carrying you" and,
 * when her (its) legs are wounded, ", injured rear legs" (or one "rear leg").
 * ref: src/insight.c mstatusline()
 */
function monStatus(ctx: Ctx, mon: Entity): Msg {
  const m = mon.c.monster;
  const flags: (string | Msg)[] = [];
  if ((m?.tame ?? 0) > 0) flags.push('tame');
  else if (m?.peaceful) flags.push('peaceful');
  if (isMtrapped(ctx, mon.id)) flags.push('trapped');
  const sp = mspeed(ctx, mon.id);
  if (sp) flags.push(sp);
  if (monInvisible(ctx, mon)) flags.push('invisible');
  if (isCancelled(ctx, mon.id)) flags.push('cancelled');
  if (isMConfused(ctx, mon.id)) flags.push('confused');
  if (!mcansee(ctx, mon.id)) flags.push('blind'); // mblinded || !mcansee
  if (isMStunned(ctx, mon.id)) flags.push('stunned');
  if (isFrozen(ctx, mon.id)) flags.push('cant_move');
  else if (m?.asleep) flags.push('asleep');
  if (isSteed(ctx.state, mon.id)) {
    flags.push('carrying_you');
    // EWounded_legs' side bits (legs.ts) tell one leg from both; they are the steed's legs now
    if (hasProp(hero(ctx), P.WOUNDED_LEGS)) {
      const sides = (ctx.state.modData['nh'] as { legSides?: number } | undefined)?.legSides ?? 2;
      const part = steedLegKey(ctx.defs.monster(mon.def), sides === 3);
      flags.push({ key: 'zap.probe.flag.injured', params: { part: `@${part}` } });
    }
  }
  if (mleashed(ctx, mon.id)) flags.push('leashed');
  return {
    key: 'zap.probe.status',
    params: {
      mon: monNam(ctx, mon),
      lvl: m?.level ?? 0,
      hp: mon.c.hp?.cur ?? 0,
      hpmax: mon.c.hp?.max ?? 0,
      ac: findMac(ctx.state, ctx.defs, mon.id),
      flags: flagChain(flags),
    },
  };
}

const flagChain = (flags: readonly (string | Msg)[]): Msg | '' => {
  let out: Msg | '' = '';
  for (let i = flags.length - 1; i >= 0; i--) {
    const f = flags[i] ?? '';
    out =
      typeof f === 'string'
        ? { key: `zap.probe.flag.${f}`, params: { rest: out } }
        : { key: f.key, params: { ...f.params, rest: out } };
  }
  return out;
};

/** ref: src/zap.c probe_monster(): the status line and what it carries */
export function probeMonster(ctx: Ctx, mon: Entity): void {
  const st = monStatus(ctx, mon);
  say(ctx, st.key, st.params);
  const inv = minvent(ctx, mon.id);
  if (!inv.length) {
    say(ctx, 'zap.probe.not_carrying', { mon: monNam(ctx, mon) });
    return;
  }
  say(ctx, 'zap.probe.carrying', { mon: monNam(ctx, mon) });
  ctx.emit({
    type: 'list',
    titleKey: 'zap.probe.inventory',
    items: inv.map((o) => doname(ctx.state, ctx.defs, o)),
  });
}

/** The monster's status line (probing, the stethoscope). ref: src/insight.c mstatusline() */
export function mstatusline(ctx: Ctx, mon: Entity): void {
  const st = monStatus(ctx, mon);
  say(ctx, st.key, st.params);
}

/**
 * "Status of Brunhilde (piously lawful): Level 1  HP 16(16)  AC 6."
 * ref: src/insight.c ustatusline() (short form), piousness() with showneg FALSE
 */
export function ustatusline(ctx: Ctx): void {
  const h = hero(ctx);
  const { alignRecord: rec, alignType } = uState(ctx.state);
  const pio =
    rec >= 20
      ? 'piously'
      : rec > 13
        ? 'devoutly'
        : rec > 8
          ? 'fervently'
          : rec > 3
            ? 'stridently'
            : rec === 3
              ? 'plain'
              : rec > 0
                ? 'haltingly'
                : rec === 0
                  ? 'nominally'
                  : 'insufficiently';
  const flags: string[] = [];
  if (utrap(ctx)) flags.push('trapped');
  if (timeoutLeft(ctx.state, h, P.FAST) > 0) flags.push('very_fast');
  else if (hasProp(h, P.FAST)) flags.push('fast');
  if (heroInvisible(ctx.state)) flags.push('invisible');
  say(ctx, 'zap.probe.you', {
    name: plname(ctx),
    pious: { key: `zap.probe.pious.${pio}`, params: { align: alignStr(alignType) } },
    lvl: h.c.experience?.level ?? 1,
    hp: h.c.hp?.cur ?? 0,
    hpmax: h.c.hp?.max ?? 0,
    ac: findAc(ctx.state, ctx.defs, h.id),
    flags: flagChain(flags),
  });
}

// ---------------------------------------------------------------------------------------------
// locks: doors and boxes

/** ref: src/lock.c boxlock(): locking (Klunk!) or opening (Klick!) a box */
function boxlock(ctx: Ctx, box: Entity, zotyp: DefId): boolean {
  const otyp = caseOf(zotyp); // the spells of wizard lock and knock lock and open
  const it = box.c.item;
  if (!it) return false;
  if (otyp === WAN.locking) {
    if (it.locked) return false; // already closed and locked
    say(ctx, 'zap.klunk');
    it.locked = true; // lock it; fix if broken
    delete it.broken;
    return true;
  }
  if (otyp === WAN.opening) {
    if (it.locked) {
      say(ctx, 'zap.klick');
      delete it.locked;
      return true;
    }
    delete it.broken; // silently fix if broken
  }
  return false;
}

const isBox = (ctx: Ctx, e: Entity): boolean =>
  isContainer(ctx.defs, e) && ctx.defs.object(e.def).container?.box === true;

/** ref: src/zap.c boxlock_invent(): (un)lock carried boxes */
function boxlockInvent(ctx: Ctx, otyp: DefId): void {
  for (const o of inventoryOf(ctx.state, ctx.state.playerId))
    if (isBox(ctx, o)) boxlock(ctx, o, otyp);
}

/** ref: src/lock.c obstructed() (not quietly: the wand is always dknown) */
function obstructed(ctx: Ctx, x: number, y: number): boolean {
  const mon = monAt(ctx, x, y);
  if (mon) {
    say(ctx, 'zap.blocks_way', { mon: monNam(ctx, mon) });
    return true;
  }
  if (itemsAt(ctx.defs, ctx.state, heroPos(ctx).level, x, y).length) {
    say(ctx, 'zap.something_in_way');
    return true;
  }
  return false;
}

/**
 * A door or secret door hit by opening, locking or striking; true if something happened.
 * ref: src/lock.c doorlock(). A doorway stands for both D_NODOOR and D_BROKEN; a trapped door
 * struck blows up (mb_trapped() on a monster in it); a shop door destroyed is damage to repair
 * (`add_damage(x, y, 0L)`). 'broken': struck open (D_BROKEN), which bhit() charges for. On the
 * Rogue level locking magic hides the doorway instead: a secret door with no door behind it.
 */
export function doorlock(ctx: Ctx, zotyp: DefId, x: number, y: number): boolean | 'broken' {
  const otyp = caseOf(zotyp); // the spells of wizard lock and knock lock and open
  const level = levelOf(ctx);
  const id = cellId(level, x, y);
  const striking = otyp === WAN.striking || otyp === SPE.forceBolt;
  if (isSdoor(id)) {
    if (otyp !== WAN.opening && !striking) return false;
    // door->doormask = D_CLOSED: the secret door becomes a closed (unlocked) door
    setTerrain(level, x, y, T.door_closed);
    if (cansee(ctx, x, y)) say(ctx, 'zap.door.appears');
    if (otyp === WAN.opening) return true;
    // striking: continue door handling below
  }
  const t = terrainAt(ctx, level, x, y);
  let msg: string | null = null;
  let res: boolean | 'broken' = true;
  if (otyp === WAN.locking && isRogueLevel(level)) return rogueDoorlock(ctx, level, x, y);
  if (otyp === WAN.locking) {
    if (obstructed(ctx, x, y)) return false;
    // traps are never in doorways here
    switch (t.door) {
      case 'closed':
        msg = 'zap.door.locks';
        break;
      case 'open':
        msg = 'zap.door.swings_shut';
        break;
      case 'doorway':
        msg = 'zap.door.assembles';
        break;
      default:
        res = false;
        break;
    }
    setTerrain(level, x, y, T.door_locked);
  } else if (otyp === WAN.opening) {
    if (t.door === 'locked') {
      msg = 'zap.door.unlocks';
      setTerrain(level, x, y, T.door_closed);
    } else res = false;
  } else if (striking) {
    if ((t.door === 'locked' || t.door === 'closed') && doorTrapped(ctx, level.id, x, y)) {
      const mon = monAt(ctx, x, y);
      const sawit = mon ? canseemon(ctx, mon) : cansee(ctx, x, y);
      blowDoor(ctx, level, x, y, 0); // D_NODOOR; door was destroyed
      const seeit = mon ? canseemon(ctx, mon) : cansee(ctx, x, y);
      if (mon)
        mbTrapped(ctx, mon, sawit || seeit); // its own wake_nearto()
      else {
        // flags.verbose
        if ((sawit || seeit) && !unaware(ctx)) say(ctx, 'btrap.see_door_explode');
        else if (!deaf(ctx.state)) {
          const hp = getPlayer(ctx.state).c.pos;
          const d2 = hp ? (hp.x - x) ** 2 + (hp.y - y) ** 2 : 0;
          youHear(ctx, d2 > 7 * 7 ? 'btrap.hear_distant' : 'btrap.hear_nearby');
        }
        wakeNearto(ctx, x, y, 40); // loudness 40
      }
    } else if (t.door === 'locked' || t.door === 'closed') {
      const sawit = cansee(ctx, x, y);
      addShopDamage(ctx, x, y, 0); // door was destroyed
      setTerrain(level, x, y, T.doorway); // D_BROKEN
      res = 'broken';
      ctx.emit({ type: 'doorOpened', pos: { x, y } });
      if (sawit) say(ctx, 'zap.door.crashes_open');
      else if (!deaf(ctx.state)) youHear(ctx, 'zap.door.crashing_sound');
      wakeNearto(ctx, x, y, 20);
    } else res = false;
  }
  if (msg && cansee(ctx, x, y)) say(ctx, msg);
  return res;
}

/**
 * Locking magic on the Rogue level ("Can't have real locking in Rogue, so just hide doorway"): "A
 * cloud of dust springs up in the older, more primitive doorway." (unseen: "You hear a swoosh."),
 * and unless something is in the way ("The cloud quickly dissipates.") the doorway becomes a
 * secret door with no door behind it, in the wall's direction: "The doorway vanishes!"
 * ref: src/lock.c doorlock() WAN_LOCKING, SPE_WIZARD_LOCK
 */
function rogueDoorlock(ctx: Ctx, level: Level, x: number, y: number): boolean {
  const vis = cansee(ctx, x, y);
  if (vis) say(ctx, 'rogue.dust_doorway');
  else youHear(ctx, 'rogue.swoosh');
  if (obstructed(ctx, x, y)) {
    if (vis) say(ctx, 'rogue.cloud_dissipates');
    return false;
  }
  const horizontal = isWallId(cellId(level, x - 1, y)) || isWallId(cellId(level, x + 1, y));
  setTerrain(level, x, y, horizontal ? T.sdoor_h : T.sdoor_v);
  if (vis) say(ctx, 'rogue.doorway_vanishes');
  return true;
}

// ---------------------------------------------------------------------------------------------
// broken wands (breakwand.ts): the charges, the flash, magical traps blowing up

/** The wand's charges (a spell has none). */
const speOf = (src: ZapSource): number => (src.kind === 'wand' ? (src.item.c.item?.spe ?? 0) : 0);

/**
 * A broken wand of light or a camera flashes at the monster: a sleeper with eyes wakes ("The flash
 * awakens X."), one that can be blinded (resists_blnd()) is blinded, angered and may flee when
 * within dist2 9: blind for good within dist2 3, else for `rnd(1 + 50 / dist2)` turns; true when
 * the hero noticed something. ref: src/uhitm.c flash_hits_mon() (no mimics; no gremlin: no
 * light_hits_gremlin()), src/mondata.c resists_blnd()
 */
export function flashHitsMon(ctx: Ctx, mon: Entity): boolean {
  const m = mon.c.monster;
  const p = mon.c.pos;
  if (!m || !p) return false;
  const def = ctx.defs.monster(mon.def);
  const useeit = canseemon(ctx, mon);
  const haseyes = !def.flags.includes('noeyes');
  if (m.asleep && haseyes) {
    m.asleep = false;
    if (!useeit) return false;
    say(ctx, 'zap.flash_awakens', { mon: monNam(ctx, mon) });
    return true;
  }
  if (def.glyph.ch === 'y') return false; // S_LIGHT
  if (resistsBlnd(ctx, mon)) {
    if (useeit) {
      const level = levelOf(ctx);
      say(ctx, level.lit[cellIndex(level, p.x, p.y)] ? 'zap.flash_shines' : 'zap.illuminated', {
        mon: monNam(ctx, mon),
      });
    }
    return false;
  }
  // dist2() from the flash's source: the camera or broken wand is at her square (otmp->ox)
  const hp = heroPos(ctx);
  const tmp = (hp.x - p.x) ** 2 + (hp.y - p.y) ** 2;
  if (useeit) say(ctx, 'zap.blinded_by_flash', { mon: monNam(ctx, mon) });
  if (alive(ctx, mon.id)) {
    setmangry(ctx, mon.id, true); // !context.mon_moving
    if (tmp < 9 && !eshkOf(ctx, mon.id) && ctx.rng.rn2(4))
      monflee(ctx, mon.id, ctx.rng.rn2(4) ? ctx.rng.rnd(100) : 0, false, true);
    // mcansee = 0; mblinded = (tmp < 3) ? 0 : rnd(1 + 50 / tmp)
    setMblinded(ctx, mon.id, tmp < 3 ? 0 : ctx.rng.rnd(1 + Math.trunc(50 / tmp)));
  }
  return useeit;
}

/**
 * A cancellation beam hits a magical trap: it explodes (`20 + d(3, 6)`, a magical blast she
 * gets the blame for) and is gone; the wand is learned when she saw it. An undestroyable trap
 * (the vibrating square) shrugs it off and is seen. ref: src/zap.c maybe_explode_trap() (no
 * shieldeff() animation)
 */
function maybeExplodeTrap(ctx: Ctx, src: ZapSource, x: number, y: number): void {
  if (caseOf(otypOf(src)) !== WAN.cancellation) return;
  const level = levelOf(ctx);
  const ttmp = trapHere(level, x, y);
  if (ttmp && undestroyableTrap(ttmp.def)) {
    if (cansee(ctx, x, y)) {
      ttmp.seen = true;
      learn(ctx, src);
    }
    return;
  }
  if (!ttmp || !isMagicalTrap(ttmp.def)) return;
  const seeit = cansee(ctx, x, y);
  // note: this explosion mustn't destroy the wand
  explode(ctx, x, y, { trap: true, by: 'hero' }, 20 + ctx.rng.d(3, 6), 'magical');
  if (ctx.state.gameOver) return;
  ctx.removeTrap(level.id, { x, y }); // deltrap()
  if (seeit) learn(ctx, src);
}

// ---------------------------------------------------------------------------------------------
// immediate wands: bhit(), bhitm(), bhito(), bhitpile()

/**
 * A Knight carrying her quest artifact (the Magic Mirror of Merlin) does double damage with
 * force bolt, striking, turn undead and drain life. ref: src/zap.c bhitm() `dbldam`
 */
const dbldam = (ctx: Ctx): boolean => roleIs(ctx.state, 'knight') && uHave(ctx.state, 'questart');

/**
 * The wand of opening hits a saddled monster: "The saddled pony's saddle falls to the floor." (an
 * unseen one's "A saddle falls to the floor."; "... falls off." when she spots it but not its
 * square) and it drops there (mdrop_obj()); her steed's saddle coming off throws her
 * (update_mon_extrinsics(): DISMOUNT_FELL). ref: src/zap.c bhitm() WAN_OPENING; src/steal.c
 * mdrop_obj()
 */
function releaseSaddle(ctx: Ctx, mon: Entity, saddle: Entity, at: Pos): void {
  const level = getLevel(ctx.state);
  const item = xnameOf(ctx.state, ctx.defs, saddle); // distant_name(obj, xname)
  const spotted = canSpotMon(ctx, mon);
  const what = { key: 'zap.mon_saddle', params: { mon: monNam(ctx, mon), item } };
  if (cansee(ctx, at.x, at.y))
    say(ctx, 'zap.saddle_falls_to', {
      what: spotted ? what : { key: 'zap.a_saddle', params: { item } },
      surface: surfaceKey(ctx, level, at.x, at.y),
    });
  else if (spotted) say(ctx, 'zap.saddle_falls_off', { what });
  removeFromInventory(ctx, saddle.id); // extract_from_minvent(mon, obj, FALSE, TRUE)
  if (!flooreffects(ctx, saddle, at.x, at.y, 'fall')) {
    placeOnFloor(ctx, saddle.id, level.id, at.x, at.y); // place_object() + stackobj()
  }
  // removing steed's saddle throws rider (done last, after placing it on the floor)
  if (isSteed(ctx.state, mon.id) && ctx.state.entities[String(mon.id)]?.c.monster)
    dismountSteed(ctx, 'fell');
}

/**
 * ref: src/zap.c bhitm(): the monster is hit by the wand's or spell's effect.
 */
export function bhitm(ctx: Ctx, mon: Entity, src: ZapSource, at: Pos): void {
  let wake = true;
  let helpful = false;
  let learnIt = false;
  let revealInvis = false;
  const otyp = otypOf(src);
  const oclass = src.kind;
  switch (caseOf(otyp)) {
    case WAN.striking:
    case SPE.forceBolt:
      revealInvis = true;
      learnIt = cansee(ctx, at.x, at.y);
      if (resistsMagm(ctx, mon)) {
        say(ctx, 'zap.boing');
      } else if (isSwallowed(ctx) || ctx.rng.rnd(20) < 10 + findMac(ctx.state, ctx.defs, mon.id)) {
        let dmg = ctx.rng.d(2, 12);
        if (dbldam(ctx)) dmg *= 2;
        if (otyp === SPE.forceBolt) dmg = spellDamageBonus(ctx.state, dmg);
        say(ctx, oclass === 'wand' ? 'zap.wand_hit' : 'zap.spell_hit', {
          mon: monNam(ctx, mon),
          ex: exclam(dmg),
        });
        resist(ctx, mon, dmg, oclass);
      } else {
        say(ctx, oclass === 'wand' ? 'zap.wand_miss' : 'zap.spell_miss', {
          mon: monNam(ctx, mon),
        });
        learnIt = false;
      }
      break;
    case SPE.healing:
    case SPE.extraHealing: {
      const healamt = ctx.rng.d(6, otyp === SPE.extraHealing ? 8 : 4);
      revealInvis = true;
      if (mon.def === 'nh:pestilence') {
        // Pestilence will always resist; damage is half of (healamt/2)
        resist(ctx, mon, Math.trunc(healamt / 2), oclass);
        break;
      }
      wake = false; // wakeup() makes the target angry
      // healmon(mtmp, healamt, 0)
      const hp = mon.c.hp;
      const delta = hp ? hp.max - hp.cur : 0;
      if (hp) hp.cur = hp.cur + healamt > hp.max ? hp.max : hp.cur + healamt;
      // "plain healing must be blessed to cure blindness; extra healing only needs to not be
      // cursed, so spell always cures" (skilled_spell: a blessed spellbook's spell)
      if ((src.kind === 'spell' && src.blessed) || otyp === SPE.extraHealing)
        mcureblindness(ctx, mon, canseemon(ctx, mon));
      if (canseemon(ctx, mon))
        say(ctx, otyp === SPE.extraHealing ? 'zap.looks_much_better' : 'zap.looks_better', {
          mon: monNam(ctx, mon),
        });
      const m = mon.c.monster;
      const healer = roleIs(ctx.state, 'healer');
      // a Healer learns from healing her pet: experience for the hit points restored
      if ((m?.tame ?? 0) > 0 && healer && delta > 0)
        gainExperience(ctx, ctx.state.playerId, Math.min(delta, healamt));
      if ((m?.tame ?? 0) > 0 || m?.peaceful)
        adjalign(ctx, healer ? 1 : Math.sign(uState(ctx.state).alignType));
      break;
    }
    case WAN.makeInvisible: {
      const oldinvis = monInvisible(ctx, mon);
      const couldsee = canseemon(ctx, mon);
      // format the monster's name before altering its visibility
      const nam = monNam(ctx, mon);
      setMinvis(ctx, mon, false);
      if (!oldinvis && knownInvisible(ctx, mon)) {
        say(ctx, 'zap.turns_transparent', { mon: nam });
        revealInvis = true;
        learnIt = true;
      } else if (couldsee && !canseemon(ctx, mon)) {
        // the same message as a teleported monster ending up out of sight: ambiguous
        say(ctx, 'tele.mon_vanishes', { mon: nam });
      }
      break;
    }
    case WAN.slow:
      if (!resist(ctx, mon, 0)) monAdjustSpeed(ctx, mon, -1, () => learn(ctx, src));
      break;
    case WAN.speed:
      if (!resist(ctx, mon, 0)) monAdjustSpeed(ctx, mon, 1, () => learn(ctx, src));
      helpful = true; // wake but don't anger a peaceful target
      break;
    case WAN.locking: {
      const r = closeholdingtrap(ctx, mon);
      wake = r.done;
      learnIt = r.noticed;
      break;
    }
    case WAN.probing:
      wake = false;
      revealInvis = true;
      probeMonster(ctx, mon);
      learnIt = true;
      break;
    case WAN.opening: {
      wake = false; // don't want immediate counterattack
      if (ustuck(ctx) === mon.id) {
        releaseHold(ctx);
        learnIt = true;
        break;
      }
      const r = openholdingtrap(ctx, mon);
      learnIt ||= r.noticed;
      if (r.done) break;
      const f = openfallingtrap(ctx, mon);
      learnIt ||= f.noticed;
      if (f.done) break;
      if (otyp !== SPE.knock) {
        // the wand of opening releases a saddle (zapped at her steed, she falls off)
        const saddle = wornSaddle(ctx.state, mon.id);
        if (saddle) releaseSaddle(ctx, mon, saddle, at);
        break;
      }
      // the spell of knock pushes a small monster back
      wake = true;
      if (msize(ctx.defs.monster(mon.def)) < MZ_HUMAN && !mIsSteadfast(ctx, mon)) {
        if (canseemon(ctx, mon)) say(ctx, 'zap.knocked_back', { mon: monNam(ctx, mon) });
        const hp = heroPos(ctx);
        mhurtle(ctx, mon, at.x - hp.x, at.y - hp.y, ctx.rng.rnd(2));
      } else if (canseemon(ctx, mon)) say(ctx, 'zap.doesnt_budge', { mon: monNam(ctx, mon) });
      if (alive(ctx, mon.id)) {
        // wakeup(mtmp, !mindless(mtmp->data)); the wake below follows
        if (ctx.defs.monster(mon.def).flags.includes('mindless')) wakeGently(ctx, mon);
        else wakeup(ctx, mon.id);
        abuseDog(ctx, mon.id);
      }
      break;
    }
    case WAN.cancellation:
      cancelMonst(ctx, mon, src, true, false);
      break;
    case SPE.stoneToFlesh:
      if (isGolem(ctx.defs.monster(mon.def))) {
        const name = monNam(ctx, mon); // before possible polymorph
        let mesg: string;
        // turn stone golem into flesh golem
        if (
          mon.def === 'nh:stone_golem' &&
          newcham(ctx, mon, ctx.defs.monster('nh:flesh_golem'), { byHero: true })
        )
          mesg = 'golem.stf.turns_to_flesh';
        else if (mon.def === 'nh:flesh_golem') mesg = 'golem.stf.fleshier';
        else mesg = 'golem.stf.rather_fleshy';
        if (canseemon(ctx, mon)) say(ctx, mesg, { mon: name });
      } else wake = false; // (no stone-disguised mimics revealed: that_is_a_mimic())
      break;
    case WAN.polymorph:
    case SPE.polymorph:
      if (mon.def === LONG_WORM && isBypassed(mon.id)) {
        // "if a long worm has mcorpsenm set, it was polymorphed by the current zap and shouldn't
        // be affected if hit again" (on its new tail)
      } else if (resistsMagm(ctx, mon)) {
        // magic resistance protects from polymorph traps, so make it guard against involuntary
        // polymorph attacks too... (shieldeff_mon() is not shown)
      } else if (!resist(ctx, mon, 0, oclass)) {
        const giveMsg =
          !hasProp(hero(ctx), P.HALLUC) && (canseemon(ctx, mon) || engulfingU(ctx, mon.id));
        // dropped inventory (due to death by system shock, or loss of wielded weapon and/or worn
        // armor due to limitations of new shape) won't be hit by this zap
        for (const o of minvent(ctx, mon.id)) bypassObj(o.id);
        // natural shapechangers aren't affected by system shock
        const cham = chamOf(ctx, mon.id);
        if (cham === null && !ctx.rng.rn2(25)) {
          if (canseemon(ctx, mon)) {
            say(ctx, 'zap.shudders', { mon: monNam(ctx, mon) });
            learnIt = true;
          }
          // no corpse after system shock
          killedByHero(ctx, mon, true);
        } else if (
          newcham(ctx, mon, null, { polyspot: true, msg: giveMsg, byHero: true }) ||
          // if shapechange failed because there aren't enough eligible candidates (most likely
          // for vampshifter), try reverting to original form
          (cham !== null &&
            ctx.defs.isMonster(cham) &&
            newcham(ctx, mon, ctx.defs.monster(cham), {
              polyspot: true,
              msg: giveMsg,
              byHero: true,
            }))
        ) {
          if (giveMsg && (canSpotMon(ctx, mon) || engulfingU(ctx, mon.id))) learnIt = true;
        }
        // "flag to indicate that mtmp became a long worm on current zap" (MCORPSENM)
        if (ctx.state.entities[String(mon.id)]?.def === LONG_WORM) bypassObj(mon.id);
      }
      break;
    case WAN.undeadTurning: {
      wake = false;
      if (unturnDead(ctx, mon)) wake = true;
      const mdat = ctx.defs.monster(mon.def);
      if (mdat.flags.includes('undead') || isVampshifter(ctx, mon)) {
        revealInvis = true;
        wake = true;
        let dmg = ctx.rng.rnd(8);
        if (dbldam(ctx)) dmg *= 2;
        if (otyp === SPE.turnUndead) dmg = spellDamageBonus(ctx.state, dmg);
        // context.bypasses: a corpse it leaves is not revived by this same zap
        const before = new Set(itemsHere(ctx, at.x, at.y).map((o) => o.id));
        const resisted = resist(ctx, mon, dmg, oclass);
        for (const o of itemsHere(ctx, at.x, at.y)) if (!before.has(o.id)) bypassObj(o.id);
        if (!resisted && alive(ctx, mon.id)) monflee(ctx, mon.id, 0, false, true);
      }
      break;
    }
    case WAN.teleportation:
      // the wand is known if the monster is seen where it lands (or stays)
      revealInvis = !uTeleportMon(ctx, mon, true);
      learnIt = canSpotMon(ctx, mon);
      break;
    case WAN.light: // (broken wand)
      if (flashHitsMon(ctx, mon)) {
        learnIt = true;
        revealInvis = true;
      }
      break;
    case WAN.sleep: {
      // (broken wand) wakeup() doesn't rouse victims of temporary sleep, so `wake` stays
      const spe = src.kind === 'wand' ? (src.item.c.item?.spe ?? 0) : 0;
      revealInvis = true;
      if (sleepMonst(ctx, mon, ctx.rng.d(1 + spe, 12), 'wand')) sleptMonst(ctx, mon);
      if (!blind(ctx)) learnIt = true;
      break;
    }
    case SPE.drainLife: {
      // monhp_per_lvl(): d8, a golem's golemhp() / its base level, rnd(4) at level 0 (no adult
      // dragons)
      const lvl = mon.c.monster?.level ?? 0;
      const d8 = ctx.rng.rnd(8);
      const mdat = ctx.defs.monster(mon.def);
      let dmg = isGolem(mdat)
        ? Math.trunc(golemhp(mdat.id) / mdat.level)
        : lvl
          ? d8
          : ctx.rng.rnd(4);
      if (dbldam(ctx)) dmg *= 2;
      dmg = spellDamageBonus(ctx.state, dmg);
      if (resistsDrli(ctx, mon)) {
        // shieldeff_mon()
      } else if (!resist(ctx, mon, dmg, oclass) && alive(ctx, mon.id)) {
        const hp = mon.c.hp;
        const m = mon.c.monster;
        if (hp && m) {
          hp.cur -= dmg;
          hp.max -= dmg;
          // die if already level 0, regardless of hit points
          if (hp.cur < 1 || hp.max <= 0 || m.level < 1) killedByHero(ctx, mon);
          else {
            m.level--;
            if (canseemon(ctx, mon)) say(ctx, 'zap.seems_weaker', { mon: monNam(ctx, mon) });
          }
        }
      }
      break;
    }
    case WAN.nothing:
    default:
      wake = false;
      break;
  }
  if (wake && alive(ctx, mon.id)) {
    if (helpful) wakeGently(ctx, mon);
    else wakeup(ctx, mon.id);
    mRespond(ctx, mon);
  }
  // reveal_invis: a monster she can't spot on a square she sees, hit by something noticeable,
  // is remembered as `I` (never the engulfer: `if (engulfing_u(mtmp)) reveal_invis = FALSE`)
  if (revealInvis && alive(ctx, mon.id) && !engulfingU(ctx, mon.id)) {
    if (cansee(ctx, at.x, at.y) && !canSpotMon(ctx, mon)) mapInvisible(ctx, at.x, at.y);
  }
  if (learnIt) learn(ctx, src);
}

/**
 * ref: src/zap.c bhito() for a floor object; returns 1 when it was affected. `byHero` is C's
 * `!context.mon_moving` (false for a monster's wand: muse.ts mbhit()).
 */
export function bhito(
  ctx: Ctx,
  obj: Entity,
  src: ZapSource,
  x: number,
  y: number,
  byHero = true,
): number {
  let res = 0;
  let learnIt = false;
  const otyp = otypOf(src);
  // a monster's gear dropped by its polymorph, a corpse of an undead this zap destroyed
  if (isBypassed(obj.id)) return 0;
  // her ball is unaffected; opening unlocks her chain
  if (isUball(ctx.state, obj.id)) return 0;
  if (isUchain(ctx.state, obj.id)) {
    if (caseOf(otyp) !== WAN.opening) return 0;
    unpunish(ctx);
    learn(ctx, src);
    return 1;
  }
  switch (caseOf(otyp)) {
    case WAN.polymorph:
    case SPE.polymorph:
      if (objUnpolyable(ctx, obj)) break;
      res = 1;
      bumpConduct(ctx, 'polypiles'); // KMH, conduct
      // (a box's lock context is dropped when the box is gone)
      if (objShudders(ctx, obj)) {
        if (cansee(ctx, x, y)) learnIt = true;
        const material = doOsshock(ctx, obj, x, y, polyZapped === null);
        if (material !== null) polyZapped = material;
        break;
      }
      polyObj(ctx, obj, null);
      break;
    case WAN.probing:
      // only containers and statues tell anything new (every object is dknown here)
      if (isContainer(ctx.defs, obj) || obj.def === STATUE) {
        const inside = contents(ctx.state, obj.id);
        if (!inside.length)
          say(ctx, 'zap.probe.empty', { item: xnameOf(ctx.state, ctx.defs, obj) });
        else
          ctx.emit({
            type: 'list',
            titleKey: 'zap.probe.contents',
            items: inside.map((o) => doname(ctx.state, ctx.defs, o)),
          });
        res = 1;
        learnIt = true;
      }
      break;
    case WAN.striking:
    case SPE.forceBolt: {
      // learn the type if you see or hear something break (the sound could be implicit)
      const maybeLearn = cansee(ctx, x, y) || !deaf(ctx.state);
      if (obj.def === BOULDER) {
        if (cansee(ctx, x, y)) say(ctx, 'zap.boulder_falls_apart');
        else youHear(ctx, 'zap.hear_crumbling');
        fractureRock(ctx, obj, byHero); // by_you = !context.mon_moving
        learnIt = maybeLearn;
        res = 1;
        break;
      }
      if (obj.def === STATUE) {
        // "The statue shatters." (a hallucinating hero sees a random monster shatter)
        if (breakStatue(ctx, obj, byHero)) {
          if (!cansee(ctx, x, y)) youHear(ctx, 'zap.hear_crumbling');
          else if (hasProp(getPlayer(ctx.state), P.HALLUC))
            say(ctx, 'zap.mon_shatters', { mon: `@${rndmonnam(ctx)}` });
          else say(ctx, 'statue.shatters');
        }
        learnIt = maybeLearn;
        res = 1;
        break;
      }
      // hero_breaks() (a monster's zap: breaks()): something fragile breaks (heard if not seen);
      // breakobj() charges her for a shop's goods she breaks
      if (!breaktest(ctx, obj)) break;
      const it = obj.c.item;
      if (obj.def === EGG) {
        say(ctx, 'egg.splat'); // breakmsg()
        if (byHero) heroBreaksFloorObj(ctx, obj, x, y);
        breakEggs(ctx, obj, byHero);
        learnIt = maybeLearn;
        break;
      }
      if (obj.def === 'nh:cream_pie' || obj.def === MELON) {
        breakmsg(ctx, obj, cansee(ctx, x, y)); // "What a mess!" / "Splat!"
        if (byHero) heroBreaksFloorObj(ctx, obj, x, y);
        ctx.remove(obj.id);
        learnIt = maybeLearn;
        break;
      }
      if (cansee(ctx, x, y))
        say(ctx, it && it.quantity !== 1 ? 'kick.shatter' : 'kick.shatters', {
          item: xnameOf(ctx.state, ctx.defs, obj),
        });
      else youHear(ctx, 'zap.hear_shatter');
      if (byHero) heroBreaksFloorObj(ctx, obj, x, y);
      ctx.remove(obj.id);
      learnIt = maybeLearn;
      break;
    }
    case WAN.opening:
    case WAN.locking:
      if (isBox(ctx, obj)) res = boxlock(ctx, obj, otyp) ? 1 : 0;
      learnIt = res !== 0;
      break;
    case WAN.cancellation:
      cancelItem(ctx, obj);
      res = 1;
      break;
    case SPE.drainLife:
      drainItem(ctx, obj, true);
      res = 1;
      break;
    case WAN.teleportation:
      rloco(ctx, obj);
      res = 1;
      break;
    case SPE.stoneToFlesh:
      res = stoneToFleshObj(ctx, obj);
      break;
    case WAN.undeadTurning: {
      // ref: revive_egg(): generic eggs with no monster will never hatch
      if (obj.def === EGG) {
        const of = obj.c.item?.corpseOf;
        if (of && !deadSpecies(ctx.state, ctx.defs, of)) attachEggHatchTimeout(ctx, obj.id, 0);
        break;
      }
      if (obj.def !== CORPSE) break;
      const corpsname = cxnameSingular(ctx, obj);
      // corpse_revive_type(): the saved traits' kind (a zombie's corpse rises as the zombie)
      const corpsenm = getMtraits(ctx.state, obj.id)?.def ?? obj.c.item?.corpseOf;
      // get corpse's location before revive() uses it up
      // explicit revival magic overrides timer-based no-revive
      const r = revive(ctx, obj, byHero, true);
      if (!r) break; // no monster implies corpse was left intact
      res = 1;
      if (cansee(ctx, x, y)) {
        if (canSpotMon(ctx, r.mon)) {
          const tame = (r.mon.c.monster?.tame ?? 0) > 0;
          say(ctx, tame ? 'zap.resurrected_tame' : 'zap.resurrected', {
            mon: monNam(ctx, r.mon),
          });
          learnIt = true;
        } else {
          // saw corpse but don't see monster: placed at a different spot
          say(ctx, 'zap.corpse_disappears', { corpse: corpsname });
        }
      } else {
        // couldn't see corpse's location: a Healer hears it
        if (
          roleIs(ctx.state, 'healer') &&
          !deaf(ctx.state) &&
          corpsenm !== undefined &&
          ctx.defs.isMonster(corpsenm) &&
          !nonliving(ctx.defs.monster(corpsenm))
        ) {
          if (!hasProp(hero(ctx), P.HALLUC))
            youHear(ctx, 'zap.hear_reviving', { corpse: corpsname });
          else youHear(ctx, 'zap.hear_defibrillator');
          learnIt = true;
        }
        if (canSpotMon(ctx, r.mon)) say(ctx, 'zap.mon_appears', { mon: monNam(ctx, r.mon) });
      }
      if (learnIt) exercise(ctx, 'wis', true);
      break;
    }
    default:
      break;
  }
  if (learnIt) learn(ctx, src);
  return res;
}

/** gp.poly_zapped: the material of a shuddering object that may meld the pile into a golem */
let polyZapped: string | null = null;

/**
 * ref: src/zap.c bhitpile(): every object on the square; the number affected. Then polypiling
 * may make a golem (create_polymon()), boulders go back on top of the pile, and a boulder made
 * there fills a pit (fill_pit()).
 */
export function bhitpile(ctx: Ctx, src: ZapSource, x: number, y: number): number {
  let hit = 0;
  const otyp = otypOf(src);
  if (otyp === WAN.striking || otyp === SPE.forceBolt) {
    // a statue trap there brings its statue to life before the pile is hit
    const levelId = heroPos(ctx).level;
    const t = trapHere(levelOf(ctx), x, y);
    if (t?.def === TRAP.statue && activateStatueTrap(ctx, levelId, t, true)) learn(ctx, src);
  }
  polyZapped = null;
  const levelId = heroPos(ctx).level;
  // the pile from the top down
  const pileOf = (): Entity[] =>
    itemsAt(ctx.defs, ctx.state, levelId, x, y).sort(
      (a, b) => (b.c.item?.placed ?? 0) - (a.c.item?.placed ?? 0) || b.id - a.id,
    );
  for (const o of pileOf()) {
    if (!ctx.state.entities[String(o.id)]?.c.pos) continue;
    hit += bhito(ctx, o, src, x, y);
  }
  if (polyZapped !== null) createPolymon(ctx, pileOf(), polyZapped);
  // boulders are expected to be on top: re-stack the pile when a non-boulder is above one
  // (recreate_pile_at())
  const pile = pileOf();
  const firstNon = pile.findIndex((o) => o.def !== BOULDER);
  if (firstNon >= 0 && pile.slice(firstNon).some((o) => o.def === BOULDER)) {
    for (const o of [...pile].reverse()) {
      const it = o.c.item;
      if (it && o.def === BOULDER) it.placed = ctx.state.seq++;
    }
  }
  if (levelId === ctx.state.currentLevel) fillPit(ctx, x, y);
  return hit;
}

/**
 * The beam of an immediate wand: rn1(8, 6) squares, each monster on the way is hit (costing 3
 * of the range), then the objects; doors are opened, locked or broken, and the beam stops at a
 * wall or closed door; a drawbridge is opened, closed or destroyed (zapMapDrawbridge()).
 * ref: src/zap.c bhit() with ZAPPED_WAND, zap_map()
 */
function bhit(ctx: Ctx, src: ZapSource, dir: Dir): void {
  const level = levelOf(ctx);
  const otyp = otypOf(src);
  const d = DIRS[dir];
  let range = ctx.rng.rn2(8) + 6;
  let { x, y } = heroPos(ctx);
  let shopdoor = false;
  while (range-- > 0) {
    x += d.x;
    y += d.y;
    if (!inBounds(level, x, y)) break;
    // zap_map(): cancellation blows up a magical trap
    maybeExplodeTrap(ctx, src, x, y);
    if (ctx.state.gameOver) return;
    zapMapDrawbridge(ctx, src, level, x, y);
    if (ctx.state.gameOver) return;
    // zap_map(): probing maps the square and reveals a secret door; unseen on the Rogue level,
    // the doorway it opens is felt ("You feel a draft.": ref: src/zap.c zap_map())
    if (otyp === WAN.probing && isSdoor(cellId(level, x, y))) {
      setTerrain(level, x, y, cvtSdoorToDoor(level, cellId(level, x, y)));
      if (cansee(ctx, x, y)) {
        say(ctx, 'zap.probe.sdoor');
        learn(ctx, src);
      } else if (isRogueLevel(level)) draftMessage(ctx, false);
    }
    // zap_map(): probing reveals undiscovered traps
    if (otyp === WAN.probing && probeTrap(ctx, level, x, y)) learn(ctx, src);
    const typIsSdoor = isSdoor(cellId(level, x, y));
    const before = terrainAt(ctx, level, x, y);
    const mon = monAt(ctx, x, y);
    if (mon) {
      bhitm(ctx, mon, src, { x, y });
      if (ctx.state.gameOver) return;
      range -= 3;
    } else if (otyp === WAN.probing && markedUnseen(ctx, x, y)) {
      // ref: bhit(): probing past a remembered `I` with nothing there forgets it
      unmapInvisible(ctx, x, y);
    }
    if (bhitpile(ctx, src, x, y)) range--;
    if (
      (before.door !== undefined || typIsSdoor) &&
      (caseOf(otyp) === WAN.opening ||
        caseOf(otyp) === WAN.locking ||
        otyp === WAN.striking ||
        otyp === SPE.forceBolt)
    ) {
      const res = doorlock(ctx, otyp, x, y);
      if (res && (cansee(ctx, x, y) || (otyp === WAN.striking && !deaf(ctx.state))))
        learn(ctx, src);
      if (res === 'broken' && inAnyShop(level, x, y)) {
        shopdoor = true;
        addDamage(ctx, x, y, SHOP_DOOR_COST);
      }
    }
    // the terrain read before the door handling decides (a secret door stops the beam)
    if (!zapPos(before) || closedDoor(terrainAt(ctx, level, x, y))) break;
  }
  if (shopdoor) payForDamage(ctx, 'destroy', false);
}

/**
 * Probing finds the trap at (x, y): "You find a teleportation trap.", or "You find the vibrating
 * square!" on the invocation level. A hallucinating hero is told of it even when she knew it
 * ("the" 1 time in 4; no hallucinatory trap names here, as in find_trap()). True when the wand
 * is learned (a new trap, not hallucinating). ref: src/zap.c zap_map() (probing's `t_at()` block)
 */
function probeTrap(ctx: Ctx, level: Level, x: number, y: number): boolean {
  const t = trapHere(level, x, y);
  if (!t) return false;
  const already = t.seen;
  const hallu = hasProp(hero(ctx), P.HALLUC);
  t.seen = true; // seetrap()
  if (already && !hallu) return false;
  const useThe = hallu
    ? ctx.rng.rn2(4) === 0
    : t.def === TRAP.vibrating && invocationLev(ctx.state, level);
  say(ctx, useThe ? 'zap.probe.find_the_trap' : 'zap.probe.find_trap', { trap: `@${t.def}` });
  return !hallu;
}

/**
 * A lateral beam at (x, y), a drawbridge's span or portcullis: opening and knock lower the
 * raised bridge when they hit its portcullis; locking and wizard lock raise the lowered one;
 * striking and force bolt destroy it unless they only pass over the moat in front of a raised
 * one. Learned when the bridge or the spot is seen (striking always).
 * ref: src/zap.c zap_map() (`!u.dz`)
 */
function zapMapDrawbridge(ctx: Ctx, src: ZapSource, level: Level, x: number, y: number): void {
  const db = findDrawbridge(ctx, level, x, y);
  if (!db) return;
  const seen = (): boolean => cansee(ctx, db.x, db.y) || cansee(ctx, x, y);
  let learnIt = false;
  switch (caseOf(otypOf(src))) {
    case WAN.opening:
      // dbwall: 'closed door' of raised drawbridge
      if (isDbWall(level, x, y)) {
        if (seen()) learnIt = true;
        openDrawbridge(ctx, db.x, db.y);
      }
      break;
    case WAN.locking:
      // drawbridge_down: span of lowered drawbridge
      if (seen() && isLoweredSpan(level, db.x, db.y)) learnIt = true;
      closeDrawbridge(ctx, db.x, db.y);
      break;
    case WAN.striking:
    case SPE.forceBolt:
      // !drawbridge_up: not spot in front of raised bridge, so either span of lowered bridge
      // or portcullis
      if (!isRaisedSpan(level, x, y)) {
        learnIt = true;
        destroyDrawbridge(ctx, db.x, db.y);
      }
      break;
    default:
      break;
  }
  if (learnIt) learn(ctx, src);
}

/**
 * What lies buried at (x, y): "Things that are buried here:" and their names; the count. (The
 * objects under water or lava a levitating hero probes are not listed.)
 * ref: src/invent.c display_binventory() (as_if_seen: every object is seen up close here)
 */
function displayBinventory(ctx: Ctx, level: Level, x: number, y: number): number {
  const objs = buriedAt(ctx.state, level.id, x, y);
  if (objs.length)
    ctx.emit({
      type: 'list',
      titleKey: 'zap.probe.buried',
      items: objs.map((o) => doname(ctx.state, ctx.defs, o)),
    });
  return objs.length;
}

/** ref: include/rm.h IS_FURNITURE() */
const isFurniture = (ctx: Ctx, level: Level, x: number, y: number): boolean =>
  isFurnitureId(ctx.defs, terrainAt(ctx, level, x, y).id);

/**
 * An immediate wand or spell zapped up or down; true when the hero learns what it is. Probing
 * probes the ceiling or the floor and the objects on it; opening down frees her from a bear trap
 * or pit, or sets off the trap door, hole or pit she stands on; locking down springs a bear
 * trap on her or turns a hole into a trap door; striking up dislodges a rock (2 times in 3),
 * down shatters a trap door into a hole she may fall through. Then a down zap hits the objects
 * under her (teleportation sends them away); stone to flesh bleeds from the ceiling or pools at
 * her feet when nothing lies there. Opening at a raised portcullis lowers its drawbridge;
 * locking (striking) down on a lowered bridge or at its open portcullis raises (destroys) it.
 * On Home 1 the stairs down ripple under an opening zap until the leader allows the descent, no
 * rock falls from its ceiling and stone to flesh up does nothing.
 * ref: src/zap.c zap_updown() (no hiding under objects)
 */
function zapUpdown(ctx: Ctx, src: ZapSource, dir: 'up' | 'down'): boolean {
  const otyp = otypOf(src);
  const level = levelOf(ctx);
  const { x, y } = heroPos(ctx);
  const ttmp = trapHere(level, x, y);
  const ceiling = (): Msg => ({ key: ceilingKey(ctx, level, x, y) });
  let disclose = false;
  switch (caseOf(otyp)) {
    case WAN.probing: {
      let ptmp = 0;
      if (dir === 'up') say(ctx, 'zap.probe_up', { ceiling: ceiling() });
      else {
        ptmp += bhitpile(ctx, src, x, y);
        // zap_map(): the trap under her is revealed (its learnwand() is weffects()' disclose
        // here, which this case always sets)
        probeTrap(ctx, level, x, y);
        if (isFurniture(ctx, level, x, y)) say(ctx, 'zap.probe_beneath_it');
        else say(ctx, 'zap.probe_beneath', { surface: surfaceKey(ctx, level, x, y) });
        ptmp += displayBinventory(ctx, level, x, y);
      }
      if (!ptmp) say(ctx, 'zap.probe_nothing');
      return true; // its own bhitpile
    }
    case WAN.opening:
      // up or down, but at closed portcullis only
      if (isDbWall(level, x, y)) {
        const db = findDrawbridge(ctx, level, x, y);
        if (db) {
          openDrawbridge(ctx, db.x, db.y);
          disclose = true;
          if (ctx.state.gameOver) return disclose;
        }
      } else if (
        dir === 'down' &&
        terrainAt(ctx, level, x, y).stairs === 'down' &&
        !isLadder(terrainAt(ctx, level, x, y).id) &&
        isQstart(ctx.state, level) &&
        !okToQuest(ctx.state)
      ) {
        // can't use the stairs down to quest level 2 until leader "unlocks" them; give feedback
        // if you try
        say(ctx, 'quest.stairs_ripple');
        disclose = true;
      }
      // down releases her from a bear trap or pit, or sets off a trap door, hole or pit
      if (dir === 'down') {
        if (utrap(ctx)) disclose = openholdingtrap(ctx, null).noticed || disclose;
        else disclose = openfallingtrap(ctx, null, false).noticed || disclose;
      }
      break;
    case SPE.stoneToFlesh:
      if (
        isAirLevel(ctx.state, level) ||
        isWaterLevel(ctx.state, level) ||
        uinwater(ctx) ||
        (dir === 'up' && isQstart(ctx.state, level))
      )
        say(ctx, 'zap.nothing_happens');
      else if (dir === 'up') say(ctx, 'zap.stf.blood_drips');
      else if (itemsHere(ctx, x, y).length === 0) {
        // Print this message only if there wasn't an engraving affected here.
        if (engrAt(ctx, level, x, y)?.type !== 'engrave')
          say(ctx, levitating(ctx) ? 'zap.stf.blood_pools_beneath' : 'zap.stf.blood_pools');
      }
      break;
    case WAN.striking:
    case SPE.forceBolt:
    case WAN.locking: {
      const striking = caseOf(otyp) !== WAN.locking;
      // down at open bridge or up or down at open portcullis
      const db = (
        isLoweredSpan(level, x, y)
          ? dir === 'down'
          : isDrawbridgeWall(ctx, level, x, y) !== null && !isDbWall(level, x, y)
      )
        ? findDrawbridge(ctx, level, x, y)
        : null;
      if (db) {
        if (!striking) closeDrawbridge(ctx, db.x, db.y);
        else destroyDrawbridge(ctx, db.x, db.y);
        disclose = true;
        if (ctx.state.gameOver) return disclose;
      } else if (
        striking &&
        dir === 'up' &&
        ctx.rng.rn2(3) &&
        !isAirLevel(ctx.state, level) &&
        !isWaterLevel(ctx.state, level) &&
        !uinwater(ctx) &&
        !isQstart(ctx.state, level)
      ) {
        // similar to zap_dig()
        say(ctx, 'zap.rock_dislodged', { ceiling: ceiling() });
        rockOnHead(ctx, level, x, y);
      } else if (dir === 'down' && ttmp) {
        let held = false;
        if (!striking) {
          const r = closeholdingtrap(ctx, null);
          disclose = r.noticed || disclose;
          held = r.done; // now stuck in a bear trap
        }
        if (held) {
          // nothing more
        } else if (striking && ttmp.def === TRAP.trapdoor) {
          // striking transforms a trap door into a hole
          if (blind(ctx) && !ttmp.seen) say(ctx, 'zap.trapdoor_something_shatters');
          else if (!ttmp.seen) say(ctx, 'zap.trapdoor_found_shatters');
          else {
            say(ctx, 'zap.trapdoor_shatters');
            disclose = true;
          }
          ttmp.def = TRAP.hole;
          ttmp.seen = true;
          dotrap(ctx, ttmp); // might fall down the hole
        } else if (!striking && ttmp.def === TRAP.hole) {
          // locking transforms a hole into a trap door; she won't fall now
          ttmp.def = TRAP.trapdoor;
          if (blind(ctx) || !ttmp.seen) say(ctx, 'zap.dust_swirls');
          else {
            say(ctx, 'zap.trapdoor_appears');
            disclose = true;
          }
        }
      }
      break;
    }
    default:
      break;
  }
  // down: the objects at <x,y> of wherever she is now, as C does after a fall
  if (dir === 'down' && !ctx.state.gameOver) {
    bhitpile(ctx, src, x, y);
    // zap_map(): cancellation blows up the magical trap under her
    if (!ctx.state.gameOver) maybeExplodeTrap(ctx, src, x, y);
    if (!ctx.state.gameOver) zapMapEngraving(ctx, src, levelOf(ctx), x, y);
  }
  return disclose;
}

/**
 * A down zap at the engraving there (not a headstone): polymorph makes a new random one,
 * cancellation and make invisible erase it, teleportation sends it elsewhere on the level, stone
 * to flesh smooths an engraved one and striking and force bolt scuff it. None of these discloses
 * the wand. ref: src/zap.c zap_map() (`u.dz > 0`)
 */
function zapMapEngraving(ctx: Ctx, src: ZapSource, level: Level, x: number, y: number): void {
  const e = engrAt(ctx, level, x, y);
  // subset of engraving effects; none sets `disclose'
  if (!e || e.type === 'headstone') return;
  const otyp = otypOf(src);
  switch (caseOf(otyp)) {
    case WAN.polymorph:
    case SPE.polymorph: {
      delEngrAt(ctx, level, x, y);
      const r = randomEngraving(ctx, ctx);
      makeEngrAt(ctx, level, x, y, r.text, r.pristine, ctx.state.turn, null);
      break;
    }
    case WAN.cancellation:
    case WAN.makeInvisible:
      delEngrAt(ctx, level, x, y);
      break;
    case WAN.teleportation:
      rlocEngr(ctx, level, x, y);
      break;
    case SPE.stoneToFlesh:
      if (e.type === 'engrave') {
        // only affects things in stone
        say(ctx, hasProp(hero(ctx), P.HALLUC) ? 'zap.stf.floor_butter' : 'zap.stf.edges_smoother');
        wipeEngrAt(ctx, level, x, y, ctx.rng.d(2, 4), true);
      }
      break;
    case WAN.striking:
    case SPE.forceBolt:
      wipeEngrAt(ctx, level, x, y, ctx.rng.d(2, 4), true);
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------------------------
// directionless wands: zapnodir()

/**
 * Reveals secret doors, secret corridors and unseen traps the hero could see within BOLT_LIM.
 * ref: src/detect.c findit(), findone() (no hidden monsters, trapped doors or boxes)
 */
export function findit(ctx: Ctx): number {
  const level = levelOf(ctx);
  let sdoors = 0;
  let scorrs = 0;
  let traps = 0;
  for (const i of clearArea(ctx, 8)) {
    const x = i % level.width;
    const y = (i - x) / level.width;
    const id = cellId(level, x, y);
    if (isSdoor(id)) {
      // cvt_sdoor_to_door(): the door keeps its doormask (closed or locked); a Rogue doorway
      setTerrain(level, x, y, cvtSdoorToDoor(level, id));
      sdoors++;
    } else if (id === T.scorr) {
      setTerrain(level, x, y, T.corr);
      scorrs++;
    }
    const t = trapHere(level, x, y);
    // ("shouldn't successful 'find' reveal and activate statue traps?")
    if (t && !t.seen && t.def !== TRAP.statue) {
      t.seen = true;
      traps++;
    }
  }
  const parts: Msg[] = [];
  const part = (n: number, what: string): void => {
    if (n)
      parts.push(
        n > 1 ? { key: `zap.found.${what}s`, params: { n } } : { key: `zap.found.${what}` },
      );
  };
  part(sdoors, 'sdoor');
  part(scorrs, 'scorr');
  part(traps, 'trap');
  const [a, b, c] = parts;
  if (a && b && c) say(ctx, 'zap.reveal', { what: { key: 'zap.join3', params: { a, b, c } } });
  else if (a && b) say(ctx, 'zap.reveal', { what: { key: 'zap.join2', params: { a, b } } });
  else if (a) say(ctx, 'zap.reveal', { what: a });
  else say(ctx, 'zap.find_nothing');
  return sdoors + scorrs + traps;
}

/**
 * The Bell of Opening's opening of one square: locked boxes there are unlocked; a secret door
 * becomes a door and a closed or locked one opens (a booby-trapped one explodes: "KABOOM!!" next
 * to her, else "You see/hear an explosion!", and is left an empty doorway); a secret corridor
 * becomes a corridor; an unseen trap is seen, and whoever is held in it is freed or sent down a
 * trap door; a raised drawbridge comes down. Returns how many things opened.
 * ref: src/detect.c openone() (Norep(): the explosion is told once per ringing)
 */
function openone(ctx: Ctx, level: Level, x: number, y: number, said: { boom: boolean }): number {
  let num = 0;
  for (const o of itemsHere(ctx, x, y)) {
    if (isBox(ctx, o) && o.c.item?.locked) {
      delete o.c.item.locked;
      num++;
    }
  }
  // let it fall to the next cases. could be on trap.
  const id = cellId(level, x, y);
  const t = id === undefined ? undefined : ctx.defs.terrain(id);
  if (isSdoor(id) || (t !== undefined && closedDoor(t))) {
    if (isSdoor(id)) setTerrain(level, x, y, cvtSdoorToDoor(level, id)); // .typ = DOOR
    const now = cellId(level, x, y);
    if (now === T.doorway) return num + 1; // the Rogue level's doorway: nothing more to open
    if (doorTrapped(ctx, level.id, x, y)) {
      setTerrain(level, x, y, T.doorway); // D_NODOOR
      setDoorTrapped(ctx, level.id, x, y, false);
      const hp = heroPos(ctx);
      if ((hp.x - x) ** 2 + (hp.y - y) ** 2 < 3) bTrapped(ctx, 'door');
      else if (!said.boom) {
        said.boom = true;
        // Norep(): "You see/hear/feel the shock of an explosion!"
        say(
          ctx,
          cansee(ctx, x, y)
            ? 'open.see_explosion'
            : !deaf(ctx.state)
              ? 'open.hear_explosion'
              : 'open.feel_explosion',
        );
      }
      wakeNearto(ctx, x, y, 11 * 11);
    } else openDoorAt(ctx, level, { x, y }); // D_ISOPEN
    ctx.emit({ type: 'doorOpened', pos: { x, y } });
    return num + 1;
  }
  if (id === T.scorr) {
    setTerrain(level, x, y, T.corr);
    return num + 1;
  }
  const trap = trapHere(level, x, y);
  if (trap) {
    if (!trap.seen && trap.def !== TRAP.statue) {
      trap.seen = true;
      num++;
    }
    const hp = heroPos(ctx);
    const here = hp.level === level.id && hp.x === x && hp.y === y;
    const mon = here ? null : monAt(ctx, x, y);
    if (here || mon) {
      if (openholdingtrap(ctx, mon).done || openfallingtrap(ctx, mon).done) num++;
    }
    return num;
  }
  const db = findDrawbridge(ctx, level, x, y);
  // make sure it isn't an open drawbridge
  if (db && isRaisedSpan(level, db.x, db.y)) {
    openDrawbridge(ctx, db.x, db.y);
    num++;
  }
  return num;
}

/**
 * The Bell of Opening's ringing: an engulfer lets her out ("The purple worm opens its mouth!" for
 * a digester; "Its mouth opens!" blind) and -1 is returned; else every square she could see within
 * BOLT_LIM is opened (openone()) and the count returned. ref: src/detect.c openit()
 */
export function openit(ctx: Ctx): number {
  if (isSwallowed(ctx)) {
    const id = ustuck(ctx);
    const mon = id === null ? undefined : ent(ctx, id);
    if (mon) {
      if (digests(ctx.defs.monster(mon.def))) {
        // purple worm
        if (hasProp(hero(ctx), P.BLINDED)) say(ctx, 'open.its_mouth');
        else say(ctx, 'zap.opens_mouth', { mon: monNam(ctx, mon) });
      }
      expels(ctx, mon, true);
    }
    return -1;
  }
  const level = levelOf(ctx);
  const said = { boom: false };
  let num = 0;
  for (const i of clearArea(ctx, 8)) {
    // (a trap door sent her down: the rest stays shut)
    if (ctx.state.gameOver || heroPos(ctx).level !== level.id) break;
    const x = i % level.width;
    num += openone(ctx, level, x, (i - x) / level.width, said);
  }
  return num;
}

/**
 * A directionless wand or spell. A wand of wishing's wish is asked with `wishVia`'s action and
 * data when given (engraving with it: the engraving goes on after the wish), else with the zap
 * action's. ref: src/zap.c zapnodir()
 */
export function zapnodir(
  ctx: Ctx,
  src: ZapSource,
  wishVia?: { action: DefId; data: Record<string, Json> },
): void {
  let known = false;
  switch (caseOf(otypOf(src))) {
    case WAN.light:
      known = !blind(ctx);
      litroom(ctx, true, false);
      break;
    case WAN.secretDoor:
      known = true; // findit() gives feedback even when nothing is found
      findit(ctx);
      break;
    case WAN.stasis:
      // no immediately obvious effect, and no message so that it isn't distinguishable from other
      // NODIR wands that produce no message; for multiple zaps, keep the longest duration
      setStasis(ctx, heroPos(ctx).level, ctx.state.turn + ctx.rng.rn2(21) + 10); // rn1(21, 10)
      break;
    case WAN.createMonster:
      if (createCritters(ctx, ctx.rng.rn2(23) !== 0 ? 1 : ctx.rng.rn2(7) + 2, null)) known = true;
      break;
    case WAN.wishing:
      if (luckOf(ctx.state) + ctx.rng.rn2(5) < 0) {
        say(ctx, 'zap.unfortunately');
        break;
      }
      // the wand of wishing asks what to wish for, so it always becomes discovered (objects are
      // always dknown here); makewish(): the answer comes back to the zap action's answer()
      known = true;
      if (src.kind === 'wand') {
        if (wishVia)
          askWish(ctx, wishVia.action, { ...wishVia.data, tries: 0, wizard: false } as WishData);
        else {
          const data: ZapWishData = { tries: 0, wizard: false, wand: src.item.id };
          askWish(ctx, ZAP_ID, data);
        }
      }
      break;
    case WAN.enlightenment:
      known = true; // objects are always dknown here
      // do_enlightenment_effect() always describes enlightenment
      doEnlightenmentEffect(ctx);
      break;
    default:
      break;
  }
  if (known) learnScored(ctx, src);
}

/** The wish in progress from a wand of wishing, with the wand to check for dust after it. */
interface ZapWishData extends WishData {
  wand: EntityId;
}

// ---------------------------------------------------------------------------------------------
// cancellation

/** The attribute bonus of a worn ring that cancel_item() takes away. ref: cancel_item() */
const RING_ATTR: Readonly<Record<string, Attr>> = {
  'nh:ring_of_gain_strength': 'str',
  'nh:ring_of_gain_constitution': 'con',
  'nh:ring_of_adornment': 'cha',
};

/**
 * Cancels an object: a worn ring's attribute bonus goes, a magic object (or an enchanted weapon,
 * armor or weapon-tool) loses its enchantment or charges (spe 0, or -1 "cancelled" for a wand),
 * scrolls become blank paper, spellbooks blank spellbooks, potions water (see invisible fruit
 * juice when it exists), and it is neither blessed nor cursed; a shop makes her pay for altering
 * its goods. ref: src/zap.c cancel_item() (no gauntlets of dexterity, helms of brilliance,
 * crystal balls, magic lamps, the Candelabrum, novels, potions of acid or sickness, or revive
 * timers in the subset; their cases are kept where they cost nothing), src/mkobj.c unbless(),
 * uncurse()
 */
export function cancelItem(ctx: Ctx, obj: Entity): void {
  const it = obj.c.item;
  if (!it) return;
  const otyp = obj.def;
  const def = ctx.defs.object(otyp);
  const carried = it.carriedBy === ctx.state.playerId;
  // costly_alteration(): carried shop goods are billed, floor goods in a shop too
  const alter = (how: 'cancel' | 'uncurse' | 'unbless'): void => {
    if (carried) costlyAlteration(ctx, obj, how, null);
    else if (it.carriedBy === null && it.containedIn === undefined && obj.c.pos)
      costlyAlteration(ctx, obj, how, obj.c.pos);
  };
  if (carried) {
    // handle items being worn by hero
    const which = RING_ATTR[otyp];
    const a = hero(ctx).c.attributes;
    if (which && a && (it.equipped === 'ringL' || it.equipped === 'ringR')) {
      const base = rawAttr(ctx.state, which) - abon(ctx.state, which);
      addAbon(ctx, which, -it.spe);
      setRawAttr(ctx, which, acurrClamp(which, base + abon(ctx.state, which)));
    }
    loseAbon(ctx, obj, it.spe); // gauntlets of dexterity, helm of brilliance
  }
  // cancelled item might not be in hero's possession but cancellation is presumed to be
  // instigated by hero
  const weptool = def.class === 'tool' && def.weapon !== undefined;
  if (
    def.magic ||
    (it.spe && (def.class === 'armor' || def.class === 'weapon' || weptool)) ||
    otyp === 'nh:potion_of_acid' ||
    otyp === 'nh:potion_of_sickness' ||
    (otyp === POT_WATER && it.buc !== 'uncursed') ||
    // not magic; cancels to blank spellbook
    otyp === NOVEL
  ) {
    const cancelledSpe = def.class === 'wand' || otyp === 'nh:crystal_ball' ? -1 : 0;
    if (
      it.spe !== cancelledSpe &&
      otyp !== WAN.cancellation && // can't cancel cancellation
      otyp !== 'nh:magic_lamp' && // cancelling doesn't remove djinni
      otyp !== 'nh:candelabrum_of_invocation'
    ) {
      alter('cancel');
      it.spe = cancelledSpe;
    }
    switch (def.class) {
      case 'scroll':
        alter('cancel');
        obj.def = 'nh:scroll_of_blank_paper';
        it.spe = 0;
        break;
      case 'spellbook':
        if (otyp !== 'nh:spellbook_of_cancellation' && otyp !== 'nh:book_of_the_dead') {
          alter('cancel');
          obj.def = BLANK_PAPER;
          // cancelling a novel is more involved than a spellbook
          if (otyp === NOVEL) blankNovel(ctx, obj); // old type
        }
        break;
      case 'potion':
        alter(otyp !== POT_WATER ? 'cancel' : it.buc === 'cursed' ? 'uncurse' : 'unbless');
        if (
          (otyp === 'nh:potion_of_sickness' || otyp === 'nh:potion_of_see_invisible') &&
          ctx.defs.isObject('nh:potion_of_fruit_juice')
        )
          obj.def = 'nh:potion_of_fruit_juice';
        else {
          obj.def = POT_WATER;
          setDiluted(it, false); // same as any other water
        }
        break;
      default:
        break;
    }
  }
  // unbless(), uncurse(): Luck and weights follow from the state
  it.buc = 'uncursed';
  figBucChanged(ctx, obj.id);
}

/** ref: include/objects.h POT_WATER */
const POT_WATER: DefId = 'nh:potion_of_water';

/**
 * Cancels a monster, or the hero: it resists (resist() against the wand's class; the hero only
 * with magic resistance when someone else cancels her), else the inventory is cancelled first
 * when it zapped itself (`selfCancel`), a monster is marked `mcan` and returns to its own form
 * (normal_shape(): a shapeshifter for good, a beast lycanthrope, a mimic unhiding) and a
 * polymorphed hero returns to her own form ("Your amulet grows hot for a moment, then cools."
 * with Unchanging). A clay golem dies ("Some writing vanishes from the clay golem's head!"), as
 * does a hero in clay golem form, even with Unchanging. True when it did not resist.
 * `allowCancelKill` false (Magicbane, a `weapon` source: resist() at the weapon's level 10) leaves
 * the clay golem alive for the hit to kill. ref: src/zap.c cancel_monst()
 */
export function cancelMonst(
  ctx: Ctx,
  mdef: Entity | 'hero',
  src: ZapSource | { kind: 'weapon' },
  youattack: boolean,
  selfCancel: boolean,
  allowCancelKill = true,
): boolean {
  const youdefend = mdef === 'hero';
  if (youdefend ? !youattack && antimagic(ctx) : resist(ctx, mdef, 0, src.kind)) return false;
  if (selfCancel) {
    // 1st cancel inventory (AC follows from find_ac())
    const owner = youdefend ? ctx.state.playerId : mdef.id;
    for (const o of inventoryOf(ctx.state, owner)) cancelItem(ctx, o);
  }
  // now handle special cases
  if (youdefend) {
    // a polymorphed hero (a lycanthrope in beast form too) returns to normal form unless
    // Unchanging; a clay golem form dies; it does not cure lycanthropy or polymorphitis
    const h = getPlayer(ctx.state);
    if (upolyd(ctx.state)) {
      if (heroFormId(ctx.state) === 'nh:clay_golem') {
        if (!blind(ctx)) say(ctx, 'golem.writing_vanishes_you');
        // "dark" rather than "heavy" is intentional
        else say(ctx, hasProp(h, P.HALLUC) ? 'golem.feel_dark_headed' : 'golem.feel_light_headed');
        if (h.c.hp) h.c.hp.cur = 0; // fatal; death handled by rehumanize()
      }
      if (hasProp(h, P.UNCHANGING) && (h.c.hp?.cur ?? 0) > 0) say(ctx, 'zap.cancel.amulet_hot');
      else rehumanize(ctx);
    }
  } else {
    setCancelled(ctx, mdef.id);
    // force shapeshifter into its base form or mimic to unhide
    normalShape(ctx, mdef);
    if (mdef.def === 'nh:clay_golem') {
      if (canseemon(ctx, mdef)) say(ctx, 'adtyp.writing_vanishes', { mon: monNam(ctx, mdef) });
      // !allow_cancel_kill is for Magicbane, where clay golem will be killed somewhere back up
      // the call/return chain...
      if (!allowCancelKill) {
        // (it lives on)
      } else if (youattack) killedByHero(ctx, mdef);
      else monkilled(ctx, mdef.id, true); // monkilled(mdef, "", AD_SPEL)
    }
  }
  return true;
}

/**
 * The hero's wand or spell ray from her square. ref: src/zap.c ubuzz() for type 0..9 and
 * 10..19 (`spell`: the book)
 */
function buzz(ctx: Ctx, ray: Ray, nd: number, dir: Dir | 'up' | 'down', spell: DefId | null): void {
  buzzFrom(
    ctx,
    ray,
    nd,
    heroPos(ctx),
    dir,
    spell ? { by: 'hero', spell, wakeup } : { by: 'hero', wakeup },
  );
}

// ---------------------------------------------------------------------------------------------
// zapping yourself

/** Killers for zapping oneself (NO_KILLER_PREFIX in NetHack: "zapped herself with ..."). */
const SELF_KILLER: Readonly<Record<string, string>> = {
  [WAN.striking]: '!@killer.zap.self.striking',
  [WAN.lightning]: '!@killer.zap.self.lightning',
  [WAN.fire]: '!@killer.zap.self.fire',
  [WAN.cold]: '!@killer.zap.self.cold',
  [WAN.magicMissile]: '!@killer.zap.self.magic_missile',
};

/**
 * She teleports by her own zap (at herself, or down at her steed: they go together); true when
 * that teaches her the wand: with control, or when she lands out of sight of where she was, or 4
 * or more squares away. ref: src/zap.c zapyourself() and zap_steed() WAN_TELEPORTATION
 */
function teleSelf(ctx: Ctx): boolean {
  const was = { ...heroPos(ctx) };
  tele(ctx); // controlled: the cell is asked for after the zap
  const now = heroPos(ctx);
  const level = levelOf(ctx);
  const sight = clearPath(
    level,
    cellRules(level, ctx.defs).opaque,
    now.x,
    now.y,
    was.x,
    was.y,
    blockersOf(ctx, level.id),
  );
  return teleControlled(ctx) || !sight || (now.x - was.x) ** 2 + (now.y - was.y) ** 2 >= 16;
}

/** The wands and spells zap_steed() hands to bhitm() for her steed. */
const STEED_BHITM: ReadonlySet<DefId> = new Set<DefId>([
  WAN.makeInvisible,
  WAN.cancellation,
  SPE.cancellation,
  WAN.polymorph,
  SPE.polymorph,
  WAN.striking,
  SPE.forceBolt,
  WAN.slow,
  SPE.slowMonster,
  WAN.speed,
  SPE.healing,
  SPE.extraHealing,
  SPE.drainLife,
  WAN.opening,
  SPE.knock,
]);

/**
 * A directional wand or spell zapped down from the saddle hits her steed: probing probes it,
 * teleportation (or teleport away) takes her and it elsewhere together, and the beams of
 * STEED_BHITM work on it as on any monster (striking, healing, polymorph, the wand of opening's
 * saddle...). False for anything else (rays, digging, locking...), which goes on as a zap down.
 * ref: src/zap.c zap_steed() (no SPE_CURE_SICKNESS: not a directional spell)
 */
function zapSteed(ctx: Ctx, src: ZapSource): boolean {
  const steed = uSteed(ctx.state);
  if (!steed) return false;
  const otyp = otypOf(src);
  if (otyp === WAN.probing) {
    withSteedAt(ctx, () => probeMonster(ctx, steed));
    learn(ctx, src);
    return true;
  }
  if (otyp === WAN.teleportation || otyp === SPE.teleportAway) {
    // you go together; same criteria as when unmounted (zapyourself)
    if (teleSelf(ctx)) learn(ctx, src);
    return true;
  }
  if (!STEED_BHITM.has(otyp)) return false;
  const { x, y } = heroPos(ctx);
  withSteedAt(ctx, () => bhitm(ctx, steed, src, { x, y }));
  return true;
}

/**
 * ref: src/zap.c zapyourself(); `ordinary` false for a broken wand (striking hits for
 * `d(1 + spe, 6)` without "You bash yourself!", sleep says "You fall asleep!", light flashes).
 * Returns the damage to take.
 */
export function zapyourself(ctx: Ctx, src: ZapSource, ordinary = true): number {
  const h = hero(ctx);
  let learnIt = false;
  let damage = 0;
  const otyp = otypOf(src);
  switch (caseOf(otyp)) {
    case WAN.striking:
    case SPE.forceBolt:
      learnIt = true;
      if (antimagic(ctx)) {
        say(ctx, 'zap.boing');
        monstseesu(ctx, M_SEEN.magr);
      } else {
        if (ordinary) {
          say(ctx, 'zap.self.bash');
          damage = ctx.rng.d(2, 12);
        } else damage = ctx.rng.d(1 + speOf(src), 6);
        exercise(ctx, 'str', false);
        monstunseesu(ctx, M_SEEN.magr);
      }
      break;
    case WAN.lightning: {
      learnIt = true;
      const orig = ctx.rng.d(12, 6);
      if (!hasProp(h, P.SHOCK_RES)) {
        say(ctx, 'zap.self.shock');
        damage = orig;
        exercise(ctx, 'con', false);
        monstunseesu(ctx, M_SEEN.elec);
      } else {
        say(ctx, 'zap.self.unharmed');
        monstseesu(ctx, M_SEEN.elec);
        ugolemeffects(ctx, 'elec', orig);
      }
      destroyItems(ctx, h.id, 'elec', orig);
      if (ctx.state.gameOver) return 0;
      flashburn(ctx, ctx.rng.rnd(100));
      break;
    }
    case WAN.fire: {
      learnIt = true;
      const orig = ctx.rng.d(12, 6);
      if (hasProp(h, P.FIRE_RES)) {
        say(ctx, 'zap.self.warm');
        monstseesu(ctx, M_SEEN.fire);
        ugolemeffects(ctx, 'fire', orig);
      } else {
        say(ctx, 'zap.self.afire');
        damage = orig;
        monstunseesu(ctx, M_SEEN.fire);
      }
      burnAwaySlime(ctx);
      erodeArmor(ctx, h.id, 'burn'); // burnarmor()
      destroyItems(ctx, h.id, 'fire', orig);
      igniteItems(ctx, h.id);
      break;
    }
    case WAN.cold: {
      learnIt = true;
      const orig = ctx.rng.d(12, 6);
      if (hasProp(h, P.COLD_RES)) {
        say(ctx, 'zap.self.chill');
        monstseesu(ctx, M_SEEN.cold);
        ugolemeffects(ctx, 'cold', orig);
      } else {
        say(ctx, 'zap.self.popsicle');
        damage = orig;
        monstunseesu(ctx, M_SEEN.cold);
      }
      destroyItems(ctx, h.id, 'cold', orig);
      break;
    }
    case WAN.magicMissile:
      learnIt = true;
      if (antimagic(ctx)) {
        say(ctx, 'zap.self.missiles_bounce');
        monstseesu(ctx, M_SEEN.magr);
      } else {
        damage = ctx.rng.d(4, 6);
        say(ctx, 'zap.self.idiot');
        monstunseesu(ctx, M_SEEN.magr);
      }
      break;
    case WAN.speed:
      // no longer gives intrinsic, but gives very fast speed instead
      speedUp(ctx, ctx.rng.rn2(25) + 50);
      learnIt = true;
      break;
    case WAN.sleep:
    case SPE.sleep:
      learnIt = true;
      if (hasProp(h, P.SLEEP_RES)) {
        say(ctx, 'zap.self.not_sleepy');
        monstseesu(ctx, M_SEEN.sleep);
      } else {
        say(ctx, ordinary ? 'zap.self.sleep_ray' : 'zap.self.fall_asleep');
        monstunseesu(ctx, M_SEEN.sleep);
        nomulNow(ctx, ctx.rng.rnd(50), 'helpless.asleep', { key: 'eat.wake_up' }); // fall_asleep()
      }
      break;
    case SPE.healing:
    case SPE.extraHealing: {
      learnIt = true; // (no effect for spells...)
      const extra = otyp === SPE.extraHealing;
      healup(
        ctx,
        ctx.rng.d(6, extra ? 8 : 4),
        0,
        false,
        (src.kind === 'spell' && src.blessed) || extra,
      );
      say(ctx, extra ? 'zap.self.feel_much_better' : 'zap.self.feel_better');
      break;
    }
    case SPE.fireball:
      say(ctx, 'zap.self.fireball');
      explode(
        ctx,
        h.c.pos?.x ?? 0,
        h.c.pos?.y ?? 0,
        { spell: 'fire', wandClass: true, by: 'hero' },
        ctx.rng.d(6, 6),
        'fiery',
      );
      break;
    case SPE.drainLife:
      if (!hasProp(h, P.DRAIN_RES)) {
        learnIt = true; // (no effect for spells...)
        losexp(ctx, '@killer.life_drainage');
      }
      damage = 0; // no additional damage
      break;
    case WAN.slow:
      if (hasIntrinsic(h, P.FAST) || timeoutLeft(ctx.state, h, P.FAST) > 0) {
        learnIt = true;
        uSlowDown(ctx);
      }
      break;
    case WAN.makeInvisible: {
      // test before changing HInvis
      const msg = !heroInvisible(ctx.state) && !blind(ctx) && !heroInvisBlocked(ctx.state);
      if (heroInvisBlocked(ctx.state)) {
        // a mummy wrapping absorbs it and protects her
        const wrap = wornIn(ctx.state, h.id, 'cloak');
        if (wrap) say(ctx, 'zap.self.itchy', { item: xnameOf(ctx.state, ctx.defs, wrap) });
        break;
      }
      incrItimeout(ctx.state, h, P.INVIS, ctx.rng.rn2(15) + 31); // rn1(15, 31)
      if (msg) {
        learnIt = true;
        selfInvisMessage(ctx);
      }
      break;
    }
    case WAN.opening:
      if (ustuck(ctx) !== null) {
        releaseHold(ctx);
        learnIt = true;
      }
      if (punished(ctx.state)) {
        learnIt = true;
        unpunish(ctx);
      }
      // invent is hit iff hero doesn't escape from a trap
      {
        const r = utrap(ctx) ? openholdingtrap(ctx, null) : { done: false, noticed: false };
        learnIt ||= r.noticed;
        if (!r.done) {
          boxlockInvent(ctx, otyp);
          learnIt ||= openfallingtrap(ctx, null).noticed; // trigger previously escaped trapdoor
        }
      }
      break;
    case WAN.locking: {
      // similar logic to opening; invent is hit iff no trap triggered
      const r = utrap(ctx) ? { done: false, noticed: false } : closeholdingtrap(ctx, null);
      learnIt ||= r.noticed;
      if (utrap(ctx) || !r.done) boxlockInvent(ctx, otyp);
      break;
    }
    case WAN.probing:
      learnIt = true;
      ustatusline(ctx);
      break;
    case WAN.cancellation:
      cancelMonst(ctx, 'hero', src, true, true);
      break;
    case WAN.polymorph:
    case SPE.polymorph:
      if (!hasProp(h, P.UNCHANGING)) {
        learnIt = true;
        polyself(ctx);
      }
      break;
    case WAN.undeadTurning:
      learnIt = true;
      // unturn_you(): her carried corpses (a hero is never undead: no polymorph)
      unturnDead(ctx, 'hero');
      say(ctx, 'zap.self.shudder');
      break;
    case WAN.death: {
      const form = heroForm(ctx);
      if (form && (nonliving(form) || form.flags.includes('demon'))) {
        say(ctx, otyp === WAN.death ? 'zap.self.harmless_beam' : 'zap.self.no_deader');
        break;
      }
      say(ctx, 'zap.self.irradiate');
      say(ctx, 'zap.self.you_die');
      // they might survive with an amulet of life saving
      learn(ctx, src);
      done(ctx, uhimKey(ctx.state, '!@killer.zap.self.death'));
      return 0;
    }
    case WAN.teleportation:
      learnIt = teleSelf(ctx);
      break;
    case WAN.light: {
      // (broken wand) lightdamage() hurts only a gremlin: no polymorph
      const dmg = ctx.rng.d(speOf(src), 25) + ctx.rng.rnd(25);
      if (!blind(ctx) && !h.c.helpless) learnIt = true; // flashburn() blinded her
      flashburn(ctx, dmg);
      break;
    }
    case SPE.stoneToFlesh: {
      if (heroFormId(ctx.state) === 'nh:stone_golem') {
        learnIt = true;
        polymonLate(ctx, 'nh:flesh_golem');
      }
      if (isStoned(ctx.state)) {
        learnIt = true;
        fixPetrification(ctx); // saved!
      }
      // but at a cost..
      const { x, y } = heroPos(ctx);
      for (const o of inventoryOf(ctx.state, h.id)) {
        if (!ent(ctx, o.id)) continue;
        if (bhito(ctx, o, src, x, y)) learnIt = true;
      }
      // it is possible that we can now merge some inventory (not worn items)
      let didmerge: boolean;
      do {
        didmerge = false;
        const inv = inventoryOf(ctx.state, h.id);
        for (let i = 0; !didmerge && i < inv.length; i++) {
          const a = inv[i];
          if (!a?.c.item || a.c.item.equipped !== null) continue;
          for (let j = i + 1; j < inv.length; j++) {
            const b = inv[j];
            if (b && merged(ctx, a, b)) {
              didmerge = true;
              break;
            }
          }
        }
      } while (didmerge);
      break;
    }
    case WAN.nothing:
    default:
      break;
  }
  if (learnIt) learn(ctx, src);
  return damage;
}

// ---------------------------------------------------------------------------------------------
// weffects() and the z command

/**
 * The effect of zapping a wand or casting a directional spell. `dir` is a direction, 'self',
 * 'up', 'down' or null for a directionless one. ref: src/zap.c weffects(); zapyourself() for
 * 'self' (with the losehp() of dozap() and spelleffects(): "zapped herself with a spell");
 * zap_updown() for an immediate one up or down; a spell's ray has `u.ulevel / 2 + 1` dice
 */
export function weffectsFrom(ctx: Ctx, src: ZapSource, dir: ZapDir | null): void {
  clearBypasses();
  const otyp = otypOf(src);
  const kind =
    src.kind === 'wand'
      ? (ctx.defs.object(otyp).wand?.dir ?? 'nodir')
      : (SPELL_INFO[otyp]?.dir ?? 'nodir');
  // weffects()'s exercise; dozap() and spelleffects() call zapyourself() instead for 'self'
  if (kind === 'nodir' || dir !== 'self') exercise(ctx, 'wis', true);
  if (kind === 'nodir' || dir === null) {
    zapnodir(ctx, src);
    return;
  }
  if (dir === 'self') {
    const damage = zapyourself(ctx, src);
    if (damage && !ctx.state.gameOver)
      losehp(
        ctx,
        damage,
        uhimKey(
          ctx.state,
          src.kind === 'spell'
            ? '!@killer.zap.self.spell'
            : (SELF_KILLER[otyp] ?? '!@killer.zap.self.striking'),
        ),
      );
    return;
  }
  // ref: weffects(): zapped straight down from the saddle, it may hit her steed
  if (dir === 'down' && riding(ctx.state) && zapSteed(ctx, src)) {
    learnScored(ctx, src); // disclose
    return;
  }
  if (kind === 'immediate') {
    zapsetup(); // reset obj_zapped
    // ref: weffects(): `if (u.uswallow) (void) bhitm(u.ustuck, obj)`
    const sw = uswallow(ctx);
    const engulfer = sw ? ent(ctx, sw.mon) : undefined;
    if (engulfer?.c.pos) bhitm(ctx, engulfer, src, { x: engulfer.c.pos.x, y: engulfer.c.pos.y });
    else if (dir === 'up' || dir === 'down') {
      if (zapUpdown(ctx, src, dir)) learnScored(ctx, src);
    } else bhit(ctx, src, dir);
    zapwrapup(ctx); // give feedback for obj_zapped
    return;
  }
  if (caseOf(otyp) === WAN.digging) {
    zapDig(ctx, dir);
    learnScored(ctx, src); // disclose
    return;
  }
  const ray = RAY_OF[otyp];
  if (!ray) return;
  learnScored(ctx, src); // disclose: a ray is always seen
  if (src.kind === 'spell')
    buzz(ctx, ray, Math.trunc((hero(ctx).c.experience?.level ?? 1) / 2) + 1, dir, otyp);
  else buzz(ctx, ray, otyp === WAN.magicMissile ? 2 : 6, dir, null);
}

/**
 * The effect of zapping a wand of the subset (ObjectDef.zap): {@link weffectsFrom} with the wand.
 */
export function weffects(ctx: Ctx, user: EntityId, item: EntityId, dir: ZapDir | null): void {
  const wand = ent(ctx, item);
  if (!wand || user !== ctx.state.playerId) return; // monsters don't zap yet
  weffectsFrom(ctx, { kind: 'wand', item: wand }, dir);
}

/** `zap` for every wand of the subset (attached to the defs in index.ts). */
export const WAND_ZAPS: Readonly<Record<string, NonNullable<ObjectDef['zap']>>> =
  Object.fromEntries(Object.values(WAN).map((id) => [id, weffects]));

/** ref: src/zap.c zappable(): uses a charge, maybe wresting the last one */
export function zappable(ctx: Ctx, wand: Entity): boolean {
  const it = wand.c.item;
  if (!it) return false;
  if (it.spe < 0 || (it.spe === 0 && ctx.rng.rn2(WAND_WREST_CHANCE))) return false;
  if (it.spe === 0) say(ctx, 'zap.wrest');
  it.spe--;
  return true;
}

/** ref: src/zap.c backfire(): the cursed wand explodes */
function backfire(ctx: Ctx, wand: Entity): void {
  const it = wand.c.item;
  say(ctx, 'zap.explodes', { item: xnameOf(ctx.state, ctx.defs, wand) });
  const dmg = ctx.rng.d((it?.spe ?? 0) + 2, 6);
  useupall(ctx, wand.id);
  losehp(ctx, dmg, '@killer.destroy.wand');
}

/** After the zap: a wand with no charges left (spe < 0) turns to dust. ref: dozap() */
function afterZap(ctx: Ctx, id: EntityId): number {
  const wand = ent(ctx, id);
  if (wand?.c.item && wand.c.item.carriedBy === ctx.state.playerId && wand.c.item.spe < 0) {
    say(ctx, 'zap.dust', { item: xnameOf(ctx.state, ctx.defs, wand) });
    useupall(ctx, id);
  }
  return NORMAL_SPEED;
}

const heroItem = (ctx: Ctx, id: unknown): Entity | null => {
  if (typeof id !== 'number') return null;
  const e = ctx.state.entities[String(id)];
  return e?.c.item?.carriedBy === ctx.state.playerId ? e : null;
};

function itemArg(action: PlayerAction): unknown {
  return action.type === 'mod' ? (action.args as { item?: unknown } | undefined)?.item : undefined;
}

/** A zap's direction: one of the eight, at herself ('.'), up ('<') or down ('>'). */
export type ZapDir = Dir | 'self' | 'up' | 'down';

/** The direction prompt of another mod's wand (ObjectDef.zap knows no up or down). */
const FLAT_DIRECTIONS: readonly PromptOption[] = [
  ...DIR_LIST.map((d) => ({ value: d, key: `dir.${d}` })),
  { value: 'self', key: 'zap.dir.self' },
];

/** The direction prompt: the eight directions, yourself ('.'), up ('<') and down ('>'). */
export const ZAP_DIRECTIONS: readonly PromptOption[] = [
  ...FLAT_DIRECTIONS,
  { value: 'up', key: 'zap.dir.up' },
  { value: 'down', key: 'zap.dir.down' },
];

/**
 * The answer to the direction prompt, impaired: a stunned (or 1 time in 5 confused) hero zaps a
 * random way, even when aiming at herself, but never when aiming up or down. Undefined when
 * the answer is no direction. ref: src/cmd.c getdir() `!u.dz && (Stunned || (Confusion &&
 * !rn2(5)))` -> confdir()
 */
export function zapDirOf(ctx: Ctx, value: Json): ZapDir | undefined {
  if (value === 'up' || value === 'down') return value;
  if (value === 'self') return uMaybeImpaired(ctx) ? confdir(ctx) : 'self';
  const d = DIR_LIST.find((x) => x === value);
  return d === undefined ? undefined : getdirImpaired(ctx, d);
}

/** Vanilla wands zap through weffects(), which knows up and down. */
const zapsUpDown = (ctx: Ctx, wand: Entity): boolean => ctx.defs.object(wand.def).zap === weffects;

/** Calls the wand's def zap (weffects for vanilla wands, which also take up and down). */
function doZapEffect(ctx: Ctx, wand: Entity, dir: ZapDir | null): void {
  const def = ctx.defs.object(wand.def);
  if (dir === 'up' || dir === 'down') {
    if (zapsUpDown(ctx, wand)) weffectsFrom(ctx, { kind: 'wand', item: wand }, dir);
    return;
  }
  if (def.zap) def.zap(ctx, ctx.state.playerId, wand.id, dir);
}

const isWishData = (raw: Json): raw is Json & ZapWishData =>
  raw !== null && typeof raw === 'object' && !Array.isArray(raw) && typeof raw['wand'] === 'number';

// ref: src/zap.c dozap(), the z command
const zap: ActionDef = {
  id: ZAP_ID,
  labelKey: 'action.nh:zap',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    if (target.kind !== 'item') return [];
    const e = heroItem(ctx, target.id);
    if (!e || ctx.defs.object(e.def).class !== 'wand') return [];
    const form = heroForm(ctx);
    if (form && nohands(form)) return [];
    return [
      { action: { type: 'mod', action: ZAP_ID, args: { item: e.id } }, labelKey: 'action.nh:zap' },
    ];
  },
  perform(ctx, action) {
    const wand = heroItem(ctx, itemArg(action));
    if (!wand || ctx.defs.object(wand.def).class !== 'wand') return 0;
    // a form without hands can't zap (no time). ref: src/zap.c dozap()
    const form = heroForm(ctx);
    if (form && nohands(form)) {
      say(ctx, 'zap.nohands');
      return 0;
    }
    if (checkCapacity(ctx)) return 0;
    checkUnpaid(ctx, wand); // ref: dozap(): check_unpaid(obj), a usage fee in a shop
    const needDir = ctx.defs.object(wand.def).wand?.dir !== 'nodir';
    if (!zappable(ctx, wand)) {
      say(ctx, 'zap.nothing_happens');
    } else if (wand.c.item?.buc === 'cursed' && !ctx.rng.rn2(WAND_BACKFIRE_CHANCE)) {
      backfire(ctx, wand); // the wand blows up in your face!
      exercise(ctx, 'str', false);
      return NORMAL_SPEED;
    } else if (needDir) {
      // getdir(): the charge is already spent
      ctx.ask(
        {
          id: 'zap-direction',
          kind: 'direction',
          key: 'zap.direction',
          options: [...(zapsUpDown(ctx, wand) ? ZAP_DIRECTIONS : FLAT_DIRECTIONS)],
        },
        ZAP_ID,
        { item: wand.id },
      );
      return 0;
    } else {
      doZapEffect(ctx, wand, null);
      // a wand of wishing's prompt: the move is spent when it is answered
      if (ctx.state.pendingPrompt) return 0;
    }
    return afterZap(ctx, wand.id);
  },
  answer(ctx, value: Json, raw: Json) {
    if (isWishData(raw)) {
      answerWish(ctx, ZAP_ID, value, raw);
      if (ctx.state.pendingPrompt) return 0;
      if (ctx.state.gameOver) return NORMAL_SPEED;
      return afterZap(ctx, raw.wand);
    }
    const id = (raw as { item?: unknown } | null)?.item;
    const wand = heroItem(ctx, id);
    if (!wand) return NORMAL_SPEED;
    // getdir() -> confdir(): an impaired hero zaps in a random direction, even at herself
    const upDown = value === 'up' || value === 'down';
    const dir = upDown && !zapsUpDown(ctx, wand) ? undefined : zapDirOf(ctx, value);
    if (dir === undefined) {
      // "make him pay for knowing !NODIR"
      if (!blind(ctx)) say(ctx, 'zap.glows_fades', { item: xnameOf(ctx.state, ctx.defs, wand) });
      return afterZap(ctx, wand.id);
    }
    doZapEffect(ctx, wand, dir);
    if (ctx.state.gameOver) return NORMAL_SPEED;
    return afterZap(ctx, wand.id);
  },
};

export const ZAP_ACTIONS: readonly ActionDef[] = [zap];
