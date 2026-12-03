// A monster thrown back by a blow: the spell of knock's push, a staggering or jousting blow,
// knockback. ref: src/dothrow.c mhurtle(), mhurtle_step(), will_hurtle(); src/uhitm.c
// m_is_steadfast()
//
// Not ported: hurtling through regions, grid bugs' diagonal rule (no grid bugs).
import {
  cellRules,
  getLevel,
  getPlayer,
  trapAt,
  type Ctx,
  type Entity,
  type Msg,
  reindex,
} from '@nh/core';
import { bcUnplaced, dragBallLate, moveBcLate, punished } from './ballstate';
import { boulderCells } from './boulder';
import { monsterIdAt, setMhurtle } from './combat';
import { isFloater, isFlyer, msize } from './mondata';
import { isPool, isWaterwall } from './liquid';
import { minliquid } from './minliquid';
import { minvent, monWep, whichArmor } from './mongear';
import { setMStunned } from './mstate';
import { wakeup } from './peaceful';
import { canSpotMon, monNam, someMonNam } from './perception';
import { mintrap } from './trap';
import { flying, isMtrapped, levitating } from './trapstate';
import { ustuck } from './hackmove';
import { isAirLevel, isWaterLevel } from './levelflags';
import { isArt } from './artistate';
import { wornIn } from './props';
import { isSteed, uSteed, withSteedAt } from './steedstate';
import { minstapetrify } from './stoning';
import { instapetrify } from './stonetouch';
import { touchPetrifies } from './stonestate';
import { heroForm } from './upoly';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/** ref: include/monflag.h MZ_HUGE */
const MZ_HUGE = 4;

/** Body armor, a cloak or a shirt: a bodily collision with a cockatrice is safe. */
const bodyCovered = (ctx: Ctx, id: Entity['id']): boolean =>
  !!whichArmor(ctx, id, 'shirt') || !!whichArmor(ctx, id, 'body') || !!whichArmor(ctx, id, 'cloak');

/**
 * The monster (or she, `mon` her entity) stands fast against a push: on the ground (not flying
 * or floating; not on the Plane of Air, nor in an air bubble on the Plane of Water) with
 * Giantslayer wielded or a loadstone carried (her steed: hers count too, not her Giantslayer).
 * ref: src/uhitm.c m_is_steadfast()
 */
export function mIsSteadfast(ctx: Ctx, mon: Entity): boolean {
  const pid = ctx.state.playerId;
  const isU = mon.id === pid;
  // must be on the ground (or in water)
  if (isU) {
    if (flying(ctx) || levitating(ctx)) return false;
  } else {
    const def = ctx.defs.monster(mon.def);
    if (isFlyer(def) || isFloater(def)) return false;
  }
  if (isAirLevel(ctx.state)) return false; // air or cloud
  const hp = getPlayer(ctx.state).c.pos;
  if (isWaterLevel(ctx.state) && hp && !isPool(ctx, getLevel(ctx.state, hp.level), hp.x, hp.y))
    return false; // air bubble
  const wep = isU ? wornIn(ctx.state, pid, 'weapon') : monWep(ctx, mon.id);
  if (wep && isArt(wep, 'nh:giantslayer')) return true;
  // steadfast if carrying any loadstone (and not floating or flying)
  if (minvent(ctx, mon.id).some((o) => o.def === 'nh:loadstone')) return true;
  // when mounted and steed is target of knockback, check the rider for a loadstone too
  // (Giantslayer's protection doesn't extend to steed)
  if (isSteed(ctx.state, mon.id) && minvent(ctx, pid).some((o) => o.def === 'nh:loadstone'))
    return true;
  return false;
}

/**
 * Whether `mon` (or she) would really move to (x, y) when pushed there: not huge, not holding her,
 * not trapped, and a spot it could stand on (water and lava allowed). ref: src/dothrow.c
 * will_hurtle()
 */
export function willHurtle(ctx: Ctx, mon: Entity, x: number, y: number): boolean {
  const pid = ctx.state.playerId;
  const hp = getPlayer(ctx.state).c.pos;
  const level = getLevel(ctx.state, hp?.level);
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return false;
  const def = mon.id === pid ? null : ctx.defs.monster(mon.def);
  if (def && (msize(def) >= MZ_HUGE || ustuck(ctx) === mon.id || isMtrapped(ctx, mon.id)))
    return false;
  // goodpos(MM_IGNOREWATER | MM_IGNORELAVA)
  const rules = cellRules(level, ctx.defs);
  const i = y * level.width + x;
  const t = level.cells[i] ?? 0;
  const other = monsterIdAt(ctx, { x, y }, level.id);
  const heroThere = hp?.x === x && hp.y === y && mon.id !== pid && !isSteed(ctx.state, mon.id);
  return (
    (other === null || other === mon.id) &&
    !heroThere &&
    rules.passable[t] === true &&
    !rules.closedDoor[t] &&
    !boulderCells(ctx, level).has(i)
  );
}

/**
 * The monster is pushed `range` squares along (dx, dy) (signs only): it is woken, loses its
 * move and is stunned; a huge one, the one holding her or a trapped one "doesn't budge!". It
 * stops before a wall, boulder, closed door or another creature ("The jackal bumps into the
 * newt.", "... bumps into you."; a cockatrice touched without body armor, cloak or shirt stones
 * the toucher, either way; `byHero`: her doing, C's !context.mon_moving), and a trap where it
 * stops is sprung. Her steed carries her along.
 */
