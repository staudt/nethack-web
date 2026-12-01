// Weapon skills. ref: src/weapon.c skill_init(), use_skill(), enhance_weapon_skill(), weapon_hit_bonus(), weapon_dam_bonus();
// src/u_init.c Skill_A[]..Skill_W[] (skilltab.ts)
import {
  type ActionDef,
  type Ctx,
  type GameState,
  type Msg,
  type ObjectDef,
  inventoryOf,
} from '@nh/core';
import { nhData } from './items';
import { ROLES_TAB } from './roletab';
import { SKILL_TAB } from './skilltab';
import { type RoleKey, urole } from './urole';

/** ref: include/skills.h P_ISRESTRICTED..P_GRAND_MASTER */
export const P_RESTRICTED = 0;
export const P_UNSKILLED = 1;
export const P_BASIC = 2;
export const P_SKILLED = 3;
export const P_EXPERT = 4;
export const P_MASTER = 5;
export const P_GRAND_MASTER = 6;

/** The pseudo-skill for fighting without a weapon. ref: include/skills.h P_BARE_HANDED_COMBAT */
export const BARE_HANDED = 'bare_handed';

/**
 * The hero fights as a martial artist: she is a Samurai or a Monk (whatever her form).
 * ref: include/skills.h martial_bonus()
 */
export const martialBonus = (state: Readonly<GameState>): boolean => {
  const role = urole(state);
  return role === 'samurai' || role === 'monk';
};

/**
 * The message key of a skill's name: bare-handed combat is "martial arts" for a martial artist.
 * ref: src/weapon.c P_NAME(), barehands_or_martial[]
 */
export const skillNameKey = (state: Readonly<GameState>, skill: string): string =>
  skill === BARE_HANDED && martialBonus(state) ? 'skill.martial_arts' : `skill.${skill}`;

/** The Valkyrie's skill maximums (an alias of her SKILL_TAB row). ref: src/u_init.c Skill_V[] */
export const SKILL_V: Readonly<Record<string, number>> = SKILL_TAB.valkyrie;

/** ref: include/global.h MAXULEV (hero.ts has the same constant; importing it would make a cycle) */
const MAXULEV = 30;

/** ref: include/skills.h P_SKILL_LIMIT: the most advancements ever made */
export const P_SKILL_LIMIT = 60;

/** ref: include/skills.h practice_needed_to_advance(level) */
export const practiceNeededToAdvance = (level: number): number => level * level * 20;

/**
 * Every skill in NetHack's menu order: fighting skills, weapons, spells. ref: include/skills.h
 * P_FIRST_H_TO_H.., P_FIRST_WEAPON..P_LAST_WEAPON, P_FIRST_SPELL..P_LAST_SPELL and
 * src/weapon.c skill_ranges[]. Skills no role entry mentions simply stay restricted.
 */
export const SKILL_GROUPS: readonly { id: string; skills: readonly string[] }[] = [
  { id: 'fighting', skills: [BARE_HANDED, 'two_weapon', 'riding'] },
  {
    id: 'weapon',
    skills: [
      'dagger',
      'knife',
      'axe',
      'pick_axe',
      'short_sword',
      'broad_sword',
      'long_sword',
      'two_handed_sword',
      'saber',
      'club',
      'mace',
      'morning_star',
      'flail',
      'hammer',
      'quarterstaff',
      'polearms',
      'spear',
      'trident',
      'lance',
      'bow',
      'sling',
      'crossbow',
      'dart',
      'shuriken',
      'boomerang',
      'whip',
      'unicorn_horn',
    ],
  },
  {
    id: 'spell',
    skills: [
      'attack_spell',
      'healing_spell',
      'divination_spell',
      'enchantment_spell',
      'cleric_spell',
      'escape_spell',
      'matter_spell',
    ],
  },
];

type SkillCtx = Pick<Ctx, 'state'>;

/** The skill's group id: 'fighting', 'weapon' or 'spell'. */
const groupOf = (skill: string): string =>
  SKILL_GROUPS.find((g) => g.skills.includes(skill))?.id ?? 'weapon';

