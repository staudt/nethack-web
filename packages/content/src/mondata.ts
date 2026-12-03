// Monster data predicates. ref: include/mondata.h
import type { Ctx, DefId, Entity, MonsterDef } from '@nh/core';
import { golemhp, isGolem } from './golem';

/** ref: include/mondata.h bigmonst(): MZ_LARGE and bigger. */
export function isBig(def: MonsterDef): boolean {
  return def.size === 'large' || def.size === 'huge' || def.size === 'gigantic';
}

/** ref: include/mondata.h weirdnonliving(): golems and vortices */
export const weirdnonliving = (def: MonsterDef): boolean =>
  def.glyph.ch === "'" || def.glyph.ch === 'v';

/** ref: include/mondata.h nonliving(): undead, manes, golems and vortices. */
export function nonliving(def: MonsterDef): boolean {
  return def.flags.includes('undead') || def.id === 'nh:manes' || weirdnonliving(def);
}

/** ref: include/mondata.h vegetarian(): vegan() or a pudding but the black one */
export function vegetarian(def: MonsterDef): boolean {
  if (vegan(def)) return true;
  return def.glyph.ch === 'P' && def.id !== 'nh:black_pudding';
}

/** A monster type's name as the player types it (lower case). */
export interface MonName {
  id: DefId;
  name: string;
  /** The gender a gendered name gives ("gnome lady"); none for the neutral or only name. */
  gender?: 'male' | 'female';
}

/**
 * The monster type a typed name starts with, and the text after the matched part. The longest
 * name that is the whole string, or is followed by a space, "s", "'", "'s" or "es", wins; an
 * exact match ends the search. "a "/"an "/"the " are skipped and "-ies"/"-ves"/"vortices" plurals
 * are folded first. `names` is in registry order, lower case (see objnam_read.ts wishNames()).
 * `gender` is the gender a gendered name gave (gender_name_var).
 * ref: src/mondata.c name_to_monplus(), without the alternate spellings table and rank titles
 * (title_to_mon())
 */
export function nameToMonplus(
  names: readonly MonName[],
  input: string,
): { mon: DefId; rest: string; gender?: 'male' | 'female' } | null {
  const lower = input.toLowerCase();
  const art = /^(a|an|the) /.exec(lower)?.[0] ?? '';
  let str = lower.slice(art.length);
  const vort = str.indexOf('vortices');
  if (vort >= 0) str = str.slice(0, vort + 4) + 'ex' + str.slice(vort + 8);
  else if (str.length > 3 && str.endsWith('ies') && !(str.length >= 7 && str.endsWith('zombies')))
    str = str.slice(0, -3) + 'y';
  else if (str.length > 3 && str.endsWith('ves')) str = str.slice(0, -3) + 'f';
  let best: MonName | null = null;
  let len = 0;
  for (const m of names) {
    const n = m.name.length;
    if (n <= len || n === 0 || !str.startsWith(m.name)) continue;
    if (n === str.length) {
      best = m;
      len = n;
      break; // exact match
    }
    const after = str.slice(n);
    if (
      after[0] === ' ' ||
      after === 's' ||
      after.startsWith('s ') ||
      after === "'" ||
      after.startsWith("' ") ||
      after === "'s" ||
      after.startsWith("'s ") ||
      after === 'es' ||
      after.startsWith('es ')
    ) {
      best = m;
      len = n;
    }
  }
  if (!best) return null;
  const rest = input.slice(art.length + len);
  return best.gender ? { mon: best.id, rest, gender: best.gender } : { mon: best.id, rest };
}

/** ref: src/mondata.c name_to_mon(): the monster type a typed name starts with, or null */
export const nameToMon = (names: readonly MonName[], input: string): DefId | null =>
  nameToMonplus(names, input)?.mon ?? null;

// ---------------------------------------------------------------------------------------------
// body predicates (ref: include/mondata.h), used for monsters and for the polymorphed hero's form

const has = (def: MonsterDef, f: string): boolean => def.flags.includes(f);

