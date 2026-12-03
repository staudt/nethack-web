// Fumbling: fumble boots and gauntlets of fumbling make the hero trip every 1 to 20 turns while
// she walks. ref: src/timeout.c nh_timeout() FUMBLING, slip_or_trip(); src/allmain.c u.umoved;
// src/hack.c slippery_ice_fumbling()
//
// The trip timer is the Fumbling property's timeout (HFumbling & TIMEOUT), started when the
// item goes on (dowear.ts) and restarted each time it runs out while she still fumbles. C trips
// her only when the move that ended the turn moved her (`u.umoved`): the square she acted from is
// kept in `modData.nh.fumbleFrom` while the timer runs, and `modData.nh.umoved` says she moved.
// Both are written only while she fumbles, so other games keep their state.
//
// Ice: walking on it sets HFumbling's FROMOUTSIDE bit (the permanent flag here: nothing else
// gives Fumbling intrinsically) with a one-turn timeout, so she may slip at the end of the turn.
// Riding: the steed slips on the ice and she may lose her balance; fumbling throws her (unless the
// saddle is cursed: "You slide to one side of the saddle."). m28 step 6.
// Not ported: "it"/"them" for the object just
// named by "You see here" (she trips over its full name), body parts of other forms (her feet).
import { deaf } from './deafstate';
import {
  DIRS,
  getLevel,
  getPlayer,
  itemsAt,
  type Ctx,
  type Entity,
  type LevelId,
  type ModApi,
  type Msg,
} from '@nh/core';
import { wakeNearby } from './btrapped';
import { nomulNow } from './hunger';
import { nhData, wornSaddle } from './items';
import { doname, xnameOf } from './objnam';
import {
  P,
  hasExtrinsic,
  hasFromForm,
  hasIntrinsic,
  hasProp,
  incrItimeout,
  setIntrinsic,
  setItimeout,
  setTimeoutExpiry,
  timeoutLeft,
  wornIn,
} from './props';
import { invWeight } from './stats';
import { confdir } from './hackmove';
import { hurtle } from './hurtle';
import { isIce, isPool } from './liquid';
import { isClinger, isFloater, isWhirlyDef } from './mondata';
import { touchPetrifies } from './stonestate';
import { instapetrify } from './stonetouch';
import { flying, levitating, uInAir } from './trapstate';
import { heroForm } from './upoly';
import { uinwater } from './uwater';
import { monNam } from './perception';
import { resists } from './mresist';
import { dismountSteed, uSteed } from './steedstate';

/** ref: include/weight.h WT_NOISY_INV: inv_weight() above -500 makes a lot of noise */
const WT_NOISY_INV = 500;

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

type FumbleData = { fumbleFrom?: { level: LevelId; x: number; y: number }; umoved?: boolean };
const data = (ctx: Pick<Ctx, 'state'>): FumbleData => nhData(ctx) as FumbleData;

/**
 * The hero trips over what lies here, or over her own feet; on or just off ice she slips; riding,
 * the steed slips on the ice ("The pony slips on the ice." and 1 time in 3, or always with worn
 * fumbling gear, "You lose your balance." and she falls off) or she loses her seat ("You let go of
 * the reins.") and falls off, unless the saddle is cursed. ref: src/timeout.c slip_or_trip()
 */
