// The bag of tricks: applied, monsters come out of it (a charge each time); opened to loot, it
// bites. It is a container in name only (C's Is_container()): nothing is ever put in it.
// ref: src/makemon.c bagotricks(); src/pickup.c do_loot_cont() (the bite); src/apply.c doapply()
// BAG_OF_TRICKS
//
// #tip empties it with `tipping` (tip.ts: tipcontainer_checks()).
import { NORMAL_SPEED, getPlayer, type Ctx, type DefId, type Entity, type Msg } from '@nh/core';
import { makemon } from './generation';
import { losehp } from './hp';
import { canseemon } from './invis';
import { objKnown, setObjKnown } from './items';
import { mApType } from './mimicstate';
import { consumeObjCharge } from './music';
import { discover, isKnown } from './o_init';
import { xnameOf } from './objnam';
import { sensemon } from './perception';
import { maybeHalfPhys } from './props';

export const BAG_OF_TRICKS: DefId = 'nh:bag_of_tricks';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/**
 * Reaching into a bag of tricks: without charges "Nothing happens." (and it is known to be empty
 * when its type is known); else a charge is used (a usage fee in a shop) and one monster, 1 time
 * in 23 two to eight, is made next to her. Seeing one makes the bag known; seeing none, "Nothing
 * happens." when none was made, else "Nothing seems to happen.". Returns how many were made.
 *
 * `tipping` (#tip, emptying it entirely): a bag known to be empty is "It's empty.", no usage fee
 * per charge and no "Nothing (seems to) happen(s)." (tip.ts says it once); `seen` counts the
 * monsters seen. ref: src/makemon.c bagotricks()
 */
export function bagotricks(ctx: Ctx, bag: Entity, tipping = false, seen?: { n: number }): number {
  const it = bag.c.item;
  if (!it || bag.def !== BAG_OF_TRICKS) return 0;
  if (it.spe < 1) {
    // if tipping known empty bag, give normal empty container message
    say(
      ctx,
      tipping && objKnown(ctx.state, 'cknown', bag.id) ? 'bag.empty' : 'bag.nothing_happens',
    );
    // now known to be empty if sufficiently discovered (dknown is always set here)
    if (isKnown(ctx.state, ctx.defs, BAG_OF_TRICKS)) setObjKnown(ctx, 'cknown', bag.id, true);
    return 0;
  }
  // consume_obj_charge(bag, !tipping)
  if (tipping) it.spe -= 1;
  else consumeObjCharge(ctx, bag);
  let creatcnt = 1;
  let moncount = 0;
  let seecount = 0;
  if (!ctx.rng.rn2(23)) creatcnt += ctx.rng.rnd(7);
  const p = getPlayer(ctx.state).c.pos;
  do {
    // makemon(NULL, u.ux, u.uy, NO_MM_FLAGS): on her square, so next to her (enexto())
    const id = p ? makemon(ctx, null, { x: p.x, y: p.y }, { adjacentOk: true }) : null;
    const mon = id === null ? undefined : ctx.state.entities[String(id)];
    if (mon) {
      ++moncount;
      const ap = mApType(ctx, mon.id);
      if ((canseemon(ctx, mon) && (ap === null || ap === 'monster')) || sensemon(ctx, mon))
        ++seecount;
    }
  } while (--creatcnt > 0);
  if (seecount) {
    if (seen) seen.n += seecount;
    discover(ctx, BAG_OF_TRICKS);
  } else if (!tipping) say(ctx, moncount ? 'bag.nothing_seems' : 'bag.nothing_happens');
  return moncount;
}

/**
 * #loot of a bag of tricks: "You carefully open the bag..." "It develops a huge set of teeth and
 * bites you!" for 1d10 (halved by Half_physical_damage), and the bag is known; looting stops and
 * the turn is used. ref: src/pickup.c do_loot_cont()
 */
export function bagBite(ctx: Ctx, bag: Entity): number {
  say(ctx, 'bag.carefully_open', { item: xnameOf(ctx.state, ctx.defs, bag) });
  say(ctx, 'bag.bites');
  const tmp = ctx.rng.rnd(10);
  losehp(ctx, maybeHalfPhys(ctx.state, tmp), '@killer.carnivorous_bag');
  discover(ctx, BAG_OF_TRICKS);
  return NORMAL_SPEED;
}
