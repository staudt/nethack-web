// Random curses on the hero's inventory: an angry god's and a spellcasting monster's.
// ref: src/sit.c rndcurse()
//
// Not ported: Magicbane (no artifacts), intelligent artifacts resisting, Half_spell_damage (no
// source).
import { getPlayer, inventoryOf, type Ctx } from '@nh/core';
import { figBucChanged } from './figurinestate';
import { color, hcolor } from './hcolor';
import { wornSaddle } from './items';
import { xnameOf } from './objnam';
import { yMonnam } from './perception';
import { P, hasProp } from './props';
import { uSteed } from './steedstate';
import { swapWepCursed } from './wield';

/**
 * "You feel a malignant aura surround you." and up to 6 random items (3 with magic resistance)
 * lose their blessing or are cursed; gold is never chosen. Riding, 1 time in 4 her steed's saddle
 * does too ("Your pony's saddle glows black.", brown when it was blessed; unseen while blind).
 * ref: src/sit.c rndcurse()
 */
export function rndcurse(ctx: Ctx): void {
  const antimagic = hasProp(getPlayer(ctx.state), P.ANTIMAGIC); // shieldeff() is not shown
  ctx.emit({ type: 'msg', key: 'pray.malignant_aura' });
  const items = inventoryOf(ctx.state, ctx.state.playerId).filter(
    (o) => ctx.defs.object(o.def).class !== 'coin',
  );
  let cnt = ctx.rng.rnd(Math.trunc(6 / ((antimagic ? 1 : 0) + 1)));
  // (no target with an empty pack; the steed's saddle below still may be one)
  for (; items.length > 0 && cnt > 0; cnt--) {
    const otmp = items[ctx.rng.rnd(items.length) - 1];
    const it = otmp?.c.item;
    if (!it || it.buc === 'cursed') continue;
    it.buc = it.buc === 'blessed' ? 'uncursed' : 'cursed';
    figBucChanged(ctx, otmp.id); // curse() or unbless()
    swapWepCursed(ctx, otmp.id); // curse(): a cursed second weapon drops
  }
  // treat steed's saddle as extended part of hero's inventory
  const steed = uSteed(ctx.state);
  if (!steed || ctx.rng.rn2(4)) return;
  const saddle = wornSaddle(ctx.state, steed.id);
  const sit = saddle?.c.item;
  if (!saddle || !sit || sit.buc === 'cursed') return; // skip if already cursed
  const wasBlessed = sit.buc === 'blessed';
  sit.buc = wasBlessed ? 'uncursed' : 'cursed'; // unbless() or curse()
  const h = getPlayer(ctx.state);
  if (!hasProp(h, P.BLINDED)) {
    ctx.emit({
      type: 'msg',
      key: 'remove_curse.saddle_glows',
      params: {
        mon: yMonnam(ctx, steed),
        item: xnameOf(ctx.state, ctx.defs, saddle),
        color: wasBlessed ? color('brown') : hcolor(ctx, 'black'),
      },
    });
    sit.known.buc = !hasProp(h, P.HALLUC); // bypass set_bknown()
  } else sit.known.buc = false;
}
