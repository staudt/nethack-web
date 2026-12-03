// Petrification: the hero's countdown once a cockatrice's hiss got her (stoned_dialogue() and the
// death at its end), instant stoning from touching a cockatrice or its corpse, and monsters turned
// to stone (a statue holding their things). The state (the Stoned timer and its delayed killer)
// is stonestate.ts's, bare-handed touching stonetouch.ts's.
// ref: src/timeout.c stoned_dialogue(), nh_timeout() STONED; src/trap.c instapetrify(),
// minstapetrify(); src/mon.c monstone(); src/uhitm.c do_stone_u(); src/pickup.c
// fatal_corpse_mistake(); src/wield.c cant_wield_corpse(); src/botl.c bl_stone
//
// Golems turn into stone golems instead (poly_when_stoned(), mon_to_stone(): newcham.ts registers
// it). Monsters cure themselves with lizard or acidic corpses or acid (munstone(), muse.ts:
// minstapetrify()'s callers try it first, as C's do). A shifted vampire reverts instead
// (vamp_stone(): shapeshift.ts registers it). A monster wielding a cockatrice corpse touches it
// when it falls or loses its gloves or its resistance (mselftouch(); the hero's selftouch() is
// stonetouch.ts's). Not ported: the hero's statue (no bones).
import { getPlayer, type Ctx, type Entity, type EntityId, type ModApi, type Msg } from '@nh/core';
import { deafAtLeast5 } from './deaf';
import { done } from './end';
import { stopOccupation } from './eat';
import { digests, engulfingU } from './engulfstate';
import { experienceFor, gainExperience } from './hero';
import { makeVomiting, nomulNow } from './hunger';
import { nhData } from './items';
import { uState } from './luck';
import { lifesavedMonster, makeStatue, mondead, monsterDied } from './mondeath';
import { heroSees, monWep, setMonFlag, whichArmor } from './mongear';
import { monAdjustSpeed } from './mstate';
import { monNam } from './perception';
import { xnameOf } from './objnam';
import { P, hasProp, setIntrinsic, setItimeout, timeoutLeft } from './props';
import { isSlimed, makeSlimed } from './slimestate';
import { isStoned, makeStoned, resistsSton, stonedKiller, touchPetrifies } from './stonestate';
import { uPolyStoneGolem } from './upoly';
import { openingTin, popeye } from './tins';
import { polyWhenStoned } from './golem';
import { isGenocided } from './vanquished';
import { exercise } from './exercise';
import { riding } from './steedstate';

export { instapetrify, fatalCorpseMistake, cantWieldCorpse, bareCorpseTouch } from './stonetouch';

let monToStoneFn: ((ctx: Ctx, mon: Entity) => void) | null = null;

/** newcham.ts hands down mon_to_stone() (it sits above this module). */
export function setMonToStone(fn: (ctx: Ctx, mon: Entity) => void): void {
  monToStoneFn = fn;
}

let vampStoneFn: ((ctx: Ctx, mon: Entity) => boolean) | null = null;

/** shapeshift.ts hands down vamp_stone() (it sits above this module). */
export function setVampStone(fn: (ctx: Ctx, mon: Entity) => boolean): void {
  vampStoneFn = fn;
}

/** vamp_stone(): false when a shapeshifter reverted instead of petrifying. */
const vampStone = (ctx: Ctx, mon: Entity): boolean => vampStoneFn?.(ctx, mon) ?? true;

/**
 * The golem turns into a stone golem ("The flesh golem solidifies..."). Call it only when
 * monPolyWhenStoned(). ref: src/mon.c mon_to_stone()
 */
export function monToStone(ctx: Ctx, mon: Entity): void {
  monToStoneFn?.(ctx, mon);
}

/** ref: include/mondata.h poly_when_stoned(mon->data) */
export const monPolyWhenStoned = (ctx: Ctx, mon: Entity): boolean =>
  polyWhenStoned(ctx.defs.monster(mon.def), isGenocided(ctx.state, 'nh:stone_golem'));

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const hero = (ctx: Ctx): Entity => getPlayer(ctx.state);

