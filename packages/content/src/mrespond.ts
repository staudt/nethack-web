// A monster's response to the hero's presence or actions (not a passive attack): the shrieker's
// shriek, Medusa's gaze, the erinyes' aggravation. ref: src/mon.c m_respond(),
// m_respond_shrieker(), m_respond_medusa()
import { deaf } from './deafstate';
import { getLevel, getPlayer, type Ctx, type Entity } from '@nh/core';
import { levelDifficulty } from './levdiff';
import { mCanSeeU } from './apparxy';
import { stopOccupation } from './eat';
import { makemon, monmaxDifficulty } from './generation';
import { couldsee, gazemu } from './mhitu';
import { aggravate } from './mstate';
import { monNam } from './perception';

/**
 * ref: src/mon.c m_respond(): a shrieker (MS_SHRIEK) within one square of the hero shrieks;
 * Medusa, in a clear line from her, gazes at her (m_respond_medusa(): her first gaze attack); a
 * hostile erinys that can see her wakes the level (aggravate()).
 * Called from dochug() each action and from bhitm() when a wand wakes it.
 */
export function mRespond(ctx: Ctx, mon: Entity): void {
  const def = ctx.defs.monster(mon.def);
  const mp = mon.c.pos;
  const hp = getPlayer(ctx.state).c.pos;
  if (!mp || !hp || mp.level !== hp.level) return;
  // `!um_dist(mtmp->mx, mtmp->my, 1)`
  if (def.sound === 'shriek' && Math.max(Math.abs(mp.x - hp.x), Math.abs(mp.y - hp.y)) <= 1)
    mRespondShrieker(ctx, mon);
  if (mon.def === 'nh:medusa' && couldsee(ctx, mon)) {
    const gaze = def.attacks.find((a) => a.at === 'gaze');
    if (gaze) gazemu(ctx, mon, gaze);
  }
  // Erinyes will inform surrounding monsters of your crimes
  if (mon.def === 'nh:erinys' && mon.c.monster && !mon.c.monster.peaceful && mCanSeeU(ctx, mon))
    aggravate(ctx);
}

/**
 * Shriek, maybe summon a monster, aggravate. "1/10 chance per shriek to create a monster"; the new
 * monster "has a 1/13 chance to be a purple worm, random otherwise; baby purple worm if adult is
 * too difficult"; a deaf hero is not told. ref: src/mon.c m_respond_shrieker()
 */
function mRespondShrieker(ctx: Ctx, mon: Entity): void {
  // (the same line as #chat's MS_SHRIEK in domonnoise())
  if (!deaf(ctx.state)) {
    ctx.emit({ type: 'msg', key: 'chat.shrieks', params: { mon: monNam(ctx, mon) } });
    stopOccupation(ctx);
  }
  if (!ctx.rng.rn2(10)) {
    let def = null;
    if (!ctx.rng.rn2(13)) {
      // montoostrong(PM_PURPLE_WORM, monmax_difficulty_lev())
      const worm = ctx.defs.monster('nh:purple_worm');
      const depth = levelDifficulty(ctx, getLevel(ctx.state, mon.c.pos?.level));
      const ulevel = getPlayer(ctx.state).c.experience?.level ?? 1;
      const tooStrong = worm.difficulty > monmaxDifficulty(depth, ulevel);
      def = tooStrong ? ctx.defs.monster('nh:baby_purple_worm') : worm;
    }
    makemon(ctx, def, null);
  }
  aggravate(ctx);
}
