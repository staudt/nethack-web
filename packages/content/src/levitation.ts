// Levitation: floating up and down, and what a floating hero cannot reach.
// ref: src/trap.c float_up(), float_down(), src/engrave.c can_reach_floor(),
// src/fountain.c floating_above(), src/trap.c reset_utrap(); src/do_wear.c Ring_on(),
// Ring_off_or_gone() (RIN_LEVITATION)
//
// The sources are a worn ring of levitation, levitation boots and the potion (timed HLevitation,
// at will when blessed: Lev_at_will, `>`; ref: src/timeout.c nh_timeout() LEVITATION,
// levitation_dialogue(); src/do.c dodown()) and the Heart of Ahriman's #invoke (the
// `levitation:invoked` entry, C's W_ARTI: at will too; invoke.ts). A bear trap
// holds her to the floor (BLevitation): `levitating()` (trapstate.ts) is C's `Levitation`.
// Coming down over water drops her in (drown(), late-bound through uwater.ts); in the water,
// floating up takes her out (spoteffects()). Over a sink she falls (dosinkfall(), sink.ts, bound
// at registration by `setSinkFall()`): `sinkSpot()` is spoteffects()'s sink check, called after
// each move and when she starts to levitate. Not ported: the air and water levels, lava (m15
// step 3), the ball and chain and hurtling (DEVIATIONS.md "Levitation"). Riding (m28 step 6):
// floating up leaves a steed that neither floats nor flies ("You cannot stay on the pony.") unless
// she floats at will ("The pony magically floats up!"); coming down on a flying steed she settles
// in the saddle, and Sokoban's winds throw her off.
//
// Module graph: float_down() ends in dotrap(), but trap.ts sits above this module (its rust trap
// reaches jewelry.ts, which calls floatDown(), through erode.ts), so trap.ts hands its trigger in
// at registration (`setFloatDownTrap`).
import {
  getLevel,
  getPlayer,
  inventoryOf,
  reindex,
  trapAt,
  type Ctx,
  type Entity,
  type EntityId,
  type ModApi,
  type Msg,
  type Trap,
} from '@nh/core';
import { setBootsLevitation } from './dowear';
import { ustuck, setUstuck } from './hackmove';
import { losehp } from './hp';
import { encumberMsg, lookHere } from './itemactions';
import { canReachFloor } from './reach';
import { monNam } from './perception';
import { artiOf } from './artistate';
import { rnz } from './corpses';
import {
  P,
  hasExtrinsic,
  hasFromForm,
  hasInvoked,
  hasProp,
  setInvoked,
  setItimeout,
  setTimeoutExpiry,
  timeoutLeft,
} from './props';
import { isAirLevel, isWaterLevel } from './levelflags';
import { isSokoban } from './sokoban';
import { T, surfaceKey, terrainIdAt } from './terrain';
import { buriedBallNear } from './buriedstate';
import {
  flying,
  isHole,
  isPit,
  levAtWillFlag,
  levitating,
  setLevAtWill,
  setUtrap,
  utrap,
} from './trapstate';
import { ballCarried, punished, uball, uchain } from './ballstate';
import { placeObject } from './items';
import { maybeUnhideAt } from './hide';
import { mAt } from './wormstate';
import { isPool } from './liquid';
import { isFloater, isFlyer } from './mondata';
import { dismountSteed, uSteed } from './steedstate';
import { drownLate, poolEffects, swimming, uinwater, wwalking } from './uwater';

export { levitating };

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const hero = (ctx: Pick<Ctx, 'state'>): Entity => getPlayer(ctx.state);

/** float_down()'s trap at her feet: trap.ts's dotrap() with float_down()'s exceptions. */
let floatDownTrap: ((ctx: Ctx, trap: Trap) => void) | null = null;

/** Set by trap.ts's registerTraps() (see the header). */
export function setFloatDownTrap(fn: (ctx: Ctx, trap: Trap) => void): void {
  floatDownTrap = fn;
}

/** dosinkfall(): sink.ts sits above this module. */
let sinkFall: ((ctx: Ctx) => void) | null = null;

