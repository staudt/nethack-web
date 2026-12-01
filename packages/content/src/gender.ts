// The hero's gender (C's flags.female): `modData.nh.ugender`, 'female' or 'male'; absent means
// the role's start (the Valkyrie is always female at the start). Gendered messages pick their key
// from it, as C picks the word. A leaf module (core only).
// ref: src/polyself.c change_sex(), poly_gender(); include/you.h uhis()
// While polymorphed flags.female is the form's sex and her own is upoly.ts's `mfemale`.
// Monsters' gender (m18, every kind since m30): `modData.nh.mfemale`, below; gendered names and
// the genders of corpses, statues and figurines (m30) after it. ref: src/mondata.c gender()
import type { Ctx, DefId, Entity, EntityId, GameState, Json, MonsterDef } from '@nh/core';
import { upolyOf } from './upoly';

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

/** flags.female: true unless the hero was made male (the amulet of change, newman()). */
export function heroFemale(state: Readonly<GameState>): boolean {
  const nh = state.modData['nh'];
  return !(isObj(nh) && nh['ugender'] === 'male');
}

/** Sets flags.female; the role's start (female) is stored as no entry. */
export function setHeroFemale(state: GameState, female: boolean): void {
  let nh = state.modData['nh'];
  if (!isObj(nh)) {
    if (female) return;
    nh = {};
    state.modData['nh'] = nh;
  }
  if (female) delete nh['ugender'];
  else nh['ugender'] = 'male';
}

/**
 * The hero's gender as monsters see it: 0 male, 1 female, 2 none (a neuter or non-humanoid
 * form). ref: src/polyself.c poly_gender()
 */
export function polyGender(state: Readonly<GameState>): 0 | 1 | 2 {
  if (upolyOf(state)?.neuter) return 2;
  return heroFemale(state) ? 1 : 0;
}

/**
 * The hero changes sex: flags.female flips unless her form is always one sex or neuter, and while
 * polymorphed her own sex (u.mfemale, restored when she returns) flips too. The role name is the
 * Valkyrie's either way. ref: src/polyself.c change_sex() (no amorous demon form)
 */
export function changeSex(ctx: Pick<Ctx, 'state' | 'defs'>): void {
  const u = upolyOf(ctx.state);
  const form = u && ctx.defs.isMonster(u.form) ? ctx.defs.monster(u.form) : null;
  const fixed =
    form !== null &&
    (form.flags.includes('male') || form.flags.includes('female') || form.flags.includes('neuter'));
  if (!u || !fixed) setHeroFemale(ctx.state, !heroFemale(ctx.state));
  if (u) u.mfemale = !u.mfemale; // poly'd: also change saved sex
}

/**
 * A text key that names the hero by C's uhim()/uhis() ("zapped herself with a wand of fire",
 * "her own pick-axe"): the female text is `key`, the male one `key.m` (flags.female picks, as C's
 * genders[flags.female]). A leading '!' or '@' of a killer stays in front.
 * ref: include/you.h uhim(), uhis()
 */
export const uhimKey = (state: Readonly<GameState>, key: string): string =>
  heroFemale(state) ? key : `${key}.m`;

// ---------------------------------------------------------------------------------------------
// monster gender (C's mtmp->female): the kind's flag when it has one, else the content table
// `modData.nh.mfemale` (`{ [monsterId]: true }`, kept with mstate.ts's per-monster tables).
// makemon() draws the gender of every kind that is neither male, female nor neuter (m30), so
// the table holds the female monsters of those kinds (and a shapechanger's own gender kept
// across forms that fix one: mgenderFromPermonst()).

/** The amorous demon's one row (C's PM_AMOROUS_DEMON; NAMS("incubus", "succubus", ...)). */
export const AMOROUS_DEMON: DefId = 'nh:incubus';
/** The display-only appearance of a female amorous demon (perception.ts). */
export const SUCCUBUS: DefId = 'nh:succubus';

function mfemaleTable(state: Readonly<GameState>, create: boolean): Table | null {
  const md = (state as GameState).modData;
  let nh = md['nh'];
  if (!isObj(nh)) {
    if (!create) return null;
    nh = {};
    md['nh'] = nh;
  }
  let t = nh['mfemale'];
  if (!isObj(t)) {
    if (!create) return null;
    t = {};
    nh['mfemale'] = t;
  }
  return t;
}