export function slipOrTrip(ctx: Ctx): void {
  const h = getPlayer(ctx.state);
  const p = h.c.pos;
  const halluc = hasProp(h, P.HALLUC);
  const level = p ? getLevel(ctx.state, p.level) : undefined;
  const steed = uSteed(ctx.state);
  // vobj_at(): what lies under water (she is not in it) is not tripped over
  const covered = !!p && !!level && isPool(ctx, level, p.x, p.y) && !uinwater(ctx);
  const otmp: Entity | undefined =
    p && !covered && !steed ? itemsAt(ctx.defs, ctx.state, p.level, p.x, p.y)[0] : undefined;
  if (otmp && p) {
    // trip over something in particular
    const blind = hasProp(h, P.BLINDED);
    const one = (otmp.c.item?.quantity ?? 1) === 1;
    let what: Msg;
    if (!blind)
      what = halluc ? xnameOf(ctx.state, ctx.defs, otmp) : doname(ctx.state, ctx.defs, otmp);
    else {
      const rock = itemsAt(ctx.defs, ctx.state, p.level, p.x, p.y).find((o) => o.def === 'nh:rock');
      const k = !rock ? 'something' : (rock.c.item?.quantity ?? 1) === 1 ? 'a_rock' : 'some_rocks';
      what = { key: `fumble.${halluc ? 'cap.' : ''}${k}` };
    }
    if (halluc) say(ctx, `fumble.egads${blind ? '_blind' : ''}${one ? '' : '_pl'}`, { what });
    else say(ctx, blind ? 'fumble.trip_over_blind' : 'fumble.trip_over', { what });
    const pm = otmp.c.item?.corpseOf;
    if (
      !wornIn(ctx.state, h.id, 'boots') &&
      otmp.def === 'nh:corpse' &&
      pm &&
      touchPetrifies(ctx.defs.monster(pm)) &&
      !hasProp(h, P.STONE_RES)
    )
      instapetrify(ctx, `@killer.ston.tripping.${pm}`);
    return;
  }
  const onIce = !!p && !!level && isIce(ctx, level, p.x, p.y);
  if (hasIntrinsic(h, P.FUMBLING) || (onIce && !ctx.rng.rn2(3))) {
    // is fumbling from ice alone? (EFumbling: worn; HFumbling's timer, ice's own one-turn timer
    // aside, is the worn item's trip timer)
    const iceOnly = !wornFumbling(h);
    // "You slip on the ice." / "You slide off the ice." ("The pony slips on the ice.")
    const verb = ctx.rng.rn2(2) ? 'slip' : 'slide';
    const where = onIce ? 'on' : 'off';
    if (steed)
      say(ctx, `fumble.steed_${verb}_${where}_ice`, {
        mon: monNam(ctx, steed, { suppressSaddle: true }),
      });
    else say(ctx, `fumble.${verb}_${where}_ice`);
    // fumbling outside of ice while mounted always throws her (unless the saddle is cursed), so
    // that ice does not make riding less hazardous
    if (steed && !cursedSaddle(ctx, steed) && (!iceOnly || !ctx.rng.rn2(3))) {
      say(ctx, 'fumble.lose_balance');
      dismountSteed(ctx, 'fell');
    } else if (!ctx.rng.rn2(10 + (h.c.attributes?.dex ?? 10))) {
      // maybe slip in a random direction; this takes place after the hero has already changed
      // location. In grid bug form only a forward hurtle (her move's direction), otherwise a 90
      // degree orthogonal one after the step would make the combined move look like a single
      // diagonal step
      const from = data(ctx).fumbleFrom; // u.ux0, u.uy0
      let d: { x: number; y: number };
      if (heroForm(ctx)?.id !== 'nh:grid_bug') d = DIRS[confdir(ctx)];
      else
        d = from && p ? { x: Math.sign(p.x - from.x), y: Math.sign(p.y - from.y) } : { x: 0, y: 0 };
      // only hurtle if the random direction won't move her back to where this move started
      if (!p || !from || p.x + d.x !== from.x || p.y + d.y !== from.y)
        hurtle(ctx, d.x, d.y, 1, false);
    }
    return;
  }
  if (steed) {
    // mounted: she falls off unless the saddle is cursed
    if (cursedSaddle(ctx, steed)) return;
    const r = ctx.rng.rn2(4);
    say(ctx, `fumble.saddle.${r}`);
    dismountSteed(ctx, 'fell');
    return;
  }
  switch (ctx.rng.rn2(4)) {
    case 1:
      say(ctx, halluc ? 'fumble.own_elbow' : 'fumble.own_feet');
      break;
    case 2:
      say(ctx, halluc ? 'fumble.banana_peel' : 'fumble.nearly_fall');
      break;
    case 3:
      say(ctx, 'fumble.flounder');
      break;
    default:
      say(ctx, 'fumble.stumble');
      break;
  }
}

/** `(saddle = which_armor(u.usteed, W_SADDLE)) != 0 && saddle->cursed` */
function cursedSaddle(ctx: Ctx, steed: Entity): boolean {
  return wornSaddle(ctx.state, steed.id)?.c.item?.buc === 'cursed';
}

/**
 * `EFumbling || (HFumbling & ~FROMOUTSIDE)` when the trip timer has run out: fumble boots or
 * gauntlets of fumbling, or a form that fumbles (ice gives only the FROMOUTSIDE bit, here the
 * permanent flag, and a one-turn timeout).
 */
function wornFumbling(h: Entity): boolean {
  return hasExtrinsic(h, P.FUMBLING) || hasFromForm(h, P.FUMBLING);
}