/** Set by sink.ts's registerSinks(). */
export function setSinkFall(fn: (ctx: Ctx) => void): void {
  sinkFall = fn;
}

/**
 * spoteffects()'s `if (IS_SINK(levl[u.ux][u.uy].typ) && Levitation) dosinkfall();`: after a
 * move onto a sink, and wherever C calls spoteffects(FALSE) "for sinks" after float_up() (the
 * ring, the boots, the potion, an invoked artifact). ref: src/hack.c spoteffects()
 */
export function sinkSpot(ctx: Ctx): void {
  if (!sinkFall || ctx.state.gameOver || !levitating(ctx)) return;
  const p = hero(ctx).c.pos;
  if (!p || p.level !== ctx.state.currentLevel) return;
  if (terrainIdAt(getLevel(ctx.state, p.level), p.x, p.y) === T.sink) sinkFall(ctx);
}

// can_reach_floor() is in the leaf reach.ts (the engraving code reads it too)
export { canReachFloor };

/**
 * Whether another source than `ring` gives levitation: Ring_on()'s `oldprop` (a second ring of
 * levitation, boots, an invoked artifact) and HLevitation (the potion's timeout).
 */
export function otherLevitation(ctx: Pick<Ctx, 'state' | 'defs'>, ring: Entity): boolean {
  const h = hero(ctx);
  const p = h.c.props?.[P.LEVITATION];
  if (p && (p.intrinsic || p.timeout > 0)) return true;
  if (hasInvoked(h, P.LEVITATION)) return true;
  return inventoryOf(ctx.state, h.id).some((o) => {
    const eq = o.c.item?.equipped;
    return (
      o.id !== ring.id && !!eq && eq !== 'weapon' && ctx.defs.object(o.def).prop === P.LEVITATION
    );
  });
}

/**
 * "You are floating high above the {what}." ref: src/fountain.c floating_above() (nothing holds
 * her in the floor: TT_INFLOOR and TT_LAVA do not exist)
 */
export function floatingAbove(ctx: Ctx, what: string): void {
  say(ctx, 'lev.floating_above', { what });
}

/**
 * The hero starts to float: out of a pit, or held by a bear trap's jaws or a web (which block the
 * levitation until she is free), else "You start to float in the air!". Levitation gives the
 * maximum carrying capacity; on the Plane of Air "You gain control over your movements.".
 * ref: src/trap.c float_up()
 */
export function floatUp(ctx: Ctx): void {
  const u = utrap(ctx);
  if (u) {
    if (u.type === 'pit') {
      setUtrap(ctx, 0, 'pit'); // reset_utrap(FALSE)
      say(ctx, 'lev.float_out_of_pit');
      // fill_pit(): a boulder never rests on a pit (flooreffects() fills it)
    } else if (u.type === 'lava' || u.type === 'infloor') {
      say(ctx, 'lev.float_up_legs_stuck');
    } else if (u.type === 'buriedball') {
      // tethered: being chained to the floor blocks levitation from floating above that floor
      // but not from enhancing carrying capacity (the first buried ball within a step)
      const level = getLevel(ctx.state);
      const hp = getPlayer(ctx.state).c.pos;
      const bb = hp ? buriedBallNear(ctx.state, level.id, hp.x, hp.y) : null;
      const id = bb ? terrainIdAt(level, bb.x, bb.y) : undefined;
      const t = id === undefined ? undefined : ctx.defs.terrain(id);
      // IS_ROOM(): floor and furniture, not corridors or doorways
      const room = !!t && t.passable && t.door === undefined && id !== T.corr;
      say(ctx, room ? 'ball.lev_chained_floor' : 'ball.lev_chained_ground');
    } else if (u.type === 'web') {
      say(ctx, 'lev.float_up_web');
    } else {
      // bear trap
      say(ctx, 'lev.float_up_leg_stuck');
    }
  } else if (uinwater(ctx)) {
    poolEffects(ctx, true); // spoteffects(TRUE): "You pop out of the water like a cork!"
  } else if (hasProp(hero(ctx), P.HALLUC)) {
    say(ctx, 'lev.up_up_away');
  } else if (isAirLevel(ctx.state)) {
    say(ctx, 'bubbles.gain_control');
  } else {
    say(ctx, 'lev.start_to_float');
  }
  // a steed that neither floats nor flies stays behind unless she floats at will
  const steed = uSteed(ctx.state);
  if (steed) {
    const def = ctx.defs.monster(steed.def);
    if (!isFloater(def) && !isFlyer(def)) {
      if (levAtWill(ctx)) say(ctx, 'steed.floats_up', { mon: monNam(ctx, steed) });
      else {
        say(ctx, 'steed.cannot_stay_on', { mon: monNam(ctx, steed) });
        dismountSteed(ctx, 'generic');
      }
    }
  }
  encumberMsg(ctx);
}