/**
 * Sets the hero's starting skills: every skill is restricted; the weapons, weapon-tools and
 * launchers she carries are Basic (carried ammo is not: it waits for its launcher); the role's
 * magic skills are Basic (Healers and Monks healing, Priests clerical, Wizards attack and
 * enchantment); the role's other skills become Unskilled with the role's maximums; a role whose
 * maximum in bare hands is above Expert starts Basic there, and a role whose pet is a pony knows
 * how to ride it (Basic). Each skill's practice is what its level needs. `specialSkill` is the
 * school of the role's special spell (spell_skilltype(urole.spelspec)): at least Basic is allowed
 * there (unrestrict_weapon_skill()). The hero starts with 2 unused slots.
 * ref: src/weapon.c skill_init(), weapon_type(), unrestrict_weapon_skill(); src/u_init.c
 * u_init_misc() (u.weapon_slots = 2). skill_based_spellbook_id() is kit.ts's
 * (uInitSkillsDiscoveries()).
 */
export function skillInit(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  heroId: number,
  role: RoleKey = urole(ctx.state),
  specialSkill?: string,
): void {
  const table = SKILL_TAB[role];
  // initialize skill array; by default, everything is restricted (absent)
  const skills: Record<string, number> = {};
  const maxima: Record<string, number> = {};
  // Set skill for all weapons in inventory to be basic
  for (const o of inventoryOf(ctx.state, heroId)) {
    const def = ctx.defs.object(o.def);
    // weapon_type(): only weapons, weapon-tools and ammo (gems) have a skill
    if (def.class !== 'weapon' && def.class !== 'tool' && def.class !== 'gem') continue;
    // don't give skill just because of carried ammo, wait until we see the relevant launcher
    // (prevents an archeologist's touchstone from inadvertently providing skill in sling)
    if (def.weapon?.role === 'ammo') continue;
    if (def.weapon) skills[def.weapon.skill] = P_BASIC;
  }
  // set skills for magic
  if (role === 'healer' || role === 'monk') skills['healing_spell'] = P_BASIC;
  else if (role === 'priest') skills['cleric_spell'] = P_BASIC;
  else if (role === 'wizard') {
    skills['attack_spell'] = P_BASIC;
    skills['enchantment_spell'] = P_BASIC;
  }
  // walk through array to set skill maximums
  for (const name of Object.keys(table).sort()) {
    maxima[name] = table[name] ?? P_RESTRICTED;
    if (skills[name] === undefined) skills[name] = P_UNSKILLED;
  }
  // High potential fighters already know how to use their hands.
  if ((maxima[BARE_HANDED] ?? P_RESTRICTED) > P_EXPERT) skills[BARE_HANDED] = P_BASIC;
  // Roles that start with a horse know how to ride it
  if (ROLES_TAB[role].petnum === 'nh:pony') skills['riding'] = P_BASIC;
  // Make sure we haven't missed setting the max on a skill & set advance
  const advance: Record<string, number> = {};
  for (const name of Object.keys(skills).sort()) {
    const lvl = skills[name] ?? P_UNSKILLED;
    if ((maxima[name] ?? P_RESTRICTED) < lvl) maxima[name] = lvl; // impossible() in C
    advance[name] = practiceNeededToAdvance(lvl - 1);
  }
  // each role has a special spell; allow at least basic for its type (despite the function
  // name, this works for spell skills too)
  if (specialSkill && skills[specialSkill] === undefined) {
    skills[specialSkill] = P_UNSKILLED;
    maxima[specialSkill] = P_BASIC;
    advance[specialSkill] = 0;
  }
  const data = nhData(ctx);
  data.skills = skills;
  data.skillMax = maxima;
  data.skillAdvance = advance;
  data.weaponSlots = 2;
  data.skillsAdvanced = 0;
}

/**
 * A bladed weapon: a weapon-class object of the dagger .. saber skills (daggers and the dwarvish
 * mattock included, axes and polearms not). ref: include/obj.h is_blade()
 */
export function isBlade(def: ObjectDef): boolean {
  const weapons = SKILL_GROUPS.find((g) => g.id === 'weapon')?.skills ?? [];
  const sk = def.weapon ? weapons.indexOf(def.weapon.skill) : -1;
  return (
    def.class === 'weapon' && sk >= weapons.indexOf('dagger') && sk <= weapons.indexOf('saber')
  );
}

/**
 * A polearm or lance: a weapon or tool of the P_POLEARMS or P_LANCE skill, applied at range.
 * ref: include/obj.h is_pole()
 */
export const isPole = (def: ObjectDef): boolean =>
  (def.class === 'weapon' || def.class === 'tool') &&
  (def.weapon?.skill === 'polearms' || def.weapon?.skill === 'lance');

