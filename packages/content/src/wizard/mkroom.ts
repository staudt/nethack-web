import { getLevel, getPlayer, roomHas, type ActionDef, type Ctx, type DefId } from '@nh/core';
import { TEMPLE } from '../epri';
import { makeTemple } from '../mkroom';
import { FILLED_ZOO_KINDS, fillZoo } from '../zoo';

/** The kinds it offers: every kind fill_zoo() fills, and a temple. */
const KINDS: readonly DefId[] = [...FILLED_ZOO_KINDS, TEMPLE];

export const WIZ_MKROOM = 'wiz:mkroom';

const say = (ctx: Ctx, key: string): void => ctx.emit({ type: 'msg', key });

/**
 * The ordinary room (not a subroom, not typed) whose own floor holds the hero (`roomHas()`: not
 * a subroom's square; a map-shaped room's cells), or null.
 */
function heroRoom(ctx: Ctx): number | null {
  const level = getLevel(ctx.state);
  const p = getPlayer(ctx.state).c.pos;
  if (!p) return null;
  const i = level.rooms.findIndex((r, j) => r.parent === undefined && roomHas(level, j, p.x, p.y));
  const r = level.rooms[i];
  return r && r.type === undefined ? i : null;
}

/**
 * Not in NetHack (it stands in for the wizard-mode SHOPTYPE and des.room): turns the ordinary
 * room the hero stands in into a special room of a chosen kind and fills it as level creation
 * would (fill_zoo(); her own square stays empty; a temple gets its shrine and priest as mktemple()
 * makes them). Its entry message comes when she next moves
 * within or into it. Takes no time.
 */
export const wizMkroom: ActionDef = {
  id: WIZ_MKROOM,
  labelKey: 'action.wiz:mkroom',
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self'
      ? [{ action: { type: 'mod', action: WIZ_MKROOM }, labelKey: 'action.wiz:mkroom' }]
      : [],
  perform(ctx) {
    if (heroRoom(ctx) === null) {
      say(ctx, 'wiz.mkroom.no_room');
      return 0;
    }
    ctx.ask(
      {
        id: 'wiz-mkroom',
        kind: 'menu',
        key: 'wiz.mkroom.prompt',
        cancellable: true,
        options: KINDS.map((k) => ({ value: k, key: `wiz.mkroom.${k}` })),
      },
      WIZ_MKROOM,
      null,
    );
    return 0;
  },
  answer(ctx, value) {
    const kind = KINDS.find((k) => k === value);
    if (kind === undefined) return 0;
    const i = heroRoom(ctx);
    const level = getLevel(ctx.state);
    const r = i === null ? undefined : level.rooms[i];
    if (i === null || !r) {
      say(ctx, 'wiz.mkroom.no_room');
      return 0;
    }
    if (kind === TEMPLE) makeTemple(ctx, level, i);
    else {
      r.type = kind;
      fillZoo(ctx, level, i, false);
    }
    return 0;
  },
};
