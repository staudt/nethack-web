// Pets: the starting kitten, taming and abuse, what pets like to eat, and following the hero
// between levels. ref: src/dog.c makedog(), initedog(), dogfood(), tamedog(), abuse_dog(),
// keepdogs(), losedogs(), mon_catchup_elapsed_time(); src/sounds.c yelp(), growl()
//
// Tameness is core's `MonsterComponent.tame` (mtame); the rest of NetHack's `struct edog` lives
// in `modData.nh.edog[id]`, and a meal in progress (`mtmp->meating`) in `modData.nh.meating[id]`.
import { OPT, optBool } from './opt';
import { christenMonst } from './mname';
import { deaf } from './deafstate';
import { bumpConduct } from './conduct';
import { questMonDef } from './questmon';
import { questStatus } from './queststate';
import { levelDifficulty } from './levdiff';
import { isVampshifter, monHatesSilver, restoreCham } from './chamstate';
import { fleshPetrifies, resistsSton } from './stonestate';
import { isWiz } from './wizstate';
import { isUniqueRelic, monHasAmulet, uHave } from './uhave';
import { isQuestArtifact } from './artistate';
import { isPoisoned } from './poisonstate';
import { resists } from './mresist';
import { isCovetous, isDemon, isRider, wants } from './mondata';
import {
  getLevel,
  getPlayer,
  sortedIds,
  type Ctx,
  type Entity,
  type EntityId,
  type Json,
  type LevelId,
  type MonsterDef,
  type ModApi,
  type Msg,
  reindex,
} from '@nh/core';
import { makemon, mnextoPos, rndmonst } from './generation';
import { isExtinct, MAXMONNO, mbirthLimit } from './vanquished';
import { wormArrive, wormLeave } from './worm';
import { wormRec } from './wormstate';
import { skillLevel } from './skills';
import { nhData } from './items';
import { putSaddleOnMon } from './saddle';
import { ROLES_TAB } from './roletab';
import { urole } from './urole';
import { isFleeing, monflee, stopFleeing } from './monflee';
import { forgetMonster, heroSees } from './mongear';
import { setWaryDog } from './mondeath';
import { heroForm } from './upoly';
import { hideMonst } from './hide';
import {
  catchUpRegen,
  frozenTime,
  forgetMState,
  isFrozen,
  isMConfused,
  mcansee,
  mstratOf,
  paralyzeMonst,
} from './mstate';
import { canSpotMon, monNam } from './perception';
import { getMleash, mUnleash, mleashed, oUnleash } from './leashstate';
import { monFemale, objGenderFemale } from './gender';
import { canseemon } from './invis';
import { wakeNearto } from './noise';
import { P, heroHas } from './props';
import { ustuck, setUstuck } from './hackmove';
import { mintrap } from './trap';
import { dismountSteed, isSteed, monPos } from './steedstate';
import { isMtrapped } from './trapstate';
import { eshkOf } from './eshk';
import { clearEmin, isMinion } from './emin';
import { makeHappyShk } from './shk';
import { mhis } from './pronoun';
import { GLOB_OF_GREEN_SLIME } from './globstate';
import { slimeproof } from './slimestate';
import { isMetallic, isOrganic, isRustprone } from './material';

/** ref: include/dog.h dogfood() results, best first */
export const DOGFOOD = 0;
export const CADAVER = 1;
export const ACCFOOD = 2;
export const MANFOOD = 3;
export const APPORT = 4;
export const POISON = 5;
export const UNDEF = 6;
export const TABU = 7;

/** ref: include/mextra.h struct edog (the fields that apply here) */
export interface Edog {
  droptime: number;
  dropdist: number;
  apport: number;
  whistletime: number;
  hungrytime: number;
  /** Previous goal when the hero was out of sight; x = -1/0 when unset. */
  ogoal: [number, number];
  abuse: number;
  mhpmaxPenalty: number;
}

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

function table(ctx: Pick<Ctx, 'state'>, key: string, create: boolean): Table | null {
  const md = ctx.state.modData;
  let root = md['nh'];
  if (!isObj(root)) {
    if (!create) return null;
    root = {};
    md['nh'] = root;
  }
  let t = root[key];
  if (!isObj(t)) {
    if (!create) return null;
    t = {};
    root[key] = t;
  }
  return t;
}

/** The pet's edog record, or null for a monster that was never tame. */
export function edogOf(ctx: Pick<Ctx, 'state'>, id: EntityId): Edog | null {
  const v = table(ctx, 'edog', false)?.[String(id)];
  return isObj(v) ? (v as unknown as Edog) : null;
}

function newEdog(ctx: Pick<Ctx, 'state'>, id: EntityId): Edog {
  const t = table(ctx, 'edog', true) as Table;
  const e: Edog = {
    droptime: 0,
    dropdist: 10000,
    apport: 0,
    whistletime: 0,
    hungrytime: 0,
    ogoal: [-1, -1],
    abuse: 0,
    mhpmaxPenalty: 0,
  };
  t[String(id)] = e as unknown as Json;
  return e;
}

/** `mtmp->meating`: turns left of a meal (0 = not eating). */
export function meating(ctx: Pick<Ctx, 'state'>, id: EntityId): number {
  const v = table(ctx, 'meating', false)?.[String(id)];
  return typeof v === 'number' ? v : 0;
}

export function setMeating(ctx: Pick<Ctx, 'state'>, id: EntityId, n: number): void {
  if (n > 0) (table(ctx, 'meating', true) as Table)[String(id)] = n;
  else {
    const t = table(ctx, 'meating', false);
    if (t) delete t[String(id)];
  }
}

