// The end of the hero's hmon() for a thrown object (or a boulder falling into a pit onto a
// monster): pet abuse, damage, the kill or hit message, waking, the Watch and priests.
// ref: src/uhitm.c hmon(), hmon_hitmon()
import type { Ctx, Entity, Msg } from '@nh/core';
import { hurtPet } from './dog';
import { epriOf } from './epri';
import { experienceFor, gainExperience } from './hero';
import { heroEntity } from './magic';
import { monsterDied } from './mondeath';
import { wakeup } from './peaceful';
import { monNam } from './perception';
import { ghodHitsu } from './priest';
import { silverSearsMon } from './silver';
import { deaf } from './deafstate';
import { angryGuards, isWatch } from './watch';
import { A_LAWFUL } from './aligntyp';
import { weight } from './items';
import { adjalign, uState } from './luck';
import { resists } from './mresist';
import { xnameOf } from './objnam';
import { permapoisoned, setPoisoned } from './poisonstate';
import { roleIs } from './urole';

/** The ordinal of a volley shot, "the 2nd dagger". ref: src/objnam.c mshot_xname() */
export interface Shot {
  i: number;
  n: number;
  /** shooting from a launcher (C's m_shot.s) */
  s?: boolean;
}

const msg = (ctx: Ctx, key: string, params?: Record<string, Msg | string | number>): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/** ref: src/zap.c exclam() */
const exclam = (force: number): string => (force < 0 ? '?' : force <= 4 ? '.' : '!');

import { nonliving } from './mondata';
export { nonliving };

/** A message about a missile, with "the 2nd dagger" for a volley. */
export const missileMsg = (
  ctx: Ctx,
  key: string,
  shot: Shot,
  missile: Msg,
  params: Record<string, Msg | string | number>,
): void => {
  if (shot.n > 1) {
    msg(ctx, `${key}_nth`, { ...params, missile, nth: { key: `throw.ord.${shot.i}` } });
  } else msg(ctx, key, { ...params, missile });
};

/** What hmon_hitmon_poison() leaves for the end of the hit (C's hmd fields). */
export interface PoisonHit {
  /** "The poison doesn't seem to affect the jackal." (hmd.needpoismsg) */
  needMsg: boolean;
  /** "The poison was deadly..." and the monster dies (hmd.poiskilled) */
  killed: boolean;
  /** "Your dart is no longer poisoned.", given last (hmd.unpoisonmsg, hmd.saved_oname) */
  unpoisoned: Msg | null;
}

/**
 * The hero hits with a poisoned weapon: a Samurai is dishonored ("You dishonorably use a
 * poisoned weapon!", alignment -sgn), another lawful one is a coward ("You feel like an evil
 * coward for using a poisoned weapon.", -1 while her record is above -10); the poison wears off
 * 1 time in `max(2, 10 - owt / 10)` (never Grimtooth's); a monster that does not resist takes
 * `rnd(6)` more (added to `dmg.n`) or, 1 time in 10, dies of it.
 * ref: src/uhitm.c hmon_hitmon_poison()
 */
export function hmonPoison(ctx: Ctx, mon: Entity, obj: Entity, dmg: { n: number }): PoisonHit {
  let nopoison = 10 - Math.trunc(weight(ctx.defs, obj, ctx.state) / 10);
  if (nopoison < 2) nopoison = 2;
  const u = uState(ctx.state);
  if (roleIs(ctx.state, 'samurai')) {
    msg(ctx, 'uhitm.poison_dishonor');
    adjalign(ctx, -Math.sign(u.alignType));
  } else if (u.alignType === A_LAWFUL && u.alignRecord > -10) {
    msg(ctx, 'uhitm.poison_coward');
    adjalign(ctx, -1);
  }
  const out: PoisonHit = { needMsg: false, killed: false, unpoisoned: null };
  if (!permapoisoned(obj) && !ctx.rng.rn2(nopoison)) {
    // remove poison now in case obj ends up in a bones file
    setPoisoned(ctx, obj.id, false);
    // defer "obj is no longer poisoned" until after the hit message
    const pl = (obj.c.item?.quantity ?? 1) !== 1 ? '_pl' : '';
    out.unpoisoned = {
      key: `uhitm.no_longer_poisoned${pl}`,
      params: { item: xnameOf(ctx.state, ctx.defs, obj) },
    };
  }
  if (resists(ctx, mon, 'poison')) out.needMsg = true;
  else if (ctx.rng.rn2(10)) dmg.n += ctx.rng.rnd(6);
  else out.killed = true;
  return out;
}

/** hmon()'s poison lines after the hit message: no effect, or deadly (the caller kills). */
export function poisonHitMsgs(ctx: Ctx, mon: Entity, pois: PoisonHit | null): void {
  if (pois?.needMsg) msg(ctx, 'mhitm.poison_no_effect', { mon: monNam(ctx, mon) });
  if (pois?.killed) msg(ctx, 'mhitm.poison_deadly');
}