/** ref: include/monflag.h MZ_TINY..MZ_GIGANTIC: the msize numbers (MZ_HUMAN is MZ_MEDIUM) */
const MSIZE: Readonly<Record<MonsterDef['size'], number>> = {
  tiny: 0,
  small: 1,
  medium: 2,
  large: 3,
  huge: 4,
  gigantic: 7,
};
/** ref: include/mondata.h ptr->msize */
export const msize = (def: MonsterDef): number => MSIZE[def.size];
/** ref: include/monflag.h MZ_SMALL */
export const MZ_SMALL = 1;
/** ref: include/monflag.h MZ_HUMAN */
export const MZ_HUMAN = 2;
/** ref: include/monflag.h MZ_HUGE */
export const MZ_HUGE = 4;
/** ref: include/weight.h WT_HUMAN */
export const WT_HUMAN = 1450;

/** ref: include/mondata.h verysmall() */
export const verysmall = (def: MonsterDef): boolean => def.size === 'tiny';
/** ref: include/mondata.h noncorporeal(): S_GHOST */
export const noncorporeal = (def: MonsterDef): boolean => def.glyph.ch === ' ';
/** ref: include/mondata.h is_whirly(): vortices and the air elemental */
export const isWhirlyDef = (def: MonsterDef): boolean =>
  def.glyph.ch === 'v' || def.id === 'nh:air_elemental';
const smallOrUnder = (def: MonsterDef): boolean => def.size === 'tiny' || def.size === 'small';

/** ref: include/mondata.h nolimbs(): M1_NOLIMBS (which has the M1_NOHANDS and M1_NOHEAD bits) */
export const nolimbs = (def: MonsterDef): boolean => has(def, 'nolimbs');
/** ref: include/mondata.h nohands(): M1_NOHANDS, also set by M1_NOLIMBS */
export const nohands = (def: MonsterDef): boolean => has(def, 'nohands') || nolimbs(def);
/** ref: include/mondata.h has_head(): no M1_NOHEAD bit (M1_NOLIMBS has it) */
export const hasHead = (def: MonsterDef): boolean => !has(def, 'nohead') && !nolimbs(def);
/**
 * Whether the form can blow into a horn or flute: a silent or buzzing one that is breathless,
 * very small, headless or an eel cannot (a strangled hero is the caller's). ref: src/mondata.c
 * can_blow()
 */
export const canBlowDef = (def: MonsterDef): boolean =>
  !(
    (def.sound === 'silent' || def.sound === 'buzz') &&
    (def.flags.includes('breathless') || verysmall(def) || !hasHead(def) || def.glyph.ch === ';')
  );
/** ref: include/mondata.h notake() */
export const notake = (def: MonsterDef): boolean => has(def, 'notake');
/** ref: include/mondata.h cantwield(): nohands or verysmall */
export const cantwield = (def: MonsterDef): boolean => nohands(def) || verysmall(def);
/** ref: include/mondata.h slithy() */
export const slithy = (def: MonsterDef): boolean => has(def, 'slithy');
/** ref: include/mondata.h humanoid() */
export const humanoid = (def: MonsterDef): boolean => has(def, 'humanoid');
/** ref: include/mondata.h strongmonst() */
export const strongmonst = (def: MonsterDef): boolean => has(def, 'strong');
/** ref: include/mondata.h throws_rocks(): M2_ROCKTHROW (the giants) */
export const throwsRocks = (def: Readonly<MonsterDef>): boolean => def.flags.includes('rockthrow');
/** ref: include/mondata.h is_giant(): M2_GIANT */
export const isGiant = (def: Readonly<MonsterDef>): boolean => def.flags.includes('giant');
/** ref: include/mondata.h passes_walls(): M1_WALLWALK */
export const passesWalls = (def: Readonly<MonsterDef>): boolean => def.flags.includes('wallwalk');
/** ref: include/mondata.h is_flyer() */
export const isFlyer = (def: MonsterDef): boolean => has(def, 'fly');
/** ref: include/mondata.h is_clinger() */
export const isClinger = (def: MonsterDef): boolean => has(def, 'cling');
/** ref: include/mondata.h carnivorous(): M1_CARNIVORE (M1_OMNIVORE has it) */
export const carnivorous = (def: MonsterDef): boolean =>
  has(def, 'carnivore') || has(def, 'omnivore');
/** ref: include/mondata.h herbivorous(): M1_HERBIVORE (M1_OMNIVORE has it) */
export const herbivorous = (def: MonsterDef): boolean =>
  has(def, 'herbivore') || has(def, 'omnivore');