/**
 * The trip timer ran out: if her last move moved her (and she is not in the air) she trips, is
 * helpless for two turns and, carrying much, makes a lot of noise; while she still fumbles the
 * timer starts again. ref: src/timeout.c nh_timeout() case FUMBLING
 */
function fumbleExpired(ctx: Ctx): void {
  const d = data(ctx);
  const moved = d.umoved === true;
  delete d.umoved;
  if (moved && !uInAir(ctx)) {
    slipOrTrip(ctx);
    delete data(ctx).fumbleFrom;
    if (ctx.state.gameOver) return;
    nomulNow(ctx, 2, 'helpless.fumbling', null); // nomovemsg ""
    // the more you are carrying the more likely you are to make noise when you fumble
    if (invWeight(ctx.state, ctx.defs, ctx.state.playerId) > -WT_NOISY_INV) {
      if (!deaf(ctx.state)) say(ctx, 'fumble.noise');
      wakeNearby(ctx);
    }
  }
  // from outside means slippery ice; don't reset counter if that's the only fumble reason
  const h = getPlayer(ctx.state);
  setIntrinsic(h, P.FUMBLING, false);
  if (hasProp(h, P.FUMBLING)) incrItimeout(ctx.state, h, P.FUMBLING, ctx.rng.rnd(20));
}

/**
 * Before a move: on ice she does not levitate over, unless snow boots, cold resistance, flight
 * or a floating, clinging or whirly form keep her steady, 1 time in 2 she will slip at the end of
 * the turn (Fumbling from outside with a one-turn timeout); off the ice that is forgotten.
 * Riding, the steed is the iceskater (its cold resistance and form; her own cold resistance only
 * makes the slip rarer). ref: src/hack.c slippery_ice_fumbling()
 */
export function slipperyIceFumbling(ctx: Ctx): void {
  const h = getPlayer(ctx.state);
  const p = h.c.pos;
  if (!p) return;
  let onIce = !levitating(ctx) && isIce(ctx, getLevel(ctx.state, p.level), p.x, p.y);
  if (onIce) {
    const boots = wornIn(ctx.state, h.id, 'boots');
    // the iceskater: her steed when she rides
    const steed = uSteed(ctx.state);
    const form = steed ? ctx.defs.monster(steed.def) : heroForm(ctx);
    const skaterColdRes = steed ? resists(ctx, steed, 'cold') : hasProp(h, P.COLD_RES);
    if (
      (boots && ctx.state.appearances[boots.def] === 'nh:snow_boots') ||
      skaterColdRes ||
      flying(ctx) ||
      (form && (isFloater(form) || isClinger(form) || isWhirlyDef(form)))
    )
      onIce = false;
    else if (!ctx.rng.rn2(hasProp(h, P.COLD_RES) ? 3 : 2)) {
      setIntrinsic(h, P.FUMBLING, true);
      setItimeout(ctx.state, h, P.FUMBLING, 1); // slip on next move
      // the move that follows counts for u.umoved (the trip timer was not running before it)
      data(ctx).fumbleFrom = { level: p.level, x: p.x, y: p.y };
    }
  }
  if (!onIce && hasIntrinsic(h, P.FUMBLING)) setIntrinsic(h, P.FUMBLING, false);
}

/** Registers the trip timer's end and the u.umoved bookkeeping. */
export function registerFumbling(api: ModApi): void {
  setTimeoutExpiry(P.FUMBLING, fumbleExpired);
  api.on('beforeAction', (ctx) => {
    const h = getPlayer(ctx.state);
    const d = data(ctx);
    if (timeoutLeft(ctx.state, h, P.FUMBLING) > 0 && h.c.pos)
      d.fumbleFrom = { level: h.c.pos.level, x: h.c.pos.x, y: h.c.pos.y };
    else delete d.fumbleFrom;
    delete d.umoved; // u.umoved = FALSE before each command
    return 'continue';
  });
  api.on('afterAction', (ctx) => {
    const d = data(ctx);
    const from = d.fumbleFrom;
    if (!from) return;
    const p = getPlayer(ctx.state).c.pos;
    // she moved: the square stays as u.ux0 for the ice slip's hurtle (slipOrTrip())
    if (p && (p.level !== from.level || p.x !== from.x || p.y !== from.y)) d.umoved = true;
    else delete d.fumbleFrom;
  });
}
