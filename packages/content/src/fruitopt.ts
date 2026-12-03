// m33: the fruit option's rules. Its value is C's pl_fruit (the current fruit's name): a name is
// tidied as it is set (normalizeFruit()), then fruitadd()'s checks run when it changes in play
// (fruitChanged()) or at new game (initFruit()): made singular, and a name that could pass for
// another food ("apple", "tin of spinach", "newt corpse", "cursed ...", a number) becomes
// "candied ..."; the option is then rewritten to the name kept, as C rewrites pl_fruit.
// ref: src/options.c optfn_fruit(), fruitadd(), initoptions_finish() (fruitadd(pl_fruit))
import type { Ctx, Json, ModApi } from '@nh/core';
import { sortedEntities } from '@nh/core';
import {
  DEFAULT_FRUIT,
  SLIME_MOLD,
  currentFruit,
  fruitadd,
  fruitFromIndx,
  fruitFromName,
  fruitOf,
} from './fruit';
import { messagesEn } from './messages.en';
import { nameToMonplus } from './mondata';
import { mungspaces, wishNames } from './objnam_read';
import { OPT } from './opt';
import { makesingular } from './singular';

/** ref: include/hack.h PL_FSIZ (the buffer holds one more for the NUL) */
const FRUIT_MAX = 31;

/** ref: src/options.c optfn_fruit(): "Doing that so many times isn't very fruitful." */
const FRUITFUL_LIMIT = 100;

/**
 * The fruit option's value as it is kept: spaces trimmed and condensed (mungspaces()), control
 * characters gone (sanitize_name()), and an empty name the default (C's `!fruit`). A leading
 * '@', '=' or '{' is dropped too: the port's message params read those as a key, a proper name
 * or a message (DEVIATIONS "Options"). ref: src/options.c optfn_fruit()
 */
export function normalizeFruit(v: Json): Json | null {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const s = mungspaces(mungspaces(v.replace(/[\u0000-\u001f\u007f]/g, ' ')).replace(/^[@={]+/, ''));
  return s === '' ? DEFAULT_FRUIT : s;
}

/**
 * The name fruitadd() keeps for a fruit the player names: singular, and "candied " before a name
 * that is another food's (a glob's after its size word), all digits up to a space, starts with
 * a BUC word or "partly eaten ", is a tin of spinach or of a monster, "empty tin", a glob, or a
 * monster's corpse or egg. The foods' names are the objects' as C has them in play, where the
 * slime mold is called "fruit" (initoptions_finish()); at new game (`initial`) C has not set up
 * the object classes yet (init_objects() runs later), so no food name counts.
 * ref: src/options.c fruitadd() (user_specified)
 */
export function userFruitName(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  str: string,
  initial = false,
): string {
  const pl = makesingular(str).slice(0, FRUIT_MAX);
  // disallow naming after other foods (since it'd be impossible to tell the difference); globs
  // might have a size prefix which needs to be skipped in order to match the object type name
  const globpfx = ['small ', 'large ', 'medium ', 'very large '].find((p) => pl.startsWith(p));
  const g = globpfx?.length ?? 0;
  const found =
    !initial &&
    ctx.defs.objects.some((d) => {
      if (d.class !== 'food') return false;
      const n = d.id === SLIME_MOLD ? 'fruit' : messagesEn[d.nameKey];
      return n !== undefined && (n === pl || (g > 0 && n === pl.slice(g)));
    });
  const numeric = !found && /^\d*(?: |$)/.test(pl);
  const isMon = (s: string): boolean =>
    nameToMonplus(wishNames(ctx.state, ctx.defs, messagesEn).monsters, s) !== null;
  // these checks for applying food attributes to actual items are case sensitive
  if (
    found ||
    numeric ||
    pl.startsWith('cursed ') ||
    pl.startsWith('uncursed ') ||
    pl.startsWith('blessed ') ||
    pl.startsWith('partly eaten ') ||
    (pl.startsWith('tin of ') && (pl.slice(7) === 'spinach' || isMon(pl.slice(7)))) ||
    pl === 'empty tin' ||
    pl === 'glob' ||
    (g > 0 && pl.slice(g) === 'glob') ||
    ((pl.endsWith(' corpse') || pl.endsWith(' egg')) && isMon(pl))
  )
    return `candied ${pl}`.slice(0, FRUIT_MAX);
  return pl;
}

/**
 * Whether a slime mold of the current fruit exists (C's flags.made_fruit: one has been made
 * since the fruit was named). The port looks for one instead of keeping the flag: a fruit
 * nothing carries can be renamed in place either way.
 */
function madeFruit(ctx: Pick<Ctx, 'state'>): boolean {
  const cur = currentFruit(ctx.state);
  return sortedEntities(ctx.state).some(
    (e) =>
      e.def === SLIME_MOLD && e.c.item !== undefined && fruitOf(ctx.state, e.c.item.spe) === cur,
  );
}

/** Set while the rules rewrite the option, so the rewrite does not run them again. */
let rewriting = false;

function rewrite(ctx: Ctx, value: string): void {
  if (ctx.option(OPT.fruit) === value) return;
  rewriting = true;
  try {
    ctx.setOption(OPT.fruit, value);
  } finally {
    rewriting = false;
  }
}

/**
 * The fruit option changed in play: the name joins the chain (or renames the current fruit when
 * no slime mold of it exists) and becomes the current fruit; "Fruit is now "kumquat"." With 100
 * named fruits and the current one in use, "Doing that so many times isn't very fruitful." and
 * the option goes back. ref: src/options.c optfn_fruit() (!opt_initial), fruitadd()
 */
export function fruitChanged(ctx: Ctx, value: Json, old: Json): void {
  if (rewriting || typeof value !== 'string') return;
  // count number of named fruits; if 'op' is found among them, then the count doesn't matter
  // because we won't be adding it
  const { f, highest } = fruitFromName(ctx.state, value, false);
  let forig: number | undefined;
  if (!f) {
    if (!madeFruit(ctx)) forig = fruitFromIndx(ctx.state, currentFruit(ctx.state))?.fid;
    if (forig === undefined && highest >= FRUITFUL_LIMIT) {
      ctx.emit({ type: 'msg', key: 'fruit.not_fruitful' });
      if (typeof old === 'string') rewrite(ctx, old);
      return;
    }
  }
  const name = userFruitName(ctx, value);
  // if 'forig' is set, we replace it rather than add a new fruit; it can only be set if no
  // fruits have been created since the previous name was put in place
  fruitadd(ctx, name, forig !== undefined ? { user: true, replace: forig } : { user: true });
  rewrite(ctx, name);
  ctx.emit({ type: 'msg', key: 'fruit.now', params: { fruit: name } });
}

/**
 * At new game the fruit option names fruit 1 (C's initoptions_finish() fruitadd(pl_fruit)); the
 * default leaves the chain unwritten.
 */
export function initFruit(ctx: Ctx): void {
  const v = ctx.option(OPT.fruit);
  if (typeof v !== 'string' || v === DEFAULT_FRUIT) return;
  const name = userFruitName(ctx, v, true);
  if (name !== DEFAULT_FRUIT) fruitadd(ctx, name, { user: true, replace: 1 });
  rewrite(ctx, name);
}

export function registerFruit(api: ModApi): void {
  api.on('newGame', (ctx) => initFruit(ctx));
}