/** hmon()'s last line: "Your dart is no longer poisoned." */
export function unpoisonMsg(ctx: Ctx, pois: PoisonHit | null): void {
  const m = pois?.unpoisoned;
  if (m) ctx.emit({ type: 'msg', key: m.key, ...(m.params ? { params: m.params } : {}) });
}

/**
 * The rest of hmon() once a thrown object hit `mon` for `dmg` (at least 1): a pet is abused,
 * the monster loses the hit points and is killed ("You kill the newt!", experience) or told
 * "The dagger hits the newt." and woken; hitting a peaceful watchman or temple priest angers the
 * Watch, and a priest's god strikes 1 time in 2; `silverObj` sears a silver-hater ("Your silver
 * arrow sears the imp's flesh!"). Also used for a boulder falling on a monster
 * trapped in a pit (do.c flooreffects() calls hmon(HMON_THROWN)). `hittxt`: the hit was already
 * described (an egg's "Splat!"), so there is no "hits" line.
 * ref: src/uhitm.c hmon(), hmon_hitmon() (pet, damage, hmon_hitmon_msg_hit(), killed())
 */
export function hmonThrownHit(
  ctx: Ctx,
  mon: Entity,
  dmg: number,
  missile: Msg,
  shot: Shot = { i: 1, n: 1 },
  silverObj: Entity | null = null,
  hittxt = false,
  pois: PoisonHit | null = null,
): void {
  const m = mon.c.monster;
  if (!m) return;
  const monId = mon.id;
  const mdef = ctx.defs.monster(mon.def);
  const name = monNam(ctx, mon);
  // ref: src/uhitm.c hmon(): hitting a peaceful watchman or temple priest angers the whole Watch
  // afterwards, and hitting a priest (even a killing blow) brings his god's lightning 1 time in 2
  const epri = epriOf(ctx, monId);
  const angerGuards = m.peaceful && (isWatch(mon.def) || epri !== null);
  const hp = mon.c.hp;
  // ref: src/uhitm.c hmon_hitmon_pet(): a pet hit by the hero's missile is abused and flees
  if (m.tame && dmg > 0) {
    const destroyed = !hp || hp.cur - dmg < 1;
    hurtPet(ctx, monId, destroyed ? 0 : 10 * ctx.rng.rnd(dmg), destroyed);
  }
  if (hp) {
    hp.cur -= dmg;
    // adjustments might have made tmp become less than what a level-draining artifact has
    // already done to max HP
    if (hp.cur > hp.max) hp.cur = hp.max;
  }
  const destroyed = !hp || hp.cur < 1;
  if (!destroyed && !hittxt) {
    // ref: src/uhitm.c hmon_hitmon_msg_hit(): "The dagger hits the newt" + exclam(dmg)
    missileMsg(ctx, exclam(dmg) === '!' ? 'throw.hit_hard' : 'throw.hit', shot, missile, {
      mon: name,
    });
  }
  // ref: hmon_hitmon_msg_silver(): before killed()'s line
  if (silverObj) silverSearsMon(ctx, mon, silverObj);
  // ref: hmon_hitmon(): the poison's lines, then the poison's kill (xkilled(mon, XKILL_NOMSG))
  poisonHitMsgs(ctx, mon, pois);
  if (destroyed || pois?.killed) {
    // ref: src/mon.c xkilled(): "You kill/destroy <mon>!" then experience()
    if (!pois?.killed)
      msg(ctx, nonliving(mdef) ? 'combat.you_destroy' : 'combat.you_kill', { mon: name });
    monsterDied(ctx, monId, true, false, false, false, true); // gt.thrownobj: no zombify
    // life-saved: no experience
    if (!ctx.state.entities[String(monId)]?.c.monster)
      gainExperience(ctx, heroEntity(ctx).id, experienceFor(mdef, m.level, ctx.state));
  } else {
    wakeup(ctx, monId); // angers a peaceful (not a pet)
  }
  unpoisonMsg(ctx, pois);
  if (epri && ctx.rng.rn2(2) === 0) ghodHitsu(ctx, epri);
  if (angerGuards) angryGuards(ctx, deaf(ctx.state)); // angry_guards(!!Deaf)
}

/**
 * hmon() for a blow that ended without damage (an artifact missing a headless monster wildly):
 * only a temple priest's god (1 time in 2) and the Watch react. ref: src/uhitm.c hmon()
 */
export function hmonNoDamage(ctx: Ctx, mon: Entity): void {
  const epri = epriOf(ctx, mon.id);
  const angerGuards = mon.c.monster?.peaceful === true && (isWatch(mon.def) || epri !== null);
  if (epri && ctx.rng.rn2(2) === 0) ghodHitsu(ctx, epri);
  if (angerGuards) angryGuards(ctx, deaf(ctx.state)); // angry_guards(!!Deaf)
}