/** ref: src/dogmove.c dog_nutrition(): nutrition of the food, and how long it takes to eat */
export function dogNutrition(ctx: Ctx, mon: Entity, obj: Entity): number {
  const mdef = ctx.defs.monster(mon.def);
  const odef = ctx.defs.object(obj.def);
  let nutrit: number;
  let time: number;
  let full: number;
  if (odef.class === 'food') {
    const corpse = obj.c.item?.corpseOf;
    if (obj.def === 'nh:corpse' && corpse && ctx.defs.isMonster(corpse)) {
      const cdef = ctx.defs.monster(corpse);
      time = 3 + (cdef.weight >> 6);
      nutrit = cdef.nutrition;
    } else {
      time = odef.delay;
      nutrit = odef.food?.nutrition ?? 0;
    }
    full = nutrit;
    const mult = { tiny: 8, small: 6, medium: 5, large: 4, huge: 3, gigantic: 2 }[mdef.size];
    nutrit *= mult;
    const eaten = obj.c.item?.eaten;
    if (eaten !== undefined && full > 0) {
      // ref: eaten_stat(): scale by how much is left
      const scale = (n: number): number => Math.max(1, Math.trunc((n * eaten) / full));
      time = scale(time);
      nutrit = scale(nutrit);
    }
  } else if (odef.class === 'coin') {
    const q = obj.c.item?.quantity ?? 1;
    time = Math.trunc(q / 2000) + 1;
    nutrit = Math.trunc(q / 20);
  } else {
    time = Math.trunc(odef.weight / 20) + 1;
    nutrit = 5 * (odef.food?.nutrition ?? 0);
  }
  setMeating(ctx, mon.id, time);
  return nutrit;
}

/** Forgets the pet records of a monster that is gone. */
export function forgetPet(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  for (const k of ['edog', 'meating']) {
    const t = table(ctx, k, false);
    if (t) delete t[String(id)];
  }
}

export const tameness = (mon: Entity | undefined): number => mon?.c.monster?.tame ?? 0;
export const isTame = (mon: Entity | undefined): boolean => tameness(mon) > 0;

/** ref: include/mondata.h is_domestic() */
export const isDomestic = (def: MonsterDef): boolean => def.flags.includes('domestic');
/** ref: include/mondata.h carnivorous() / herbivorous() (M1_OMNIVORE is both) */
export const carnivorous = (def: MonsterDef): boolean =>
  def.flags.includes('carnivore') || def.flags.includes('omnivore');
export const herbivorous = (def: MonsterDef): boolean =>
  def.flags.includes('herbivore') || def.flags.includes('omnivore');

/** ref: include/mondata.h vegan(): blobs, jellies, fungi, vortices, lights (by class letter) */
const vegan = (def: MonsterDef): boolean => 'bjFvy'.includes(def.glyph.ch);
/** ref: include/mondata.h poisonous() / acidic() */
const poisonous = (def: MonsterDef): boolean => def.flags.includes('pois');
const acidic = (def: MonsterDef): boolean => def.flags.includes('acid');

/** Foods after SLIME_MOLD in objects.h order (dogfood()'s default case: carnivores accept them). */
const AFTER_SLIME_MOLD = new Set([
  'nh:lump_of_royal_jelly',
  'nh:cream_pie',
  'nh:candy_bar',
  'nh:fortune_cookie',
  'nh:pancake',
  'nh:lembas_wafer',
  'nh:cram_ration',
  'nh:food_ration',
  'nh:k_ration',
  'nh:c_ration',
]);

/**
 * How much the monster wants the object, DOGFOOD (best) to TABU. ref: src/dog.c dogfood().
 * Not ported: artifacts other than her quest artifact, ghouls, royal jelly,
 * polymorph food.
 */