/**
 * ref: include/mondata.h vegan(): blobs, jellies, fungi, vortices, lights, elementals but the
 * stalker, golems but flesh and leather ones, noncorporeal monsters
 */
export function vegan(def: MonsterDef): boolean {
  const ch = def.glyph.ch;
  if ('bjFvy '.includes(ch)) return true;
  if (ch === "'") return def.id !== 'nh:flesh_golem' && def.id !== 'nh:leather_golem';
  return ch === 'E' && def.id !== 'nh:stalker';
}

/** ref: src/mondata.c sliparm(): whirly, small or under, or noncorporeal */
export const sliparm = (def: MonsterDef): boolean =>
  isWhirlyDef(def) || smallOrUnder(def) || noncorporeal(def);

/** ref: src/mondata.c breakarm(): creatures that break out of armor */
export const breakarm = (def: MonsterDef): boolean =>
  !sliparm(def) &&
  (isBig(def) ||
    (!smallOrUnder(def) && !humanoid(def)) ||
    def.id === 'nh:marilith' ||
    def.id === 'nh:winged_gargoyle');

/** ref: include/mondata.h cantweararm(): breakarm() or sliparm() */
export const cantweararm = (def: MonsterDef): boolean => breakarm(def) || sliparm(def);

const HORNED: readonly string[] = [
  'nh:horned_devil',
  'nh:minotaur',
  'nh:asmodeus',
  'nh:balrog',
  'nh:white_unicorn',
  'nh:gray_unicorn',
  'nh:black_unicorn',
  'nh:ki_rin',
];
/** ref: src/mondata.c num_horns(): 1 for the unicorns and the ki-rin, 2 for the others */
export const numHorns = (def: MonsterDef): number =>
  !HORNED.includes(def.id) ? 0 : def.glyph.ch === 'u' || def.id === 'nh:ki_rin' ? 1 : 2;
/** ref: include/mondata.h has_horns() */
export const hasHorns = (def: MonsterDef): boolean => numHorns(def) > 0;

/** ref: include/mondata.h is_unicorn(): S_UNICORN && likes_gems() (the three unicorns) */
export const isUnicorn = (def: MonsterDef): boolean =>
  def.glyph.ch === 'u' && def.flags.includes('jewels');

/**
 * The player monsters PM_ARCHEOLOGIST .. PM_WIZARD in C's order (the roles' kinds; PM_VALKYRIE
 * has no row here: its id is the hero's role's, DEVIATIONS.md "The Valley of the Dead (m17)").
 * ref: include/monsters.h
 */
export const MPLAYERS: readonly DefId[] = [
  'nh:archeologist',
  'nh:barbarian',
  'nh:caveman',
  'nh:healer',
  'nh:knight',
  'nh:monk',
  'nh:cleric',
  'nh:ranger',
  'nh:rogue',
  'nh:samurai',
  'nh:tourist',
  'nh:valkyrie',
  'nh:wizard',
];

/** The Riders: Death, Pestilence and Famine (C's PM_DEATH, PM_PESTILENCE, PM_FAMINE). */
export const DEATH: DefId = 'nh:death';
export const PESTILENCE: DefId = 'nh:pestilence';
export const FAMINE: DefId = 'nh:famine';
export const RIDERS: readonly DefId[] = [DEATH, PESTILENCE, FAMINE];

/** ref: include/mondata.h is_rider() */
export const isRider = (def: { id: DefId } | string | undefined | null): boolean =>
  def !== undefined &&
  def !== null &&
  RIDERS.includes((typeof def === 'string' ? def : def.id) as DefId);

/** ref: include/mondata.h is_mplayer(): PM_ARCHEOLOGIST .. PM_WIZARD */
export const isMplayer = (def: { id: DefId }): boolean => MPLAYERS.includes(def.id);

/**
 * A row C keeps past SPECIAL_PM, which random picks (`rn1(SPECIAL_PM - LOW_PM, LOW_PM)`) never
 * reach: the player monsters and the quest's leaders, nemeses and guardians (with the ninja).
 * The rows' own sounds name the quest's (role_init() changes no guardian's and only gives
 * another row's sound to a row that has one of them). ref: include/permonst.h SPECIAL_PM
 */
export const isSpecialPm = (def: MonsterDef): boolean => isMplayer(def) || isQuestPm(def);

