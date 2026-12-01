import { getLevel, getPlayer, inBounds, itemsAt, type ActionDef, type Ctx } from '@nh/core';
import { buryObjs } from '../bury';

export const WIZ_BURY = 'wiz:bury';

/**
 * #wizbury: buries everything on her square and the eight around it (bury_objs(), a shop's bill
 * included), then counts what went: "3 objects buried.", "No objects buried." (only unburiable
 * things: the Amulet, the invocation items, a Rider's corpse) or "No objects here or adjacent to
 * bury."; takes no time (ECMD_OK). ref: src/dig.c wiz_debug_cmd_bury() (no ball and chain)
 */
export function wizBuryHere(ctx: Ctx): void {
  const hp = getPlayer(ctx.state).c.pos;
  if (!hp) return;
  const level = getLevel(ctx.state, hp.level);
  const count = (x: number, y: number): number =>
    itemsAt(ctx.defs, ctx.state, level.id, x, y).length;
  let before = 0;
  let after = 0;
  for (let x = hp.x - 1; x <= hp.x + 1; x++)
    for (let y = hp.y - 1; y <= hp.y + 1; y++) {
      if (!inBounds(level, x, y)) continue;
      before += count(x, y);
      buryObjs(ctx, x, y);
      after += count(x, y);
    }
  const diff = before - after;
  if (before === 0) ctx.emit({ type: 'msg', key: 'wiz.bury.nothing' });
  else if (diff === 0) ctx.emit({ type: 'msg', key: 'wiz.bury.none' });
  else
    ctx.emit({
      type: 'msg',
      key: diff === 1 ? 'wiz.bury.one' : 'wiz.bury.many',
      params: { n: diff },
    });
}

export const wizBury: ActionDef = {
  id: WIZ_BURY,
  labelKey: 'action.wiz:bury',
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self'
      ? [{ action: { type: 'mod', action: WIZ_BURY }, labelKey: 'action.wiz:bury' }]
      : [],
  perform(ctx) {
    wizBuryHere(ctx);
    return 0;
  },
};
