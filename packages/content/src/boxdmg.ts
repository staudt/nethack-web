// A container's contents hit by its impact: kicked (dokick.ts) or thrown onto hard ground
// (dothrow.ts). Glass (not gems) shatters unless it resists, eggs crack 1 time in 3; a shop's
// goods destroyed are owed or anger the keeper. Here so that neither dokick.ts nor dothrow.ts
// (which dokick.ts imports) holds it.
// ref: src/dokick.c container_impact_dmg()
//
// Not ported: dropping a box from a height (hitfloor() -> dropz(with_impact)), Deafness,
// Soundeffect().
import { youHear } from './hear';
import { contents, getLevel, getPlayer, type Ctx, type Entity, type Msg } from '@nh/core';
import { EGG } from './eggstate';
import { costlySpot, eshkOf, insideShop, shopKeeper, uShops } from './eshk';
import { setCknown } from './items';
import { changeLuck } from './luck';
import { objResists } from './material';
import { zorkmids } from './objnam';
import { makeAngryShk, shkname, stolenValue } from './shk';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/**
 * The container `box`, on the floor, was kicked (`kicked`) or dropped or thrown: its glass
 * contents (not gems) shatter unless they resist (`obj_resists(33, 100)`), eggs crack 1 time in
 * 3, one of a stack at a time ("You hear a muffled shatter." / "cracking."); a mirror costs 2
 * Luck and her own egg 1. On a shop's costly spot the broken goods are owed: "You owe Izchak 10
 * zorkmids for objects destroyed." when she is in that shop, else "You caused 10 zorkmids worth
 * of damage!" and the keeper gets angry; a box of her own that she threw marks its contents no
 * charge first. Her knowledge of the contents is lost. (x, y): where the box was before the
 * impact (for a throw, her own square). Bags of holding and empty containers are left alone.
 * ref: src/dokick.c container_impact_dmg()
 */
export function containerImpactDmg(
  ctx: Ctx,
  box: Entity,
  x: number,
  y: number,
  kicked: boolean,
): void {
  // only consider normal containers
  const cont = ctx.defs.object(box.def).container;
  if (!cont || cont.holding || contents(ctx.state, box.id).length === 0) return;
  const level = getLevel(ctx.state);
  const room = insideShop(level, x, y);
  const shk = room !== null && costlySpot(ctx, x, y) ? shopKeeper(ctx, level.id, room) : null;
  const costly = shk !== null;
  const hp = getPlayer(ctx.state).c.pos;
  const ushops = uShops(ctx);
  const insider =
    ushops.length > 0 && !!hp && insideShop(level, hp.x, hp.y) !== null && ushops[0] === room;
  // if dropped or thrown, shop ownership flags are set on this obj
  const frominv = !kicked;
  const peaceful = shk !== null && !!ctx.state.entities[String(shk)]?.c.monster?.peaceful;
  let loss = 0;
  for (const o of contents(ctx.state, box.id)) {
    const it = o.c.item;
    if (!it) continue;
    const od = ctx.defs.object(o.def);
    let result: 'shatter' | 'cracking' | null = null;
    if (od.material === 'glass' && od.class !== 'gem' && !objResists(ctx, o, 33, 100))
      result = 'shatter';
    else if (o.def === EGG && !ctx.rng.rn2(3)) result = 'cracking';
    if (!result) continue;
    if (o.def === 'nh:mirror') changeLuck(ctx, -2);
    // eggs laid by you. penalty is -1 per egg, max 5, but it's always exactly 1 that breaks
    if (o.def === EGG && it.spe && it.corpseOf) changeLuck(ctx, -1);
    youHear(ctx, `boxdmg.muffled_${result}`);
    if (costly) {
      if (frominv && !it.unpaid) it.noCharge = true;
      loss += stolenValue(ctx, o, x, y, peaceful, true);
    }
    if (it.quantity > 1) it.quantity--;
    else ctx.remove(o.id);
    // contents of this container are no longer known
    setCknown(ctx, box.id, false);
  }
  if (shk !== null && loss) {
    const e = eshkOf(ctx, shk);
    if (!insider) {
      say(ctx, 'ctrap.caused_damage', { n: loss, zm: zorkmids(loss) });
      if (e) makeAngryShk(ctx, shk);
    } else if (e) {
      say(ctx, 'boxdmg.owe', { shk: shkname(ctx, e), n: loss, zm: zorkmids(loss) });
    }
  }
}