export function mhurtle(
  ctx: Ctx,
  mon: Entity,
  dx: number,
  dy: number,
  range: number,
  byHero = true,
): void {
  wakeup(ctx, mon.id);
  // at the very least, debilitate the monster
  if (mon.c.actor) mon.c.actor.energy = 0; // mon->movement = 0
  setMStunned(ctx, mon.id, true);
  const seen = canSpotMon(ctx, mon);
  // is the monster stuck or too heavy to push?
  if (
    msize(ctx.defs.monster(mon.def)) >= MZ_HUGE ||
    ustuck(ctx) === mon.id ||
    isMtrapped(ctx, mon.id)
  ) {
    if (seen) say(ctx, 'zap.doesnt_budge_hard', { mon: monNam(ctx, mon) });
    return;
  }
  dx = Math.sign(dx);
  dy = Math.sign(dy);
  if (!range || (!dx && !dy)) return;
  const pid = ctx.state.playerId;
  const steed = uSteed(ctx.state)?.id === mon.id;
  const level = getLevel(ctx.state);
  const where = (): { x: number; y: number } | undefined =>
    steed ? getPlayer(ctx.state).c.pos : mon.c.pos;
  const alive = (): boolean => ctx.state.entities[String(mon.id)]?.c.monster !== undefined;
  walk: for (let n = 0; n < range; n++) {
    const p = where();
    if (!p) return;
    const x = p.x + dx;
    const y = p.y + dy;
    if (x < 0 || y < 0 || x >= level.width || y >= level.height) break;
    if (willHurtle(ctx, mon, x, y)) {
      if (!steed) {
        mon.c.pos = { level: level.id, x, y };
        reindex(ctx.state, mon);
      } else {
        // steed is hurtling, move hero which will also move steed; her ball and chain are
        // dragged as by her own hurtle_step() (C moves her alone)
        if (punished(ctx.state) && !bcUnplaced(ctx.state)) {
          const d = dragBallLate(ctx, x, y, true);
          if (d) moveBcLate(ctx, false, d);
        }
        const h = getPlayer(ctx.state);
        const from = { x: p.x, y: p.y };
        h.c.pos = { level: level.id, x, y };
        reindex(ctx.state, h);
        ctx.emit({ type: 'moved', id: h.id, from, to: { x, y } });
      }
      if (isWaterwall(ctx, level, x, y)) break; // it stops in a wall of water
      if (trapAt(level, x, y)) {
        const res = withSteedAt(ctx, () => mintrap(ctx, mon.id));
        if (res === 'killed' || res === 'caught' || res === 'moved') return;
      }
      continue;
    }
    const other = monsterIdAt(ctx, { x, y }, level.id);
    const hp = getPlayer(ctx.state).c.pos;
    if (other !== null && other !== pid && other !== mon.id) {
      const mtmp = ctx.state.entities[String(other)];
      if (mtmp) {
        if (canSpotMon(ctx, mon) || canSpotMon(ctx, mtmp))
          say(ctx, 'zap.bumps_into', { mon: monNam(ctx, mon), other: someMonNam(ctx, mtmp) });
        wakeup(ctx, mtmp.id);
        // is 'mon' turned to stone by touching 'mtmp', and 'mtmp' by being touched by 'mon'?
        // (`byHero`: C's !context.mon_moving)
        if (touchPetrifies(ctx.defs.monster(mtmp.def)) && !bodyCovered(ctx, mon.id) && alive())
          withSteedAt(ctx, () => minstapetrify(ctx, mon, byHero));
        if (
          touchPetrifies(ctx.defs.monster(mon.def)) &&
          !bodyCovered(ctx, mtmp.id) &&
          ctx.state.entities[String(mtmp.id)]?.c.monster
        )
          minstapetrify(ctx, mtmp, byHero);
      }
    } else if (hp?.x === x && hp.y === y && !steed) {
      // a monster has caused 'mon' to hurtle against hero
      say(ctx, 'zap.bumps_into_you', { mon: monNam(ctx, mon) });
      ctx.interrupt();
      // is 'mon' turned to stone by touching her cockatrice form, or she by touching 'mon'?
      const form = heroForm(ctx);
      if (form && touchPetrifies(form) && !bodyCovered(ctx, mon.id)) minstapetrify(ctx, mon, true);
      if (touchPetrifies(ctx.defs.monster(mon.def)) && !bodyCovered(ctx, pid))
        instapetrify(
          ctx,
          `@killer.ston.hurtling${(mon.c.monster?.tame ?? 0) > 0 ? '_your' : ''}.${mon.def}`,
        );
    }
    break walk;
  }
  // ref: mhurtle(): `if (t_at(mon->mx, mon->my)) mintrap(mon, FORCEBUNGLE); else minliquid(mon)`
  // (the trap where it stopped was sprung on the way)
  const q = where();
  if (alive() && q && !trapAt(level, q.x, q.y)) withSteedAt(ctx, () => minliquid(ctx, mon));
}

// combat.ts's staggering blow (hmon_hitmon_stagger()) hurtles through here
setMhurtle(mhurtle);
