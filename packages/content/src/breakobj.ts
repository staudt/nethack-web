// Breaking objects: what shatters, splats or cracks when it hits something hard (thrown, kicked,
// struck by force bolt, knocked off a ledge), with its message, its consequences (a broken
// mirror's bad luck, the camera's demon, a potion's vapors or burning oil, the pyrolisk egg's
// fireball) and the shop's charge when she broke it. Every break site goes through here:
// heroBreaks() for what she broke, breaks() for the rest; breaktest() stays in material.ts.
// ref: src/dothrow.c hero_breaks(), breaks(), release_camera_demon(), breakobj(), breakmsg()
//
// Low modules reach breaks() and release_camera_demon() late-bound through material.ts
// (`breaksLate()` for scatter.ts, below explode.ts; `releaseCameraDemonLate()` for combat.ts),
// registered at load here.
import { getLevel, getPlayer, isVisible, cellIndex, type Ctx, type Entity } from '@nh/core';
import { EGG, PYROLISK, killEgg, setEggExplode } from './eggstate';
import { erodeObj } from './erode';
import { uShops } from './eshk';
import { explode } from './explode';
import { makemon } from './generation';
import { youHear } from './hear';
import { changeLuck } from './luck';
import { MELON, breaktest, isCrackable, setBreakFns } from './material';
import { armorSimpleName } from './objnam';
import { canSpotMon, rndmonnam } from './perception';
import { breakPotionVapors } from './potionhit';
import { isUnpaid } from './price';
import { P, hasProp } from './props';
import { checkShopObj, heroBreaksFloorObj } from './shk';

const say = (ctx: Ctx, key: string, params?: Record<string, unknown>): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params: params as never } : {}) });

const cansee = (ctx: Ctx, x: number, y: number): boolean =>
  isVisible(ctx.state, cellIndex(getLevel(ctx.state), x, y));

const blind = (ctx: Ctx): boolean => hasProp(getPlayer(ctx.state), P.BLINDED);

/** breakmsg()'s " into a thousand pieces" objects (and any other glass: a glass wand). */
const TO_PIECES: readonly string[] = [
  'nh:lenses',
  'nh:mirror',
  'nh:crystal_ball',
  'nh:expensive_camera',
];

/**
 * The breakage line: "Splat!" for an egg or a melon, "What a mess!" for a cream pie in view,
 * "Splash!" for venom, "The potion shatters!" for a potion and "The mirror shatters into a
 * thousand pieces!" for glass and the camera ("You hear something shatter!" out of view);
 * crackable armor says nothing here (breakobj()'s erosion speaks).
 * ref: src/dothrow.c breakmsg()
 */
export function breakmsg(ctx: Ctx, obj: Entity, inView: boolean): void {
  const od = ctx.defs.object(obj.def);
  if (isCrackable(od)) return; // breakobj() will call erode_obj() for message
  if (obj.def === EGG || obj.def === MELON) {
    say(ctx, 'egg.splat');
    return;
  }
  if (obj.def === 'nh:cream_pie') {
    if (inView) say(ctx, 'throw.what_a_mess');
    return;
  }
  if (od.class === 'venom') {
    say(ctx, 'throw.venom_splash');
    return;
  }
  // a potion shatters; glass (lenses, mirror, crystal ball, a glass wand) and the camera shatter
  // into a thousand pieces
  const pieces = od.class !== 'potion' && (TO_PIECES.includes(obj.def) || od.class === 'wand');
  if (!inView) {
    youHear(ctx, 'zap.hear_shatter');
    return;
  }
  const pl = (obj.c.item?.quantity ?? 1) !== 1;
  say(ctx, pieces ? `break.pieces${pl ? '_pl' : ''}` : pl ? 'kick.shatter' : 'kick.shatters', {
    item: ctx.defs.itemName(ctx.state, obj),
  });
}

/**
 * A broken expensive camera releases its picture-painting demon 1 time in 3: a homunculus (2 in
 * 3) or an imp at (x, y), peaceful unless the camera was cursed ("The picture-painting demon is
 * released!" when she can spot it; a hallucinating hero sees a random monster).
 * ref: src/dothrow.c release_camera_demon()
 */
export function releaseCameraDemon(ctx: Ctx, obj: Entity, x: number, y: number): void {
  if (ctx.rng.rn2(3)) return;
  const type = ctx.rng.rn2(3) ? 'nh:homunculus' : 'nh:imp';
  const id = makemon(ctx, ctx.defs.monster(type), { x, y });
  const mtmp = id === null ? undefined : ctx.state.entities[String(id)];
  const m = mtmp?.c.monster;
  if (!mtmp || !m || !mtmp.c.pos) return;
  if (canSpotMon(ctx, mtmp)) {
    if (hasProp(getPlayer(ctx.state), P.HALLUC))
      say(ctx, 'break.demon_released_halluc', { mon: `@${rndmonnam(ctx)}` });
    else say(ctx, 'break.demon_released');
  }
  m.peaceful = obj.c.item?.buc !== 'cursed'; // set_malign() derives from the peacefulness
}

