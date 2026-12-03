// A mind flayer's psychic blast: dochug() lets one unleash it 1 time in 20.
// ref: src/monmove.c mind_blast()
//
// Not ported: the hero hiding as a form (no u.uundetected or U_AP_TYPE here) brought out of
// hiding. The hero's own blast (`#monster`, domindblast()) is m37's.
import { getPlayer, sortedIds, type Ctx, type Entity, type Msg } from '@nh/core';
import { setMeating } from './dog';
import { losehp } from './hp';
import { canseemon } from './invis';
import { uState } from './luck';
import { seemimic, mappearance } from './mimicstate';
import { monkilled } from './mondeath';
import { mblinded } from './mstate';
import { monNam, sensemon } from './perception';
import { P, conflictOn, heroHas, maybeHalfSpell, resistConflict } from './props';
import { heroSees } from './mongear';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/** ref: include/hack.h BOLT_LIM */
const BOLT_LIM = 8;

/** ref: include/mondata.h is_mind_flayer() */
export const isMindFlayer = (def: string): boolean =>
  def === 'nh:mind_flayer' || def === 'nh:master_mind_flayer';

/** ref: include/mondata.h telepathic(): the floating eye and the mind flayers */
const telepathic = (def: string): boolean => def === 'nh:floating_eye' || isMindFlayer(def);

/**
 * The mind flayer concentrates: beyond BOLT_LIM she only senses a faint wave; else the wave pours
 * over her ("It feels quite soothing." from a peaceful one, unless Conflict turns it) and locks on
 * to her telepathy (she senses the flayer), her latent telepathy (half the time) or her mind (1
 * in 10) for `rnd(15)` (halved by Half_spell_damage), not while praying. Then every monster of the
 * opposite peacefulness with a mind is locked on to when telepathic (half the time, always when
 * temporarily blind) or 1 time in 10: woken and hurt `rnd(15)`, killed as by brain eating.
 * ref: src/monmove.c mind_blast()
 */
export function mindBlast(ctx: Ctx, mon: Entity): void {
  const p = mon.c.pos;
  const m = mon.c.monster;
  const h = getPlayer(ctx.state);
  const hp = h.c.pos;
  if (!p || !m || !hp) return;
  if (canseemon(ctx, mon)) say(ctx, 'mindblast.concentrates', { mon: monNam(ctx, mon) });
  if ((p.x - hp.x) ** 2 + (p.y - hp.y) ** 2 > BOLT_LIM * BOLT_LIM) {
    say(ctx, 'mindblast.faint');
    return;
  }
  say(ctx, 'mindblast.pours');
  if (m.peaceful && (!conflictOn(ctx.state) || resistConflict(ctx, mon))) {
    say(ctx, 'mindblast.soothing');
  } else if (uState(ctx.state).uinvulnerable !== true) {
    const mSen = sensemon(ctx, mon);
    // Blind_telepat: intrinsic or extrinsic telepathy
    const blindTelepat = heroHas(ctx.state, P.TELEPAT);
    if (mSen || (blindTelepat && ctx.rng.rn2(2)) || !ctx.rng.rn2(10)) {
      say(
        ctx,
        mSen
          ? 'mindblast.locks_telepathy'
          : blindTelepat
            ? 'mindblast.locks_latent'
            : 'mindblast.locks_mind',
      );
      const dmg = maybeHalfSpell(ctx.state, ctx.rng.rnd(15));
      losehp(ctx, dmg, '@killer.psychic_blast');
      if (ctx.state.gameOver) return;
    }
  }
  for (const id of sortedIds(ctx.state)) {
    const m2 = ctx.state.entities[String(id)];
    const m2m = m2?.c.monster;
    const p2 = m2?.c.pos;
    if (!m2 || !m2m || !p2 || p2.level !== p.level || (m2.c.hp?.cur ?? 0) < 1) continue;
    if ((m2m.peaceful ?? false) === (m.peaceful ?? false)) continue;
    if (ctx.defs.monster(m2.def).flags.includes('mindless')) continue;
    if (id === mon.id) continue;
    if ((telepathic(m2.def) && (ctx.rng.rn2(2) || mblinded(ctx, id) > 0)) || !ctx.rng.rn2(10)) {
      // wake it up first, to bring hidden monster out of hiding: wakeup(m2, FALSE)
      if (m2m.asleep && canseemon(ctx, m2)) say(ctx, 'mon.wakes_up_calm', { mon: monNam(ctx, m2) });
      m2m.asleep = false;
      const ap = mappearance(ctx, id);
      if (ap !== null && ap.type !== 'monster') seemimic(ctx, id);
      setMeating(ctx, id, 0); // finish_meating()
      if (heroSees(ctx, p2)) say(ctx, 'mindblast.locks_on', { mon: monNam(ctx, m2) });
      const hp2 = m2.c.hp;
      if (hp2) hp2.cur -= ctx.rng.rnd(15);
      if ((m2.c.hp?.cur ?? 0) < 1) monkilled(ctx, id, true); // monkilled(m2, "", AD_DRIN)
    }
  }
}
