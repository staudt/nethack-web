// The player's name (C's `plname`): core's `Character.name`, from the app's name option. A leaf
// (core, gender, roletab, urole) so that shopkeepers, the vault guard, the quest texts and the
// scrolls read it without a cycle. ref: include/decl.h plname[PL_NSIZ]
import { getPlayer, type Ctx, type GameState, type Msg } from '@nh/core';
import { heroFemale } from './gender';
import { roleNameKey } from './roletab';
import { urole } from './urole';

/** Her name as typed; undefined for a game started without one (tests, the soak bot). */
export function heroName(state: Readonly<GameState>): string | undefined {
  return getPlayer(state).c.player?.name;
}

/**
 * The hero's name as a message param: her name as a proper name ('=Brunhilde'); in a game with
 * no name the role's name (the female one when she is female, as the status line's `nh:role`).
 * ref: svp.plname
 */
export function plname(ctx: Pick<Ctx, 'state' | 'defs'>): string {
  const player = getPlayer(ctx.state).c.player;
  if (!player) return '@shk.customer';
  if (player.name !== undefined) return `=${player.name}`;
  return `@${roleNameKey(urole(ctx.state), heroFemale(ctx.state))}`;
}

/**
 * Her name as a monster's given name (a ghost named after her, her clone): the name she typed,
 * or in a game with no name the role's name as a message.
 */
export function plnameGiven(state: Readonly<GameState>): string | Msg {
  const name = heroName(state);
  return name ?? { key: roleNameKey(urole(state), heroFemale(state)) };
}
