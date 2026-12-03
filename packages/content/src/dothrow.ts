// Throwing objects. ref: src/dothrow.c dothrow(), throw_obj(), throwit(), thitmonst(), tmiss(),
// hitfloor(), hero_breaks(), breakobj(), toss_up(), harmless_missile(); src/zap.c bhit() (thrown objects only); src/uhitm.c
// hmon_hitmon(); shop goods thrown (check_shop_obj(), in shk.ts)
import { isGreased } from './greasestate';
import { setHowLost } from './howlost';
import { setuqwep, throwingWeapon, uquiverId } from './quiver';
import { BOOMERANG, boomhit } from './boomerang';
import { deaf } from './deafstate';
import { bumpConduct } from './conduct';
import { isVampshifter, monHatesSilver } from './chamstate';
import { flooreffects, uBoulderDmg } from './flooreffects';
import { shipObject } from './shipobj';
import { BOULDER, boulderAt } from './boulder';
import { containerImpactDmg } from './boxdmg';
import { T, terrainIdAt } from './terrain';
import { isPool } from './liquid';
import { uinwater } from './uwater';
import { minstapetrify } from './stoning';
import { bareCorpseTouch, petrifyingCorpse } from './stonetouch';
import { digests, engulfingU, isSwallowed, isWhirly, uswallow } from './engulfstate';
import { isAnimal, mpickobj } from './steal';
import {
  DIRS,
  DIR_LIST,
  NORMAL_SPEED,
  contents,
  inBounds,
  inventoryOf,
  isVisible,
  shownId,
  type ActionDef,
  type Ctx,
  type DefId,
  type Dir,
  type Entity,
  type EntityId,
  type Json,
  type Msg,
  type ObjectDef,
  type Offer,
  type PlayerAction,
  type Pos,
  type PromptOption,
} from '@nh/core';
import { getdirImpaired, ustuck } from './hackmove';
import { aAlign, doaltarobj } from './align';
import { ACCFOOD, dogfood, isDomestic, isTame, tamedog } from './dog';
import { setmangry, wakeup } from './peaceful';
import { canBlnd, haseyes } from './adtyping';
import { killedByHero } from './buzz';
import { clearWaitMask, isFrozen, mblinded, mcansee, setMblinded } from './mstate';
import { dogEat } from './dogmove';
import {
  backstabbable,
  checkCaitiff,
  cutwormAt,
  dbonU,
  dmgval,
  dmgvalSized,
  hitvalVs,
  isBig,
  monsterIdAt,
  ridingTerm,
} from './combat';
import { isAxe } from './mdig';
import { encumberMsg } from './itemactions';
import {
  addToInventory,
  bknownOf,
  mksobj,
  placeObject,
  placeOnFloor,
  removeFromInventory,
  splitStack,
  stackobj,
  weight,
} from './items';
import { uShops } from './eshk';
import { isUnpaid } from './price';
import { checkShopObj, sellobj, sellobjState } from './shk';
import { checkCapacity, heroEntity } from './magic';
import { isUnicorn, nohands, notake } from './mondata';
import { gemAccept, gemForUnicorn } from './unicorn';
import { theXname, xnameOf } from './objnam';
import { isArt, isQuestArtifact } from './artistate';
import { alignGname } from './gods';
import { inEndgame, isAirLevel, isEarthLevel, uInvoked } from './levelflags';
import { isHole, isPit, levitating, utrap } from './trapstate';
import { HEAVY_IRON_BALL, ballOwt, isUball } from './ballstate';
import { dropBall } from './drag';
import { hurtle, testMove } from './hurtle';
import { isSokoban } from './sokoban';
import { finishQuest } from './quest';
import { questStatus } from './queststate';
import { ceilingKey, fullyIdentify } from './read';
import { AMULET_OF_YENDOR, isUniqueRelic } from './uhave';
import { losehp } from './hp';
import { heroForm, uPassesWalls, uPolyStoneGolem, uThrowsRocks } from './upoly';
import { exercise } from './exercise';
import { polydRace, yourRace } from './race';
import { raceIs, roleIs, urace, urole } from './urole';
import { stuckInWeb } from './web';
import { ammoAndLauncher, isAmmo, matchingLauncher, omonAdj, shouldMulchMissile } from './mthrowu';
import {
  P_EXPERT,
  P_SKILLED,
  ridingDamBonus,
  ridingHitBonus,
  skillLevel,
  useSkill,
  weaponDamBonus,
  weaponHitBonus,
} from './skills';
import { acurrstr, calcCapacity, findMac } from './stats';
import { monNam, revealUnseenAt, someMonNam } from './perception';
import { luckOf, ualignBase } from './luck';
import {
  P,
  hasProp,
  heroHas,
  makeBlinded,
  maybeHalfPhys,
  ringBonus,
  timeoutLeft,
  wornIn,
} from './props';
import { formHatesBlessings, formHatesSilver, heroHatesSilver } from './silver';
import { breaktest, hardHelmet } from './material';
import { addUcreamed } from './creamed';
import { done } from './end';
import { touchPetrifies } from './stonestate';
import { uSteed, withSteedAt } from './steedstate';
import {
  hmonNoDamage,
  hmonPoison,
  hmonThrownHit,
  missileMsg,
  type PoisonHit,
  type Shot,
} from './hmon';
import { isPoisonable, isPoisoned, permapoisoned } from './poisonstate';
import { specAbon, specDbon } from './artifact';
import { artifactHitHook } from './artihook';
import { EGG } from './eggstate';
import { hitWithEgg } from './egghit';
import { breakmsg, breakobj, heroBreaks } from './breakobj';
import { potionhit } from './potionhit';
import { dryATowel, isWetTowel } from './glib';
import { snuffCandle } from './light';
import { uWipeEngr } from './engr';
import { shadeMiss } from './shade';
import { impactDisturbsZombies } from './zombify';

export const THROW_ID: DefId = 'nh:throw';

const BLINDING_VENOM: DefId = 'nh:splash_of_blinding_venom';
const CREAM_PIE: DefId = 'nh:cream_pie';

/** ref: include/hack.h BOLT_LIM */
const BOLT_LIM = 8;
/** ref: include/hack.h SLT_ENCUMBER: Burdened */
const SLT_ENCUMBER = 1;
/** ref: include/weight.h WT_TO_DMG: divisor to convert weight to dmg amt */
const WT_TO_DMG = 100;

/** A throw's direction: the eight compass directions, up (`<`) or down (`>`). */
export type ThrowDir = Dir | 'up' | 'down';

const msg = (ctx: Ctx, key: string, params?: Record<string, Msg | string | number>): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/** The hero's wielded weapon (the launcher, for ammo), if any. */
function heroWielded(ctx: Ctx): Entity | null {
  return (
    inventoryOf(ctx.state, ctx.state.playerId).find((o) => o.c.item?.equipped === 'weapon') ?? null
  );
}

const distmin = (ax: number, ay: number, bx: number, by: number): number =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));

// ---------------------------------------------------------------------------------------------
// hitting a monster

/**
 * ref: src/dothrow.c tmiss(): "The dagger misses the newt." and (`maybeWakeup`) a 1 in 3
 * chance to wake it.
 */
function tmiss(ctx: Ctx, mon: Entity, missile: Msg, shot: Shot, maybeWakeup = true): void {
  missileMsg(ctx, 'throw.miss', shot, missile, { mon: monNam(ctx, mon) });
  if (maybeWakeup && mon.c.monster && ctx.rng.rn2(3) === 0) wakeup(ctx, mon.id); // wakeup(mon, TRUE)
}

/** ref: include/objects.h FAKE_AMULET_OF_YENDOR */
const FAKE_AMULET: DefId = 'nh:fake_amulet_of_yendor';

/**
 * Her quest artifact, the Amulet, an invocation tool or a fake Amulet she does not know for one,
 * thrown or kicked at her own leader: null for any other throw. He wakes and stops waiting; one
 * that cannot move lets it fall (false). Else "The Norn catches the Orb of Fate." and he keeps it
 * when he is angry, or when it is an invocation tool after the invocation (a peaceful one first
 * names it: "The Bell of Opening's part in this is finished.", "We will guard it in case it is
 * ever needed again, Tyr forbid."), else he acknowledges it (finishQuest()) and hands it back
 * next to her, or tosses it back from farther: true, it is placed. ref: src/dothrow.c
 * thitmonst() special_obj_hits_leader(), sho_obj_return_to_u()
 */