/**
 * Lev_at_will: the blessed potion's (HLevitation & I_SPECIAL) or an invoked artifact's
 * (ELevitation & W_ARTI) levitation, and nothing else lifting her. ref: include/youprop.h
 */
function levAtWill(ctx: Pick<Ctx, 'state'>): boolean {
  const h = hero(ctx);
  const own = h.c.props?.[P.LEVITATION];
  return (
    levitationEndsAtWill(ctx) &&
    !own?.intrinsic &&
    !hasFromForm(h, P.LEVITATION) &&
    !hasExtrinsic(h, P.LEVITATION)
  );
}

/**
 * The hero stops floating (the ring is off): unless something still holds her up she comes down
 * (a sticky monster lets go; over water she cannot walk on she falls in: drown(); in Sokoban the
 * air currents knock her over; on the Plane of Air "You begin to tumble in place.", on Water
 * "You feel heavier."), the trap here goes off unless she is already in it (a hole or trap door
 * only where there is a level below), then she sees what is on the floor (not on Air or Water).
 * False when she was not floating after all. `timed` is C's hmask `I_SPECIAL | TIMEOUT`: the potion's
 * levitation and its at-will bit end first; `arti` is C's emask W_ARTI: an invoked artifact's
 * levitation ends too; `saddle` is C's emask W_SADDLE: she is getting off her steed (or came
 * down with it), so she does not float gently down nor fall over in Sokoban.
 * ref: src/trap.c float_down()
 */