/** The hero's current level in a skill (restricted = 0 when absent). */
export function skillLevel(ctx: SkillCtx, skill: string): number {
  return nhData(ctx).skills?.[skill] ?? P_RESTRICTED;
}

/** The highest level she may reach in the skill. ref: P_MAX_SKILL() */
export const skillMax = (ctx: SkillCtx, skill: string): number =>
  nhData(ctx).skillMax?.[skill] ?? SKILL_TAB[urole(ctx.state)][skill] ?? P_RESTRICTED;

/**
 * A restricted skill becomes Unskilled with Basic as its maximum (a god's gift she must be able
 * to use). ref: src/weapon.c unrestrict_weapon_skill()
 */
export function unrestrictWeaponSkill(ctx: SkillCtx, skill: string): void {
  if (skillLevel(ctx, skill) !== P_RESTRICTED) return;
  const data = nhData(ctx);
  (data.skills ??= {})[skill] = P_UNSKILLED;
  (data.skillMax ??= {})[skill] = P_BASIC;
  (data.skillAdvance ??= {})[skill] = 0;
}

const skillAdvance = (ctx: SkillCtx, skill: string): number =>
  nhData(ctx).skillAdvance?.[skill] ?? 0;

/** Unused skill slots. ref: u.weapon_slots */
export const weaponSlots = (ctx: SkillCtx): number => nhData(ctx).weaponSlots ?? 0;

/**
 * Slots needed to advance the skill one level. ref: src/weapon.c slots_required():
 * weapons and two-weapon combat cost the current level, the rest (fighting, riding, spells)
 * cost (level + 1) / 2.
 */
export function slotsRequired(ctx: SkillCtx, skill: string): number {
  const tmp = skillLevel(ctx, skill);
  if (groupOf(skill) === 'weapon' || skill === 'two_weapon') return tmp;
  return Math.trunc((tmp + 1) / 2);
}

/** Whether the skill has the practice for its next level (the shared part of can/could). */
function practiced(ctx: SkillCtx, skill: string): boolean {
  const lvl = skillLevel(ctx, skill);
  if (lvl === P_RESTRICTED || lvl >= skillMax(ctx, skill)) return false;
  if ((nhData(ctx).skillsAdvanced ?? 0) >= P_SKILL_LIMIT) return false;
  return skillAdvance(ctx, skill) >= practiceNeededToAdvance(lvl);
}

/** ref: src/weapon.c can_advance(): practiced enough and the slots are there. */
export function canAdvance(ctx: SkillCtx, skill: string): boolean {
  return practiced(ctx, skill) && weaponSlots(ctx) >= slotsRequired(ctx, skill);
}

/** ref: src/weapon.c could_advance(): practiced enough, but too few slots. */
export function couldAdvance(ctx: SkillCtx, skill: string): boolean {
  return practiced(ctx, skill);
}

/** ref: src/weapon.c peaked_skill(): at its maximum with enough practice for more. */
export function peakedSkill(ctx: SkillCtx, skill: string): boolean {
  const lvl = skillLevel(ctx, skill);
  if (lvl === P_RESTRICTED) return false;
  return lvl >= skillMax(ctx, skill) && skillAdvance(ctx, skill) >= practiceNeededToAdvance(lvl);
}

/** "You feel more confident in your weapon skills." ref: src/weapon.c give_may_advance_msg() */
function giveMayAdvanceMsg(ctx: Pick<Ctx, 'emit'>, skill: string | null): void {
  ctx.emit({
    type: 'msg',
    key:
      skill === null
        ? 'skill.confident'
        : groupOf(skill) === 'weapon'
          ? 'skill.confident.weapon'
          : groupOf(skill) === 'spell'
            ? 'skill.confident.spell'
            : 'skill.confident.fighting',
  });
}

/**
 * The skill was used: `degree` practice points, and the "more confident" message when this
 * made it advanceable. ref: src/weapon.c use_skill()
 */
export function useSkill(ctx: Pick<Ctx, 'state' | 'emit'>, skill: string, degree: number): void {
  if (skillLevel(ctx, skill) === P_RESTRICTED) return;
  const before = canAdvance(ctx, skill);
  const data = nhData(ctx);
  const adv = (data.skillAdvance ??= {});
  adv[skill] = (adv[skill] ?? 0) + degree;
  if (!before && canAdvance(ctx, skill)) giveMayAdvanceMsg(ctx, skill);
}