function leaderCatches(ctx: Ctx, mon: Entity, obj: Entity): boolean | null {
  const it = obj.c.item;
  const m = mon.c.monster;
  const p = mon.c.pos;
  if (!it || !m || !p) return null;
  const special =
    isQuestArtifact(ctx.state, obj) ||
    isUniqueRelic(obj.def) ||
    (obj.def === FAKE_AMULET && !it.known.spe);
  if (!special || mon.id !== questStatus(ctx.state).leaderId) return null;
  // AIS: changes to wakeup() means that it's now less inappropriate here than it used to be,
  // but manual version works just as well
  m.asleep = false;
  clearWaitMask(ctx, mon.id);
  if (isFrozen(ctx, mon.id)) return false;
  msg(ctx, 'quest.catches', { mon: someMonNam(ctx, mon), obj: theXname(ctx.state, ctx.defs, obj) });
  // leader will keep tossed invocation item after you've done the invocation and it's become
  // unnecessary for completion... or any special item, if you've made him angry
  if (
    (uInvoked(ctx.state) && isUniqueRelic(obj.def) && obj.def !== AMULET_OF_YENDOR) ||
    !m.peaceful
  ) {
    // give an explanation for keeping the item only if leader is not doing it out of anger
    if (m.peaceful && !deaf(ctx.state)) {
      // just in case, identify the object so its name will appear in the message
      fullyIdentify(ctx, obj);
      msg(ctx, 'quest.part_finished', { obj: theXname(ctx.state, ctx.defs, obj) });
      msg(ctx, 'quest.guard_it', { god: alignGname(ctx.state, ualignBase(ctx.state)) });
    }
    if (uShops(ctx).length > 0 || isUnpaid(ctx.state, obj)) checkShopObj(ctx, obj, p.x, p.y, false);
    mpickobj(ctx, mon.id, obj);
    return true;
  }
  // under normal circumstances, leader will say something and then return the item to the hero
  const h = heroEntity(ctx).c.pos;
  const next2u = !!h && distmin(p.x, p.y, h.x, h.y) <= 1;
  finishQuest(ctx, obj); // acknowledge quest completion
  msg(ctx, next2u ? 'quest.hands_back' : 'quest.tosses_back', {
    mon: someMonNam(ctx, mon),
    obj: theXname(ctx.state, ctx.defs, obj),
  });
  if (!next2u && h) {
    // sho_obj_return_to_u(): its flight back over the squares she can see
    const level = ctx.state.levels[p.level];
    const path: Pos[] = [];
    const sx = Math.sign(h.x - p.x);
    const sy = Math.sign(h.y - p.y);
    for (let x = p.x + sx, y = p.y + sy, n = 0; (x !== h.x || y !== h.y) && n < 80; n++) {
      if (level && isVisible(ctx.state, y * level.width + x)) path.push({ x, y });
      x += x !== h.x ? sx : 0;
      y += y !== h.y ? sy : 0;
    }
    if (path.length > 0) ctx.emit({ type: 'projectile', g: shownId(ctx.state, obj.def), path });
  }
  addToInventory(ctx, ctx.state.playerId, obj.id); // back into your inventory
  encumberMsg(ctx);
  return true;
}

/**
 * The thrown object tries to hit the monster; returns true when it was used up (a missile that
 * broke). ref: src/dothrow.c thitmonst(): to-hit is -1 + AC + level + Dex bonus + distance
 * (3 - distance, at least -4) + size + sleeping + hitval (+1 for an elf against an orc); ammo shot from its launcher adds the
 * launcher's enchantment and skill bonus (+1 more for an elf or a Samurai with any bow, +2 with
 * her own: elven bow, yumi), ammo thrown by hand is -4, other weapons get +2 when
 * meant to be thrown (-2 when not) and the skill bonus; `tmp >= rnd(20)` hits; then
 * src/uhitm.c hmon(): ammo shot from its launcher does dmgval() (+1 for an elf's elven arrow from
 * an elven bow, a Samurai's ya from a yumi) plus the launcher's skill damage bonus (no Str
 * bonus), ammo thrown by hand only rnd(2) plus the Str bonus. Hits may break the
 * missile (should_mulch_missile). Rings of increase accuracy and damage count; gauntlets of power (-2) and of
 * fumbling (-3) hinder a bow. An egg hits if Dex > rnd(25) (egghit.ts). A gem (not a rock or
 * gray stone, not slung) thrown at a unicorn is caught (gem_accept(): unicorn.ts), her quest
 * artifact or a relic thrown at her leader by him (leaderCatches()). A poisoned missile (or
 * Grimtooth, d20 at most 5) poisons the monster (hmonPoison()). A heavy iron ball as a boulder
 * (its own dmgval()); a boomerang gets +4 (boomerang.ts boomhit() flies it). Not ported:
 * cream pies, taming with food, passive responses, knockback. A
 * Knight's or Samurai's conduct is checked once the die is rolled (checkCaitiff()), and a Rogue's
 * applied polearm stabs a fleeing or helpless monster in the back (+rnd(level)). A potion that
 * hits breaks on the monster (potionhit()). Silver sears
 * a silver-hater. `applied`: a polearm or lance applied at range (HMON_APPLIED, pole.ts): no
 * thrown penalty, melee damage, a miss wakes the monster, and the pole is never used up.
 */