/** The quest's own rows (leaders, nemeses, guardians, the ninja): see isSpecialPm(). */
export const isQuestPm = (def: MonsterDef): boolean =>
  def.sound === 'leader' ||
  def.sound === 'nemesis' ||
  def.sound === 'guardian' ||
  def.id === 'nh:ninja';

/**
 * A monster drawn with an uppercase letter, as the Rogue level prefers them: C's
 * `isupper((int) monsym(ptr))`. ref: src/makemon.c rndmonst_adj()
 */
export const upperSym = (ch: string): boolean => ch >= 'A' && ch <= 'Z';

/** ref: include/obj.h WrappingAllowed() */
export const wrappingAllowed = (def: MonsterDef): boolean =>
  humanoid(def) &&
  def.size !== 'tiny' &&
  def.size !== 'gigantic' &&
  !noncorporeal(def) &&
  def.glyph.ch !== 'C' &&
  def.id !== 'nh:winged_gargoyle' &&
  def.id !== 'nh:marilith';

/** ref: include/mondata.h amorphous(): M1_AMORPHOUS */
export const amorphous = (def: MonsterDef): boolean => has(def, 'amorphous');

/**
 * True if the monster type is especially affected by silver weapons: were creatures (both
 * forms), vampires, demons, the shade and the imps but the tengu. mon_hates_silver() adds
 * vampire shapeshifters, which do not exist yet, so it is this test on the monster's def.
 * ref: src/mondata.c hates_silver(), mon_hates_silver()
 */
export const hatesSilver = (def: MonsterDef): boolean =>
  has(def, 'were') ||
  def.glyph.ch === 'V' ||
  has(def, 'demon') ||
  def.id === 'nh:shade' ||
  (def.glyph.ch === 'i' && def.id !== 'nh:tengu');

/** ref: include/mondata.h is_bat(): the bat, giant bat and vampire bat */
export const isBat = (def: MonsterDef): boolean =>
  def.id === 'nh:bat' || def.id === 'nh:giant_bat' || def.id === 'nh:vampire_bat';

/**
 * The monster has a sense of smell: not golems, spheres, jellies, puddings, blobs, vortices,
 * elementals, fungi or lights. ref: src/mondata.c olfaction()
 */
export const olfaction = (def: MonsterDef): boolean => !"'ejPbvEFy".includes(def.glyph.ch);

/** ref: include/mondata.h is_swimmer(): M1_SWIM */
export const isSwimmer = (def: MonsterDef): boolean => has(def, 'swim');
/** ref: include/mondata.h is_floater(): M1_FLOAT */
export const isFloater = (def: MonsterDef): boolean => has(def, 'float');
/** ref: include/mondata.h amphibious(): M1_AMPHIBIOUS */
export const amphibiousMon = (def: MonsterDef): boolean => has(def, 'amphibious');
/** ref: include/mondata.h breathless(): M1_BREATHLESS */
export const breathlessMon = (def: MonsterDef): boolean => has(def, 'breathless');
/** ref: include/mondata.h cant_drown(): a swimmer, amphibious or breathless */
export const cantDrown = (def: MonsterDef): boolean =>
  isSwimmer(def) || amphibiousMon(def) || breathlessMon(def);
/** ref: include/mondata.h likes_lava(): fire elementals and salamanders */
export const likesLava = (def: MonsterDef): boolean =>
  def.id === 'nh:fire_elemental' || def.id === 'nh:salamander';
/** ref: include/mondata.h likes_fire(): the fire vortex, the flaming sphere, likes_lava() */
export const likesFire = (def: MonsterDef): boolean =>
  def.id === 'nh:fire_vortex' || def.id === 'nh:flaming_sphere' || likesLava(def);
/** The S_EEL class (';'): the sea monsters. ref: include/defsym.h S_EEL */
export const isEel = (def: MonsterDef): boolean => def.glyph.ch === ';';

/**
 * ref: include/mondata.h sticks(): a monster that holds what it hits (a sticky touch, a wrap
 * that isn't an engulf, a hug)
 */
export const sticks = (def: MonsterDef): boolean =>
  def.attacks.some(
    (a) => a.ad === 'stck' || (a.ad === 'wrap' && !def.attacks.some((b) => b.at === 'engulf')),
  ) || def.attacks.some((a) => a.at === 'hug');