/** All unrestricted skills, in menu order. */
function knownSkills(ctx: SkillCtx): string[] {
  return SKILL_GROUPS.flatMap((g) => g.skills).filter((s) => skillLevel(ctx, s) !== P_RESTRICTED);
}

/**
 * Gains `n` skill slots (a level was gained); says so when that made more skills advanceable.
 * ref: src/weapon.c add_weapon_skill()
 */
export function addWeaponSkill(ctx: Pick<Ctx, 'state' | 'emit'>, n: number): void {
  const all = knownSkills(ctx);
  const before = all.filter((s) => canAdvance(ctx, s)).length;
  const data = nhData(ctx);
  data.weaponSlots = (data.weaponSlots ?? 0) + n;
  const after = all.filter((s) => canAdvance(ctx, s)).length;
  if (before < after) giveMayAdvanceMsg(ctx, null);
}

/**
 * Loses `n` skill slots (levels were drained): first the unused ones, then the last skill
 * advanced drops a level and refunds the rest of the slots it took. An advancement made before
 * m9 step 7 (an older save) has no record and is not taken back.
 * ref: src/weapon.c lose_weapon_skill()
 */
export function loseWeaponSkill(ctx: Pick<Ctx, 'state'>, n: number): void {
  const data = nhData(ctx);
  while (--n >= 0) {
    // deduct first from unused slots then from last placed one, if any
    if (weaponSlots(ctx)) {
      data.weaponSlots = weaponSlots(ctx) - 1;
    } else if (data.skillsAdvanced && data.skillRecord?.length) {
      const skill = data.skillRecord.pop()!;
      data.skillsAdvanced--;
      const skills = (data.skills ??= {});
      skills[skill] = (skills[skill] ?? P_UNSKILLED + 1) - 1; // drop skill one level
      // Lost skill might have taken more than one slot; refund rest.
      data.weaponSlots = slotsRequired(ctx, skill) - 1;
    }
  }
}

/**
 * Forgets `n` of the skills advanced (picked at random from those on record): each drops a level,
 * refunds its slots and keeps only the practice of the level below; "You forget some of your
 * training in long sword." An advancement made before m9 step 7 (an older save) has no record.
 * ref: src/weapon.c drain_weapon_skill()
 */
export function drainWeaponSkill(ctx: Pick<Ctx, 'state' | 'emit' | 'rng'>, n: number): void {
  const data = nhData(ctx);
  const drained = new Set<string>();
  while (--n >= 0) {
    const record = data.skillRecord ?? [];
    if (!data.skillsAdvanced || !record.length) continue;
    // pick a random skill, deleting it from the list
    const i = ctx.rng.rn2(record.length);
    const skill = record[i]!;
    record.splice(i, 1);
    drained.add(skill);
    data.skillsAdvanced--;
    const skills = (data.skills ??= {});
    const lvl = (skills[skill] ?? P_UNSKILLED + 1) - 1; // drop skill one level
    skills[skill] = lvl;
    // refund slots used for skill
    data.weaponSlots = weaponSlots(ctx) + slotsRequired(ctx, skill);
    // drain skill training to a value appropriate for new level
    const curradv = practiceNeededToAdvance(lvl);
    const prevadv = practiceNeededToAdvance(lvl - 1);
    const adv = (data.skillAdvance ??= {});
    if ((adv[skill] ?? 0) >= curradv) adv[skill] = prevadv + ctx.rng.rn2(curradv - prevadv);
  }
  // in skill-number order: weapons, spells, then the fighting skills
  const order = [...SKILL_GROUPS.slice(1), ...SKILL_GROUPS.slice(0, 1)].flatMap((g) => g.skills);
  for (const skill of order)
    if (drained.has(skill))
      ctx.emit({
        type: 'msg',
        key: (data.skills?.[skill] ?? 0) >= P_BASIC ? 'skill.forget.some' : 'skill.forget',
        params: { skill: { key: skillNameKey(ctx.state, skill) } },
      });
}