export function thitmonst(
  ctx: Ctx,
  monId: EntityId,
  objId: EntityId,
  shot: Shot,
  applied = false,
  at?: Pos,
): boolean {
  const mon = ctx.state.entities[String(monId)];
  const obj = ctx.state.entities[String(objId)];
  const m = mon?.c.monster;
  const hero = heroEntity(ctx);
  if (!mon || !m || !obj?.c.item || !hero.c.pos || !mon.c.pos) return false;
  const mdef = ctx.defs.monster(mon.def);
  const odef = ctx.defs.object(obj.def);
  const dex = hero.c.attributes?.dex ?? 10;
  const ulevel = hero.c.experience?.level ?? 1;

  let tmp =
    -1 +
    luckOf(ctx.state) +
    findMac(ctx.state, ctx.defs, monId) +
    ringBonus(ctx.state, 'nh:ring_of_increase_accuracy') + // u.uhitinc
    ulevel;
  if (dex < 4) tmp -= 3;
  else if (dex < 6) tmp -= 2;
  else if (dex < 8) tmp -= 1;
  else if (dex >= 14) tmp += dex - 14;
  // distance: close targets are easier
  let disttmp = 3 - distmin(hero.c.pos.x, hero.c.pos.y, mon.c.pos.x, mon.c.pos.y);
  if (disttmp < -4) disttmp = -4;
  tmp += disttmp;
  // gloves are a hindrance to proper use of bows
  const wielded = heroWielded(ctx);
  const gloves = wornIn(ctx.state, hero.id, 'gloves');
  if (gloves && wielded && ctx.defs.object(wielded.def).weapon?.skill === 'bow') {
    if (gloves.def === 'nh:gauntlets_of_power')
      tmp -= 2; // metal
    else if (gloves.def === 'nh:gauntlets_of_fumbling') tmp -= 3;
  }
  tmp += omonAdj(mon, mdef, obj, odef, isUball(ctx.state, obj.id), hitvalVs(ctx, mon));
  // omon_adj() -> hitval(): `if (otmp->oartifact) tmp += spec_abon(otmp, mon)`
  if ((odef.class === 'weapon' || odef.class === 'gem' || !!odef.weapon) && obj.c.item.artifact)
    tmp += specAbon(ctx, obj, monId);
  // `is_orc(mon->data) && maybe_polyd(is_elf(youmonst.data), Race_if(PM_ELF))`
  if (mdef.flags.includes('orc') && polydRace(ctx, 'elf')) tmp++;

  // the engulfer holding her is a guaranteed hit
  const guaranteedHit = engulfingU(ctx, monId);
  if (guaranteedHit) tmp += 1000;

  const missile = xnameOf(ctx.state, ctx.defs, obj);

  // ref: thitmonst(): "throwing real gems to co-aligned unicorns boosts Luck, to cross-aligned
  // unicorns changes Luck by random amount; throwing worthless glass doesn't affect Luck but
  // doesn't anger them"; rocks, gray stones and slung gems are attacks
  if (
    isUnicorn(mdef) &&
    gemForUnicorn(
      ctx,
      obj,
      wielded?.def !== undefined && ctx.defs.object(wielded.def).weapon?.skill === 'sling',
    )
  ) {
    if (m.asleep || isFrozen(ctx, monId)) {
      // helpless(mon)
      tmiss(ctx, mon, missile, shot, false);
      return false;
    } else if ((m.tame ?? 0) > 0) {
      msg(ctx, 'unicorn.catches_drops', { mon: monNam(ctx, mon), obj: missile });
      return false;
    }
    msg(ctx, 'unicorn.catches', { mon: monNam(ctx, mon), obj: missile });
    return gemAccept(ctx, mon, obj);
  }

  // don't make game unwinnable if naive player throws artifact at leader... (kicked artifact
  // is ok too)
  if (!applied) {
    const caught = leaderCatches(ctx, mon, obj);
    if (caught !== null) return caught;
  }

  const dieroll = ctx.rng.rnd(20);

  checkCaitiff(ctx, mon);

  // venom spat by a polymorphed hero (#monster): `guaranteed_hit || ACURR(A_DEX) > rnd(25)` hits
  // and is used up; else it misses and splashes where it lands (throwit())
  if (odef.class === 'venom') {
    if (guaranteedHit || dex > ctx.rng.rnd(25)) {
      blindingHit(ctx, mon, obj);
      ctx.remove(objId);
      return true;
    }
    if (guaranteedHit) return false; // (never: the hit above is guaranteed)
    tmiss(ctx, mon, missile, shot);
    return false;
  }

  // ref: thitmonst(): a boulder (thrown by a giant form: +6 to hit in omon_adj()) exercises Str,
  // and Dex when it hits; hmon() with its dmgval(); it is not used up
  if (obj.def === BOULDER) {
    exercise(ctx, 'str', true);
    if (tmp >= dieroll) {
      exercise(ctx, 'dex', true);
      hmonThrownHit(ctx, mon, uBoulderDmg(ctx), missile, shot);
    } else tmiss(ctx, mon, missile, shot);
    return false;
  }

  // ref: thitmonst(): a heavy iron ball exercises Str, and Dex when it hits; hmon() with its
  // dmgval() (the "very heavy" rnd(4 * wt) of a heavier one) and the damage bonuses
  if (odef.class === 'ball') {
    exercise(ctx, 'str', true);
    if (tmp >= dieroll) {
      exercise(ctx, 'dex', true);
      let dmg = dmgval(
        ctx.rng,
        obj,
        odef,
        mdef,
        isVampshifter(ctx, mon),
        undefined,
        ballOwt(ctx.state, obj, odef.weight),
      );
      if (dmg > 0) dmg += ringBonus(ctx.state, 'nh:ring_of_increase_damage');
      dmg += dbonU(ctx);
      hmonThrownHit(ctx, mon, dmg < 1 ? 1 : dmg, missile, shot);
    } else tmiss(ctx, mon, missile, shot);
    return false;
  }

  if ((odef.class !== 'weapon' && odef.class !== 'gem') || !odef.weapon) {
    // ref: thitmonst(): a cream pie hits if `guaranteed_hit || ACURR(A_DEX) > rnd(25)` and
    // hmon() uses it up
    if (obj.def === CREAM_PIE && (guaranteedHit || dex > ctx.rng.rnd(25))) {
      blindingHit(ctx, mon, obj);
      ctx.remove(objId);
      return true;
    }
    // ref: thitmonst(): an egg hits if `guaranteed_hit || ACURR(A_DEX) > rnd(25)`; hmon() uses
    // it up (or leaves the rock it became)
    if (obj.def === EGG && (guaranteedHit || dex > ctx.rng.rnd(25))) {
      if (hitWithEgg(ctx, mon, obj, true) === 'hit')
        hmonThrownHit(ctx, mon, 1, missile, shot, null, true);
      return true;
    }
    // ref: thitmonst(): a potion hits if `guaranteed_hit || ACURR(A_DEX) > rnd(25)` and breaks
    // on it (potionhit() uses it up)
    if (odef.class === 'potion' && (guaranteedHit || dex > ctx.rng.rnd(25))) {
      potionhit(ctx, mon, obj, 'hero_thrown');
      return true;
    }
    // ref: thitmonst(): food thrown to a domestic animal (or to a pet that wants it) may tame it
    // or be caught and eaten (befriend_with_obj(); no monkeys or unicorns here)
    if (
      odef.class === 'food' &&
      (isDomestic(mdef) || (isTame(mon) && dogfood(ctx, mon, obj) <= ACCFOOD))
    ) {
      if (
        tamedog(ctx, monId, obj, true, (c, id, o, devour) => {
          const p = mon.c.pos;
          if (!p) return;
          placeOnFloor(c, o.id, p.level, p.x, p.y); // dog_eat expects a floor object
          dogEat(c, id, o, { x: p.x, y: p.y }, devour);
        })
      )
        return true; // the food is gone (or the monster was just tamed)
      tmiss(ctx, mon, missile, shot);
      m.asleep = false;
      return false;
    }
    if (guaranteedHit) {
      // this assumes that guaranteed_hit is due to swallowing: "The apple vanishes into the
      // purple worm's entrails."
      wakeup(ctx, monId);
      const md = ctx.defs.monster(mon.def);
      // a cockatrice corpse turns an animal engulfer to stone
      if (petrifyingCorpse(ctx, obj) && isAnimal(md)) {
        minstapetrify(ctx, mon, true);
        // don't leave a cockatrice corpse available in a statue
        if (!isSwallowed(ctx)) {
          ctx.remove(objId);
          return true;
        }
      }
      msg(ctx, `throw.vanishes${digests(md) ? '_entrails' : isWhirly(md) ? '_currents' : ''}`, {
        item: missile,
        mon: monNam(ctx, mon),
      });
      return false;
    }
    tmiss(ctx, mon, missile, shot);
    return false;
  }
  const uwep = heroWielded(ctx);
  const uwdef = uwep ? ctx.defs.object(uwep.def) : null;
  const launched = uwep !== null && uwdef !== null && ammoAndLauncher(odef, uwdef);
  if (isAmmo(odef)) {
    if (!launched) tmp -= 4;
    else {
      tmp += uwep.c.item?.spe ?? 0;
      tmp += weaponHitBonus(skillLevel(ctx, uwdef.weapon?.skill ?? ''), uwdef);
      tmp += ridingHitBonus(ridingTerm(ctx)); // weapon_hit_bonus()'s riding term
      if (uwep.c.item?.artifact !== undefined) tmp += specAbon(ctx, uwep, monId);
      // Elves and Samurai are highly trained with bows, especially their own special types of
      // bow; polymorphing won't make you a bow expert
      const elf = raceIs(ctx.state, 'elf');
      const samurai = roleIs(ctx.state, 'samurai');
      const form = heroForm(ctx);
      if (
        (elf || samurai) &&
        (!form || yourRace(ctx.state, form)) &&
        uwdef.weapon?.skill === 'bow'
      ) {
        tmp++;
        if ((elf && uwep.def === 'nh:elven_bow') || (samurai && uwep.def === 'nh:yumi')) tmp++;
      }
    }
  } else {
    // thrown non-ammo or applied polearm or grapnel: +4 for a boomerang (arbitrary), +2 for a
    // weapon meant to be thrown, -2 for another thrown one (an applied one has neither), plus
    // the skill bonus
    if (obj.def === BOOMERANG) tmp += 4;
    else if (throwingWeapon(odef)) tmp += 2;
    else if (!applied) tmp -= 2;
    tmp += weaponHitBonus(skillLevel(ctx, odef.weapon.skill), odef);
    tmp += ridingHitBonus(ridingTerm(ctx)); // weapon_hit_bonus()'s riding term
  }
  if (!(tmp >= dieroll)) {
    tmiss(ctx, mon, missile, shot);
    if (applied) wakeup(ctx, monId); // wakeup(mon, TRUE)
    return false;
  }
  // a ranged hit with a wielded polearm breaks the weaponless conduct (hmon()'s caller's job)
  if (applied) bumpConduct(ctx, 'weaphit');

  let hittxt = false;
  // an artifact's damage bonus as dmgval() asks it (to halve the type bonuses it doubles)
  const artiDbon =
    obj.c.item.artifact !== undefined
      ? (t: number): number => specDbon(ctx, obj, monId, t).bonus
      : undefined;
  // ref: src/uhitm.c hmon_hitmon_dmg_recalc(): `dmgbonus = u.udaminc` for every thrown weapon
  const udaminc = ringBonus(ctx.state, 'nh:ring_of_increase_damage');
  let dmg: number;
  // ref: hmon_hitmon_weapon_*(): silvermsg, silverobj (dmgval() adds the melee rnd(20))
  const silverHit = odef.material === 'silver' && monHatesSilver(ctx, mon);
  if (isAmmo(odef) && !launched) {
    // ref: hmon_hitmon_weapon_ranged(): "then do only 1-2 points of damage"; no skill bonus;
    // silver makes it worse, `rnd(dmg ? 20 : 10)`
    dmg = ctx.rng.rnd(2);
    if (silverHit) dmg += ctx.rng.rnd(dmg ? 20 : 10);
    dmg += udaminc + dbonU(ctx);
  } else if (launched && uwdef) {
    // a propellor gives the launcher's skill bonus but not a strength one
    dmg = dmgval(ctx.rng, obj, odef, mdef, isVampshifter(ctx, mon));
    // elves and samurai do extra damage using their own bows with their own arrows
    if (roleIs(ctx.state, 'samurai') && obj.def === 'nh:ya' && uwep?.def === 'nh:yumi') dmg++;
    else if (
      raceIs(ctx.state, 'elf') &&
      obj.def === 'nh:elven_arrow' &&
      uwep?.def === 'nh:elven_bow'
    )
      dmg++;
    // ref: hmon_hitmon_weapon_ranged(): train_weapon_skill = (dmg > 0), the launcher's skill
    useSkill(ctx, uwdef.weapon?.skill ?? '', 1);
    if (dmg > 0) dmg += udaminc; // hmon_hitmon_dmg_recalc(): increase damage, no Str bonus
    dmg += weaponDamBonus(skillLevel(ctx, uwdef.weapon?.skill ?? ''), uwdef);
    dmg += ridingDamBonus(ridingTerm(ctx)); // weapon_dam_bonus()'s riding term
  } else {
    // ref: src/uhitm.c hmon_hitmon_weapon_melee(): dmgval, then the Str bonus and the
    // weapon-skill bonus; at least 1.
    dmg = dmgval(ctx.rng, obj, odef, mdef, isVampshifter(ctx, mon), artiDbon);
    // a minimal hit doesn't exercise proficiency
    const train = dmg > 1;
    // special attack actions: a Rogue's polearm applied at a fleeing or helpless monster stabs
    // it in the back (hand_to_hand is true for an applied pole; not thrown weapons)
    if (
      applied &&
      dmg > 1 &&
      ustuck(ctx) !== monId &&
      roleIs(ctx.state, 'rogue') &&
      backstabbable(ctx, mon) &&
      !heroForm(ctx)
    ) {
      msg(ctx, 'uhitm.backstab', { mon: monNam(ctx, mon) });
      dmg += ctx.rng.rnd(ulevel);
      hittxt = true;
    }
    // an artifact's special hit (hmon_hitmon_weapon_melee())
    if (obj.c.item.artifact !== undefined) {
      const dd = { n: dmg };
      const notonhead = !!at && !!mon.c.pos && (at.x !== mon.c.pos.x || at.y !== mon.c.pos.y);
      if (artifactHitHook(ctx, hero.id, monId, obj, dd, dieroll, { notonhead })) {
        // artifact_hit updates the damage but doesn't inflict any; it might destroy carried
        // items, and they might
        const t = ctx.state.entities[String(monId)];
        if (!t?.c.monster || (t.c.hp?.cur ?? 0) < 1) return false; // artifact killed monster
        // perhaps artifact tried to behead a headless monster: hmon() returns at once
        if (dd.n === 0) {
          hmonNoDamage(ctx, mon);
          return false;
        }
        hittxt = true;
      }
      dmg = dd.n;
    }
    if (train) useSkill(ctx, odef.weapon.skill, 1);
    if (dmg > 0) dmg += udaminc;
    dmg += dbonU(ctx);
    dmg += weaponDamBonus(skillLevel(ctx, odef.weapon.skill), odef);
    dmg += ridingDamBonus(ridingTerm(ctx)); // weapon_dam_bonus()'s riding term
  }
  // ref: hmon_hitmon_weapon(): a thrown poisoned arrow, dart or the like, or Grimtooth (thrown or
  // applied) when the d20 was 5 or less; hmon_hitmon_poison() after the damage bonuses
  let pois: PoisonHit | null = null;
  if (
    (!applied && isPoisonable(odef) && isPoisoned(ctx.state, obj)) ||
    (permapoisoned(obj) && dieroll <= 5)
  ) {
    const d = { n: dmg };
    pois = hmonPoison(ctx, mon, obj, d);
    dmg = d.n;
  }
  if (dmg < 1) dmg = 1;
  // (remember the weapon's kind: hmon() might destroy it)
  const chopper = isAxe(odef);
  // (the hit message names the missile as it is now: no longer "poisoned" once it wore off)
  const named = pois?.unpoisoned ? xnameOf(ctx.state, ctx.defs, obj) : missile;
  hmonThrownHit(ctx, mon, dmg, named, shot, silverHit ? obj : null, hittxt, pois);
  // ref: thitmonst(): `if (hmon(...)) { if (mon->wormno) cutworm(mon, bhitpos, chopper); }`
  if (ctx.state.entities[String(monId)]?.c.monster) cutwormAt(ctx, monId, at, chopper);
  exercise(ctx, 'dex', true);
  if (applied) return false; // the polearm stays in her hands
  // projectiles other than magic stones sometimes disappear when thrown
  if (shouldMulchMissile(ctx, obj, false)) {
    if (mon.c.pos && (uShops(ctx).length > 0 || obj.c.item?.unpaid))
      checkShopObj(ctx, obj, mon.c.pos.x, mon.c.pos.y, true);
    ctx.remove(objId);
    return true;
  }
  return false;
}

