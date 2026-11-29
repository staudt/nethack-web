// The hero's achievements, in the order she reached them (C's u.uachieved[], kept as
// `modData.nh.achieve`). A leaf (core only), so that the many sites that record one
// can import it. Shown by #conduct (wizard mode) and the end-of-game disclosure (doconduct.ts).
// Not kept: ACH_BLND and ACH_NUDE (the blind and nudist role-play options are not ported),
// ACH_ORCL (no consultation yet), ACH_NOVL (no novel). ref: include/you.h enum achivements;
// src/insight.c record_achievement(), remove_achievement(), achieve_rank(), sokoban_in_play()
import type { Ctx, DefId, EntityId, GameState } from '@nh/core';

/** The rank achievements, 1..8 (rank 0, Xp 1-2, is where she starts). */
export type RankAchievement = `rnk${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;

/** ACH_* without the prefix, lower case. */
export type Achievement =
  | 'bell'
  | 'hell'
  | 'cndl'
  | 'book'
  | 'invk'
  | 'amul'
  | 'endg'
  | 'astr'
  | 'uwin'
  | 'mine_prize'
  | 'soko_prize'
  | 'medu'
  | 'mine'
  | 'town'
  | 'shop'
  | 'tmpl'
  | 'soko'
  | 'bgrm'
  | RankAchievement
  | 'tune';

/**
 * A recorded entry: the achievement, or a rank gained while female with `:f` (C stores those
 * negated, so that the disclosure names the rank of the gender she had then).
 */
export type AchievementEntry = Achievement | `${RankAchievement}:f`;

const listOf = (state: Readonly<GameState>): readonly AchievementEntry[] =>
  (state.modData['nh'] as { achieve?: AchievementEntry[] } | undefined)?.achieve ?? [];

const base = (e: AchievementEntry): Achievement => e.replace(':f', '') as Achievement;

/** u.uachieved[] up to its 0 terminator. */
export const achievements = (state: Readonly<GameState>): readonly AchievementEntry[] =>
  listOf(state);

/** Whether `a` is recorded (either gender for a rank). */
export const hasAchievement = (state: Readonly<GameState>, a: Achievement): boolean =>
  listOf(state).some((e) => base(e) === a);

/**
 * Adds the achievement at the end of the list unless it is already there (dropping and picking
 * up the Bell again repeats it). ref: src/insight.c record_achievement() (no sound, no livelog)
 */
export function recordAchievement(ctx: Pick<Ctx, 'state'>, a: AchievementEntry): void {
  if (hasAchievement(ctx.state, base(a))) return;
  const nh = (ctx.state.modData['nh'] ??= {}) as { achieve?: AchievementEntry[] };
  (nh.achieve ??= []).push(a);
}

/** Removes a recorded achievement; whether it was there. ref: src/insight.c remove_achievement() */
export function removeAchievement(ctx: Pick<Ctx, 'state'>, a: Achievement): boolean {
  const nh = ctx.state.modData['nh'] as { achieve?: AchievementEntry[] } | undefined;
  const i = nh?.achieve?.findIndex((e) => base(e) === a) ?? -1;
  if (!nh?.achieve || i < 0) return false;
  nh.achieve.splice(i, 1);
  if (nh.achieve.length === 0) delete nh.achieve;
  return true;
}

/** The rank achievement for rank 1..8, marked when she is female. ref: achieve_rank() */
export function achieveRank(rank: number, female: boolean): AchievementEntry {
  const r = `rnk${Math.min(8, Math.max(1, rank))}` as RankAchievement;
  return female ? `${r}:f` : r;
}

/** The invocation items and the Amulet: the achievement for getting each. */
const ITEM_ACH: Readonly<Record<DefId, Achievement>> = {
  'nh:amulet_of_yendor': 'amul',
  'nh:candelabrum_of_invocation': 'cndl',
  'nh:bell_of_opening': 'bell',
  'nh:book_of_the_dead': 'book',
};

type Prize = 'mines' | 'soko';
type PrizeIds = Partial<Record<Prize, EntityId>>;

const prizes = (state: Readonly<GameState>): PrizeIds | undefined =>
  (state.modData['nh'] as { prize?: PrizeIds } | undefined)?.prize;

/**
 * Marks the object a level file made with `achievement=1` (Mines' End's luckstone, Sokoban's bag
 * or amulet). ref: src/sp_lev.c create_object() (svc.context.achieveo.*_prize_oid)
 */
export function setPrize(ctx: Pick<Ctx, 'state'>, which: Prize, id: EntityId): void {
  const nh = (ctx.state.modData['nh'] ??= {}) as { prize?: PrizeIds };
  (nh.prize ??= {})[which] = id;
}

/**
 * An object comes into her inventory: the Amulet, the Candelabrum, the Bell, the Book and the two
 * prizes are achievements (the prize forgets its mark). ref: src/invent.c addinv_core1()
 */
export function addinvAchievements(ctx: Pick<Ctx, 'state'>, def: DefId, id: EntityId): void {
  const a = ITEM_ACH[def];
  if (a) recordAchievement(ctx, a);
  const p = prizes(ctx.state);
  if (!p) return;
  const which: Prize | null = p.mines === id ? 'mines' : p.soko === id ? 'soko' : null;
  if (!which) return;
  recordAchievement(ctx, which === 'mines' ? 'mine_prize' : 'soko_prize');
  delete p[which]; // done with the prize's id
  if (Object.keys(p).length === 0) delete (ctx.state.modData['nh'] as { prize?: PrizeIds }).prize;
}

/** Whether she has entered Sokoban. ref: src/insight.c sokoban_in_play() */
export const sokobanInPlay = (state: Readonly<GameState>): boolean => hasAchievement(state, 'soko');