export function dogfood(ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity, obj: Entity): number {
  const mdef = ctx.defs.monster(mon.def);
  const odef = ctx.defs.object(obj.def);
  const cursed = obj.c.item?.buc === 'cursed';
  if (isPoisoned(ctx.state, obj) && !resists(ctx, mon, 'poison')) return POISON;
  // `is_quest_artifact(obj) || obj_resists(obj, 0, 95)`: only its sure part (the relics, a
  // Rider's corpse) and her quest artifact; the 5% of other artifacts is not drawn
  if (
    isQuestArtifact(ctx.state, obj) ||
    isUniqueRelic(obj.def) ||
    (obj.def === 'nh:corpse' && isRider(obj.c.item?.corpseOf))
  )
    return cursed ? TABU : APPORT;
  if (odef.class === 'food') {
    const fx = obj.c.item?.corpseOf;
    if (obj.def === 'nh:corpse' && isRider(fx)) return TABU;
    // c*ckatrice or Medusa
    if (
      (obj.def === 'nh:corpse' || obj.def === 'nh:egg') &&
      fx &&
      ctx.defs.isMonster(fx) &&
      fleshPetrifies(ctx.defs.monster(fx)) &&
      !resistsSton(ctx, mon)
    )
      return POISON;
    const carni = carnivorous(mdef);
    const herbi = herbivorous(mdef);
    if (!carni && !herbi) return cursed ? UNDEF : APPORT;
    const starving = isTame(mon) && (edogOf(ctx, mon.id)?.mhpmaxPenalty ?? 0) > 0;
    // even carnivores will eat carrots if they're temporarily blind
    const mblind = !mcansee(ctx, mon.id) && !mdef.flags.includes('noeyes');
    switch (obj.def) {
      case 'nh:tripe_ration':
      case 'nh:meatball':
      case 'nh:meat_ring':
      case 'nh:meat_stick':
      case 'nh:enormous_meatball':
        return carni ? DOGFOOD : MANFOOD;
      case 'nh:egg':
        // ref: likes_fire(): fire vortex, flaming sphere and the lava-lovers
        if (
          fx === 'nh:pyrolisk' &&
          !['nh:fire_vortex', 'nh:flaming_sphere', 'nh:fire_elemental', 'nh:salamander'].includes(
            mdef.id,
          )
        )
          return POISON;
        return carni ? CADAVER : MANFOOD;
      case 'nh:corpse': {
        const fx = obj.c.item?.corpseOf;
        const fptr = fx && ctx.defs.isMonster(fx) ? ctx.defs.monster(fx) : null;
        const old = (obj.c.item?.age ?? ctx.state.turn) + 50 <= ctx.state.turn;
        if (!fptr) return carni ? CADAVER : MANFOOD;
        if (
          (old && fx !== 'nh:lizard' && fx !== 'nh:lichen' && mdef.glyph.ch !== 'F') ||
          (acidic(fptr) && !mdef.resists.includes('acid')) ||
          (poisonous(fptr) && !mdef.resists.includes('poison'))
        )
          return POISON;
        if (vegan(fptr)) return herbi ? CADAVER : MANFOOD;
        return carni ? CADAVER : MANFOOD;
      }
      case GLOB_OF_GREEN_SLIME: // other globs use the default case
        // turning into slime is preferable to starvation
        return starving || slimeproof(mdef) ? ACCFOOD : POISON;
      case 'nh:tin':
        return mdef.flags.includes('metallivore') ? ACCFOOD : MANFOOD;
      case 'nh:apple':
        return herbi ? DOGFOOD : starving ? ACCFOOD : MANFOOD;
      case 'nh:carrot':
        return herbi || mblind ? DOGFOOD : starving ? ACCFOOD : MANFOOD;
      case 'nh:banana':
        // monkeys and apes (tamable) plus sasquatch prefer these, yetis will only eat them if
        // starving
        return mdef.glyph.ch === 'Y' && herbi ? DOGFOOD : herbi || starving ? ACCFOOD : MANFOOD;
      case 'nh:clove_of_garlic':
        return mdef.flags.includes('undead') || isVampshifter(ctx, mon)
          ? TABU
          : herbi || starving
            ? ACCFOOD
            : MANFOOD;
      default:
        if (starving) return ACCFOOD;
        return AFTER_SLIME_MOLD.has(obj.def)
          ? carni
            ? ACCFOOD
            : MANFOOD
          : herbi
            ? ACCFOOD
            : MANFOOD;
    }
  }
  // boulders and rocks: ROCK_CLASS
  if (obj.def === 'nh:boulder' || obj.def === 'nh:statue') return UNDEF;
  if (obj.def === 'nh:amulet_of_strangulation' || obj.def === 'nh:ring_of_slow_digestion')
    return TABU;
  if (odef.material === 'silver' && monHatesSilver(ctx, mon)) return TABU;
  if (mdef.id === 'nh:gelatinous_cube' && isOrganic(odef)) return ACCFOOD;
  if (
    mdef.flags.includes('metallivore') &&
    isMetallic(odef) &&
    (isRustprone(odef) || mdef.id !== 'nh:rust_monster')
  )
    // non-rustproofed ferrous-based metals are preferred
    return isRustprone(odef) && !obj.c.item?.erodeproof ? DOGFOOD : ACCFOOD;
  // the ball and chain fall through to ROCK_CLASS's UNDEF
  return cursed || odef.class === 'ball' || odef.class === 'chain' ? UNDEF : APPORT;
}

/**
 * The pet's edog record, made fresh if it has none (a monster made tame by another mod or a
 * test). Tameness is left as it is. ref: src/dog.c newedog() + initedog()'s record part
 */
export function ensureEdog(ctx: Pick<Ctx, 'state'>, id: EntityId): Edog {
  const old = edogOf(ctx, id);
  if (old) return old;
  const e = newEdog(ctx, id);
  e.apport = getPlayer(ctx.state).c.attributes?.cha ?? 10;
  e.hungrytime = ctx.state.turn + 1000;
  return e;
}

/**
 * Makes the monster a pet with at least the minimum tameness (10 domestic, 5 other); with
 * `everything` the edog record starts fresh. ref: src/dog.c initedog()
 */
export function initedog(ctx: Ctx, id: EntityId, everything: boolean): void {
  const mon = ctx.state.entities[String(id)];
  const m = mon?.c.monster;
  if (!mon || !m) return;
  const minimumtame = isDomestic(ctx.defs.monster(mon.def)) ? 10 : 5;
  m.tame = Math.max(minimumtame, m.tame ?? 0);
  m.peaceful = true;
  let e = edogOf(ctx, id);
  if (everything || !e) {
    setMeating(ctx, id, 0);
    e = newEdog(ctx, id);
    e.apport = getPlayer(ctx.state).c.attributes?.cha ?? 10; // ACURR(A_CHA)
  } else if (e.apport <= 0) e.apport = 1;
  const minhungry = ctx.state.turn + 1000;
  if (e.hungrytime < minhungry) e.hungrytime = minhungry;
  bumpConduct(ctx, 'pets'); // the starting pet too (no livelog)
}

/**
 * The starting pet next to the hero (none with `pettype:none`): her role's pet type, else the
 * `pettype` option's kitten or little dog, else one at random; named by the `dogname`, `catname`
 * or `horsename` option, a little dog without one by its role's name (Slasher, Hachi, Idefix,
 * Sirius); a pony comes wearing a saddle unless she is a pauper.
 * ref: src/dog.c makedog() (MM_EDOG | NO_MINVENT; the saddle by put_saddle_on_mon(NULL, mtmp)).
 * Not ported: the starting pet's close-up look, context.startingpet_typ.
 */
