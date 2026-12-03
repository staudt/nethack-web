// m33: the named fruits. A slime mold carries its fruit's id in `item.spe` (C's obj->spe); the
// game keeps the names by id (C's ffruit chain) and the current fruit's id (C's
// context.current_fruit) in `modData.nh.fruits`, written only once a fruit other than the default
// is named (plan m33 Q11): absent, the chain is the default "slime mold" as fruit 1. The fruit
// option's rules (the name's checks, the message) are fruitopt.ts's; this module is a leaf (core
// and the makesingular() leaf only), so naming, eating and the bones rules can read it.
// ref: src/objnam.c fruit_from_indx(), fruit_from_name(); src/options.c fruitadd()
import type { Ctx, GameState } from '@nh/core';
import { OPT } from './opt';
import { makesingular } from './singular';

export const SLIME_MOLD = 'nh:slime_mold';

/** The fruit option's default (C's `"slime mold"` before initoptions() names it). */
export const DEFAULT_FRUIT = 'slime mold';

/** A named fruit. ref: include/decl.h struct fruit */
export interface Fruit {
  fid: number;
  name: string;
}

/** The chain (newest first, as C inserts at the start) and the current fruit's id. */
interface FruitState {
  cur: number;
  chain: Fruit[];
}

/** ref: src/options.c fruitadd(): "Maximum number of named fruits is 127" */
const MAX_FRUITS = 127;

const DEFAULT_STATE: Readonly<FruitState> = { cur: 1, chain: [{ fid: 1, name: DEFAULT_FRUIT }] };

const fruitsOf = (state: Readonly<GameState>): Readonly<FruitState> =>
  (state.modData['nh'] as { fruits?: FruitState } | undefined)?.fruits ?? DEFAULT_STATE;

/** The writable record, made from the default the first time. */
function fruitsW(ctx: Pick<Ctx, 'state'>): FruitState {
  const nh = (ctx.state.modData['nh'] ??= {}) as { fruits?: FruitState };
  return (nh.fruits ??= {
    cur: DEFAULT_STATE.cur,
    chain: DEFAULT_STATE.chain.map((f) => ({ ...f })),
  });
}

/** The named fruits, newest first. */
export const fruitChain = (state: Readonly<GameState>): readonly Fruit[] => fruitsOf(state).chain;

/** The id a new slime mold gets (C's context.current_fruit). */
export const currentFruit = (state: Readonly<GameState>): number => fruitsOf(state).cur;

/** The fruit with id `fid`, or null. ref: src/objnam.c fruit_from_indx() */
export function fruitFromIndx(state: Readonly<GameState>, fid: number): Fruit | null {
  return fruitsOf(state).chain.find((f) => f.fid === fid) ?? null;
}

/**
 * The fruit named `fname` (case-sensitive): an exact match; unless `exact`, else the longest
 * name that is a whole-word prefix of it; then the singular of `fname` exactly; unless `exact`,
 * the singular of `fname` cut after a word past a fruit name's length. `highest`: the largest id
 * in the chain (only meaningful when nothing matched). ref: src/objnam.c fruit_from_name()
 */
export function fruitFromName(
  state: Readonly<GameState>,
  fname: string,
  exact: boolean,
): { f: Fruit | null; highest: number } {
  const chain = fruitsOf(state).chain;
  let highest = 0;
  // first try for an exact match
  for (const f of chain) {
    if (f.name === fname) return { f, highest };
    highest = Math.max(highest, f.fid);
  }
  let found: Fruit | null = null;
  // didn't match as-is; if caller is willing to accept a prefix match, try to find one; we
  // want to find the longest prefix that matches, not the first
  if (!exact) {
    for (const f of chain) {
      const k = f.name.length;
      if (
        fname.startsWith(f.name) &&
        (fname.length === k || fname[k] === ' ') &&
        (!found || k > found.name.length)
      )
        found = f;
    }
  }
  // if we still don't have a match, try singularizing the target
  if (!found) {
    const alt = makesingular(fname);
    found = chain.find((f) => f.name === alt) ?? null;
  }
  if (!found && !exact) {
    const fnameK = fname.length; // length of assumed plural fname
    for (const f of chain) {
      const k = f.name.length;
      const p = fnameK >= k ? fname.indexOf(' ', k) : -1;
      if (p < 0) continue;
      // truncate at 1st space past length of f->fname
      const alt = makesingular(fname.slice(0, p));
      if (f.name === alt && (!found || alt.length > found.name.length)) found = f;
    }
  }
  return { f: found, highest };
}

/**
 * A slime mold's fruit: its id when the chain has it, else the current fruit (the port's slime
 * molds made without mksobj_init(), like C's virtual ones, have none).
 */
export function fruitOf(state: Readonly<GameState>, spe: number): number {
  return fruitFromIndx(state, spe) ? spe : currentFruit(state);
}

/**
 * A slime mold's name: its fruit's (C impossible()s "Bad fruit #%d?" and says "fruit" for an id
 * the chain lacks; the port's virtual slime molds, which C gives the current fruit, have none, so
 * they read as the current fruit).
 */
export function fruitName(state: Readonly<GameState>, fid: number): string {
  return fruitFromIndx(state, fruitOf(state, fid))?.name ?? DEFAULT_FRUIT;
}

/**
 * Adds fruit `name` to the chain unless it is there (a prefix match counts, as C) and returns its
 * id; with 127 named already, a random one of them (C's rnd(127)). `user`: the player named it
 * (the option, already checked by fruitopt.ts): it becomes the current fruit, and `replace` (the
 * current fruit while none has been made since it was named) is renamed in place instead of a
 * new one being added. Otherwise the name comes from a bones level. ref: src/options.c fruitadd()
 */
export function fruitadd(
  ctx: Pick<Ctx, 'state' | 'rng'>,
  name: string,
  opts: { user?: boolean; replace?: number } = {},
): number {
  const user = opts.user === true;
  const st = fruitsOf(ctx.state);
  const repl = user && opts.replace !== undefined ? fruitFromIndx(ctx.state, opts.replace) : null;
  if (repl) {
    const w = fruitsW(ctx);
    const f = w.chain.find((x) => x.fid === repl.fid);
    if (f) f.name = name;
    w.cur = repl.fid;
    return repl.fid;
  }
  const { f, highest } = fruitFromName(ctx.state, name, false);
  if (f) {
    if (user && st.cur !== f.fid) fruitsW(ctx).cur = f.fid;
    return f.fid;
  }
  // If adding another fruit would overflow, use a random fruit instead; current_fruit remains
  if (highest >= MAX_FRUITS) return ctx.rng.rnd(MAX_FRUITS);
  const w = fruitsW(ctx);
  const fid = highest + 1;
  w.chain.unshift({ fid, name });
  if (user) w.cur = fid;
  return fid;
}

/**
 * The current fruit's name for its juice and the like (C's pl_fruit, the fruit option): the part
 * after " of " ("slice of pizza" -> "pizza"), singular. The messages add " juice" or the plural.
 * ref: src/objnam.c fruitname()
 */
export function fruitname(ctx: Pick<Ctx, 'option'>): string {
  const pl = String(ctx.option(OPT.fruit));
  const i = pl.toLowerCase().indexOf(' of '); // strstri()
  return makesingular(i >= 0 ? pl.slice(i + 4) : pl);
}