/**
 * The monster, when it does not resist, is "slowing down" and turns to stone: killed by the hero
 * (experience, alignment and luck as xkilled(), no corpse) when `byHero`, else monstone().
 * A golem becomes a stone golem instead (mon_to_stone()).
 * ref: src/trap.c minstapetrify()
 */
export function minstapetrify(ctx: Ctx, mon: Entity, byHero: boolean): void {
  if (resistsSton(ctx, mon)) return;
  if (monPolyWhenStoned(ctx, mon)) {
    monToStone(ctx, mon);
    return;
  }
  if (!vampStone(ctx, mon)) return;
  // give a "<mon> is slowing down" message and also remove intrinsic speed
  monAdjustSpeed(ctx, mon, -3);
  if (mon.c.pos && heroSees(ctx, mon.c.pos)) say(ctx, 'stone.mon_turns', { mon: monNam(ctx, mon) });
  if (byHero) xkilledStoned(ctx, mon);
  else monstone(ctx, mon);
}

/** mselftouch()'s sentence starts: "Falling, " (a pit, a chasm), "No longer petrify-resistant, " */
export type MselftouchArg = 'falling' | 'no_longer_resistant' | null;

/**
 * A monster wielding a cockatrice corpse touches it (falling into a pit or a chasm, its gloves
 * stolen, a new form that no longer resists): "Falling, the gnome lord touches the cockatrice
 * corpse." and it turns to stone (minstapetrify(), the hero's kill when `byHero`); life-saved
 * without gloves or resistance, it no longer wields the corpse (mwepgone()).
 * ref: src/trap.c mselftouch()
 */
export function mselftouch(ctx: Ctx, mon: Entity, arg: MselftouchArg, byHero: boolean): void {
  const mwep = monWep(ctx, mon.id);
  const pm = mwep?.def === 'nh:corpse' ? mwep.c.item?.corpseOf : undefined;
  if (
    !mwep ||
    pm === undefined ||
    !ctx.defs.isMonster(pm) ||
    !touchPetrifies(ctx.defs.monster(pm)) ||
    resistsSton(ctx, mon)
  )
    return;
  if (mon.c.pos && heroSees(ctx, mon.c.pos))
    say(ctx, arg ? `stone.mon_self_touch.${arg}` : 'stone.mon_self_touch', {
      mon: monNam(ctx, mon),
      pm: `@${pm}`,
    });
  minstapetrify(ctx, mon, byHero);
  // if life-saved, might not be able to continue wielding
  if (
    ctx.state.entities[String(mon.id)]?.c.monster &&
    !whichArmor(ctx, mon.id, 'gloves') &&
    !resistsSton(ctx, mon)
  ) {
    const it = ctx.state.entities[String(mwep.id)]?.c.item;
    if (it?.carriedBy === mon.id) {
      it.equipped = null; // setmnotwielded()
      setMonFlag(ctx, 'nowep', mon.id, false); // weapon_check = NEED_WEAPON
    }
  }
}

/**
 * The hero killed the monster by turning it to stone: a statue, experience, no corpse.
 * ref: src/mon.c xkilled(mon, XKILL_NOMSG) with gs.stoned set
 */
export function xkilledStoned(ctx: Ctx, mon: Entity): void {
  if (!vampStone(ctx, mon)) return; // (monstone(): a vampshifter reverts)
  const def = ctx.defs.monster(mon.def);
  const level = mon.c.monster?.level ?? 0;
  const wasinside = engulfingU(ctx, mon.id);
  const statue = monsterDied(ctx, mon.id, true, true);
  if (ctx.state.entities[String(mon.id)]?.c.monster) return; // life-saved
  jumpOut(ctx, wasinside, def.id, statue);
  gainExperience(ctx, ctx.state.playerId, experienceFor(def, level, ctx.state));
}

/**
 * "You jump through an opening in the new statue." when the stone engulfer held her.
 * ref: src/mon.c monstone()
 */
function jumpOut(ctx: Ctx, wasinside: boolean, def: string, obj: EntityId | null): void {
  const e = obj === null ? undefined : ctx.state.entities[String(obj)];
  if (!wasinside || !e || !digests(ctx.defs.monster(def as never))) return;
  say(ctx, 'stone.jump_out', { obj: xnameOf(ctx.state, ctx.defs, e) });
}