export function makedog(ctx: Ctx): EntityId | null {
  if (ctx.option(OPT.pettype) === 'none') return null;
  const hero = getPlayer(ctx.state);
  const p = hero.c.pos;
  const pm = petType(ctx);
  if (!p || !pm) return null;
  let petname =
    pm.id === LITTLE_DOG
      ? ctx.option(OPT.dogname)
      : pm.id === KITTEN
        ? ctx.option(OPT.catname)
        : pm.id === PONY
          ? ctx.option(OPT.horsename)
          : '';
  // default pet names: all of these names were for dogs
  if (petname === '' && pm.id === LITTLE_DOG) petname = DOG_NAMES[urole(ctx.state)] ?? '';
  // makemon(&mons[pettype], u.ux, u.uy, MM_EDOG | NO_MINVENT): the hero's square is taken, so
  // it goes next to her
  const id = makemon(
    ctx,
    pm,
    { x: p.x, y: p.y },
    {
      adjacentOk: true,
      noInventory: true,
      nogroup: true,
    },
  );
  if (id === null) return null; // pets were genocided [how?]
  // initial horses start wearing a saddle (pauper hero excluded)
  if (pm.id === PONY && !optBool(ctx, OPT.pauper)) putSaddleOnMon(ctx, null, id);
  if (typeof petname === 'string' && petname !== '') christenMonst(ctx, id, petname);
  initedog(ctx, id, true);
  return id;
}

const PONY = 'nh:pony';
const KITTEN = 'nh:kitten';
const LITTLE_DOG = 'nh:little_dog';

/** makedog()'s default names for a little dog. */
const DOG_NAMES: Partial<Record<string, string>> = {
  caveman: 'Slasher', // The Warrior
  samurai: 'Hachi', // Shibuya Station
  barbarian: 'Idefix', // Obelix
  ranger: 'Sirius', // Orion's dog
};

/**
 * The pet type of her role (a Knight's pony, a Wizard's kitten, a Caveman's, Ranger's or
 * Samurai's little dog), else the `pettype` option's cat or dog, else a kitten or a little dog
 * at random ('horse' is accepted but not honoured, as C). ref: src/dog.c pet_type()
 */
function petType(ctx: Ctx): MonsterDef | null {
  const pref = ctx.option(OPT.pettype);
  const id =
    ROLES_TAB[urole(ctx.state)].petnum ??
    (pref === 'cat' ? KITTEN : pref === 'dog' ? LITTLE_DOG : ctx.rng.rn2(2) ? KITTEN : LITTLE_DOG);
  return ctx.defs.isMonster(id) ? ctx.defs.monster(id) : null;
}

/**
 * The spell of create familiar: a tame monster next to her, 1 time in 3 her role's pet type,
 * else a random monster up to 3 levels of difficulty per cleric skill level above the usual
 * ("There seems to be nothing available for a familiar." when none fits); 100 tries.
 * With a figurine, its monster at (x, y) (her own square: next to her; another monster's: none,
 * "The figurine writhes and then shatters into pieces!"); then `rn2(10)`: 0 tame, 1 as made,
 * 2 hostile ("You get a bad feeling about this."), else by its BUC (blessed tame, uncursed as
 * made, cursed hostile). A figurine of an extinct kind with a birth limit (the Nazgul, the
 * erinyes) makes nothing ("... into a pile of dust."). `quietly` (a figurine transforming on its
 * own) gives no messages. ref: src/dog.c make_familiar(), pick_familiar_pm() (no object names,
 * water or minions; NO_MINVENT leaves nothing to wield)
 */
export function makeFamiliar(
  ctx: Ctx,
  x: number,
  y: number,
  figurine?: { obj: Entity; quietly: boolean; level?: LevelId },
): EntityId | null {
  let id: EntityId | null = null;
  let trycnt = 100;
  const fig = figurine?.obj.c.item;
  do {
    let pm: MonsterDef | null;
    if (figurine) {
      // pick_familiar_pm(): the figurine's monster; activating a figurine provides one way to
      // exceed the maximum number of the target critter created--unless it has a special limit
      // (erinys, Nazgul)
      const mndx = fig?.corpseOf;
      pm = mndx && ctx.defs.isMonster(mndx) ? ctx.defs.monster(mndx) : null;
      if (mndx && isExtinct(ctx.state, mndx) && mbirthLimit(mndx) !== MAXMONNO) {
        if (!figurine.quietly) ctx.emit({ type: 'msg', key: 'figurine.dust' });
        pm = null;
      }
    } else if (!ctx.rng.rn2(3)) pm = petType(ctx);
    else {
      const max = 3 * skillLevel(ctx, 'cleric_spell');
      pm = rndmonst(ctx, levelDifficulty(ctx), 0, max);
      if (!pm) ctx.emit({ type: 'msg', key: 'dog.no_familiar' });
    }
    if (!pm) break;
    // MM_EDOG | MM_IGNOREWATER | NO_MINVENT | MM_NOMSG: her own square is taken (makemon()'s
    // `byyou` enexto()); a figurine's other target square must be free (no MM_ADJACENTOK)
    const level = figurine?.level ?? ctx.state.currentLevel;
    const hp = getPlayer(ctx.state).c.pos;
    const byyou = hp?.level === level && hp.x === x && hp.y === y;
    // the figurine's gender (cgend: MM_FEMALE or MM_MALE)
    const female = figurine ? objGenderFemale(ctx.state, figurine.obj.id) : undefined;
    id = makemon(
      ctx,
      pm,
      { x, y },
      {
        level,
        adjacentOk: !figurine || byyou,
        noInventory: true,
        ...(female !== undefined ? { female } : {}),
      },
    );
    if (figurine && id === null) {
      // monster has been genocided or target spot is occupied
      if (!figurine.quietly) ctx.emit({ type: 'msg', key: 'figurine.shatters' });
      break;
    }
  } while (id === null && --trycnt > 0);
  if (id === null) return null;
  // Fixup for figurine of an Angel: makemon() is willing to create a random Angel as either an
  // ordinary monster or as a minion of random allegiance; not the latter here, in case it
  // successfully becomes a pet
  if (figurine && isMinion(ctx.state, id)) clearEmin(ctx, id);
  const m = ctx.state.entities[String(id)]?.c.monster;
  let reallytame = true;
  if (figurine && m) {
    // figurine; resulting monster might not become a pet
    let chance = ctx.rng.rn2(10); // 0==tame, 1==peaceful, 2==hostile
    if (chance > 2) chance = fig?.buc === 'blessed' ? 0 : fig?.buc !== 'cursed' ? 1 : 2;
    // 0,1,2:  b=80%,10,10; nc=10%,80,10; c=10%,10,80
    if (chance > 0) {
      reallytame = false; // not tame after all
      if (chance === 2) {
        // hostile (cursed figurine)
        if (!figurine.quietly) ctx.emit({ type: 'msg', key: 'figurine.bad_feeling' });
        m.peaceful = false;
      }
    }
  }
  if (reallytame) initedog(ctx, id, true);
  if (m) m.asleep = false;
  return id;
}

