// The ball and chain on the way down: the iron ball dragging her down the stairs (and her things
// falling with her), falling on her head through a trap door or into a pit, and the startled hero
// dropping it. ref: src/ball.c ballrelease(), ballfall(), litter(), drag_down()
//
// body_part() is the human's ("head").
import { getPlayer, inventoryOf, type Ctx, type Entity, type Msg } from '@nh/core';
import { ballCarried, ballWelded, isUball, uball } from './ballstate';
import { removeFromInventory, weight } from './items';
import { encumberMsg } from './itemactions';
import { hitfloor } from './dothrow';
import { losehp } from './hp';
import { maybeHalfPhys, wornIn } from './props';
import { hardHelmet } from './material';
import { exercise } from './exercise';
import { weightCap } from './stats';
import { leashMon } from './leashstate';
import { yname } from './twoweapon';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const uwep = (ctx: Ctx): Entity | null => wornIn(ctx.state, ctx.state.playerId, 'weapon');

/**
 * She lets go of the ball she carries (not when it is welded to her hand): "Startled, you drop
 * the iron ball." (`showmsg`); it leaves her hands and her inventory without a square (the next
 * placebc() puts it down). ref: src/ball.c ballrelease()
 */
export function ballrelease(ctx: Ctx, showmsg: boolean): void {
  const ball = uball(ctx.state);
  if (!ball || !ballCarried(ctx.state) || ballWelded(ctx.state)) return;
  if (showmsg) say(ctx, 'ball.startled_drop');
  // setuwep(), setuswapwep(), setuqwep() and freeinv(): remove from inventory but don't place
  // on floor
  removeFromInventory(ctx, ball.id);
  encumberMsg(ctx);
}

/**
 * The ball and chain might hit her when she falls through a trap door or into a pit: unless it
 * is welded to her hand, she lets go of it, and when it was not on her square (`ox`: where C's
 * stale `uball->ox, oy` say it was) and not wielded, 4 times in 5 "The iron ball falls on your
 * head." for `rn1(7, 25)` ("Fortunately, you are wearing a hard helmet.": 3; a soft one "Your
 * fedora does not protect you."). ref: src/ball.c ballfall()
 */
export function ballfall(ctx: Ctx, ox?: { x: number; y: number }): void {
  const ball = uball(ctx.state);
  const hp = getPlayer(ctx.state).c.pos;
  if (!ball || !hp || (ballCarried(ctx.state) && ballWelded(ctx.state))) return;
  const at = ox ?? ball.c.pos ?? hp;
  const getsHit =
    (at.x !== hp.x || at.y !== hp.y) && (uwep(ctx)?.id === ball.id ? false : ctx.rng.rn2(5) !== 0);
  ballrelease(ctx, true);
  if (!getsHit) return;
  let dmg = ctx.rng.rn2(7) + 25;
  say(ctx, 'ball.falls_on_head');
  const helm = wornIn(ctx.state, ctx.state.playerId, 'helm');
  if (helm) {
    if (hardHelmet(ctx.defs.object(helm.def))) {
      say(ctx, 'ball.hard_helmet');
      dmg = 3;
    } else say(ctx, 'ball.helmet_no_protect', { helm: yname(ctx, helm) });
  }
  losehp(ctx, maybeHalfPhys(ctx.state, dmg), '!@killer.ball.crunched');
}

/**
 * canletgo(obj, ""): worn armor and accessories, a cursed loadstone, an attached leash and a
 * welded weapon stay (silently). ref: src/do.c canletgo()
 */
function canletgo(ctx: Ctx, obj: Entity): boolean {
  const it = obj.c.item;
  if (!it) return false;
  if (it.equipped !== null && it.equipped !== 'weapon') return false;
  if (obj.def === 'nh:loadstone' && it.buc === 'cursed') return false;
  if (leashMon(ctx, obj.id) !== null) return false;
  if (it.equipped === 'weapon' && it.buc === 'cursed') {
    it.known.buc = true; // welded()
    return false;
  }
  return true;
}

/**
 * The ball and chain make her lose things down the stairs: each carried stack but the ball,
 * when `rnd(weight_cap) <= its weight` and she can let go of it, "You drop the dagger and it falls
 * down the stairs with you." and it lands at her feet (hitfloor(), quietly). ref: src/ball.c
 * litter()
 */
function litter(ctx: Ctx): void {
  const pid = ctx.state.playerId;
  const capacity = weightCap(ctx.state, ctx.defs, pid);
  for (const otmp of inventoryOf(ctx.state, pid)) {
    if (ctx.state.gameOver) return;
    if (isUball(ctx.state, otmp.id)) continue;
    if (otmp.c.item?.carriedBy !== pid) continue;
    if (ctx.rng.rnd(capacity) > weight(ctx.defs, otmp, ctx.state)) continue;
    if (!canletgo(ctx, otmp)) continue;
    const pl = (otmp.c.item?.quantity ?? 1) !== 1;
    say(ctx, pl ? 'ball.litter_pl' : 'ball.litter', { item: yname(ctx, otmp) });
    removeFromInventory(ctx, otmp.id); // setnotworn(), freeinv()
    hitfloor(ctx, otmp, false);
  }
}

/**
 * Down the stairs with the ball (she falls, C's goto_level()): it falls forward when she carries
 * it and wields it, wields nothing, or 1 time in 3; carried and not welded, "You lose your grip
 * on the iron ball.". Forward, 5 times in 6 "The iron ball drags you downstairs!" (`rnd(6)`) and
 * litter(); else 1 time in 2 "The iron ball smacks into you!" (`rnd(20)`, abuses Str) and then
 * `rnd(6) <= 3` (1 after the smack) drags her down (`rnd(3)`, abuses Str, litter()).
 * ref: src/ball.c drag_down()
 */
export function dragDown(ctx: Ctx): void {
  const ball = uball(ctx.state);
  if (!ball) return;
  const carried = ballCarried(ctx.state);
  const w = uwep(ctx);
  // the ball falls forward if she wields it, has both hands free to hold it, or (perhaps) it
  // falls out of her non-weapon hand
  const forward = carried && (w?.id === ball.id || !w || !ctx.rng.rn2(3));
  if (carried && !ballWelded(ctx.state)) say(ctx, 'ball.lose_grip');
  if (forward) {
    if (ctx.rng.rn2(6)) {
      say(ctx, 'ball.drags_downstairs');
      losehp(ctx, maybeHalfPhys(ctx.state, ctx.rng.rnd(6)), '!@killer.ball.dragged_downstairs');
      litter(ctx);
    }
    return;
  }
  let dragchance = 3;
  if (ctx.rng.rn2(2)) {
    say(ctx, 'ball.smacks');
    losehp(ctx, maybeHalfPhys(ctx.state, ctx.rng.rnd(20)), '@killer.ball.collision');
    if (ctx.state.gameOver) return;
    exercise(ctx, 'str', false);
    dragchance -= 2;
  }
  if (dragchance >= ctx.rng.rnd(6)) {
    say(ctx, 'ball.drags_downstairs');
    losehp(ctx, maybeHalfPhys(ctx.state, ctx.rng.rnd(3)), '!@killer.ball.dragged_downstairs');
    if (ctx.state.gameOver) return;
    exercise(ctx, 'str', false);
    litter(ctx);
  }
}