/**
 * The hero's venom or cream pie hits a monster: blinding venom or a pie wakes it, angers it and
 * blinds it for rn1(25, 21) more turns ("The venom blinds the jackal!", "The cream pie splashes
 * over the jackal's face!"; "Splash!" or "Splat!" when she is blind or it cannot be blinded);
 * acid venom burns it for dmgval() unless it resists acid.
 * ref: src/uhitm.c hmon_hitmon_misc_obj() CREAM_PIE, BLINDING_VENOM, ACID_VENOM
 */
function blindingHit(ctx: Ctx, mon: Entity, obj: Entity): void {
  const m = mon.c.monster;
  if (!m) return;
  const hero = heroEntity(ctx);
  if (obj.def === BLINDING_VENOM || obj.def === CREAM_PIE) {
    const pie = obj.def === CREAM_PIE;
    const splat = pie ? 'throw.pie_splat' : 'throw.venom_splash';
    m.asleep = false;
    if (canBlnd(ctx, hero, mon, pie ? 'weapon' : 'spit', obj)) {
      if (hasProp(hero, P.BLINDED)) msg(ctx, splat);
      else if (pie)
        msg(
          ctx,
          haseyes(ctx, mon) && mon.def !== 'nh:floating_eye'
            ? 'throw.pie_splashes_face'
            : 'throw.pie_splashes',
          { mon: monNam(ctx, mon) },
        );
      else
        msg(ctx, mcansee(ctx, mon.id) ? 'throw.venom_blinds' : 'throw.venom_blinds_further', {
          mon: monNam(ctx, mon),
        });
      setmangry(ctx, mon.id, true);
      const dmg = ctx.rng.rn2(25) + 21; // rn1(25, 21)
      setMblinded(ctx, mon.id, Math.min(127, mblinded(ctx, mon.id) + dmg));
    } else {
      msg(ctx, splat);
      setmangry(ctx, mon.id, true);
    }
    return;
  }
  // acid venom
  const mdef = ctx.defs.monster(mon.def);
  let dmg = 0;
  if (mdef.resists.includes('acid')) msg(ctx, 'throw.venom_harmless', { mon: monNam(ctx, mon) });
  else {
    msg(ctx, 'throw.venom_burns', { mon: monNam(ctx, mon) });
    dmg = dmgval(ctx.rng, obj, ctx.defs.object(obj.def), mdef);
  }
  wakeup(ctx, mon.id);
  const hp = mon.c.hp;
  if (hp && dmg > 0) {
    hp.cur -= dmg;
    if (hp.cur < 1) killedByHero(ctx, mon);
  }
}

/**
 * The polymorphed hero spits venom of type `otyp` in direction `dir`: a new splash of venom flies
 * as if thrown and always breaks where it lands ("Splash!"). ref: src/polyself.c dospit() (mksobj(),
 * `spe = 1` "yours", throwit())
 */
export function spitVenom(ctx: Ctx, otyp: DefId, dir: Dir): void {
  const otmp = mksobj(ctx, ctx.defs.object(otyp), { quantity: 1 });
  throwit(ctx, otmp, dir, { i: 1, n: 1 });
}

// ---------------------------------------------------------------------------------------------
// the flight

/**
 * A (detached) object falls from her hands to the floor at her feet: into water (IS_SOFT(), or
 * she is in it) it is dropped there (dropy(): flooreffects()); else "The X hits the floor." (on
 * an altar doaltarobj() instead), an egg, a pie, a melon or a potion may break, then dropz(obj,
 * TRUE): flooreffects() (lava), a container's impact, sold without asking on a costly spot.
 * `verbosely` false (litter()): no "hits the floor" line.
 * ref: src/dothrow.c hitfloor() (no trap door "surface" names)
 */
export function hitfloor(ctx: Ctx, obj: Entity, verbosely = true): void {
  const hero = heroEntity(ctx);
  const pos = hero.c.pos;
  const it = obj.c.item;
  const level = pos ? ctx.state.levels[pos.level] : undefined;
  if (!pos || !it || !level) return;
  const objId = obj.id;
  if (isPool(ctx, level, pos.x, pos.y) || uinwater(ctx)) {
    if (!flooreffects(ctx, obj, pos.x, pos.y, 'drop'))
      placeOnFloor(ctx, objId, pos.level, pos.x, pos.y);
    return;
  }
  // "It hits the floor." (on an altar doaltarobj() instead) then it lands at the hero's feet
  if (aAlign(ctx, pos.x, pos.y) !== null) doaltarobj(ctx, obj);
  else if (verbosely)
    msg(ctx, `throw.floor${it.quantity !== 1 ? '_pl' : ''}`, {
      item: ctx.defs.itemName(ctx.state, obj),
    });
  if (heroBreaks(ctx, obj, pos.x, pos.y, { fromInv: true })) return;
  if (shipObject(ctx, obj, pos.x, pos.y, false)) return; // down the stairs or a hole
  // dropy() -> dropz(): flooreffects() (lava), a container's impact (dropz(obj, TRUE)), then
  // sold without asking on a costly spot (stackobj() comes after)
  if (flooreffects(ctx, obj, pos.x, pos.y, 'drop')) return;
  containerImpactDmg(ctx, obj, pos.x, pos.y, false);
  impactDisturbsZombies(ctx, obj, pos.x, pos.y, true);
  sellobj(ctx, obj, pos.x, pos.y, sellobjState('normal'));
  placeOnFloor(ctx, objId, pos.level, pos.x, pos.y);
}

/** Objects that do no harm falling on her head. */
const HARMLESS: ReadonlySet<DefId> = new Set([
  'nh:sling',
  'nh:eucalyptus_leaf',
  'nh:kelp_frond',
  'nh:sprig_of_wolfsbane',
  'nh:fortune_cookie',
  'nh:pancake',
]);

/**
 * Will `obj` cause damage if it falls on her head when thrown upward? Not used for things which
 * break when they hit; a stone missile against a wall-passing form is handled in tossUp(). This
 * list is fairly arbitrary: a sling, a few light foods, an uncharged rubber hose or bag of
 * tricks, an empty sack, any scroll, anything made of cloth. ref: src/dothrow.c harmless_missile()
 */
export function harmlessMissile(ctx: Pick<Ctx, 'state' | 'defs'>, obj: Entity): boolean {
  const it = obj.c.item;
  if (HARMLESS.has(obj.def)) return true;
  switch (obj.def) {
    case 'nh:rubber_hose':
    case 'nh:bag_of_tricks':
      return (it?.spe ?? 0) < 1;
    case 'nh:sack':
    case 'nh:oilskin_sack':
    case 'nh:bag_of_holding':
      return contents(ctx.state, obj.id).length === 0;
  }
  const def = ctx.defs.object(obj.def);
  // scrolls but not all paper objs
  return def.class === 'scroll' || def.material === 'cloth';
}

/** "helm" for a hard helmet, else "hat". ref: src/objnam.c helm_simple_name() */
const helmName = (ctx: Ctx, helm: Entity): string =>
  hardHelmet(ctx.defs.object(helm.def)) ? '@polyarm.helm' : '@polyarm.hat';

/**
 * She tosses `obj` (one object, detached) upwards: with no ceiling (the Planes but Earth) it flies
 * up into the sky (or the water above) and comes back; else it hits the ceiling (`hitsroof`) or
 * almost does, and what breaks breaks there ("The mirror hits the ceiling." then its breakmsg();
 * crackable armor that only cracks falls back to the floor); then it falls on her head: a potion
 * breaks on her (potionhit()), what breaks breaks on her (a cream pie or blinding venom blinds her
 * `rnd(25)` more, "You've got it all over your face!"; a cockatrice egg petrifies her, a helmet
 * notwithstanding), a harmless missile "doesn't hurt", anything else does dmgval() (artifact_hit()
 * with a fake roll; a non-weapon by its weight, at most 6, plus blessed and silver extras), a hard
 * helmet cutting it to 1, a petrifying corpse turning a bare-headed hero to stone ("elementary
 * physics"), a stone missile passing through a xorn form "but doesn't hurt" (unless she wears a
 * helmet). False when the object is gone. ref: src/dothrow.c toss_up()
 */