/** ref: include/mondata.h is_demon(): M2_DEMON */
export const isDemon = (def: MonsterDef): boolean => def.flags.includes('demon');
/** ref: include/mondata.h is_undead(): M2_UNDEAD */
export const isUndead = (def: MonsterDef): boolean => def.flags.includes('undead');

/**
 * Blessed weapons do it extra damage: undead or demons (no vampshifters).
 * ref: include/mondata.h mon_hates_blessings()
 */
export const hatesBlessings = (def: MonsterDef): boolean =>
  def.flags.includes('undead') || def.flags.includes('demon');
/** ref: include/mondata.h is_lord(): M2_LORD */
export const isLord = (def: MonsterDef): boolean => def.flags.includes('lord');
/** ref: include/mondata.h is_prince(): M2_PRINCE */
export const isPrince = (def: MonsterDef): boolean => def.flags.includes('prince');
/** ref: include/mondata.h is_dlord(): a demon lord (Juiblex, Yeenoghu) */
export const isDlord = (def: MonsterDef): boolean => isDemon(def) && isLord(def);
/** ref: include/mondata.h is_dprince(): a demon prince (Orcus ... Demogorgon) */
export const isDprince = (def: MonsterDef): boolean => isDemon(def) && isPrince(def);

/**
 * Wants one of the invocation items, the Amulet or the quest artifact (any M3_WANTS* flag).
 * ref: include/mondata.h is_covetous() (M3_COVETOUS)
 */
export const isCovetous = (def: MonsterDef): boolean =>
  def.flags.some((f) => f.startsWith('wants') || f === 'covetous');

/**
 * Has the M3_WANTS* flag `flag` ('wantsbook'...): the Wizard's M3_COVETOUS (the converter keeps
 * C's name) is all of them. ref: include/monflag.h M3_COVETOUS, M3_WANTSALL
 */
export const wants = (def: MonsterDef, flag: string): boolean =>
  def.flags.includes(flag) || def.flags.includes('covetous');
/** ref: include/mondata.h is_ndemon(): a demon that is neither a lord nor a prince */
export const isNdemon = (def: MonsterDef): boolean =>
  isDemon(def) && !isLord(def) && !isPrince(def);

/**
 * The hit points a monster loses to level drain (or a drainer gains): d8, but a golem's
 * golemhp() / its level, 4 + rnd(4) above level 49, 4 + rn2(5) for an adult dragon, and rnd(4)
 * for a level 0 monster (the d8 is drawn first in every case). The hero's form: upoly.ts
 * monhpPerLvl(). ref: src/makemon.c monhp_per_lvl()
 */
export function monhpPerLvlMon(ctx: Pick<Ctx, 'rng' | 'defs'>, mon: Entity): number {
  const ptr = ctx.defs.monster(mon.def);
  let hp = ctx.rng.rnd(8); // default is d8
  // like newmonhp, but home elementals are ignored, riders use normal d8
  if (isGolem(ptr)) {
    // draining usually won't be applicable for these critters
    hp = Math.trunc(golemhp(ptr.id) / ptr.level);
  } else if (ptr.level > 49) {
    // arbitrary; such monsters won't be involved in draining anyway
    hp = 4 + ctx.rng.rnd(4); // 5..8
  } else if (ptr.glyph.ch === 'D' && !ptr.id.startsWith('nh:baby_')) {
    // adult dragons; newmonhp() uses In_endgame(&u.uz) ? 8 : 4 + rnd(4)
    hp = 4 + ctx.rng.rn2(5); // 4..8
  } else if (!mon.c.monster?.level) {
    // level 0 monsters use 1d4 instead of Nd8
    hp = ctx.rng.rnd(4);
  }
  return hp;
}

/** The monsters besides the S_LIGHT class that emit light. */
const LIGHT_EMITTERS: readonly DefId[] = [
  'nh:flaming_sphere',
  'nh:shocking_sphere',
  'nh:baby_gold_dragon',
  'nh:fire_vortex',
  'nh:fire_elemental',
  'nh:gold_dragon',
];

/**
 * The radius of the light a monster of this kind gives off (0: none): yellow and black lights,
 * the flaming and shocking spheres, fire vortices, fire elementals and gold dragons, all 1.
 * ref: include/mondata.h emits_light()
 */
export const emitsLight = (def: MonsterDef): number =>
  def.glyph.ch === 'y' || LIGHT_EMITTERS.includes(def.id) ? 1 : 0;