/**
 * Breaks the object at (x, y) (its message already given): crackable armor only cracks
 * (erode_obj() with EF_DESTROY: true only when that destroyed it); a mirror she broke costs 2
 * Luck; a potion's vapors reach her next to it (a lit potion of oil explodes); the camera may
 * release its demon; her own eggs cost Luck and a pyrolisk egg explodes in a fireball (`d(3,
 * 6)`); a boulder or statue is left to the caller (only the shop's charge). When she broke it,
 * the shop charges her: thrown from her inventory or unpaid, check_shop_obj(); a shop's floor
 * goods, stolen_value() (angering him from outside, once per move: shk.ts
 * heroBreaksFloorObj()). True when it broke (it is gone, but for a boulder or statue).
 * ref: src/dothrow.c breakobj()
 */
export function breakobj(
  ctx: Ctx,
  obj: Entity,
  x: number,
  y: number,
  heroCaused: boolean,
  fromInvent: boolean,
): boolean {
  const od = ctx.defs.object(obj.def);
  const it = obj.c.item;
  // if erodeproof, erode_obj() will say so
  if (isCrackable(od))
    return (
      erodeObj(ctx, obj, armorSimpleName(od), 'crack', { destroy: true, verbose: true }) ===
      'destroyed'
    );
  let fracture = false;
  let explosion = false;
  if (od.class === 'potion') {
    // really, all potions (obj->in_use: the vapors may be fatal)
    breakPotionVapors(ctx, obj, x, y, heroCaused ? 'hero' : 'other');
    // monster breathing isn't handled... [yet?]
    if (ctx.state.gameOver) return true;
  } else if (obj.def === 'nh:mirror') {
    if (heroCaused) changeLuck(ctx, -2);
  } else if (obj.def === 'nh:expensive_camera') {
    releaseCameraDemon(ctx, obj, x, y);
  } else if (obj.def === EGG) {
    // breaking your own eggs is bad luck
    if (heroCaused && it?.spe && it.corpseOf) changeLuck(ctx, -Math.min(it.quantity, 5));
    if (it?.corpseOf === PYROLISK) explosion = true;
  } else if (od.boulder === true || obj.def === 'nh:statue') {
    // caller will handle object disposition; we're just doing the shop theft handling
    fracture = true;
  }

  if (heroCaused && ctx.state.entities[String(obj.id)]) {
    if (fromInvent || isUnpaid(ctx.state, obj)) {
      if (uShops(ctx).length > 0 || isUnpaid(ctx.state, obj)) checkShopObj(ctx, obj, x, y, true);
    } else heroBreaksFloorObj(ctx, obj, x, y); // it is assumed that the obj is a floor-object
  }
  if (!fracture && ctx.state.entities[String(obj.id)]) {
    if (obj.def === EGG) killEgg(ctx, obj.id);
    ctx.remove(obj.id); // delobj()
  }
  if (explosion) explodeEgg(ctx, x, y);
  return true;
}

/**
 * She broke the object at (x, y) (thrown, kicked, dropped, struck by her force bolt): unless
 * `known` says whether it breaks, breaktest() decides; then breakmsg() (in view unless blind:
 * always for her own throw, `fromInv`, else when she sees the spot) and breakobj(). True when it
 * broke. ref: src/dothrow.c hero_breaks() (`known`: BRK_KNOWN2BREAK / BRK_KNOWN2NOTBREAK)
 */
export function heroBreaks(
  ctx: Ctx,
  obj: Entity,
  x: number,
  y: number,
  o: { fromInv?: boolean; known?: boolean } = {},
): boolean {
  // from_invent: thrown or dropped by player; maybe on shop bill
  const fromInv = o.fromInv === true;
  const inView = blind(ctx) ? false : fromInv || cansee(ctx, x, y);
  // only call breaktest if caller hasn't already specified the outcome
  const brk = o.known ?? breaktest(ctx, obj);
  if (!brk) return false;
  breakmsg(ctx, obj, inView);
  return breakobj(ctx, obj, x, y, true, fromInv);
}

/**
 * The object breaks at (x, y) for a reason other than her doing something to it (a monster's
 * force bolt, an explosion's scatter, falling with her through a trap door): breaktest(),
 * breakmsg(), breakobj(). True when it broke. ref: src/dothrow.c breaks()
 */
export function breaks(ctx: Ctx, obj: Entity, x: number, y: number): boolean {
  const inView = blind(ctx) ? false : cansee(ctx, x, y);
  if (!breaktest(ctx, obj)) return false;
  breakmsg(ctx, obj, inView);
  return breakobj(ctx, obj, x, y, false, false);
}

/** The pyrolisk egg's fireball. ref: src/dothrow.c breakobj() `explode(x, y, -11, d(3, 6), 0, EXPL_FIERY)` */
function explodeEgg(ctx: Ctx, x: number, y: number): void {
  explode(ctx, x, y, { egg: true, by: 'other' }, ctx.rng.d(3, 6), 'fiery');
}

setBreakFns({ breaks, releaseCameraDemon });
setEggExplode(explodeEgg);