/** ref: src/weapon.c skill_advance(): spends the slots and raises the level. */
function skillAdvanceNow(ctx: Pick<Ctx, 'state' | 'emit'>, skill: string): void {
  const data = nhData(ctx);
  data.weaponSlots = weaponSlots(ctx) - slotsRequired(ctx, skill);
  const skills = (data.skills ??= {});
  skills[skill] = (skills[skill] ?? P_UNSKILLED) + 1;
  (data.skillRecord ??= []).push(skill); // u.skill_record[u.skills_advanced++]
  data.skillsAdvanced = (data.skillsAdvanced ?? 0) + 1;
  ctx.emit({
    type: 'msg',
    key: (skills[skill] ?? 0) >= skillMax(ctx, skill) ? 'skill.advanced.most' : 'skill.advanced',
    params: { skill: { key: skillNameKey(ctx.state, skill) } },
  });
}

const LEVEL_NAMES = ['', 'unskilled', 'basic', 'skilled', 'expert', 'master', 'grand_master'];

/** One menu line: "dagger [Basic]" with NetHack's "*" / "#" flags. ref: add_skills_to_menu() */
function skillLine(ctx: SkillCtx, skill: string, flags: boolean): Msg {
  let mark = '';
  if (flags && !canAdvance(ctx, skill)) {
    mark = couldAdvance(ctx, skill) ? '* ' : peakedSkill(ctx, skill) ? '# ' : '  ';
  }
  return {
    key: 'enhance.entry',
    params: {
      mark,
      skill: { key: skillNameKey(ctx.state, skill) },
      level: { key: `skill.level.${LEVEL_NAMES[skillLevel(ctx, skill)] ?? 'unskilled'}` },
    },
  };
}

/**
 * `#enhance`. ref: src/weapon.c enhance_weapon_skill(): when any skill can be advanced a
 * single-choice menu "Pick a skill to advance:" is shown, and choosing one spends the slots
 * (the command is free); otherwise the current skills are listed. After an advance, "You feel
 * you could be more dangerous!" says another skill can still be advanced. The menu lists only
 * the advanceable skills (a prompt option cannot be a non-selectable line), and the skills
 * that cannot be advanced yet are listed by the no-choice form.
 */
export const enhanceAction: ActionDef = {
  id: 'nh:enhance',
  labelKey: 'action.nh:enhance',
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self'
      ? [{ action: { type: 'mod', action: 'nh:enhance' }, labelKey: 'action.nh:enhance' }]
      : [],
  perform(ctx) {
    const skills = knownSkills(ctx);
    const adv = skills.filter((s) => canAdvance(ctx, s));
    if (adv.length > 0) {
      ctx.ask(
        {
          id: 'enhance-menu',
          kind: 'menu',
          key: 'enhance.pick',
          cancellable: true,
          options: adv.map((s) => ({
            value: s,
            key: 'enhance.entry',
            params: skillLine(ctx, s, false).params ?? {},
          })),
        },
        'nh:enhance',
        null,
      );
      return 0;
    }
    const eventually = skills.filter((s) => couldAdvance(ctx, s)).length;
    const maxxed = skills.filter((s) => peakedSkill(ctx, s)).length;
    const items: Msg[] = [];
    if (eventually > 0) {
      items.push({
        key: `enhance.legend.star${eventually === 1 ? '' : '_pl'}`,
        params: {
          when: {
            key:
              (ctx.state.entities[String(ctx.state.playerId)]?.c.experience?.level ?? 1) < MAXULEV
                ? 'enhance.when_experienced'
                : 'enhance.when_slots',
          },
        },
      });
    }
    if (maxxed > 0) items.push({ key: `enhance.legend.hash${maxxed === 1 ? '' : '_pl'}` });
    if (items.length > 0) items.push({ key: 'enhance.blank' });
    for (const g of SKILL_GROUPS) {
      items.push({ key: `enhance.group.${g.id}` });
      for (const s of g.skills) {
        if (skillLevel(ctx, s) !== P_RESTRICTED) {
          items.push(skillLine(ctx, s, eventually + maxxed > 0));
        }
      }
    }
    ctx.emit({ type: 'list', titleKey: 'enhance.current', items });
    return 0;
  },
  answer(ctx, value) {
    if (typeof value !== 'string' || !canAdvance(ctx, value)) return 0;
    skillAdvanceNow(ctx, value);
    // "check for more skills able to advance"
    if (knownSkills(ctx).some((s) => canAdvance(ctx, s))) {
      ctx.emit({ type: 'msg', key: 'enhance.more' });
    }
    return 0;
  },
};

