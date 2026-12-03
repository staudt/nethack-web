// m33: vanilla's game options as content reads them (a leaf: core only). The defs are in
// options.ts; the values live in core's GameState.options (absent = the def's default).
// ref: include/flag.h (struct flag, ParanoidConfirm() and the other Paranoid*() macros)
import type { DefId, GameState, Json, ObjectClass, Registry } from '@nh/core';

/** The vanilla option ids (5.0's names). */
export const OPT = {
  autopickup: 'nh:autopickup',
  pickupTypes: 'nh:pickup_types',
  pickupThrown: 'nh:pickup_thrown',
  pickupStolen: 'nh:pickup_stolen',
  droppedNopick: 'nh:dropped_nopick',
  pickupBurden: 'nh:pickup_burden',
  pileLimit: 'nh:pile_limit',
  autoopen: 'nh:autoopen',
  autounlock: 'nh:autounlock',
  autodig: 'nh:autodig',
  autoquiver: 'nh:autoquiver',
  fireassist: 'nh:fireassist',
  safePet: 'nh:safe_pet',
  safeWait: 'nh:safe_wait',
  confirm: 'nh:confirm',
  paranoid: 'nh:paranoid_confirmation',
  pushweapon: 'nh:pushweapon',
  travel: 'nh:travelcmd', // C's flags.travelcmd (the action is 'nh:travel')
  mentionWalls: 'nh:mention_walls',
  mentionDecor: 'nh:mention_decor',
  implicitUncursed: 'nh:implicit_uncursed',
  fruit: 'nh:fruit',
  pettype: 'nh:pettype',
  dogname: 'nh:dogname',
  catname: 'nh:catname',
  horsename: 'nh:horsename',
  pauper: 'nh:pauper',
  nudist: 'nh:nudist',
} as const satisfies Record<string, DefId>;

/** paranoid_confirmation's values (C's paranoia[] names). ref: src/options.c paranoia[] */
export type ParanoidBit =
  | 'Confirm'
  | 'quit'
  | 'die'
  | 'bones'
  | 'attack'
  | 'wand-break'
  | 'eat'
  | 'Were-change'
  | 'pray'
  | 'Remove'
  | 'swim'
  | 'trap'
  | 'Autoall';

/** autounlock's values. ref: include/flag.h AUTOUNLOCK_* */
export type AutounlockBit = 'untrap' | 'apply-key' | 'kick' | 'force';

/** Anything that can read an option: a Ctx, or the state with the registry. */
type OptReader = { option(id: DefId): Json };

/**
 * Option `id`'s value in `state` without a Ctx (offers, perception and naming code): the setting,
 * else the def's default. Read-only: the value is not a copy.
 */
export function optOf(state: Readonly<GameState>, defs: Registry, id: DefId): Json {
  return Object.hasOwn(state.options, id) ? (state.options[id] as Json) : defs.option(id).default;
}

/** A Ctx-like reader over the state and the registry (for code that has no Ctx). */
export const optReader = (state: Readonly<GameState>, defs: Registry): OptReader => ({
  option: (id) => optOf(state, defs, id),
});

/** A bool option's value. */
export const optBool = (ctx: OptReader, id: DefId): boolean => ctx.option(id) === true;

/** Whether set option `id` holds `value`. */
export function optHas(ctx: OptReader, id: DefId, value: string): boolean {
  const v = ctx.option(id);
  return Array.isArray(v) && v.includes(value);
}

/** ParanoidConfirm, ParanoidPray, ...: whether paranoid_confirmation has `bit`. */
export const paranoid = (ctx: OptReader, bit: ParanoidBit): boolean =>
  optHas(ctx, OPT.paranoid, bit);

/** `flags.autounlock & AUTOUNLOCK_*`. */
export const autounlockHas = (ctx: OptReader, bit: AutounlockBit): boolean =>
  optHas(ctx, OPT.autounlock, bit);

/** pickup_burden's values, in order: the index is C's encumbrance level. ref: include/hack.h UNENCUMBERED..OVERLOADED */
export const PICKUP_BURDENS = [
  'unencumbered',
  'burdened',
  'stressed',
  'strained',
  'overtaxed',
  'overloaded',
] as const;

/** `flags.pickup_burden`: the encumbrance level (MOD_ENCUMBER, Stressed, by default). */
export function pickupBurden(ctx: OptReader): number {
  const i = PICKUP_BURDENS.indexOf(ctx.option(OPT.pickupBurden) as (typeof PICKUP_BURDENS)[number]);
  return i < 0 ? 2 : i;
}

/** An object class's symbol, as pickup_types names it. ref: include/objclass.h def_oc_syms[] */
export const OC_SYM: Readonly<Record<ObjectClass, string>> = {
  coin: '$',
  amulet: '"',
  weapon: ')',
  armor: '[',
  food: '%',
  scroll: '?',
  spellbook: '+',
  potion: '!',
  ring: '=',
  wand: '/',
  tool: '(',
  gem: '*',
  rock: '`',
  ball: '0',
  chain: '_',
  venom: '.',
};
