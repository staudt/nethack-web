// mention_decor's memory (C's `iflags.prev_decor`): the terrain she stood on when the last
// describe_decor() ran with the option on, so walking onto the same kind of terrain says nothing
// again. Absent = STONE (nothing remembered). A game table (bonestab.ts `game`). A leaf (core
// only): itemactions.ts writes it in describe_decor(), drown.ts in back_on_ground().
// ref: include/flag.h iflags.prev_decor; src/pickup.c describe_decor(); src/trap.c back_on_ground()
import type { Ctx, DefId, GameState } from '@nh/core';

/** iflags.prev_decor, null for STONE. */
export function prevDecor(state: Readonly<GameState>): DefId | null {
  const nh = state.modData['nh'] as { prevDecor?: DefId } | undefined;
  return nh?.prevDecor ?? null;
}

/** Sets iflags.prev_decor (null: STONE, the key goes). */
export function setPrevDecor(ctx: Pick<Ctx, 'state'>, id: DefId | null): void {
  const nh = (ctx.state.modData['nh'] ??= {}) as { prevDecor?: DefId };
  if (id === null) delete nh.prevDecor;
  else nh.prevDecor = id;
}
