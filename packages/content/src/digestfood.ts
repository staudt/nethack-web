// An animal engulfer eating what the hero drops inside it: corpses and the meat objects stone to
// flesh makes go at once, a cockatrice corpse turning it to stone and a wraith corpse making it
// grow. Late-bound into itemactions.ts's drop (it sits below stoning.ts and mhitm.ts).
// ref: src/do.c engulfer_digests_food()
//
// A glob of green slime turns it into a green slime (m32). Not ported: polymorphing corpses
// (polyfood()), the nurse's healing (no nurse).
import type { Ctx, Entity } from '@nh/core';
import { digests } from './engulfstate';
import { setEngulferDigestsFood } from './itemactions';
import { growUp } from './mhitm';
import { xnameOf } from './objnam';
import { minstapetrify } from './stoning';
import { petrifyingCorpse } from './stonetouch';
import { GLOB_OF_GREEN_SLIME, isGlob } from './globstate';
import { newcham } from './newcham';

/** ref: engulfer_digests_food(): "corpse, glob, or meat <item> but not other types of food" */
const DIGESTED: readonly string[] = [
  'nh:corpse',
  'nh:meatball',
  'nh:enormous_meatball',
  'nh:meat_ring',
  'nh:meat_stick',
];

/**
 * The hero dropped `obj` (out of her inventory) inside `engulfer`: an animal swallower eats a
 * corpse or meat at once ("The jackal corpse is instantly digested!"), with the corpse's effect.
 * Returns true when it was used up. ref: src/do.c engulfer_digests_food()
 */
export function engulferDigestsFood(ctx: Ctx, engulfer: Entity, obj: Entity): boolean {
  if (!digests(ctx.defs.monster(engulfer.def)) || (!DIGESTED.includes(obj.def) && !isGlob(obj.def)))
    return false;
  const corpse = obj.def === 'nh:corpse';
  const couldSlime = obj.def === GLOB_OF_GREEN_SLIME;
  const couldPetrify = corpse && petrifyingCorpse(ctx, obj);
  const couldGrow = corpse && obj.c.item?.corpseOf === 'nh:wraith';
  // see or feel the effect
  ctx.emit({
    type: 'msg',
    key: (obj.c.item?.quantity ?? 1) !== 1 ? 'drop.digested_pl' : 'drop.digested',
    params: { item: xnameOf(ctx.state, ctx.defs, obj) },
  });
  if (couldSlime) newcham(ctx, engulfer, ctx.defs.monster('nh:green_slime'), { msg: true });
  else if (couldPetrify) minstapetrify(ctx, engulfer, true);
  else if (couldGrow) growUp(ctx, engulfer.id, null);
  // (C stops a glob's shrink timer here; the port's timer finds the glob gone)
  ctx.remove(obj.id); // always used up
  return true;
}

export function registerDigestFood(): void {
  setEngulferDigestsFood(engulferDigestsFood);
}