/**
 * To-hit modifier for fighting with `weapon` (null = bare hands). ref: src/weapon.c
 * weapon_hit_bonus(). Restricted counts as Unskilled. Not a weapon: 0. Bare-handed, a martial
 * artist (`martial`: martial_bonus()) gets twice the bonus: +3 at Basic up to +7 at Grand Master
 * (+1 to +3 for the others). Two-weapon combat: twoWeaponHitBonus(). Riding: ridingHitBonus().
 */
export function weaponHitBonus(level: number, weapon: ObjectDef | null, martial = false): number {
  if (weapon === null) {
    // bare-handed: ((max(skill, unskilled) - 1) + 2) * (martial ? 2 : 1) / 2
    return Math.trunc(((Math.max(level, P_UNSKILLED) - 1 + 2) * (martial ? 2 : 1)) / 2);
  }
  if (!weapon.weapon) return 0; // weapon_type() == P_NONE
  switch (level) {
    case P_BASIC:
      return 0;
    case P_SKILLED:
      return 2;
    case P_EXPERT:
      return 3;
    default:
      return -4; // restricted or unskilled
  }
}

/**
 * To-hit modifier for either weapon of two-weapon combat, at `level`: the lower of two-weapon
 * combat and the weapon's own skill (HeroWeapon.skill). Restricted counts as Unskilled.
 * ref: src/weapon.c weapon_hit_bonus() P_TWO_WEAPON_COMBAT
 */
export function twoWeaponHitBonus(level: number): number {
  switch (level) {
    case P_BASIC:
      return -7;
    case P_SKILLED:
      return -5;
    case P_EXPERT:
      return -3;
    default:
      return -9; // restricted or unskilled
  }
}

/**
 * Damage modifier for either weapon of two-weapon combat, at the lower of the two skills.
 * ref: src/weapon.c weapon_dam_bonus() P_TWO_WEAPON_COMBAT
 */
export function twoWeaponDamBonus(level: number): number {
  switch (level) {
    case P_BASIC:
      return -1;
    case P_SKILLED:
      return 0;
    case P_EXPERT:
      return 1;
    default:
      return -3; // restricted or unskilled
  }
}

/**
 * Her riding skill while she is in the saddle (null on foot), for weapon_hit_bonus()'s and
 * weapon_dam_bonus()'s riding terms; `twoweap` is u.twoweap.
 */
export interface RidingTerm {
  skill: number;
  twoweap: boolean;
}

/**
 * "It's harder to hit while you are riding": -2 restricted or unskilled, -1 at Basic, nothing
 * from Skilled, and 2 more while she fights with two weapons; 0 on foot. Part of every
 * weapon_hit_bonus() (weapons, non-weapons, bare hands, thrown and fired objects).
 * ref: src/weapon.c weapon_hit_bonus() (KMH)
 */
export function ridingHitBonus(r: RidingTerm | null): number {
  if (!r) return 0;
  let bonus = r.skill <= P_UNSKILLED ? -2 : r.skill === P_BASIC ? -1 : 0;
  if (r.twoweap) bonus -= 2;
  return bonus;
}

/**
 * "Riding gives some thrusting damage": +1 Skilled, +2 Expert; nothing on foot or for a blow of
 * two-weapon combat (`twoweapBlow`: C's type P_TWO_WEAPON_COMBAT). ref: src/weapon.c
 * weapon_dam_bonus() (KMH)
 */
export function ridingDamBonus(r: RidingTerm | null, twoweapBlow = false): number {
  if (!r || twoweapBlow) return 0;
  return r.skill === P_SKILLED ? 1 : r.skill === P_EXPERT ? 2 : 0;
}

/**
 * Damage modifier for fighting with `weapon` (null = bare hands); bare-handed, a martial artist
 * (`martial`) gets three times the bonus: +3 at Basic up to +9 at Grand Master (0 to +3 for the
 * others). ref: src/weapon.c weapon_dam_bonus()
 */
export function weaponDamBonus(level: number, weapon: ObjectDef | null, martial = false): number {
  if (weapon === null)
    return Math.trunc(((Math.max(level, P_UNSKILLED) - 1 + 1) * (martial ? 3 : 1)) / 2);
  if (!weapon.weapon) return 0;
  switch (level) {
    case P_BASIC:
      return 0;
    case P_SKILLED:
      return 1;
    case P_EXPERT:
      return 2;
    default:
      return -2;
  }
}