/**
 * The monster turns into a statue holding its possessions (a small one sometimes into rocks)
 * and is gone, unless its amulet of life saving saves it. ref: src/mon.c monstone()
 */
export function monstone(ctx: Ctx, mon: Entity): void {
  const at = mon.c.pos ? { ...mon.c.pos } : undefined;
  if (!at) return;
  // vampshifter reverts to vampire; also used to unshift shape-changed sandestin
  if (!vampStone(ctx, mon)) return;
  // check for lifesaving before making the statue
  if (lifesavedMonster(ctx, mon)) return;
  const wasinside = engulfingU(ctx, mon.id);
  const statue = makeStatue(ctx, mon, at);
  mondead(ctx, mon.id);
  jumpOut(ctx, wasinside, mon.def, statue);
}

/**
 * The hiss got through: the hero starts turning to stone (5 turns) unless she already is or
 * resists; a golem form becomes a stone golem instead. ref: src/uhitm.c do_stone_u()
 */
export function doStoneU(ctx: Ctx, mon: Entity): boolean {
  if (isStoned(ctx.state) || hasProp(hero(ctx), P.STONE_RES) || uPolyStoneGolem(ctx)) return false;
  // (no unique monster petrifies by touch: KILLED_BY_AN with its name)
  makeStoned(ctx, 5, null, `@${mon.def}`);
  return true;
}

/**
 * One turn of the hero's petrification: the line for this stage, slowing down, stiffening, being
 * unable to move for the last turns, and at the end done(STONING) with the delayed killer.
 * Runs ahead of props.ts's countdown (as the strangulation timer does): the C timeout value
 * before the decrement is our turns left + 1. ref: src/timeout.c stoned_dialogue(), nh_timeout()
 */
function stoningTimeout(ctx: Ctx): void {
  if (ctx.state.gameOver || uState(ctx.state).uinvulnerable || !isStoned(ctx.state)) return;
  const h = hero(ctx);
  const i = timeoutLeft(ctx.state, h, P.STONED) + 1;
  if (i >= 1 && i <= 5) say(ctx, `stone.dialogue.${5 - i}`);
  switch (i) {
    case 5: // slowing down
      setIntrinsic(h, P.FAST, false);
      setItimeout(ctx.state, h, P.FAST, 0);
      // if (multi > 0) nomul(0): a count, not an occupation (opening a tin goes on)
      if (!openingTin(ctx.state)) ctx.interrupt();
      break;
    case 4: // limbs stiffening; just one move left to save oneself
      // don't stop attempt to eat tin--might be lizard or acidic
      if (!popeye(ctx.state, ctx.defs, 'stoned')) stopOccupation(ctx);
      break;
    case 3: // limbs turned to stone
      stopOccupation(ctx);
      nomulNow(ctx, 3, 'helpless.stoned', { key: 'eat.can_move_again' }); // can't move anymore
      // "your limbs have turned to stone" so terminate wounded legs: heal_legs(2), silently (not
      // the steed's while she rides)
      if (hasProp(h, P.WOUNDED_LEGS) && !riding(ctx.state)) {
        setItimeout(ctx.state, h, P.WOUNDED_LEGS, 0);
        delete (nhData(ctx) as { legSides?: number }).legSides;
      }
      break;
    case 2: // turned to stone: if also vomiting or turning into slime, stop those (no messages)
      deafAtLeast5(ctx);
      makeVomiting(ctx, 0, false);
      if (isSlimed(ctx.state)) makeSlimed(ctx, 0, null);
      break;
    default:
      break;
  }
  exercise(ctx, 'dex', false);
  if (i === 1) {
    // ref: nh_timeout(): the delayed killer, else "killed by petrification"
    const killer = stonedKiller(ctx.state) ?? '!@killer.petrification';
    makeStoned(ctx, 0, null, null);
    done(ctx, killer, 'stoning');
  }
}

/** Registers the petrification countdown (ahead of props.ts's) and the Stone status. */
export function registerStoning(api: ModApi): void {
  api.on('endOfTurn', stoningTimeout, { priority: 1 });
  // ref: src/botl.c bl_stone: the "Stone" condition
  api.defineStatus({
    id: 'nh:stoned',
    field: 'stone',
    value: (state) => (isStoned(state) ? 1 : null),
  });
}