/** `mtmp->female`: the kind's female/male flag first, then the table. */
export function monFemale(ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity): boolean {
  const def = ctx.defs.monster(mon.def);
  if (def.flags.includes('female')) return true;
  if (def.flags.includes('male')) return false;
  return mfemaleTable(ctx.state, false)?.[String(mon.id)] === true;
}

/** Sets `mtmp->female` for a monster whose kind does not fix it (male is no entry). */
export function setMonFemale(ctx: Pick<Ctx, 'state'>, id: EntityId, female: boolean): void {
  const t = mfemaleTable(ctx.state, female);
  if (!t) return;
  if (female) t[String(id)] = true;
  else delete t[String(id)];
}

/** 0 male, 1 female, 2 neuter. ref: src/mondata.c gender() */
export function monGender(ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity): 0 | 1 | 2 {
  if (ctx.defs.monster(mon.def).flags.includes('neuter')) return 2;
  return monFemale(ctx, mon) ? 1 : 0;
}

/**
 * The def a monster is drawn by: a female amorous demon is a succubus (her own glyph), every
 * other monster its own kind. Names go through monNameKey(). ref: src/display.c mon_to_glyph()
 */
export function genderedDef(ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity): DefId {
  return mon.def === AMOROUS_DEMON && monFemale(ctx, mon) ? SUCCUBUS : mon.def;
}

/**
 * ref: src/mon.c mgender_from_permonst(): a shapechanger taking a form that forces a gender gets
 * it; a form that leaves it free flips it 1 time in 10 (as a polymorphing hero), never for a
 * vampire form or a vampshifter (`vampshifter`: is_vampshifter(), chamstate.ts); a neuter form
 * leaves it as it was. Call it before `mon.def` changes.
 */
export function mgenderFromPermonst(
  ctx: Pick<Ctx, 'state' | 'defs' | 'rng'>,
  mon: Entity,
  newDef: Readonly<MonsterDef>,
  vampshifter: boolean,
): void {
  const female = monFemale(ctx, mon);
  if (newDef.flags.includes('male')) setMonFemale(ctx, mon.id, false);
  else if (newDef.flags.includes('female')) setMonFemale(ctx, mon.id, true);
  else if (!newDef.flags.includes('neuter')) {
    // is_vampire(): the S_VAMPIRE class
    if (!ctx.rng.rn2(10) && !(newDef.glyph.ch === 'V' || vampshifter))
      setMonFemale(ctx, mon.id, !female);
    else setMonFemale(ctx, mon.id, female);
  } else setMonFemale(ctx, mon.id, female);
}

// ---------------------------------------------------------------------------------------------
// gendered names (C's pmnames[MALE], [FEMALE], [NEUTRAL]): a kind's name key is its def id (the
// male name, or the only one); the 15 kinds with a female name of their own also have
// `<defId>.female` and `<defId>.neutral` texts in the monster name catalog, but the amorous
// demon, whose female name is the succubus's display def. ref: include/monsters.h NAMS()

/** The kinds whose NAMS() has three names. ref: include/monsters.h */
export const GENDER_NAMED: ReadonlySet<DefId> = new Set<DefId>([
  'nh:dwarf_lord',
  'nh:dwarf_king',
  'nh:kobold_lord',
  'nh:gnome_lord',
  'nh:gnome_king',
  'nh:ogre_lord',
  'nh:ogre_king',
  'nh:vampire_lord',
  'nh:elf_lord',
  'nh:elvenking',
  'nh:aligned_cleric',
  'nh:high_priest',
  AMOROUS_DEMON,
  'nh:caveman',
  'nh:cleric',
]);

/**
 * The name key of `def` for a gender (0 male, 1 female, 2 neutral): "gnome lady" is
 * 'nh:gnome_lord.female', "succubus" 'nh:succubus', "gnome leader" 'nh:gnome_lord.neutral'.
 * ref: src/do_name.c pmname()
 */
export function pmNameKey(def: DefId, g: 0 | 1 | 2): string {
  if (g === 0 || !GENDER_NAMED.has(def)) return def;
  if (g === 1) return def === AMOROUS_DEMON ? SUCCUBUS : `${def}.female`;
  return `${def}.neutral`;
}

/** The name key of a monster: pmname(ptr, Mgender(mtmp)). ref: src/do_name.c mon_pmname() */
export const monNameKey = (ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity): string =>
  pmNameKey(mon.def, monFemale(ctx, mon) ? 1 : 0);

