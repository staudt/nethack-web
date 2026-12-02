// The low-hit-point warning: a Wizard, Valkyrie or elf is told "Valkyrie is about to die." (at 1
// HP) or that her powers or life force are going; anyone else hears the Banshee or the
// CwnAnnwn. Not again within 50 turns: the last turn is kept in `modData.nh.wailmsg` (C's
// static gw.wailmsg, reset on restore; in state here: DEVIATIONS "Stairs and the wail"). A leaf
// (props, roles, hearing) so hp.ts can call it.
// ref: src/hack.c maybe_wail()
import { getPlayer, type Ctx, type GameState, type Json } from '@nh/core';
import { P, hasIntrinsic } from './props';
import { raceIs, roleIs } from './urole';
import { roleNameKey } from './roletab';
import { youHear } from './hear';
import { ownHp } from './upoly';

/** C's powers[]: the twelve intrinsics counted for "all your powers will be lost...". */
const POWERS: readonly string[] = [
  P.TELEPORT,
  P.SEE_INVIS,
  P.POISON_RES,
  P.COLD_RES,
  P.SHOCK_RES,
  P.FIRE_RES,
  P.SLEEP_RES,
  P.DISINT_RES,
  P.TELEPORT_CONTROL,
  P.STEALTH,
  P.FAST,
  P.INVIS,
];

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The turn of the last wail (0: none yet). */
export function wailmsg(state: Readonly<GameState>): number {
  const nh = state.modData['nh'];
  const v = isObj(nh) ? nh['wailmsg'] : undefined;
  return typeof v === 'number' ? v : 0;
}

function setWailmsg(ctx: Pick<Ctx, 'state'>, turn: number): void {
  let nh = ctx.state.modData['nh'];
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  nh['wailmsg'] = turn;
}

/**
 * The warning, unless one came in the last 50 turns. Her own hit points decide "about to die"
 * (u.uhp, also while an Unchanging form is hurt). ref: src/hack.c maybe_wail()
 */
export function maybeWail(ctx: Pick<Ctx, 'state' | 'emit'>): void {
  const moves = ctx.state.turn;
  if (moves <= wailmsg(ctx.state) + 50) return;
  setWailmsg(ctx, moves);
  const uhp = ownHp(ctx.state as GameState)?.cur ?? 0;
  const wizard = roleIs(ctx.state, 'wizard');
  const valk = roleIs(ctx.state, 'valkyrie');
  if (wizard || valk || raceIs(ctx.state, 'elf')) {
    // gu.urole.name.m: the role's male name
    const who = wizard
      ? `@${roleNameKey('wizard', false)}`
      : valk
        ? `@${roleNameKey('valkyrie', false)}`
        : '@wail.elf';
    if (uhp === 1) {
      ctx.emit({ type: 'msg', key: 'wail.about_to_die', params: { who } });
      return;
    }
    const h = getPlayer(ctx.state);
    const powercnt = POWERS.filter((p) => hasIntrinsic(h, p)).length;
    ctx.emit({
      type: 'msg',
      key: powercnt >= 4 ? 'wail.powers_lost' : 'wail.life_force',
      params: { who },
    });
  } else {
    youHear(ctx, uhp === 1 ? 'wail.banshee' : 'wail.cwnannwn');
  }
}