export function floatDown(ctx: Ctx, timed = false, arti = false, saddle = false): boolean {
  if (timed) {
    setItimeout(ctx.state, hero(ctx), P.LEVITATION, 0);
    setLevAtWill(ctx, false);
  }
  if (arti) setInvoked(hero(ctx), P.LEVITATION, false);
  if (levitating(ctx)) return false; // maybe another ring/potion/boots
  const h = hero(ctx);
  const held = utrap(ctx);
  if (held && held.type !== 'pit') {
    // BLevitation from being stuck in the floor: she never left it
    say(
      ctx,
      held.type === 'web'
        ? 'lev.no_longer_trying_web'
        : held.type === 'lava'
          ? 'lev.no_longer_trying_lava'
          : held.type === 'infloor'
            ? 'lev.no_longer_trying_ground'
            : held.type === 'buriedball'
              ? 'ball.lev_no_longer_trying'
              : 'lev.no_longer_trying',
    );
    encumberMsg(ctx);
    return false;
  }
  ctx.interrupt(); // nomul(0)
  // the ball lying in water, a pit or a hole (no monster there) pulls her down onto its square,
  // the chain with her
  const ball = uball(ctx.state);
  const chain = uchain(ctx.state);
  const bp = ball?.c.pos;
  const hp0 = h.c.pos;
  if (punished(ctx.state) && ball && chain && bp && hp0 && !ballCarried(ctx.state)) {
    const lv = getLevel(ctx.state, bp.level);
    const bt = trapAt(lv, bp.x, bp.y);
    if (
      !mAt(ctx.state, bp.level, bp.x, bp.y) &&
      (isPool(ctx, lv, bp.x, bp.y) || (bt && (isPit(bt.def) || isHole(bt.def))))
    ) {
      const from = { x: hp0.x, y: hp0.y };
      h.c.pos = { level: bp.level, x: bp.x, y: bp.y };
      reindex(ctx.state, h);
      ctx.emit({ type: 'moved', id: h.id, from, to: { x: bp.x, y: bp.y } });
      // movobj(uchain, uball->ox, uball->oy)
      const cp = chain.c.pos;
      placeObject(ctx, chain.id, bp.level, bp.x, bp.y);
      if (cp) maybeUnhideAt(ctx, cp.level, cp.x, cp.y);
    }
  }
  let noMsg = false;
  if (!flying(ctx)) {
    const stuck: EntityId | null = ustuck(ctx);
    if (stuck !== null) {
      const m = ctx.state.entities[String(stuck)];
      if (m) say(ctx, 'lev.startled', { mon: monNam(ctx, m) });
      setUstuck(ctx, null);
    }
    // check for falling into pool; drown() prints its own messages
    const q = h.c.pos;
    if (
      q &&
      isPool(ctx, getLevel(ctx.state, q.level), q.x, q.y) &&
      !wwalking(ctx) &&
      !swimming(ctx) &&
      !uinwater(ctx)
    )
      noMsg = drownLate(ctx);
    if (ctx.state.gameOver) return true;
  }
  const p = h.c.pos;
  if (!p) return true;
  const level = getLevel(ctx.state, p.level);
  const trap = trapAt(level, p.x, p.y);
  if (isAirLevel(ctx.state, level)) {
    say(ctx, 'bubbles.begin_to_tumble');
  } else if (isWaterLevel(ctx.state, level) && !noMsg) {
    say(ctx, 'bubbles.feel_heavier');
  } else if (uinwater(ctx) || noMsg || saddle) {
    // u.uinwater messages already in drown(); none getting off a steed (`!(emask & W_SADDLE)`)
  } else if (isSokoban(level) && trap) {
    // the additional force of the air currents knocks her off her feet (no selftouch())
    say(ctx, hasProp(h, P.HALLUC) ? 'lev.crashed' : 'lev.fall_over');
    losehp(ctx, ctx.rng.rnd(2), '@killer.lev.dangerous_winds');
    if (!ctx.state.gameOver) dismountSteed(ctx, 'fell');
  } else if (steedFloats(ctx)) {
    say(ctx, 'lev.settle_in_saddle');
  } else if (hasProp(h, P.HALLUC)) {
    say(ctx, isPool(ctx, level, p.x, p.y) ? 'lev.splashed_down' : 'lev.hit_ground');
  } else {
    say(ctx, 'lev.float_gently', { surface: surfaceKey(ctx, level, p.x, p.y) });
  }
  encumberMsg(ctx);
  if (ctx.state.gameOver) return true;
  const levelId = p.level;
  if (trap && floatDownTrap) floatDownTrap(ctx, trap);
  // falling through a trap door does its own pickup(1); nothing to pick up in the air or water
  if (
    !ctx.state.gameOver &&
    hero(ctx).c.pos?.level === levelId &&
    !isAirLevel(ctx.state, level) &&
    !isWaterLevel(ctx.state, level)
  )
    lookHere(ctx);
  return true;
}

/**
 * spoteffects(TRUE) where her flight ended (Amulet_off()): into water or lava she goes
 * (pooleffects()), else the trap at her feet goes off (float_down()'s exceptions: no statue
 * trap, no hole she cannot fall through) and she looks at what lies here.
 * ref: src/hack.c spoteffects()
 */
export function landSpot(ctx: Ctx): void {
  if (poolEffects(ctx, true) || ctx.state.gameOver) return;
  const p = hero(ctx).c.pos;
  if (!p) return;
  const level = getLevel(ctx.state, p.level);
  const trap = trapAt(level, p.x, p.y);
  if (trap && floatDownTrap) floatDownTrap(ctx, trap);
  if (
    !ctx.state.gameOver &&
    hero(ctx).c.pos?.level === p.level &&
    !isAirLevel(ctx.state, level) &&
    !isWaterLevel(ctx.state, level)
  )
    lookHere(ctx);
}