// ---------------------------------------------------------------------------------------------
// object gender (C's `obj->spe & CORPSTAT_GENDER` of a corpse, statue or figurine): the content
// table `modData.nh.ogender` (`{ [itemId]: 'f' | 'm' }`); no entry is CORPSTAT_RANDOM or
// CORPSTAT_NEUTER (both named by the neutral name). Set before the object can merge (items.ts
// mksobj()'s `gender`), pruned at the end of each turn (statue.ts).

/** The objects that keep a gender. ref: include/obj.h (spe: CORPSTAT_GENDER) */
export const GENDERED_OBJECTS: ReadonlySet<DefId> = new Set<DefId>([
  'nh:corpse',
  'nh:statue',
  'nh:figurine',
]);

function ogenderTable(state: Readonly<GameState>, create: boolean): Table | null {
  const md = (state as GameState).modData;
  let nh = md['nh'];
  if (!isObj(nh)) {
    if (!create) return null;
    nh = {};
    md['nh'] = nh;
  }
  let t = nh['ogender'];
  if (!isObj(t)) {
    if (!create) return null;
    t = {};
    nh['ogender'] = t;
  }
  return t;
}

/** CORPSTAT_GENDER: 0 male, 1 female, 2 none (random or neuter). */
export function objGender(state: Readonly<GameState>, id: EntityId): 0 | 1 | 2 {
  const v = ogenderTable(state, false)?.[String(id)];
  return v === 'f' ? 1 : v === 'm' ? 0 : 2;
}

/** Sets an object's gender (2 drops the entry). */
export function setObjGender(ctx: Pick<Ctx, 'state'>, id: EntityId, g: 0 | 1 | 2): void {
  const t = ogenderTable(ctx.state, g !== 2);
  if (!t) return;
  if (g === 2) delete t[String(id)];
  else t[String(id)] = g === 1 ? 'f' : 'm';
}

/** Drops the genders of objects that are gone or no longer a corpse, statue or figurine. */
export function pruneObjGender(ctx: Pick<Ctx, 'state'>): void {
  const t = ogenderTable(ctx.state, false);
  if (!t) return;
  for (const k of Object.keys(t).sort()) {
    const def = ctx.state.entities[k]?.def;
    if (def === undefined || !GENDERED_OBJECTS.has(def)) delete t[k];
  }
  if (Object.keys(t).length === 0) delete (ctx.state.modData['nh'] as Table)['ogender'];
}

/**
 * mksobj()'s gender of a new corpse, statue or figurine of `def`: neuter none, the kind's own,
 * else `rn2(2)` (female when nonzero). ref: src/mkobj.c mksobj() CORPSE/STATUE/FIGURINE
 */
export function drawObjGender(rng: Ctx['rng'], def: Readonly<MonsterDef>): 0 | 1 | 2 {
  if (def.flags.includes('neuter')) return 2;
  if (def.flags.includes('female')) return 1;
  if (def.flags.includes('male')) return 0;
  return rng.rn2(2) ? 1 : 0;
}

/**
 * The gender a monster leaves on its corpse or statue: female, else male unless its kind is
 * neuter. ref: src/mon.c make_corpse(), monstone() (CORPSTAT_FEMALE/CORPSTAT_MALE)
 */
export function monObjGender(ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity): 0 | 1 | 2 {
  if (monFemale(ctx, mon)) return 1;
  return ctx.defs.monster(mon.def).flags.includes('neuter') ? 2 : 0;
}

/**
 * MM_FEMALE (true) or MM_MALE (false) from an object's gender, for the monster it becomes
 * (revive(), make_familiar(), animate_statue()); undefined for none.
 */
export function objGenderFemale(state: Readonly<GameState>, id: EntityId): boolean | undefined {
  const g = objGender(state, id);
  return g === 2 ? undefined : g === 1;
}

/**
 * The name key of a corpse's, statue's or figurine's monster by its gender: the neutral name
 * for none, and a genderless aligned cleric's is the role cleric's ("cleric", not "aligned
 * cleric"). ref: src/do_name.c obj_pmname()
 */
export function objPmnameKey(state: Readonly<GameState>, id: EntityId, mon: DefId): string {
  const g = objGender(state, id);
  return pmNameKey(g === 2 && mon === 'nh:aligned_cleric' ? 'nh:cleric' : mon, g);
}