function tossUp(ctx: Ctx, obj: Entity, hitsroof: boolean): boolean {
  const hero = heroEntity(ctx);
  const pos = hero.c.pos;
  const level = pos ? ctx.state.levels[pos.level] : undefined;
  const it = obj.c.item;
  if (!pos || !level || !it) return false;
  const otyp = obj.def;
  const odef = ctx.defs.object(otyp);
  const of = it.corpseOf;
  const petrifier =
    (otyp === EGG || otyp === 'nh:corpse') &&
    of !== undefined &&
    ctx.defs.isMonster(of) &&
    touchPetrifies(ctx.defs.monster(of));
  const blind = hasProp(hero, P.BLINDED);
  const ceiling = { key: ceilingKey(ctx, level, pos.x, pos.y) };
  const item = ctx.defs.itemName(ctx.state, obj);
  // has_ceiling(): the endgame's Planes but Earth have none
  const hasCeiling = !inEndgame(ctx.state) || isEarthLevel(ctx.state);
  let action: string;
  if (!hasCeiling) {
    action = 'throw.up.flies'; // into "the sky" or "the water above"
  } else if (hitsroof) {
    if (breaktest(ctx, obj)) {
      msg(ctx, 'throw.up.hits_ceiling', { item, ceiling });
      breakmsg(ctx, obj, !blind);
      // crackable armor will return true for breaktest() but will usually return false for
      // breakobj()
      if (!breakobj(ctx, obj, pos.x, pos.y, true, true)) {
        hitfloor(ctx, obj, false);
        return true;
      }
      return false;
    }
    action = 'throw.up.hits';
  } else {
    action = 'throw.up.almost';
  }
  msg(ctx, 'throw.up.falls', { item, action: { key: action }, ceiling });

  // object now hits you
  if (odef.class === 'potion') {
    potionhit(ctx, 'hero', obj, 'hero_thrown');
    return true;
  }
  if (breaktest(ctx, obj)) {
    // need to check for blindness result prior to destroying obj
    const blindinc =
      (otyp === CREAM_PIE || otyp === BLINDING_VENOM) && canBlnd(ctx, hero, hero, 'weapon', obj)
        ? ctx.rng.rnd(25)
        : 0;
    breakmsg(ctx, obj, !blind);
    const gone = breakobj(ctx, obj, pos.x, pos.y, true, true);
    let face = otyp === CREAM_PIE || otyp === BLINDING_VENOM;
    if (otyp === EGG) {
      if (petrifier && !hasProp(hero, P.STONE_RES) && !uPolyStoneGolem(ctx)) {
        // egg ends up "all over your face"; perhaps visored helmet should still save you here
        const uarmh = wornIn(ctx.state, hero.id, 'helm');
        if (uarmh) msg(ctx, 'throw.up.helm_fails', { helm: helmName(ctx, uarmh) });
        return petrify(ctx, gone ? null : obj);
      }
      face = true;
    }
    if (face) {
      msg(ctx, 'throw.up.all_over_face');
      if (blindinc) {
        if (otyp === BLINDING_VENOM && !hasProp(hero, P.BLINDED)) msg(ctx, 'throw.up.it_blinds');
        addUcreamed(ctx.state, blindinc);
        makeBlinded(ctx, timeoutLeft(ctx.state, hero, P.BLINDED) + blindinc, false);
        if (!hasProp(hero, P.BLINDED)) msg(ctx, 'mthrow.vision_clears');
      }
    }
    if (gone) return false;
    // 'obj' still exists, so drop it and return true
    hitfloor(ctx, obj, false);
    return true;
  }
  if (harmlessMissile(ctx, obj)) {
    msg(ctx, 'throw.up.no_hurt');
    hitfloor(ctx, obj, false);
    return true;
  }
  // neither potion nor other breaking object
  const isSilver = odef.material === 'silver';
  const hateSilver = heroHatesSilver(ctx);
  const uarmh = wornIn(ctx.state, hero.id, 'helm');
  const lessDamage =
    uarmh !== null && hardHelmet(ctx.defs.object(uarmh.def)) && (!isSilver || !hateSilver);
  const form = heroForm(ctx);
  // stone_missile() against passes_rocks()
  let harmless =
    (odef.material === 'gemstone' || odef.material === 'mineral') &&
    odef.class !== 'ring' &&
    uPassesWalls(ctx) &&
    !(form?.flags.includes('unsolid') ?? false);
  let artimsg = false;
  const d = {
    n: dmgvalSized(
      ctx.rng,
      obj,
      odef,
      form ? isBig(form) : false,
      formHatesSilver(ctx),
      form?.id === 'nh:wood_golem',
      { blessHater: formHatesBlessings(ctx) },
    ),
  };
  // need a fake die roll here; rn1(18,2) avoids 1 and 20
  if (it.artifact !== undefined && !harmless)
    artimsg = artifactHitHook(ctx, null, hero.id, obj, d, ctx.rng.rn2(18) + 2);
  let dmg = d.n;
  if (!dmg) {
    // probably wasn't a weapon; base damage on weight
    dmg = Math.trunc((weight(ctx.defs, obj, ctx.state) + (WT_TO_DMG - 1)) / WT_TO_DMG);
    dmg = dmg <= 1 ? 1 : ctx.rng.rnd(dmg);
    if (dmg > 6) dmg = 6;
    // since obj is a non-weapon, bonuses for silver and blessed haven't been applied (no shade
    // form exists for her)
    if (it.buc === 'blessed' && formHatesBlessings(ctx)) dmg += ctx.rng.rnd(4);
    if (isSilver && hateSilver) dmg += ctx.rng.rnd(20);
  }
  if (dmg > 1 && lessDamage) dmg = 1;
  if (dmg > 0) dmg += ringBonus(ctx.state, 'nh:ring_of_increase_damage'); // u.udaminc
  if (dmg < 0) dmg = 0; // beware negative rings of increase damage
  dmg = maybeHalfPhys(ctx.state, dmg);

  if (uarmh) {
    // note: 'harmless' and 'petrifier' are mutually exclusive
    if ((lessDamage && dmg < (hero.c.hp?.cur ?? 0)) || harmless) {
      if (!artimsg) {
        if (!harmless)
          msg(ctx, 'trap.rock.hard_helmet'); // !harmless => lessDamage here
        else msg(ctx, 'throw.up.unfortunately', { helm: helmName(ctx, uarmh) });
      }
      // helmet definitely protects you when it blocks petrification
    } else if (!petrifier) {
      msg(ctx, 'throw.up.no_protect', { helm: helmName(ctx, uarmh) });
    }
    // stone missile against hero in xorn form would have been harmless, but hitting a worn
    // helmet negates that
    harmless = false;
  } else if (petrifier && !hasProp(hero, P.STONE_RES) && !uPolyStoneGolem(ctx)) {
    return petrify(ctx, obj);
  }
  if (isSilver && hateSilver) msg(ctx, 'throw.up.silver_sears');
  if (harmless) msg(ctx, 'throw.up.hits_no_hurt', { item });
  hitfloor(ctx, obj, true);
  if (!harmless) losehp(ctx, dmg, '@killer.falling_object');
  return true;
}

/**
 * What goes up... she turns to stone ("elementary physics"); the object, if any, lands at her
 * feet (dropy(), bypassing most of hitfloor()). ref: src/dothrow.c toss_up() `petrify:`
 */
function petrify(ctx: Ctx, obj: Entity | null): boolean {
  const pos = heroEntity(ctx).c.pos;
  msg(ctx, 'stone.you_turn_eat'); // "You turn to stone."
  if (obj && pos) placeOnFloor(ctx, obj.id, pos.level, pos.x, pos.y);
  done(ctx, '@killer.ston.physics', 'stoning');
  return obj !== null;
}

/**
 * A volley in progress stops after this shot: "You stop firing after the 2nd shot." ("throwing"
 * ... "toss" by hand). ref: src/dothrow.c endmultishot(TRUE)
 */
function endMultishot(ctx: Ctx, shot: Shot): void {
  if (shot.i >= shot.n) return;
  msg(ctx, shot.s ? 'throw.stop_firing' : 'throw.stop_throwing', {
    nth: { key: `throw.ord.${shot.i}` },
  });
  shot.n = shot.i; // make current shot be the last
}

/**
 * Flies the (detached) object from the hero in direction `dir`, hits what is in the way and
 * leaves it on the floor. ref: src/dothrow.c throwit(), src/zap.c bhit(), src/dothrow.c hitfloor()
 */