/** "The kitten yowls!" ref: src/sounds.c yelp() (cats yowl, dogs yelp) */
export function yelp(ctx: Ctx, mon: Entity): void {
  if (isFrozen(ctx, mon.id) || mon.c.monster?.asleep || !canSpotMon(ctx, mon)) return;
  const ch = ctx.defs.monster(mon.def).glyph.ch;
  if (ch !== 'f' && ch !== 'd') return;
  ctx.emit({
    type: 'msg',
    // a deaf hero sees it arch or recoil
    key: deaf(ctx.state)
      ? ch === 'f'
        ? 'dog.arches'
        : 'dog.recoils'
      : ch === 'f'
        ? 'dog.yowls'
        : 'dog.yelps',
    params: { mon: monNam(ctx, mon) },
  });
  ctx.interrupt(); // if (context.run) nomul(0)
}

/** "The kitten hisses!" ref: src/sounds.c growl(), growl_sound() */
export function growl(ctx: Ctx, mon: Entity): void {
  if (isFrozen(ctx, mon.id) || mon.c.monster?.asleep || !canSpotMon(ctx, mon)) return;
  const ch = ctx.defs.monster(mon.def).glyph.ch;
  if (ch !== 'f' && ch !== 'd') return;
  ctx.emit({
    type: 'msg',
    key: ch === 'f' ? 'dog.hisses' : 'dog.growls',
    params: { mon: monNam(ctx, mon) },
  });
  ctx.interrupt();
}

/**
 * "The kitten whimpers." (a dog whines, a rodent squeals), waking the monsters within its level
 * times 6 (distance squared). ref: src/sounds.c whimper() (no hallucinatory sounds)
 */
export function whimper(ctx: Ctx, mon: Entity): void {
  if (isFrozen(ctx, mon.id) || mon.c.monster?.asleep) return;
  const def = ctx.defs.monster(mon.def);
  const verb =
    def.sound === 'mew' || def.sound === 'growl'
      ? 'dog.whimpers'
      : def.sound === 'bark'
        ? 'dog.whines'
        : def.sound === 'squeak'
          ? 'dog.squeals'
          : null;
  if (!verb) return;
  ctx.emit({ type: 'msg', key: verb, params: { mon: monNam(ctx, mon) } });
  ctx.interrupt(); // if (context.run) nomul(0)
  const p = mon.c.pos;
  if (p) wakeNearto(ctx, p.x, p.y, (mon.c.monster?.level ?? 0) * 6);
}

/**
 * The hero mistreats a pet: tameness drops by one (and the abuse is remembered), it yelps or
 * growls (halved with Aggravate monster or Conflict); one no longer tame pulls free of its leash.
 * ref: src/dog.c abuse_dog()
 */
export function abuseDog(ctx: Ctx, id: EntityId): void {
  const mon = ctx.state.entities[String(id)];
  const m = mon?.c.monster;
  if (!mon || !m || !m.tame) return;
  if (heroHas(ctx.state, P.AGGRAVATE_MONSTER) || heroHas(ctx.state, P.CONFLICT))
    m.tame = Math.trunc(m.tame / 2);
  else m.tame--;
  if (m.tame) {
    const e = edogOf(ctx, id);
    if (e) e.abuse++;
  } else delete m.tame;
  if (!m.tame && mleashed(ctx, id))
    mUnleash(ctx, mon, {
      seen: canseemon(ctx, mon),
      name: monNam(ctx, mon),
      his: () => mhis(ctx, mon),
    });
  if (m.tame && ctx.rng.rn2(m.tame)) yelp(ctx, mon);
  else growl(ctx, mon);
}

/**
 * The hero hit (`dmg` > 0) or kicked her pet: abuse, then it flees for a while.
 * ref: src/uhitm.c hmon_hitmon_pet() (melee: `10 * rnd(dmg)`), src/dokick.c kickdmg()
 */
export function hurtPet(ctx: Ctx, id: EntityId, fleetime: number, destroyed: boolean): void {
  abuseDog(ctx, id);
  const mon = ctx.state.entities[String(id)];
  if (!destroyed && isTame(mon)) monflee(ctx, id, fleetime, false, false, true);
}

