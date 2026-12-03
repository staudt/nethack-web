// m33: safe_wait and the counted wait and search (C's timed occupations "waiting" and
// "searching"). The actions themselves are actions.ts's; this module holds their rules.
// ref: src/do.c cmd_safety_prevention(), donull(); src/detect.c dosearch(); src/cmd.c
// set_occupation(), timed_occupation(); src/allmain.c moveloop_core(); src/monmove.c dochugw()
import { getPlayer, sortedIds, type Ctx, type Entity, type EntityId } from '@nh/core';
import { monsterNearby } from './eat';
import { OPT, optBool } from './opt';
import { isStoned } from './stonestate';
import { isSlimed } from './slimestate';
import { P, hasProp, isStrangled } from './props';
import { canSpotMon } from './perception';
import { couldseeMon } from './apparxy';
import { noattacks } from './combat';
import { isFrozen } from './mstate';
import { onscary } from './scary';

export type NullCmd = 'wait' | 'search';

/** ref: src/do.c danger_uprops(): Stoned, Slimed, Strangled or Sick. */
function dangerUprops(ctx: Ctx): boolean {
  const nh = ctx.state.modData['nh'] as { sick?: unknown } | undefined;
  return (
    isStoned(ctx.state) ||
    isSlimed(ctx.state) ||
    isStrangled(getPlayer(ctx.state)) ||
    (nh?.sick ?? null) !== null
  );
}

/**
 * Whether this wait or search is part of a repeat count (C's `gm.multi` nonzero while it runs:
 * the first `n - 1`, then the timed occupation's own count until its last turn).
 */
function counted(ctx: Ctx): boolean {
  return ctx.multi() > 0 || (ctx.state.occupation?.count !== undefined && countData(ctx) !== null);
}

/**
 * Why safe_wait would refuse a plain wait or search now: a hostile next to her ('monster') or a
 * deadly property ('danger'), else null. A counted one is never refused.
 * ref: src/do.c cmd_safety_prevention() (iflags.menu_requested is the "anyway" action)
 */
export function safeWaitReason(ctx: Ctx): 'monster' | 'danger' | null {
  if (!optBool(ctx, OPT.safeWait) || counted(ctx)) return null;
  if (monsterNearby(ctx)) return 'monster';
  if (dangerUprops(ctx)) return 'danger';
  return null;
}

/**
 * safe_wait: "Are you waiting to get hit?" / "You already found a monster." next to a hostile,
 * "Waiting doesn't feel like a good idea right now." while Stoned, Slimed, Strangled or Sick;
 * true when refused (no time passes). Not ported: the one-time hint "Use 'm' prefix to force
 * a no-op" (the "Wait anyway" offer stands for it), Norep.
 * ref: src/do.c cmd_safety_prevention(), donull(); src/detect.c dosearch()
 */
export function safeWaitRefuses(ctx: Ctx, cmd: NullCmd): boolean {
  const why = safeWaitReason(ctx);
  if (why === null) return false;
  ctx.emit({ type: 'msg', key: `safewait.${why}_${cmd}` });
  return true;
}

/** The counted wait's or search's baseline: the hostiles she noticed before the monsters moved. */
interface CountData {
  noticed: EntityId[];
}

function countData(ctx: Ctx): CountData | null {
  const d = ctx.state.occupation?.data as Partial<CountData> | null | undefined;
  return d && Array.isArray(d.noticed) ? (d as CountData) : null;
}

/** ref: src/monmove.c dochugw() BOLT_LIM + 1, squared */
const NOTICE_DIST2 = 9 * 9;

const distu = (ctx: Ctx, mon: Entity): number => {
  const h = getPlayer(ctx.state).c.pos;
  const p = mon.c.pos;
  return h && p ? (p.x - h.x) ** 2 + (p.y - h.y) ** 2 : Infinity;
};

/** Monsters on her level, in id order. */
function monstersHere(ctx: Ctx): Entity[] {
  const lvl = getPlayer(ctx.state).c.pos?.level;
  const out: Entity[] = [];
  for (const id of sortedIds(ctx.state)) {
    const e = ctx.state.entities[String(id)];
    if (e?.c.monster && e.c.pos?.level === lvl) out.push(e);
  }
  return out;
}

/** The monsters she has in sight now (dochugw()'s `already_saw_mon && couldsee() && close`). */
function noticedNow(ctx: Ctx): EntityId[] {
  return monstersHere(ctx)
    .filter((m) => distu(ctx, m) <= NOTICE_DIST2 && canSpotMon(ctx, m) && couldseeMon(ctx, m))
    .map((m) => m.id);
}

/**
 * A hostile that can attack came into view close enough to be a threat, not paralyzed and not
 * scared of her square. ref: src/monmove.c dochugw()
 */
function threatAppeared(ctx: Ctx, before: readonly EntityId[]): boolean {
  const h = getPlayer(ctx.state).c.pos;
  if (!h) return false;
  const halluc = hasProp(getPlayer(ctx.state), P.HALLUC);
  return monstersHere(ctx).some(
    (m) =>
      !before.includes(m.id) &&
      (halluc || (!m.c.monster?.peaceful && !noattacks(ctx.defs.monster(m.def)))) &&
      distu(ctx, m) <= NOTICE_DIST2 &&
      canSpotMon(ctx, m) &&
      couldseeMon(ctx, m) &&
      !isFrozen(ctx, m.id) &&
      !onscary(ctx, h.x, h.y, m),
  );
}

/** "You stop searching." and the count ends (stop_occupation()). */
function stopOccupation(ctx: Ctx, cmd: NullCmd): void {
  ctx.emit({ type: 'msg', key: `occupation.stop_${cmd}` });
  ctx.interrupt();
}

/**
 * Before a repeated wait or search (not the first): a hostile that came into view while the
 * monsters moved stops it ("You stop searching."); true when stopped (it takes no time).
 * ref: src/monmove.c dochugw() stop_occupation()
 */
export function countInterrupted(ctx: Ctx, cmd: NullCmd): boolean {
  const d = countData(ctx);
  if (!d || !threatAppeared(ctx, d.noticed)) return false;
  stopOccupation(ctx, cmd);
  return true;
}

/**
 * After a wait or search that a count repeats: a repeated one (not the first) stops when a
 * hostile is next to her, else the monsters she sees now are kept for dochugw()'s check.
 * ref: src/allmain.c moveloop_core() `if (monster_nearby()) stop_occupation()`
 */
export function countGoesOn(ctx: Ctx, cmd: NullCmd): void {
  const occ = ctx.state.occupation;
  if (!occ || occ.count === undefined || ctx.multi() === 0) return;
  if (countData(ctx) !== null && monsterNearby(ctx)) {
    stopOccupation(ctx, cmd);
    return;
  }
  occ.data = { noticed: noticedNow(ctx) };
}