function throwit(
  ctx: Ctx,
  objId: EntityId,
  dir: ThrowDir,
  shot: Shot,
  wasWielded = false,
  wasQuivered = false,
): void {
  const hero = heroEntity(ctx);
  const pos = hero.c.pos;
  const obj = ctx.state.entities[String(objId)];
  const it = obj?.c.item;
  const level = pos ? ctx.state.levels[pos.level] : undefined;
  if (!pos || !obj || !it || !level) return;
  const odef = ctx.defs.object(obj.def);
  let dx = 0;
  let dy = 0;
  let dz = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
  if (dir !== 'up' && dir !== 'down') ({ x: dx, y: dy } = DIRS[dir]);

  const uwep = heroWielded(ctx);
  const uwdef = uwep ? ctx.defs.object(uwep.def) : null;
  const launched = uwdef !== null && ammoAndLauncher(odef, uwdef);
  let impaired =
    hasProp(hero, P.CONFUSION) ||
    hasProp(hero, P.STUNNED) ||
    hasProp(hero, P.BLINDED) ||
    hasProp(hero, P.HALLUC) ||
    hasProp(hero, P.FUMBLING);
  // `gt.thrownobj->how_lost = LOST_THROWN` (pickup_thrown); taking it back forgets it
  setHowLost(ctx, objId, 'thrown');
  // AutoReturn(): a Valkyrie's wielded Mjollnir comes back (no aklys or boomerang return here)
  const returning = wasWielded && isArt(obj, 'nh:mjollnir') && roleIs(ctx.state, 'valkyrie');

  // a cursed or greased object may slip (or ammo misfire): it goes off in a random direction (or
  // just drops); only one that is greased or meant to be thrown slips; never thrown up or down
  const greased = isGreased(ctx.state, obj.id);
  if ((it.buc === 'cursed' || greased) && (dx || dy) && ctx.rng.rn2(7) === 0) {
    if (launched) {
      msg(ctx, 'throw.misfires', { item: xnameOf(ctx.state, ctx.defs, obj) });
    } else if (greased || throwingWeapon(odef)) {
      msg(ctx, 'throw.slips', { item: xnameOf(ctx.state, ctx.defs, obj) });
    }
    if (launched || greased || throwingWeapon(odef)) {
      dx = ctx.rng.rn2(3) - 1;
      dy = ctx.rng.rn2(3) - 1;
      if (!dx && !dy) dz = 1;
      impaired = true;
    }
  }
  // too weak to throw something heavy: it drops at her feet
  const hp = hero.c.hp;
  const owt = weight(ctx.defs, obj, ctx.state);
  if (
    (dx || dy || dz < 1) &&
    calcCapacity(ctx.state, ctx.defs, hero.id, owt) > SLT_ENCUMBER &&
    hp &&
    hp.cur < (heroForm(ctx) ? 5 : 10) &&
    hp.cur !== hp.max &&
    owt > hp.cur * 2 &&
    !isAirLevel(ctx.state)
  ) {
    msg(ctx, 'throw.little_stamina', { item: theXname(ctx.state, ctx.defs, obj) });
    exercise(ctx, 'con', false);
    dx = dy = 0;
    dz = 1;
  }

  // ref: throwit(): `if (u.uswallow) { mon = u.ustuck; bhitpos = mon's square }`: the object
  // goes straight at the engulfer (a guaranteed hit) and, unless used up or the engulfer died,
  // ends up inside it (swallowit())
  const sw = uswallow(ctx);
  if (sw) {
    const engulfer = ctx.state.entities[String(sw.mon)];
    if (engulfer && thitmonst(ctx, sw.mon, objId, shot)) return; // used up
    if (returning && returnToHero(ctx, obj, impaired, []) === 'done') return;
    // swallowit(): the attached ball stays off the map with the chain (placebc() when she is
    // expelled)
    if (isUball(ctx.state, objId)) return;
    if (ctx.state.entities[String(sw.mon)]?.c.monster && isSwallowed(ctx)) {
      const o = ctx.state.entities[String(objId)];
      if (o) mpickobj(ctx, sw.mon, o);
      return;
    }
    placeOnFloor(ctx, objId, pos.level, pos.x, pos.y);
    return;
  }

  if (dz) {
    const steed = uSteed(ctx.state);
    if (dz < 0 && returning && !impaired) {
      // Mjollnir must be wielded to be thrown--throwObj() verifies this
      msg(ctx, 'throw.up.returns', {
        item: theXname(ctx.state, ctx.defs, obj),
        ceiling: { key: ceilingKey(ctx, level, pos.x, pos.y) },
      });
      returnThrowToInv(ctx, obj, wasWielded, wasQuivered);
    } else if (dz < 0) {
      tossUp(ctx, obj, ctx.rng.rn2(5) !== 0 && !uinwater(ctx));
    } else if (steed && odef.class === 'potion' && ctx.rng.rn2(6)) {
      // alternative to prayer or wand of opening/spell of knock for dealing with cursed saddle:
      // throw holy water >
      withSteedAt(ctx, () => potionhit(ctx, steed, obj, 'hero_thrown'));
    } else {
      hitfloor(ctx, obj);
    }
    return;
  }

  const attached = isUball(ctx.state, objId);
  const floating = isAirLevel(ctx.state) || levitating(ctx);
  let x = pos.x;
  let y = pos.y;
  let hitMon: EntityId | null = null;
  const path: Pos[] = []; // the cells of the flight the hero can see
  if (obj.def === BOOMERANG && !uinwater(ctx)) {
    // ref: throwit(): Air or Levitation sends her back a square first, then boomhit()
    if (floating) hurtle(ctx, -dx, -dy, 1, true, () => endMultishot(ctx, shot));
    if (ctx.state.gameOver) return;
    const flight = boomhit(
      ctx,
      obj,
      dx,
      dy,
      (mon, at) => thitmonst(ctx, mon, objId, shot, false, at),
      () => endMultishot(ctx, shot),
    );
    if (flight.gone || ctx.state.gameOver) return;
    if (flight.hit === 'you') {
      // the thing was caught
      exercise(ctx, 'dex', true);
      returnThrowToInv(ctx, obj, wasWielded, wasQuivered);
      return;
    }
    x = flight.x;
    y = flight.y;
    hitMon = flight.hit;
  } else {
    // range = ACURRSTR / 2 - weight / 40, at least 1; a crossbow's range does not depend on Str
    const crossbowing = launched && odef.weapon?.skill === 'crossbow';
    let urange = Math.trunc((crossbowing ? 18 : acurrstr(hero.c.attributes?.str ?? 10)) / 2);
    // balls are easy to throw or at least roll; also, this insures the maximum range of a ball
    // is greater than 1, so the effects from throwing attached balls are actually possible
    let range =
      urange - Math.trunc(weight(ctx.defs, obj, ctx.state) / (odef.class === 'ball' ? 100 : 40));
    if (attached) {
      if (ustuck(ctx) !== null) range = 1;
      else if (range >= 5) range = 5;
    }
    if (range < 1) range = 1;
    if (isAmmo(odef)) {
      if (launched) {
        // shot from its launcher: one farther, or a bolt's full BOLT_LIM
        range = crossbowing ? BOLT_LIM : range + 1;
      } else if (odef.class !== 'gem') {
        // thrown by hand: half the range, and the hero says so
        range = Math.trunc(range / 2);
        msg(ctx, `throw.by_hand.${odef.weapon?.skill ?? 'bow'}`);
      }
    }
    if (floating) {
      // action, reaction...
      urange -= range;
      if (urange < 1) urange = 1;
      range -= urange;
      if (range < 1) range = 1;
    }
    if (obj.def === BOULDER)
      range = 20; // you must be giant
    else if (isArt(obj, 'nh:mjollnir'))
      range = Math.trunc((range + 1) / 2); // it's heavy
    else if (attached && utrap(ctx)?.type === 'infloor') range = 1;
    if (uinwater(ctx)) range = 1;

    // ref: src/zap.c bhit() for THROWN_WEAPON: a monster stops it; so does anything that is not
    // open floor (a wall, stone, a closed door), in which case it drops in the cell before.
    while (range-- > 0) {
      x += dx;
      y += dy;
      if (!inBounds(level, x, y)) {
        x -= dx;
        y -= dy;
        break;
      }
      const t = ctx.defs.terrain(level.palette[level.cells[y * level.width + x] ?? 0] as DefId);
      const blocked = !t.passable || t.door === 'closed' || t.door === 'locked';
      let mid = blocked ? null : monsterIdAt(ctx, { x, y }, pos.level);
      // ref: bhit(): a shade it passes harmlessly through does not stop it
      const me = mid === null ? undefined : ctx.state.entities[String(mid)];
      if (me && shadeMiss(ctx, hero, me, obj, true, true)) mid = null;
      if (blocked) {
        x -= dx;
        y -= dy;
        break;
      }
      // ref: src/zap.c bhit() tmp_at(): the cell is drawn only when the hero can see it
      if (isVisible(ctx.state, y * level.width + x)) path.push({ x, y });
      // ref: bhit(): an unseen monster that stops it on a seen square is remembered as `I`; an
      // `I` with nothing there is forgotten
      revealUnseenAt(ctx, mid === null ? null : ctx.state.entities[String(mid)], x, y);
      if (mid !== null) {
        hitMon = mid;
        break;
      }
      if (stuckInWeb(ctx, level, x, y, obj)) break;
      // ref: bhit(): limit range of ball so hero won't make an invalid move
      if (range > 0 && obj.def === HEAVY_IRON_BALL) {
        const seen = isVisible(ctx.state, y * level.width + x);
        const t = level.traps.find((r) => r.x === x && r.y === y);
        if (boulderAt(ctx, level.id, x, y)) {
          if (seen) msg(ctx, 'ball.hits_boulder', { item: theXname(ctx.state, ctx.defs, obj) });
          range = 0;
        } else if (attached) {
          if (!testMove(ctx, level, x - dx, y - dy, dx, dy)) {
            // nb: it didn't hit anything directly
            if (seen) msg(ctx, 'ball.abrupt_halt', { item: theXname(ctx.state, ctx.defs, obj) });
            range = 0;
          } else if (isSokoban(level) && t && (isPit(t.def) || isHole(t.def))) {
            range = 0; // hero falls into the trap, so ball stops
          }
        }
      }
    }
    // ref: src/dothrow.c throwit() tmp_at(DISP_FLASH, obj_to_glyph(obj)); the UI animates it first
    if (path.length > 0) ctx.emit({ type: 'projectile', g: shownId(ctx.state, obj.def), path });

    // have to do this after bhit() so her position is correct
    if (floating) hurtle(ctx, -dx, -dy, urange, true, () => endMultishot(ctx, shot));
  }
  if (ctx.state.gameOver) return;
  // ref: throwit_mon_hit(), throwit(): thrown candles go out (before the hit, or landing)
  snuffCandle(ctx, obj);
  if (hitMon !== null) {
    if (thitmonst(ctx, hitMon, objId, shot, false, { x, y })) return; // used up
  }
  // Mjollnir must be wielded to be thrown--throwObj() verifies this
  if (returning && returnToHero(ctx, obj, impaired, path) === 'done') return;
  // down the stairs or a seen hole where no monster stopped it
  if (hitMon === null && shipObject(ctx, obj, x, y, false)) return;
  // ref: throwit(): `(!IS_SOFT() && breaktest(obj)) || venom`: venom fails breaktest() (the 1%) but
  // breaks even on a soft spot; breakmsg(), then breakobj() (crackable armor may only crack and
  // land)
  const t0 = terrainIdAt(level, x, y);
  const soft0 = isPool(ctx, level, x, y) || t0 === T.air || t0 === T.cloud;
  if ((!soft0 && breaktest(ctx, obj)) || odef.class === 'venom') {
    breakmsg(ctx, obj, isVisible(ctx.state, y * level.width + x));
    if (breakobj(ctx, obj, x, y, true, true)) return;
  }
  // flooreffects(): water or lava where it lands
  if (flooreffects(ctx, obj, x, y, 'fall', { thrown: true })) return;
  // container contents might break; do so before turning ownership of the thrown object over to
  // shk (containerImpactDmg() handles item already owned by shop); `pos` is the spot where she
  // initiated the throw. ref: throwit() `!IS_SOFT()`
  const t = terrainIdAt(level, x, y);
  const soft = isPool(ctx, level, x, y) || t === T.air || t === T.cloud;
  if (attached) {
    // the attached ball is never the shop's; it pulls her after it (drop_ball())
    placeObject(ctx, objId, pos.level, x, y);
    if (!soft) impactDisturbsZombies(ctx, obj, x, y, true);
    dropBall(ctx, x, y, dx, dy);
    return;
  }
  // charge for items thrown out of shop; shk takes possession for items thrown into one
  if (uShops(ctx).length > 0 || isUnpaid(ctx.state, obj)) {
    placeObject(ctx, objId, pos.level, x, y);
    if (!soft) containerImpactDmg(ctx, obj, pos.x, pos.y, false);
    if (!soft) impactDisturbsZombies(ctx, obj, x, y, true);
    checkShopObj(ctx, obj, x, y, false);
    stackobj(ctx, objId);
    return;
  }
  if (!soft) impactDisturbsZombies(ctx, obj, x, y, true); // (before it merges into the pile)
  placeOnFloor(ctx, objId, pos.level, x, y); // (a container never merges)
  if (!soft) containerImpactDmg(ctx, obj, pos.x, pos.y, false);
}