/**
 * Food or magic makes the monster peaceful, and tame if it can be; a pet catches and eats thrown
 * food it likes. Returns true when the food was eaten (it is gone) or the monster was just
 * tamed; a shopkeeper is only made happy; `blessedScroll` (a blessed scroll of taming) tames an
 * already tame one more. ref: src/dog.c tamedog() (no full moon or minions)
 */
export function tamedog(
  ctx: Ctx,
  id: EntityId,
  food: Entity | null,
  givemsg: boolean,
  eat: (ctx: Ctx, mon: EntityId, obj: Entity, devour: boolean) => void,
  blessedScroll = false,
): boolean {
  const mon = ctx.state.entities[String(id)];
  const m = mon?.c.monster;
  if (!mon || !m) return false;
  const def = questMonDef(ctx.state, ctx.defs.monster(mon.def)); // as role_init() left it
  // reduce timed sleep or paralysis; end indefinite sleep
  if (isFrozen(ctx, id)) paralyzeMonst(ctx, id, Math.trunc((frozenTime(ctx, id) + 1) / 2));
  m.asleep = false;
  // the Wiz, Medusa and the quest nemeses aren't even made peaceful
  if (isWiz(ctx, id) || def.id === 'nh:medusa' || wants(def, 'wantsarti')) return false;

  if (givemsg && !m.peaceful && canSpotMon(ctx, mon)) {
    ctx.emit({
      type: 'msg',
      key: heroHas(ctx.state, P.HALLUC) ? 'dog.really_chill' : 'dog.more_amiable',
      params: { mon: monNam(ctx, mon) },
    });
    givemsg = false;
  }
  m.peaceful = true;
  // if we cannot tame it, at least it's no longer afraid
  stopFleeing(ctx, id);
  // make a grabber let go
  if (ustuck(ctx) === id) setUstuck(ctx, null);

  // feeding it treats makes it tamer
  if (m.tame && food) {
    const tasty = dogfood(ctx, mon, food);
    const e = edogOf(ctx, id);
    if (
      !isFrozen(ctx, id) &&
      !isMConfused(ctx, id) &&
      !meating(ctx, id) &&
      (tasty === DOGFOOD || (tasty <= ACCFOOD && (e?.hungrytime ?? 0) <= ctx.state.turn))
    ) {
      if (canSpotMon(ctx, mon))
        ctx.emit({ type: 'msg', key: 'dog.catches', params: { mon: monNam(ctx, mon) } });
      eat(ctx, id, food, false);
      return true;
    }
    return false;
  }
  // maximum tameness is 20, only reachable via eating; a blessed scroll raises low tameness by 2
  // or 3, uncursed by 0 or 1
  if (m.tame && m.tame < 10) {
    if (m.tame < ctx.rng.rnd(10)) m.tame++;
    if (blessedScroll) m.tame = Math.min(10, m.tame + 2);
    return false;
  }
  // pacify angry shopkeeper but don't tame him
  if (eshkOf(ctx, id)) {
    makeHappyShk(ctx, id);
    return false;
  }
  // monsters with conflicting structures cannot be tamed (minions; the priests and guards are
  // human); covetous monsters and, for a hero not in a demon form, demons never
  const form = heroForm(ctx);
  if (
    isFrozen(ctx, id) ||
    isMinion(ctx.state, id) ||
    isCovetous(def) ||
    def.flags.includes('human') ||
    (isDemon(def) && !(form !== null && isDemon(form))) ||
    (food && dogfood(ctx, mon, food) >= MANFOOD)
  )
    return false;
  // her quest leader is never tamed
  if (id === questStatus(ctx.state).leaderId) return false;
  initedog(ctx, id, !edogOf(ctx, id));
  if (food) eat(ctx, id, food, true); // thrown food is devoured
  if (givemsg && canSpotMon(ctx, mon))
    ctx.emit({
      type: 'msg',
      key: heroHas(ctx.state, P.HALLUC) ? 'dog.approachable' : 'dog.quite_friendly',
      params: { mon: monNam(ctx, mon) },
    });
  return true;
}

/**
 * Whether the monster follows the hero to another level when next to her.
 * ref: src/mondata.c levl_follower(): pets, the Wizard (unless he has the Amulet) and a
 * shopkeeper following her always; stalkers unless fleeing, or even then while she has the Amulet
 */
function levlFollower(ctx: Ctx, mon: Entity): boolean {
  // Wizard with Amulet won't bother trying to follow across levels
  if (isWiz(ctx, mon.id) && monHasAmulet(ctx.state, mon.id)) return false;
  // some monsters will follow even while intending to flee from you
  if (isTame(mon) || isWiz(ctx, mon.id) || eshkOf(ctx, mon.id)?.following) return true; // is_fshk()
  // stalking types follow, but won't when fleeing unless you hold the Amulet
  const def = questMonDef(ctx.state, ctx.defs.monster(mon.def));
  return def.flags.includes('stalk') && (!isFleeing(ctx, mon.id) || uHave(ctx.state, 'amulet'));
}

/**
 * A pet left on a level comes back wilder the longer the hero was away.
 * ref: src/dog.c mon_catchup_elapsed_time() (the tameness part): `wilder = (imv + 75) / 150`
 */
function catchUpTameness(ctx: Ctx, mon: Entity, imv: number): void {
  const m = mon.c.monster;
  if (!m?.tame) return;
  const wilder = Math.trunc((imv + 75) / 150);
  if (m.tame > wilder) m.tame -= wilder;
  else if (m.tame > ctx.rng.rn2(wilder))
    delete m.tame; // untame
  else {
    delete m.tame;
    m.peaceful = false; // hostile
  }
}

