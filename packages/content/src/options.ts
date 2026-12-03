// m33: vanilla's game options, registered through the public mod API like any def. 5.0's names,
// defaults, sections and descriptions; the values are read through opt.ts. Each is wired at its
// sites by the step that ports them (plan m33 Q4): the behaviour options in step 2, autopickup's
// family in step 3, the fruit and the new-game options in step 4, the quiver's in steps 5-7.
// ref: include/optlist.h; src/options.c paranoia[], initoptions_init()
import type { DefId, ModApi, OptionDef } from '@nh/core';
import { fruitChanged, normalizeFruit } from './fruitopt';
import { OPT, PICKUP_BURDENS } from './opt';

const BEHAVIOR = 'option.section.behavior';
const GENERAL = 'option.section.general';
const ADVANCED = 'option.section.advanced';

/** A def's label and help keys: `option.<id>` and `option.<id>.help`. */
const keys = (id: string): { labelKey: string; helpKey: string } => ({
  labelKey: `option.${id}`,
  helpKey: `option.${id}.help`,
});

const bool = (id: DefId, section: string, dflt: boolean): OptionDef => ({
  id,
  ...keys(id),
  section,
  kind: 'bool',
  default: dflt,
  when: 'game',
});

const choices = (id: string, values: readonly string[]): { value: string; labelKey: string }[] =>
  values.map((value) => ({ value, labelKey: `option.${id}.${value}` }));

/** ref: src/options.c def_inv_order[] as def_oc_syms[] symbols (the pickup_types menu) */
const PICKUP_CLASSES = [
  '$',
  '"',
  ')',
  '[',
  '%',
  '?',
  '+',
  '!',
  '=',
  '/',
  '(',
  '*',
  '`',
  '0',
  '_',
] as const;

/** ref: src/options.c paranoia[] (the interactive menu's order) */
const PARANOIA = [
  'Confirm',
  'quit',
  'die',
  'bones',
  'attack',
  'wand-break',
  'eat',
  'Were-change',
  'pray',
  'trap',
  'Autoall',
  'swim',
  'Remove',
];

/** ref: src/options.c unlocktypes[] */
const UNLOCK = ['untrap', 'apply-key', 'kick', 'force'];

/** ref: include/hack.h PL_PSIZ, PL_FSIZ (the buffers hold one more for the NUL) */
const PL_PSIZ = 63;
const PL_FSIZ = 32;

/** Vanilla's options in sheet order (sections first seen: Behavior, General, Advanced). */
export const OPTIONS: readonly OptionDef[] = [
  // Behavior
  bool(OPT.autopickup, BEHAVIOR, false),
  {
    id: OPT.pickupTypes,
    ...keys(OPT.pickupTypes),
    section: BEHAVIOR,
    kind: 'set',
    // the labels are the class names; none chosen = all classes (C's empty pickup_types)
    choices: PICKUP_CLASSES.map((value, i) => ({
      value,
      labelKey: `option.nh:pickup_types.${i}`,
    })),
    default: [],
    when: 'game',
  },
  bool(OPT.pickupThrown, BEHAVIOR, true),
  bool(OPT.pickupStolen, BEHAVIOR, true),
  bool(OPT.droppedNopick, BEHAVIOR, true),
  bool(OPT.autoopen, BEHAVIOR, true),
  {
    id: OPT.autounlock,
    ...keys(OPT.autounlock),
    section: BEHAVIOR,
    kind: 'set',
    choices: choices(OPT.autounlock, UNLOCK),
    default: ['apply-key'],
    when: 'game',
  },
  bool(OPT.autodig, BEHAVIOR, false),
  bool(OPT.autoquiver, BEHAVIOR, false),
  bool(OPT.fireassist, BEHAVIOR, true),
  bool(OPT.pushweapon, BEHAVIOR, false),
  // General
  {
    id: OPT.fruit,
    ...keys(OPT.fruit),
    section: GENERAL,
    kind: 'text',
    maxLength: PL_FSIZ - 1,
    default: 'slime mold',
    when: 'game',
    // fruitopt.ts: the name tidied, then fruitadd() (step 4)
    normalize: normalizeFruit,
    changed: fruitChanged,
  },
  // Advanced
  bool(OPT.confirm, ADVANCED, true),
  {
    id: OPT.paranoid,
    ...keys(OPT.paranoid),
    section: ADVANCED,
    kind: 'set',
    choices: choices(OPT.paranoid, PARANOIA),
    // ref: src/options.c initoptions_init(): PARANOID_PRAY | PARANOID_SWIM | PARANOID_TRAP
    default: ['pray', 'swim', 'trap'],
    when: 'game',
  },
  bool(OPT.safePet, ADVANCED, true),
  bool(OPT.safeWait, ADVANCED, true),
  {
    id: OPT.pickupBurden,
    ...keys(OPT.pickupBurden),
    section: ADVANCED,
    kind: 'choice',
    choices: choices(OPT.pickupBurden, PICKUP_BURDENS),
    default: 'stressed', // MOD_ENCUMBER
    when: 'game',
  },
  {
    id: OPT.pileLimit,
    ...keys(OPT.pileLimit),
    section: ADVANCED,
    kind: 'int',
    min: 0, // 0: no limit
    max: 999,
    default: 5, // PILE_LIMIT_DFLT
    when: 'game',
  },
  bool(OPT.travel, ADVANCED, true),
  bool(OPT.mentionWalls, ADVANCED, false),
  bool(OPT.mentionDecor, ADVANCED, false),
  bool(OPT.implicitUncursed, ADVANCED, true),
  // new game only (C's set_gameview / set_in_config)
  {
    id: OPT.pettype,
    ...keys(OPT.pettype),
    section: ADVANCED,
    kind: 'choice',
    // 'random': C's unset preferred_pet (the role's or a coin flip)
    choices: choices(OPT.pettype, ['random', 'cat', 'dog', 'horse', 'none']),
    default: 'random',
    when: 'new',
  },
  ...[OPT.dogname, OPT.catname, OPT.horsename].map((id: DefId): OptionDef => ({
    id,
    ...keys(id),
    section: ADVANCED,
    kind: 'text',
    maxLength: PL_PSIZ - 1,
    default: '',
    when: 'new',
  })),
  { ...bool(OPT.pauper, ADVANCED, false), when: 'new' },
  { ...bool(OPT.nudist, ADVANCED, false), when: 'new' },
];

export function registerOptions(api: ModApi): void {
  for (const o of OPTIONS) api.defineOption(o);
}