/**
 * The caught boomerang goes back into her pack (merging into the stack it was split from, as C's
 * unsplitobj()), wielded again when it was her weapon and she wields nothing, else quivered again
 * when it was quivered and the quiver is empty. ref: src/dothrow.c return_throw_to_inv() (not
 * the two-weapon reinstatement: the boomerang is never one of two weapons here)
 */
function returnThrowToInv(ctx: Ctx, obj: Entity, wasWielded: boolean, wasQuivered: boolean): void {
  const id = addToInventory(ctx, ctx.state.playerId, obj.id);
  const back = ctx.state.entities[String(id)]?.c.item;
  if (!back) return;
  // in case addinv() autoquivered
  if (wasWielded && uquiverId(ctx.state) === id) setuqwep(ctx, null);
  if (wasWielded && !heroWielded(ctx))
    back.equipped = 'weapon'; // setuwep(obj)
  else if (wasQuivered && uquiverId(ctx.state) === null) setuqwep(ctx, id);
}

/**
 * A Valkyrie's thrown Mjollnir comes back 99 times in 100 ("Mjollnir fails to return!" else, and
 * it lands where it is): unless she is confused, stunned, blind, hallucinating or fumbling it is
 * caught 99 times in 100 and wielded again ("Mjollnir returns to your hand!"); else it lands at
 * her feet, or 1 time in 2 hits her arm for 1d3 + 1 and its lightning (artifactHit() with no
 * attacker). `path`: the cells of its flight she saw, for the way back.
 * ref: src/dothrow.c throwit() (iflags.returning_missile), sho_obj_return_to_u()
 */
function returnToHero(ctx: Ctx, obj: Entity, impaired: boolean, path: Pos[]): 'done' | 'failed' {
  const o = ctx.state.entities[String(obj.id)];
  const hero = heroEntity(ctx);
  const pos = hero.c.pos;
  if (!o?.c.item || o.c.item.carriedBy !== null || !pos) return 'failed';
  const item = theXname(ctx.state, ctx.defs, o);
  if (!ctx.rng.rn2(100)) {
    msg(ctx, 'throw.fails_return', { item });
    return 'failed';
  }
  // display its flight
  if (path.length > 0)
    ctx.emit({ type: 'projectile', g: shownId(ctx.state, o.def), path: [...path].reverse() });
  if (!impaired && ctx.rng.rn2(100)) {
    msg(ctx, 'throw.returns_hand', { item });
    const id = addToInventory(ctx, hero.id, o.id); // addinv_before(obj, oldslot)
    const back = ctx.state.entities[String(id)]?.c.item;
    if (back) back.equipped = 'weapon'; // setuwep(obj)
    return 'done';
  }
  let dmg = ctx.rng.rn2(2);
  const blind = hasProp(hero, P.BLINDED);
  const lev = hasProp(hero, P.LEVITATION);
  if (!dmg) {
    if (blind) msg(ctx, lev ? 'throw.lands_feet_blind_lev' : 'throw.lands_feet_blind');
    else msg(ctx, lev ? 'throw.returns_feet_lev' : 'throw.returns_feet', { item });
  } else {
    dmg += ctx.rng.rnd(3);
    msg(ctx, blind ? 'throw.hits_arm_blind' : 'throw.flies_back', { item });
    const d = { n: dmg };
    artifactHitHook(ctx, null, hero.id, o, d, 0);
    losehp(ctx, maybeHalfPhys(ctx.state, d.n), `@${o.def}`); // killer_xname(obj)
    if (ctx.state.gameOver) return 'done';
  }
  const sw = uswallow(ctx);
  if (sw && ctx.state.entities[String(sw.mon)]?.c.monster) {
    mpickobj(ctx, sw.mon, o); // swallowit()
    return 'done';
  }
  // ship_object() else dropy()
  if (shipObject(ctx, o, pos.x, pos.y, false)) return 'done';
  if (flooreffects(ctx, o, pos.x, pos.y, 'drop')) return 'done';
  sellobj(ctx, o, pos.x, pos.y, sellobjState('normal'));
  placeOnFloor(ctx, o.id, pos.level, pos.x, pos.y);
  return 'done';
}

// ---------------------------------------------------------------------------------------------
// the command

/**
 * The role's volley bonus for its own missiles: a Caveman's sling ammo and spears, a Monk's
 * shuriken, a Ranger's anything but daggers, a Rogue's daggers, a Samurai's ya shot from a yumi.
 * ref: src/dothrow.c multishot_class_bonus() (no Ninja: not a role)
 */
export function multishotClassBonus(ctx: Ctx, ammo: Entity, launcher: Entity | null): number {
  const def = ctx.defs.object(ammo.def);
  const skill = def.weapon?.skill;
  // C's negative skills: ammo and missiles
  const projectile = def.weapon?.role === 'ammo' || def.weapon?.role === 'missile';
  switch (urole(ctx.state)) {
    case 'caveman':
      // give bonus for low-tech gear
      return (skill === 'sling' && projectile) || (skill === 'spear' && !projectile) ? 1 : 0;
    case 'monk':
      // allow higher volley count despite skill limitation
      return skill === 'shuriken' && projectile ? 1 : 0;
    case 'ranger':
      // arbitrary; encourage use of other missiles beside daggers
      return skill !== 'dagger' || projectile ? 1 : 0;
    case 'rogue':
      // possibly should add knives...
      return skill === 'dagger' && !projectile ? 1 : 0;
    case 'samurai':
      // role-specific launcher and its ammo
      return ammo.def === 'nh:ya' && launcher?.def === 'nh:yumi' ? 1 : 0;
    default:
      return 0; // No bonus
  }
}

/**
 * How many to throw or shoot at once. ref: src/dothrow.c throw_obj() "Multishot calculations":
 * only for stacks of weapons (ammo only with its launcher wielded); skilled gives +1 and expert
 * +2, but some roles (Wizards, Priests, Healers but with knives, Tourists but with darts) and a
 * fumbling or clumsy (Dex <= 6) hero get only expert's +1; the race's bow (an elf's elven arrows
 * from an elven bow, an orc's orcish from an orcish bow) or a gnome's crossbow adds 1 when not
 * so weak, and the role's own missiles add 1 (multishotClassBonus()); a crossbow needs Str 18 (a
 * gnome's 16) to fire several; her quest artifact as the launcher adds 1 when not so weak; then
 * rnd() of the total. Not ported: confusion/stun.
 */