/**
 * reset_utrap(TRUE) after `wasLevitating` was taken: she is free of a bear trap, so a ring of
 * levitation lifts her now. ref: src/trap.c reset_utrap()
 */
export function resumeLevitation(ctx: Ctx, wasLevitating: boolean): void {
  if (!wasLevitating && levitating(ctx)) floatUp(ctx);
}

/** Her steed floats or flies: coming down she only settles in the saddle. */
function steedFloats(ctx: Ctx): boolean {
  const steed = uSteed(ctx.state);
  if (!steed) return false;
  const def = ctx.defs.monster(steed.def);
  return isFloater(def) || isFlyer(def);
}

/**
 * Whether `>` ends her levitation at will: the blessed potion's (HLevitation & I_SPECIAL) or an
 * invoked artifact's (ELevitation & W_ARTI). ref: src/do.c dodown()
 */
export const levitationEndsAtWill = (ctx: Pick<Ctx, 'state'>): boolean =>
  levAtWillFlag(ctx) || hasInvoked(hero(ctx), P.LEVITATION);

/**
 * `>` while the potion's or an invoked artifact's levitation may end at will: she comes down
 * (true: time passes), or "Your latent levitation ceases." when it was blocked and nothing else
 * holds her up (true); false when something else keeps her floating. An invoked artifact that
 * levitates her rests `rnz(100)` turns more from now. ref: src/do.c dodown()
 */
export function endLevitationAtWill(ctx: Ctx): boolean {
  const h = hero(ctx);
  if (hasInvoked(h, P.LEVITATION)) {
    for (const o of inventoryOf(ctx.state, h.id)) {
      const it = o.c.item;
      if (!it || artiOf(o)?.invoke !== 'levitation') continue;
      it.age = Math.max(it.age ?? 0, ctx.state.turn) + rnz(ctx, 100);
    }
  }
  if (floatDown(ctx, true, true)) return true;
  if (!hasProp(hero(ctx), P.LEVITATION)) {
    say(ctx, 'lev.latent_ceases');
    return true;
  }
  return false;
}

/**
 * "You float slightly lower." five turns before the potion's levitation ends and "You wobble
 * unsteadily in the air." three turns before (no pools or lava, so never "over the water"); not
 * while a ring or boots hold her up. ref: src/timeout.c levitation_dialogue()
 */
function levitationDialogue(ctx: Ctx): void {
  const h = hero(ctx);
  const nh = ctx.state.modData['nh'] as { u?: { uinvulnerable?: boolean } } | undefined;
  // (ELevitation: an invoked artifact's too)
  if (nh?.u?.uinvulnerable || hasExtrinsic(h, P.LEVITATION) || hasInvoked(h, P.LEVITATION)) return;
  const t = timeoutLeft(ctx.state, h, P.LEVITATION) + 1; // HLevitation & TIMEOUT before this turn's tick
  if (t <= 1) return;
  // -1 because the last message comes via float_down()
  const i = Math.trunc((t - 1) / 2);
  if (t % 2 && i > 0 && i <= 2) say(ctx, i === 2 ? 'lev.slightly_lower' : 'lev.wobble');
}

/** The "Lev" status condition. ref: src/botl.c BL_MASK_LEV */
export function registerLevitation(api: ModApi): void {
  // Boots_on(): `float_up(); if (Levitation) spoteffects(FALSE); /* for sink effect */`
  setBootsLevitation(
    (ctx) => {
      floatUp(ctx);
      sinkSpot(ctx);
    },
    (ctx) => void floatDown(ctx),
  );
  // ref: src/timeout.c nh_timeout(): `case LEVITATION: (void) float_down(I_SPECIAL | TIMEOUT, 0L)`
  setTimeoutExpiry(P.LEVITATION, (ctx) => void floatDown(ctx, true));
  api.on('endOfTurn', (ctx) => {
    if (!ctx.state.gameOver) levitationDialogue(ctx);
  });
  api.defineStatus({
    id: 'nh:levitation',
    field: 'lev',
    value: (state) => (levitating({ state }) ? 1 : null),
  });
}
