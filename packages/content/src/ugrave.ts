// What becomes of the dead hero's body (C's u.ugrave_arise): the undead she rises as when the
// monster that killed her makes them (done_in_by()), a statue when she was stoned, no corpse when
// she burned or dissolved, else her ghost over her corpse. Set where she dies, read by the end of
// the game (disclose.ts) and by savebones() (bones.ts). A leaf (core, the genocide list, her
// race, zombie makers) so the death sites (mhitu.ts mdamageu(), buzz.ts zhitu()) can write it.
// `modData.nh.ugraveArise`, absent for NON_PM (her ghost and corpse).
// ref: include/you.h u.ugrave_arise; src/end.c done_in_by(), really_done(), savelife()
import type { Ctx, DefId, Entity, GameState, Json } from '@nh/core';
import { urace, type RaceKey } from './urole';
import { isGenocided } from './vanquished';
import { zombieMaker } from './zombify';

/**
 * u.ugrave_arise: a monster to rise as, 'statue' (LEAVESTATUE: stoned), 'none' (NON_PM: her
 * ghost, her corpse and a grave) or 'nocorpse' (NON_PM - 2: burned, dissolved, disintegrated by
 * a breath: her ghost, no corpse).
 */
export type GraveArise = DefId | 'statue' | 'none' | 'nocorpse';

const KEY = 'ugraveArise';

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

/** u.ugrave_arise ('none' when nothing set it). */
export function ugraveArise(state: Readonly<GameState>): GraveArise {
  const nh = state.modData['nh'];
  const v = isObj(nh) ? nh[KEY] : undefined;
  return typeof v === 'string' ? (v as GraveArise) : 'none';
}

/** Sets u.ugrave_arise ('none' drops the entry). */
export function setUgraveArise(ctx: Pick<Ctx, 'state'>, v: GraveArise): void {
  let nh = ctx.state.modData['nh'];
  if (!isObj(nh)) {
    if (v === 'none') return;
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  if (v === 'none') delete nh[KEY];
  else nh[KEY] = v;
}

/** Whether it names a monster (C's ismnum(u.ugrave_arise)). */
export const ariseIsMonster = (v: GraveArise): v is DefId =>
  v !== 'statue' && v !== 'none' && v !== 'nocorpse';

/** races[].mummynum. ref: src/role.c races[] */
export const raceMummy = (race: RaceKey): DefId => `nh:${race}_mummy`;
/** races[].zombienum. ref: src/role.c races[] */
export const raceZombie = (race: RaceKey): DefId => `nh:${race}_zombie`;

/**
 * The monster `killer` (in its current form) is killing her: a wraith (any W) makes her rise as a
 * wraith, a mummy as her race's mummy, a zombie maker (an uncancelled zombie or a lich) as her
 * race's zombie, a vampire a human as a vampire, a ghoul as a ghoul; a genocided kind as none.
 * ref: src/end.c done_in_by()
 */
export function graveAriseFrom(ctx: Pick<Ctx, 'state' | 'defs'>, killer: Entity): void {
  const mptr = ctx.defs.monster(killer.def);
  const mlet = mptr.glyph.ch;
  const race = urace(ctx.state);
  if (mlet === 'W') setUgraveArise(ctx, 'nh:wraith');
  else if (mlet === 'M') setUgraveArise(ctx, raceMummy(race));
  else if (zombieMaker(ctx, killer)) setUgraveArise(ctx, raceZombie(race));
  else if (mlet === 'V' && race === 'human') setUgraveArise(ctx, 'nh:vampire');
  else if (mptr.id === 'nh:ghoul') setUgraveArise(ctx, 'nh:ghoul');
  // this could happen if a high-end vampire kills the hero when ordinary vampires are
  // genocided; ditto for wraiths
  const v = ugraveArise(ctx.state);
  if (ariseIsMonster(v) && isGenocided(ctx.state, v)) setUgraveArise(ctx, 'none');
}