function multishotOf(ctx: Ctx, obj: Entity, def: ObjectDef): number {
  const it = obj.c.item;
  if (!it || it.quantity <= 1 || !def.weapon || (def.class !== 'weapon' && !isAmmo(def))) return 1;
  const uwep = heroWielded(ctx);
  const uwdef = uwep ? ctx.defs.object(uwep.def) : null;
  if (isAmmo(def) ? !matchingLauncher(def, uwdef) : def.class !== 'weapon') return 1;
  const attrs = heroEntity(ctx).c.attributes;
  const oskill = def.weapon.skill;
  // some roles don't get a volley bonus until becoming expert
  const weak =
    roleIs(ctx.state, 'wizard') ||
    roleIs(ctx.state, 'priest') ||
    (roleIs(ctx.state, 'healer') && oskill !== 'knife') ||
    (roleIs(ctx.state, 'tourist') && oskill !== 'dart') ||
    // poor dexterity also inhibits multishot
    heroHas(ctx.state, P.FUMBLING) ||
    (attrs?.dex ?? 10) <= 6;
  let multishot = 1;
  const skill = skillLevel(ctx, oskill);
  if (skill === P_EXPERT) multishot++;
  if ((skill === P_EXPERT || skill === P_SKILLED) && !weak) multishot++;
  // ...or is using a special weapon for their role...
  multishot += multishotClassBonus(ctx, obj, uwep);
  // ...or using their race's special bow; no bonus for spears
  if (!weak) {
    const race = urace(ctx.state);
    if (race === 'elf' && obj.def === 'nh:elven_arrow' && uwep?.def === 'nh:elven_bow') multishot++;
    else if (race === 'orc' && obj.def === 'nh:orcish_arrow' && uwep?.def === 'nh:orcish_bow')
      multishot++;
    // arbitrary; there isn't any gnome-specific gear
    else if (race === 'gnome' && isAmmo(def) && oskill === 'crossbow') multishot++; // -P_CROSSBOW
    // when launcher is own quest artifact, give extra +1 with any type of ammo appropriate for
    // that launcher (the Longbow of Diana)
    if (uwep && uwdef && isQuestArtifact(ctx.state, uwep) && ammoAndLauncher(def, uwdef))
      multishot++;
  }
  // crossbows are slow to load: high strength is necessary to shoot quickly
  if (
    multishot > 1 &&
    oskill === 'crossbow' &&
    ammoAndLauncher(def, uwdef) &&
    acurrstr(attrs?.str ?? 10) < (raceIs(ctx.state, 'gnome') ? 16 : 18)
  )
    multishot = ctx.rng.rnd(multishot);
  multishot = ctx.rng.rnd(multishot);
  return Math.min(multishot, it.quantity);
}

/** The wielded weapon is stuck to the hand. ref: src/wield.c welded(), weldmsg() */
function weldedHere(ctx: Ctx, e: Entity): boolean {
  const it = e.c.item;
  if (!it || it.equipped !== 'weapon' || it.buc !== 'cursed') return false;
  it.known.buc = true;
  return true;
}

/** Throws the object (a stack) in a direction; returns the energy used. ref: src/dothrow.c throw_obj() */
export function throwObj(ctx: Ctx, obj: Entity, dir: ThrowDir): number {
  const it = obj.c.item;
  if (!it) return 0;
  const def = ctx.defs.object(obj.def);
  // canletgo(): worn armor stays on
  if (it.equipped !== null && it.equipped !== 'weapon') {
    msg(ctx, 'throw.worn');
    return 0;
  }
  if (weldedHere(ctx, obj)) {
    const bi = def.weapon?.bimanual === true;
    const pl = it.quantity !== 1;
    msg(ctx, `wield.welded${pl ? '_pl' : ''}${bi ? '_hands' : ''}`, {
      item: xnameOf(ctx.state, ctx.defs, obj),
    });
    return NORMAL_SPEED;
  }
  // canletgo(): a cursed loadstone cannot be thrown (no time passes)
  if (obj.def === 'nh:loadstone' && it.buc === 'cursed') {
    msg(ctx, it.quantity > 1 ? 'throw.loadstone_any' : 'throw.loadstone');
    it.known.buc = true; // set_bknown()
    return 0;
  }

  if (isArt(obj, 'nh:mjollnir') && it.equipped !== 'weapon') {
    msg(ctx, 'throw.must_wield', { item: theXname(ctx.state, ctx.defs, obj) });
    return 0;
  }
  if (
    (isArt(obj, 'nh:mjollnir') && (heroEntity(ctx).c.attributes?.str ?? 10) < 125) || // STR19(25)
    (obj.def === BOULDER && !uThrowsRocks(ctx))
  ) {
    msg(ctx, 'throw.too_heavy');
    return NORMAL_SPEED;
  }
  // the wielded weapon thrown (wep_mask): a returning Mjollnir is wielded again, a caught
  // boomerang wielded or quivered again
  const wasWielded = it.equipped === 'weapon';
  const wasQuivered = uquiverId(ctx.state) === obj.id;

  if (isWetTowel(obj)) dryATowel(ctx, obj, -1, false);

  uWipeEngr(ctx, 2); // ref: throw_obj()
  // throwing a cockatrice corpse bare-handed (a life-saved hero throws it anyway)
  bareCorpseTouch(ctx, obj, 'throw');
  if (ctx.state.gameOver) return NORMAL_SPEED;
  const n = multishotOf(ctx, obj, def);
  if (n > 1) {
    const many = { ...obj, c: { ...obj.c, item: { ...it, quantity: n } } };
    const uw = heroWielded(ctx);
    const shoots = uw !== null && ammoAndLauncher(def, ctx.defs.object(uw.def));
    msg(ctx, shoots ? 'throw.volley_shoot' : 'throw.volley', {
      n,
      item: xnameOf(ctx.state, ctx.defs, many),
    });
  }
  let current: Entity | null = obj;
  const uw0 = heroWielded(ctx);
  const shot: Shot = { i: 0, n, s: uw0 !== null && ammoAndLauncher(def, ctx.defs.object(uw0.def)) };
  for (let i = 1; i <= shot.n; i++) {
    if (!current) break;
    const cit: NonNullable<Entity['c']['item']> | undefined = current.c.item;
    if (!cit) break;
    // split this object off from its slot if necessary
    let id: EntityId;
    if (cit.quantity > 1) id = splitStack(ctx, current.id, 1);
    else {
      id = current.id;
      current = null;
    }
    removeFromInventory(ctx, id);
    shot.i = i;
    throwit(ctx, id, dir, shot, wasWielded, wasQuivered);
    encumberMsg(ctx);
    if (ctx.state.gameOver) break;
  }
  return NORMAL_SPEED;
}

export const heroItem = (ctx: Ctx, id: unknown): Entity | null => {
  if (typeof id !== 'number') return null;
  const e = ctx.state.entities[String(id)];
  return e?.c.item?.carriedBy === ctx.state.playerId ? e : null;
};

export function itemArg(action: PlayerAction): unknown {
  return action.type === 'mod' ? (action.args as { item?: unknown } | undefined)?.item : undefined;
}

export const DIRECTION_OPTIONS: PromptOption[] = DIR_LIST.map((d) => ({
  value: d,
  key: `dir.${d}`,
}));

/**
 * The throw and fire direction prompt: the eight directions, up (`<`) and down (`>`). Throwing
 * at herself (`.`) is not offered: C only refuses it ("You cannot throw an object at
 * yourself."). ref: src/dothrow.c throw_obj() getdir()
 */
export const THROW_DIRECTIONS: readonly PromptOption[] = [
  ...DIRECTION_OPTIONS,
  { value: 'up', key: 'zap.dir.up' },
  { value: 'down', key: 'zap.dir.down' },
];

/**
 * The answer to the throw direction prompt, impaired as getdir() (never up or down); undefined
 * when it is no direction (cancelled). ref: src/cmd.c getdir()
 */
export function throwDirOf(ctx: Ctx, value: Json): ThrowDir | undefined {
  if (value === 'up' || value === 'down') return value;
  const d = DIR_LIST.find((x) => x === value);
  return d === undefined ? undefined : getdirImpaired(ctx, d);
}

/**
 * A polymorphed form that can't take things or has no hands can't throw: "You are physically
 * incapable of throwing or shooting anything." / "You can't throw or shoot without hands." (no
 * time). ref: src/dothrow.c ok_to_throw()
 */
export function okToThrow(ctx: Ctx, noisy: boolean): boolean {
  const form = heroForm(ctx);
  if (!form) return true;
  const key = notake(form) ? 'throw.notake' : nohands(form) ? 'throw.nohands' : null;
  if (key && noisy) msg(ctx, key);
  return key === null;
}

const throwAction: ActionDef = {
  id: THROW_ID,
  labelKey: 'action.nh:throw',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    if (target.kind !== 'item') return [];
    const e = heroItem(ctx, target.id);
    const it = e?.c.item;
    if (!e || !it || ctx.defs.object(e.def).class === 'coin' || !okToThrow(ctx, false)) return [];
    // worn armor cannot be thrown, nor a weapon known to be welded to the hand
    if (it.equipped !== null && it.equipped !== 'weapon') return [];
    if (it.equipped === 'weapon' && it.buc === 'cursed' && bknownOf(ctx.state, ctx.defs, e))
      return [];
    return [
      {
        action: { type: 'mod', action: THROW_ID, args: { item: e.id } },
        labelKey: 'action.nh:throw',
      },
    ];
  },
  // ref: src/dothrow.c dothrow(): ok_to_throw(), then getobj() and throw_obj() asks "In what direction?"
  perform(ctx, action) {
    const e = heroItem(ctx, itemArg(action));
    if (!e) return 0;
    if (!okToThrow(ctx, true)) return 0;
    if (checkCapacity(ctx)) return 0;
    ctx.ask(
      {
        id: 'throw-direction',
        kind: 'direction',
        key: 'throw.direction',
        options: [...THROW_DIRECTIONS],
      },
      THROW_ID,
      { item: e.id },
    );
    return 0;
  },
  answer(ctx, value: Json, raw: Json) {
    const id = (raw as { item?: unknown } | null)?.item;
    const e = heroItem(ctx, id);
    const dir = e ? throwDirOf(ctx, value) : undefined;
    if (!e || !dir) return 0; // cancelled
    return throwObj(ctx, e, dir);
  },
};

export const THROW_ACTIONS: readonly ActionDef[] = [throwAction];