/**
 * Adjacent followers come along to the new level and arrive next to the hero, and while she
 * carries the Amulet the Wizard comes from anywhere on the level; a pet still eating stays
 * behind, and so does a monster carrying the Amulet ("The Wizard of Yendor seems very
 * disoriented for a moment."). A leashed pet that stays behind is let go ("Its leash suddenly
 * comes loose.", "The kitten's leash goes slack."). Pets found on an arrival level go wilder for
 * the time she was away. Every monster left behind stays on its level in the state, so the
 * Wizard is always within reach of resurrect() (keep_mon_accessible() needs nothing here).
 * ref: src/dog.c keepdogs(), keep_mon_accessible(), losedogs(), mon_arrive(),
 * mon_catchup_elapsed_time(); src/mondata.c levl_follower()
 */
function changeLevel(ctx: Ctx, from: string, fromPos: { x: number; y: number }, to: string): void {
  const nh = nhData(ctx) as unknown as { levelLeft?: Record<string, number> };
  const left = (nh.levelLeft ??= {});
  left[from] = ctx.state.turn;
  const followers: Entity[] = [];
  const amulet = uHave(ctx.state, 'amulet');
  for (const id of sortedIds(ctx.state)) {
    const mon = ctx.state.entities[String(id)];
    const p = mon?.c.pos;
    if (!mon?.c.monster || !p || p.level !== from) continue;
    // the wiz will level t-port from anywhere to chase the amulet; if you don't have it, will
    // chase you only if in range
    const near = Math.max(Math.abs(p.x - fromPos.x), Math.abs(p.y - fromPos.y)) <= 1;
    if (!(near && levlFollower(ctx, mon)) && !(amulet && isWiz(ctx, id))) continue;
    if (mon.c.monster.asleep || isFrozen(ctx, id)) continue;
    // monster won't follow if it hasn't noticed you yet
    if (mstratOf(ctx, id).waitForU) continue;
    // ref: keepdogs(): a trapped follower tries to escape; still eating or trapped, it stays
    if (isMtrapped(ctx, id)) mintrap(ctx, id);
    const hasAmulet = monHasAmulet(ctx.state, id) !== null;
    if (meating(ctx, id) || isMtrapped(ctx, id) || hasAmulet) {
      if (canSeeOnLevel(ctx, mon, from))
        ctx.emit(
          meating(ctx, id) || isMtrapped(ctx, id)
            ? {
                type: 'msg',
                key: meating(ctx, id) ? 'dog.still_eating' : 'dog.still_trapped',
                params: { mon: `@${mon.def}` },
              }
            : { type: 'msg', key: 'mon.very_disoriented', params: { mon: `@${mon.def}` } },
        );
      // ref: keepdogs(): stay_behind with a leash: "Its leash suddenly comes loose."
      const l = getMleash(ctx, id);
      if (l !== null) {
        ctx.emit({ type: 'msg', key: 'leash.comes_loose', params: { his: hisCap(ctx, mon) } });
        oUnleash(ctx, l);
      }
      continue;
    }
    followers.push(mon);
  }
  // ref: keepdogs(): a leashed pet that does not come along: "The kitten's leash goes slack."
  for (const id of sortedIds(ctx.state)) {
    const mon = ctx.state.entities[String(id)];
    if (!mon?.c.monster || mon.c.pos?.level !== from || followers.includes(mon)) continue;
    const l = getMleash(ctx, id);
    if (l === null) continue;
    ctx.emit({
      type: 'msg',
      key: 'leash.mon_goes_slack',
      params: { mon: canSeeOnLevel(ctx, mon, from) ? `@${mon.def}` : '@pronoun.it' },
    });
    oUnleash(ctx, l);
  }
  // monsters left here earlier have been alone a while: pets go wilder, wounds heal, hiders hide
  const since = left[to];
  if (since !== undefined) {
    for (const id of sortedIds(ctx.state)) {
      const mon = ctx.state.entities[String(id)];
      if (mon?.c.monster && mon.c.pos?.level === to) {
        const elapsed = ctx.state.turn - since;
        if (isTame(mon)) catchUpTameness(ctx, mon, elapsed);
        catchUpRegen(ctx, mon, elapsed);
        // ref: src/restore.c getlev(): "update shape-changers in case protection against them is
        // different now than when the level was saved"
        restoreCham(ctx, mon);
        if (!ctx.state.entities[String(id)]?.c.monster) continue;
        // ref: src/restore.c getlev(): "give hiders a chance to hide before their next move"
        if (elapsed > 0 && elapsed > ctx.rng.rnd(10)) hideMonst(ctx, mon);
      }
    }
  }
  const level = getLevel(ctx.state, to);
  const hero = getPlayer(ctx.state).c.pos;
  if (!hero) return;
  for (const mon of followers) {
    const spot = mnextoPos(ctx, level, mon.id, hero);
    if (!spot) continue; // no room: it stays behind (mon_arrive would migrate it)
    // ref: keepdogs() -> mon_leave() drops a worm's tail; mon_arrive() grows it back
    const segs = wormRec(ctx.state, mon.id) ? wormLeave(ctx, mon.id) : null;
    // ref: mon_arrive(): "in case Protection_from_shape_changers is different now" (before it
    // is placed)
    restoreCham(ctx, mon);
    mon.c.pos = { level: to, x: spot.x, y: spot.y };
    reindex(ctx.state, mon);
    if (segs !== null) wormArrive(ctx, mon.id, segs);
  }
}

/** "His", "Her" or "Its" for the leash coming loose. */
function hisCap(ctx: Ctx, mon: Entity): string {
  const f = ctx.defs.monster(mon.def).flags;
  return f.includes('humanoid')
    ? monFemale(ctx, mon)
      ? '@leash.her'
      : '@leash.his'
    : '@leash.its';
}

/** The hero saw the monster's square when she left (state.visible is still the old level's). */
function canSeeOnLevel(ctx: Ctx, mon: Entity, levelId: string): boolean {
  const p = mon.c.pos;
  const level = ctx.state.levels[levelId];
  return !!p && !!level && ctx.state.visible.includes(p.y * level.width + p.x);
}

/** Dead or departed pets' records are dropped once a turn. */
function cleanup(ctx: Ctx): void {
  for (const k of ['edog', 'meating']) {
    const t = table(ctx, k, false);
    if (!t) continue;
    for (const key of Object.keys(t).sort())
      if (!ctx.state.entities[key]?.c.monster) {
        delete t[key];
        forgetMonster(ctx, Number(key));
        forgetMState(ctx, Number(key));
      }
  }
}

export function registerDog(api: ModApi): void {
  api.on('levelChange', (ctx, c) => {
    if (c.from === null || c.fromPos === null) makedog(ctx);
    else changeLevel(ctx, c.from, c.fromPos, c.to);
  });
  api.on('endOfTurn', cleanup);
}

/**
 * A pet swallowed a monster of type `cdef` whole: half the nourishment of its corpse and a quarter
 * of the eating time. ref: src/uhitm.c mhitm_ad_dgst() (dog_nutrition() of a virtual corpse)
 */
export function swallowedNutrition(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  pet: Entity,
  cdef: MonsterDef,
): void {
  const mult = { tiny: 8, small: 6, medium: 5, large: 4, huge: 3, gigantic: 2 }[
    ctx.defs.monster(pet.def).size
  ];
  // dog_nutrition(): a corpse takes 3 + (cwt >> 6) turns and gives its nutrition times the size
  let meal = 3 + (cdef.weight >> 6);
  let nutrit = cdef.nutrition * mult;
  // only 50% nutrition, 25% of normal eating time
  if (meal > 1) meal = Math.trunc((meal + 3) / 4);
  setMeating(ctx, pet.id, meal);
  if (nutrit > 1) nutrit = Math.trunc(nutrit / 2);
  const edog = edogOf(ctx, pet.id);
  if (edog) edog.hungrytime += nutrit;
}

/**
 * A pet saved by its amulet of life saving (`wasDead`: it was genocided, so it dies anyway):
 * starvation's lost maximum hit points come back; a much-abused pet stops being tame (peaceful
 * 1 time in abuse + 1: "The kitten seems unable to look you in the eye." / "refuses to ...",
 * "avoids your gaze." without eyes), else it stays tame 1 time in tameness + 1 (if not, peaceful
 * 1 time in 2): "The kitten is no longer tame." / "has become feral."; one still tame starts a
 * clean slate (no abuse, its goal forgotten, not hungry for 500 turns).
 * A steed that is no longer tame throws her ("You are thrown off of the pony!").
 * ref: src/dog.c wary_dog() (no minions or leashes; `killed_by_u` is not kept: only the abuse
 * counts)
 */
function waryDog(ctx: Ctx, mon: Entity, wasDead: boolean): void {
  const say = (key: string, params: NonNullable<Msg['params']>): void =>
    ctx.emit({ type: 'msg', key, params });
  const quietly = wasDead;
  setMeating(ctx, mon.id, 0); // finish_meating()
  const m = mon.c.monster;
  if (!m || !m.tame) return;
  const edog = edogOf(ctx, mon.id);
  // if monster was starving when it died, undo that now
  const hp = mon.c.hp;
  if (edog && edog.mhpmaxPenalty && hp) {
    hp.max += edog.mhpmaxPenalty;
    hp.cur += edog.mhpmaxPenalty; // heal it
    edog.mhpmaxPenalty = 0;
  }
  const p = monPos(ctx.state, mon);
  if (edog && edog.abuse > 2) {
    delete m.tame;
    m.peaceful = false;
    if (edog.abuse >= 0 && edog.abuse < 10) if (!ctx.rng.rn2(edog.abuse + 1)) m.peaceful = true;
    if (!quietly && p && heroSees(ctx, p)) {
      const form = heroForm(ctx);
      if (!form || !form.flags.includes('noeyes')) {
        if (!ctx.defs.monster(mon.def).flags.includes('noeyes'))
          say(m.peaceful ? 'dog.wary.unable_look' : 'dog.wary.refuses_look', {
            mon: monNam(ctx, mon),
          });
        else say('dog.wary.avoids_gaze', { mon: monNam(ctx, mon) });
      }
    }
  } else {
    // chance it goes wild anyway - Pet Sematary
    const t = ctx.rng.rn2(m.tame + 1);
    if (t) m.tame = t;
    else {
      delete m.tame;
      m.peaceful = ctx.rng.rn2(2) !== 0;
    }
  }
  if (!m.tame) {
    if (!quietly && canSpotMon(ctx, mon))
      say(m.peaceful ? 'dog.wary.no_longer_tame' : 'dog.wary.feral', {
        mon: monNam(ctx, mon),
      });
    if (isSteed(ctx.state, mon.id)) dismountSteed(ctx, 'thrown');
  } else if (edog) {
    // it's still a pet; start a clean pet-slate now
    edog.abuse = 0;
    edog.ogoal = [-1, -1];
    if (wasDead || edog.hungrytime < ctx.state.turn + 500) edog.hungrytime = ctx.state.turn + 500;
    if (wasDead) {
      edog.droptime = 0;
      edog.dropdist = 10000;
      edog.whistletime = 0;
      edog.apport = 5;
    } // else lifesaved, so retain current values
  }
}

setWaryDog(waryDog);
