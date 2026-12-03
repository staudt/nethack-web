// Monster inventories: starting gear, wearing armor, wielding weapons, picking things up and
// dropping everything on death.
// ref: src/makemon.c m_initweap(), m_initinv(), mongets(); src/worn.c m_dowear();
// src/weapon.c select_hwep(), mon_wield_item(); src/mon.c mpickstuff(); src/steal.c relobj()
import { setPoisoned } from './poisonstate';
import { monHatesSilver } from './chamstate';
import { floorEffectsLate } from './floorfx';
import { egdOf } from './vaultstate';
import { isEarthLevel, isRogueLevel } from './levelflags';
import { resistsSton, touchPetrifies } from './stonestate';
import { isGiant, isRider, isSwimmer, isUnicorn, likesLava, nohands, throwsRocks } from './mondata';
import { isLava, isPool } from './liquid';
import { isSokoban } from './sokoban';
import { BOULDER, boulderAt } from './boulder';
import { monTouchArtifact } from './artifact';
import {
  cellIndex,
  inventoryOf,
  isVisible,
  itemsAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type ItemComponent,
  type Json,
  type Level,
  type MonsterDef,
  type ObjectDef,
} from '@nh/core';
import {
  addToInventory,
  isWornSaddle,
  mksobj,
  mksobjInit,
  placeOnFloor,
  removeFromInventory,
  splitStack,
  weight,
  type ItemCtx,
} from './items';
import { doname, xnameOf } from './objnam';
import { canseemon, monInvisible, seeInvisible, updateMonInvis } from './invis';
import { discover } from './o_init';
import { artiLightRadius, artifactLight, beginBurn } from './burnstate';
import { GLASS_GEMS, REAL_GEMS, gemLedger, rndClass } from './gem';
import { monFloorEffects } from './align';
import { ALIGNED_CLERIC, epriOf } from './epri';
import { emin } from './emin';
import { onameItem } from './artistate';
import { SHOPKEEPER, eshkOf, inAnyShop, inhishop } from './eshk';
import { color } from './hcolor';
import { mspeed } from './mstate';
import { questMonDef } from './questmon';
import { roleIs, type RoleKey } from './urole';
import { rndDefensiveItem, rndMiscItem, rndOffensiveItem, searchesForItem } from './musestate';
import { mhis } from './pronoun';
import { isBallOrChain } from './ballstate';

/** What these functions need: a Ctx without the hero-facing parts. */
export type GearCtx = ItemCtx;

/** The Gnomish Mines (C's In_mines()) */
const MINES = 'nh:mines';

const hasFlag = (def: MonsterDef, f: string): boolean => def.flags.includes(f);
const isArmed = (def: MonsterDef): boolean => def.attacks.some((a) => a.at === 'weapon');
const isStrong = (def: MonsterDef): boolean => hasFlag(def, 'strong');
const isLord = (def: MonsterDef): boolean => hasFlag(def, 'lord');
/** ref: include/mondata.h is_mercenary(): M2_MERC */
const isMercenary = (def: MonsterDef): boolean => hasFlag(def, 'merc');
/** ref: include/mondata.h likes_gold() */
export const likesGold = (def: MonsterDef): boolean => hasFlag(def, 'greedy');
/** ref: include/mondata.h likes_gems() */
export const likesGems = (def: MonsterDef): boolean => hasFlag(def, 'jewels');
/** ref: include/mondata.h likes_objs(): M2_COLLECT or armed */
export const likesObjs = (def: MonsterDef): boolean => hasFlag(def, 'collect') || isArmed(def);

const monOf = (ctx: Pick<GearCtx, 'state' | 'defs'>, id: EntityId) => {
  const e = ctx.state.entities[String(id)];
  if (!e?.c.monster) throw new Error(`Entity ${id} is not a monster`);
  return { e, def: ctx.defs.monster(e.def) };
};

/**
 * Whether the monster is on the Rogue level, where monsters are made without weapons, armor or
 * other items (C's Is_rogue_level(&u.uz): the level being made, or the hero's, which is where
 * the monster is). ref: src/makemon.c m_initweap(), m_initinv()
 */
const onRogueLevel = (ctx: Pick<GearCtx, 'state'>, e: Entity): boolean =>
  isRogueLevel(levelOf(ctx, e));

/** The level a monster is made on (C's u.uz: the level being made, or the hero's). */
const levelOf = (ctx: Pick<GearCtx, 'state'>, e: Entity): Level | undefined =>
  ctx.state.levels[e.c.pos?.level ?? ctx.state.currentLevel];

/** ref: include/monsters.h PM_ELVEN_MONARCH */
const ELVEN_MONARCH = 'nh:elvenking';

// ---------------------------------------------------------------------------------------------
// per-monster flags kept in modData (JSON), keyed by entity id

type JsonObj = { [k: string]: Json };
const isObj = (v: Json | undefined): v is JsonObj =>
  v !== null && v !== undefined && typeof v === 'object' && !Array.isArray(v);

function flagTable(ctx: Pick<GearCtx, 'state'>, key: string, create: boolean): JsonObj | null {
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

/** Whether monster `id` has the named flag set (gearchk, nowep). */
export function monFlag(ctx: Pick<GearCtx, 'state'>, key: string, id: EntityId): boolean {
  return flagTable(ctx, key, false)?.[String(id)] === true;
}

/** Sets or clears a flag. */
export function setMonFlag(
  ctx: Pick<GearCtx, 'state'>,
  key: string,
  id: EntityId,
  on: boolean,
): void {
  if (on) {
    const t = flagTable(ctx, key, true);
    if (t) t[String(id)] = true;
  } else {
    const t = flagTable(ctx, key, false);
    if (t) delete t[String(id)];
  }
}

/** Forgets everything stored about a dead monster. */
export function forgetMonster(ctx: Pick<GearCtx, 'state'>, id: EntityId): void {
  for (const k of ['gearchk', 'nowep', 'mtrack', 'epri', 'eshk', 'emin', 'mname']) {
    const t = flagTable(ctx, k, false);
    if (t) delete t[String(id)];
  }
}

// ---------------------------------------------------------------------------------------------
// the inventory

/**
 * The monster's items in minvent order: newest first (add_to_minv prepends, and merging keeps
 * the old stack's place). ref: src/mkobj.c add_to_minv()
 */
export function minvent(ctx: Pick<GearCtx, 'state'>, id: EntityId): Entity[] {
  return inventoryOf(ctx.state, id).sort(
    (a, b) => (b.c.item?.placed ?? 0) - (a.c.item?.placed ?? 0) || b.id - a.id,
  );
}

/** The monster's wielded weapon, if any. ref: include/monst.h MON_WEP() */
export function monWep(ctx: Pick<GearCtx, 'state'>, id: EntityId): Entity | null {
  return minvent(ctx, id).find((o) => o.c.item?.equipped === 'weapon') ?? null;
}

/** The item worn in an armor slot, if any. ref: src/worn.c which_armor() */
export function whichArmor(
  ctx: Pick<GearCtx, 'state'>,
  id: EntityId,
  slot: NonNullable<ItemComponent['equipped']>,
): Entity | null {
  return minvent(ctx, id).find((o) => o.c.item?.equipped === slot) ?? null;
}

/** Gold the monster carries. ref: src/invent.c findgold() */
export function findGold(ctx: Pick<GearCtx, 'state' | 'defs'>, id: EntityId): Entity | null {
  return inventoryOf(ctx.state, id).find((o) => ctx.defs.object(o.def).class === 'coin') ?? null;
}

const objDef = (ctx: Pick<GearCtx, 'defs'>, id: string): ObjectDef | null =>
  ctx.defs.isObject(id as DefId) ? ctx.defs.object(id as DefId) : null;

/**
 * Gives the monster a new object of type `otyp`; returns its stack, or null when the object
 * does not exist in this port (the caller has already made any rolls C makes before it).
 * ref: src/makemon.c mongets(): a demon's blessed object is cursed; the Candelabrum (Vlad's) has
 * no candles and is uncursed. No minion or player-monster special cases here.
 */
export function mongets(ctx: GearCtx, monId: EntityId, otyp: string): EntityId | null {
  const def = objDef(ctx, otyp);
  if (!def) return null;
  const id = mksobj(ctx, def, { carriedBy: monId });
  // demons never get blessed objects
  const it = ctx.state.entities[String(id)]?.c.item;
  if (it?.buc === 'blessed' && monOf(ctx, monId).def.glyph.ch === '&') it.buc = 'cursed';
  // the Candelabrum comes with no candles, unlit, neither blessed nor cursed
  if (it && def.id === 'nh:candelabrum_of_invocation') {
    it.spe = 0;
    it.age = 0;
    delete it.lit;
    it.buc = 'uncursed';
  }
  return id;
}

/**
 * Rolls mksobj_init() for an object this port lacks, to keep the random stream in step: the
 * class and material are what mksobj_init() and mkobj_erosions() look at.
 */
function burnObj(
  ctx: GearCtx,
  cls: 'weapon' | 'armor' | 'food' | 'tool' | 'wand' = 'weapon',
  material = 'iron',
): void {
  const dummy = { id: 'nh:none' as DefId, class: cls, material, cost: 0 };
  const it = { quantity: 1, buc: 'uncursed', spe: 0 } as ItemComponent;
  mksobjInit(ctx, dummy, it);
}

/** A missing iron weapon (when the object table lacks it). */
const burnWeapon = (ctx: GearCtx): void => burnObj(ctx);

/** Elven gear the object table may lack: its init rolls, by class and material. */
const MISSING_ELVEN: Readonly<Record<string, ['weapon' | 'armor', string]>> = {
  'nh:elven_cloak': ['armor', 'cloth'],
  'nh:elven_leather_helm': ['armor', 'leather'],
  'nh:elven_boots': ['armor', 'leather'],
  'nh:elven_shield': ['armor', 'wood'],
  'nh:elven_short_sword': ['weapon', 'wood'],
  'nh:elven_broadsword': ['weapon', 'wood'],
  'nh:elven_spear': ['weapon', 'wood'],
};

/** mongets() of elven gear: a missing object (a filtered table) only makes its init rolls. */
function elvenGets(ctx: GearCtx, monId: EntityId, otyp: string): void {
  if (mongets(ctx, monId, otyp) !== null) return;
  const m = MISSING_ELVEN[otyp];
  if (m) burnObj(ctx, m[0], m[1]);
}

/**
 * A stack of 3..(oquan+2) missiles. ref: src/makemon.c m_initthrow(): `mksobj(otyp, TRUE, FALSE)`
 * (which rolls its own multigen quantity), then `quan = rn1(oquan, 3)`; orcish arrows are always
 * poisoned.
 */
function mInitThrow(ctx: GearCtx, monId: EntityId, otyp: string, oquan: number): void {
  const def = objDef(ctx, otyp);
  if (!def) {
    ctx.rng.rn2(oquan);
    return;
  }
  const id = mksobj(ctx, def, {});
  const it = ctx.state.entities[String(id)]?.c.item;
  if (it) it.quantity = ctx.rng.rn2(oquan) + 3;
  if (otyp === 'nh:orcish_arrow') setPoisoned(ctx, id, true);
  addToInventory(ctx, monId, id);
}

/**
 * mongets() of a weapon: when the object is missing (a table without it, e.g. a mod that
 * removes it), its init rolls are still made.
 */
function getsOrBurn(ctx: GearCtx, monId: EntityId, otyp: string): void {
  if (mongets(ctx, monId, otyp) === null) burnWeapon(ctx);
}

/** ref: src/makemon.c mkmonmoney() */
export function mkmonmoney(ctx: GearCtx, monId: EntityId, amount: number): void {
  if (amount <= 0) return;
  const def = objDef(ctx, 'nh:gold_piece');
  if (def) mksobj(ctx, def, { init: false, quantity: amount, carriedBy: monId });
}

/**
 * The starting weapons and armor of an armed monster.
 * ref: src/makemon.c m_initweap(), for the roster's kobolds, gnomes, hobbit, orcs, dwarf,
 * giants and ettins, elves, centaurs, ogres, trolls, soldiers, the Watch, the Kops and the demons (the
 * balrog's, Orcus's, the horned devil's, Dispater's and Yeenoghu's own, then S_DEMON falls through
 * to the general case). Objects missing from the object table (a mod
 * that removes them) are not given, but the rolls C makes for them are. (In 5.0 only
 * Uruk-hai are given orcish bows.) Nothing on the Rogue level.
 */
export function mInitWeap(ctx: GearCtx, monId: EntityId, opts: { inMklev?: boolean } = {}): void {
  const { e, def } = monOf(ctx, monId);
  if (onRogueLevel(ctx, e)) return;
  const rng = ctx.rng;
  const ch = def.glyph.ch;
  if (ch === '@' && isMercenary(def)) {
    mercWeapons(ctx, monId, def);
  } else if (ch === '@' && hasFlag(def, 'elf')) {
    // ref: m_initweap() S_HUMAN is_elf()
    if (rng.rn2(2)) elvenGets(ctx, monId, rng.rn2(2) ? 'nh:elven_mithril_coat' : 'nh:elven_cloak');
    if (rng.rn2(2)) elvenGets(ctx, monId, 'nh:elven_leather_helm');
    else if (!rng.rn2(4)) elvenGets(ctx, monId, 'nh:elven_boots');
    if (rng.rn2(2)) elvenGets(ctx, monId, 'nh:elven_dagger');
    switch (rng.rn2(3)) {
      case 0:
        if (!rng.rn2(4)) elvenGets(ctx, monId, 'nh:elven_shield');
        if (rng.rn2(3)) elvenGets(ctx, monId, 'nh:elven_short_sword');
        elvenGets(ctx, monId, 'nh:elven_bow');
        mInitThrow(ctx, monId, 'nh:elven_arrow', 12);
        break;
      case 1:
        elvenGets(ctx, monId, 'nh:elven_broadsword');
        if (rng.rn2(2)) elvenGets(ctx, monId, 'nh:elven_shield');
        break;
      default:
        if (rng.rn2(2)) {
          elvenGets(ctx, monId, 'nh:elven_spear');
          elvenGets(ctx, monId, 'nh:elven_shield');
        }
        break;
    }
    // the Elvenking: a pick-axe 2 times in 3 (always when made with the Plane of Earth), and a
    // crystal ball 1 time in 50
    if (def.id === ELVEN_MONARCH) {
      if (rng.rn2(3) || (opts.inMklev === true && isEarthLevel(ctx.state, levelOf(ctx, e))))
        mongets(ctx, monId, 'nh:pick_axe');
      if (!rng.rn2(50)) mongets(ctx, monId, 'nh:crystal_ball');
    }
  } else if (ch === '@') {
    // ref: m_initweap() S_HUMAN `ptr->msound == MS_PRIEST ||
    // quest_mon_represents_role(ptr, PM_CLERIC)`: a mace, +1..+3, cursed half the time
    if (def.id === ALIGNED_CLERIC || questMonRepresentsRole(ctx, def, 'priest')) {
      const mace = objDef(ctx, 'nh:mace');
      if (mace) {
        const id = mksobj(ctx, mace, { init: false, carriedBy: monId });
        const it = ctx.state.entities[String(id)]?.c.item;
        if (it) {
          it.spe = rng.rnd(3);
          if (rng.rn2(2) === 0) it.buc = 'cursed';
        }
      }
    }
    // ref: m_initweap() S_HUMAN PM_NINJA ("extra quest villains") and MS_GUARDIAN
    else if (def.id === NINJA) {
      mongets(ctx, monId, rng.rn2(4) ? 'nh:shuriken' : 'nh:dart');
      mongets(ctx, monId, rng.rn2(4) ? 'nh:short_sword' : 'nh:axe');
    } else if (def.sound === 'guardian') guardianWeapons(ctx, monId, def.id);
  } else if (ch === 'H') {
    // ref: m_initweap() S_GIANT: "giants get a boulder to throw sometimes, ettins get clubs"
    const ettin = def.id === 'nh:ettin';
    if (rng.rn2(2)) mongets(ctx, monId, ettin ? 'nh:club' : 'nh:boulder');
    if (!ettin && !rng.rn2(5))
      getsOrBurn(ctx, monId, rng.rn2(2) ? 'nh:two_handed_sword' : 'nh:battle_axe');
  } else if (ch === 'h' && def.id === 'nh:hobbit') {
    switch (rng.rn2(3)) {
      case 0:
        mongets(ctx, monId, 'nh:dagger');
        break;
      case 1:
        mongets(ctx, monId, 'nh:elven_dagger');
        break;
      default:
        mongets(ctx, monId, 'nh:sling');
        mInitThrow(ctx, monId, rng.rn2(4) === 0 ? 'nh:flint_stone' : 'nh:rock', 6);
        break;
    }
    if (rng.rn2(10) === 0) mongets(ctx, monId, 'nh:elven_mithril_coat');
    if (rng.rn2(10) === 0) mongets(ctx, monId, 'nh:dwarvish_cloak');
  } else if (ch === 'h' && hasFlag(def, 'dwarf')) {
    if (rng.rn2(7) !== 0) mongets(ctx, monId, 'nh:dwarvish_cloak');
    if (rng.rn2(7) !== 0) mongets(ctx, monId, 'nh:iron_shoes');
    if (rng.rn2(4) === 0) {
      mongets(ctx, monId, 'nh:dwarvish_short_sword');
      // note: you can't use a mattock with a shield
      if (rng.rn2(2) !== 0) mongets(ctx, monId, 'nh:dwarvish_mattock');
      else {
        mongets(ctx, monId, rng.rn2(2) !== 0 ? 'nh:axe' : 'nh:dwarvish_spear');
        mongets(ctx, monId, 'nh:dwarvish_roundshield');
      }
      mongets(ctx, monId, 'nh:dwarvish_iron_helm');
      if (rng.rn2(3) === 0) mongets(ctx, monId, 'nh:dwarvish_mithril_coat');
    } else {
      // a pick-axe 1 time in 3, else a dagger
      if (rng.rn2(3) === 0) mongets(ctx, monId, 'nh:pick_axe');
      else mongets(ctx, monId, 'nh:dagger');
    }
  } else if (ch === 'h') {
    // other S_HUMANOID monsters get nothing here
  } else if (ch === 'o') {
    if (rng.rn2(2) !== 0) mongets(ctx, monId, 'nh:orcish_helm');
    // an orc-captain is equipped as a Mordor orc or an Uruk-hai
    const mm = def.id !== 'nh:orc_captain' ? def.id : rng.rn2(2) ? 'nh:mordor_orc' : 'nh:uruk_hai';
    if (mm === 'nh:mordor_orc') {
      if (!rng.rn2(3)) mongets(ctx, monId, 'nh:scimitar');
      if (!rng.rn2(3)) mongets(ctx, monId, 'nh:orcish_shield');
      if (!rng.rn2(3)) mongets(ctx, monId, 'nh:knife');
      if (!rng.rn2(3)) mongets(ctx, monId, 'nh:orcish_chain_mail');
    } else if (mm === 'nh:uruk_hai') {
      if (!rng.rn2(3)) mongets(ctx, monId, 'nh:orcish_cloak');
      if (!rng.rn2(3)) mongets(ctx, monId, 'nh:orcish_short_sword');
      if (!rng.rn2(3)) mongets(ctx, monId, 'nh:iron_shoes');
      if (!rng.rn2(3)) {
        mongets(ctx, monId, 'nh:orcish_bow');
        mInitThrow(ctx, monId, 'nh:orcish_arrow', 12);
      }
      if (!rng.rn2(3)) mongets(ctx, monId, 'nh:uruk_hai_shield');
    } else if (def.id !== 'nh:orc_shaman' && rng.rn2(2) !== 0) {
      // the other orcs: a goblin always gets the orcish dagger; others pick the dagger or a
      // scimitar
      mongets(
        ctx,
        monId,
        def.id === 'nh:goblin' || rng.rn2(2) === 0 ? 'nh:orcish_dagger' : 'nh:scimitar',
      );
    }
  } else if (ch === 'O') {
    // ref: m_initweap() S_OGRE (no ogre tyrant in the roster)
    if (!rng.rn2(def.id === 'nh:ogre_lord' ? 6 : 12)) getsOrBurn(ctx, monId, 'nh:battle_axe');
    else mongets(ctx, monId, 'nh:club');
  } else if (ch === 'T') {
    // ref: m_initweap() S_TROLL: a ranseur, partisan, glaive or spetum half the time
    if (!rng.rn2(2)) getsOrBurn(ctx, monId, TROLL_POLEARMS[rng.rn2(4)] ?? 'nh:ranseur');
  } else if (ch === 'C') {
    // ref: m_initweap() S_CENTAUR
    if (rng.rn2(2)) {
      if (def.id === 'nh:forest_centaur') {
        mongets(ctx, monId, 'nh:bow');
        mInitThrow(ctx, monId, 'nh:arrow', 12);
      } else {
        mongets(ctx, monId, 'nh:crossbow');
        mInitThrow(ctx, monId, 'nh:crossbow_bolt', 12);
      }
    }
  } else if (ch === 'k') {
    if (rng.rn2(4) === 0) mInitThrow(ctx, monId, 'nh:dart', 12);
  } else if (ch === 'K') {
    // ref: m_initweap() S_KOP: "create Keystone Kops with cream pies to throw"
    if (!rng.rn2(4)) mInitThrow(ctx, monId, 'nh:cream_pie', 2);
    if (!rng.rn2(3)) mongets(ctx, monId, rng.rn2(2) ? 'nh:club' : 'nh:rubber_hose');
  } else if (ch === 'W') {
    // ref: m_initweap() S_WRAITH (the armed barrow wight and the Nazgul)
    mongets(ctx, monId, 'nh:knife');
    mongets(ctx, monId, 'nh:long_sword');
  } else if (ch === 'Z') {
    // ref: m_initweap() S_ZOMBIE (the only armed one is the skeleton)
    if (!rng.rn2(4)) mongets(ctx, monId, 'nh:leather_armor');
    if (!rng.rn2(4)) mongets(ctx, monId, rng.rn2(3) ? 'nh:knife' : 'nh:short_sword');
  } else if (ch === 'A') {
    if (hasFlag(def, 'humanoid')) angelGear(ctx, monId, def);
  } else if (ch !== '&' || hasFlag(def, 'demon')) {
    // ref: m_initweap() S_DEMON: the balrog's bullwhip and broadsword, Orcus's wand, the horned
    // devil's trident or bullwhip, Dispater's wand of striking, Yeenoghu's flail, then for real
    // demons (not the djinni or the mail daemon) the general case
    if (def.id === 'nh:balrog') {
      mongets(ctx, monId, 'nh:bullwhip');
      mongets(ctx, monId, 'nh:broadsword');
    } else if (def.id === 'nh:orcus')
      mongets(ctx, monId, 'nh:wand_of_death'); // the Wand of Orcus
    else if (def.id === 'nh:horned_devil')
      mongets(ctx, monId, rng.rn2(4) ? 'nh:trident' : 'nh:bullwhip');
    else if (def.id === 'nh:dispater') mongets(ctx, monId, 'nh:wand_of_striking');
    else if (def.id === 'nh:yeenoghu') mongets(ctx, monId, 'nh:flail');
    // The general case. ref: m_initweap() `default:` (gnomes and any other armed monster)
    const bias = isLord(def) ? 1 : 0;
    switch (rng.rnd(14 - 2 * bias)) {
      case 1:
        if (isStrong(def)) getsOrBurn(ctx, monId, 'nh:battle_axe');
        else mInitThrow(ctx, monId, 'nh:dart', 12);
        break;
      case 2:
        if (isStrong(def)) getsOrBurn(ctx, monId, 'nh:two_handed_sword');
        else {
          mongets(ctx, monId, 'nh:crossbow');
          mInitThrow(ctx, monId, 'nh:crossbow_bolt', 12);
        }
        break;
      case 3:
        mongets(ctx, monId, 'nh:bow');
        mInitThrow(ctx, monId, 'nh:arrow', 12);
        break;
      case 4:
        if (isStrong(def)) mongets(ctx, monId, 'nh:long_sword');
        else mInitThrow(ctx, monId, 'nh:dagger', 3);
        break;
      case 5:
        if (isStrong(def)) getsOrBurn(ctx, monId, 'nh:lucern_hammer');
        else mongets(ctx, monId, 'nh:aklys');
        break;
      default:
        break;
    }
  }
  // ref: m_initweap() `if ((int) mtmp->m_lev > rn2(75)) mongets(rnd_offensive_item(mtmp))`
  if (monLevel(ctx, monId) > rng.rn2(75)) mongetsMuse(ctx, monId, rndOffensiveItem(ctx, monId));
}

/**
 * A humanoid Angel's minion stuff (bypassing mongets()): a long sword 2 times in 3, else a silver
 * mace, which a lawful one (its god's, or its kind's when it has none yet) makes Sunsword or
 * Demonbane when it is a lord or 1 time in 20 (the artifact made at random, unless it exists);
 * blessed, erodeproof, +0..+3 (the mace +3..+6, weaker against large foes); then a shield of
 * reflection when it is a lord or 1 time in 4, else a large shield, erodeproof and +0.
 * ref: src/makemon.c m_initweap() S_ANGEL
 */
function angelGear(ctx: GearCtx, monId: EntityId, def: MonsterDef): void {
  const rng = ctx.rng;
  const longSword = rng.rn2(3) !== 0;
  const typ: DefId = longSword ? 'nh:long_sword' : 'nh:silver_mace';
  const nam = longSword ? 'Sunsword' : 'Demonbane';
  // maybe promote weapon to an artifact
  const lawful = Math.sign(emin(ctx.state, monId)?.minAlign ?? def.alignment) === 1;
  const promote = (!rng.rn2(20) || isLord(def)) && lawful;
  const wdef = objDef(ctx, typ);
  if (wdef) {
    const id = mksobj(ctx, wdef, { init: false, carriedBy: monId });
    const it = ctx.state.entities[String(id)]?.c.item;
    if (it) {
      if (promote) onameItem(ctx, typ, it, nam, 'random'); // randomly created
      // enhance the weapon
      it.buc = 'blessed';
      it.erodeproof = true;
      // make long sword be +0 to +3, mace be +3 to +6 to compensate for being significantly
      // weaker against large opponents
      it.spe = rng.rn2(4) + (longSword ? 0 : 3);
    }
  } else rng.rn2(4); // (the object is absent: its roll is still made)
  const shield: DefId = !rng.rn2(4) || isLord(def) ? 'nh:shield_of_reflection' : 'nh:large_shield';
  const sdef = objDef(ctx, shield);
  if (sdef) {
    const id = mksobj(ctx, sdef, { init: false, carriedBy: monId });
    const it = ctx.state.entities[String(id)]?.c.item;
    if (it) {
      it.erodeproof = true;
      it.spe = 0;
    }
  }
}

/** mtmp->m_lev */
const monLevel = (ctx: GearCtx, monId: EntityId): number => {
  const { e, def } = monOf(ctx, monId);
  return e.c.monster?.level ?? def.level;
};

/** mongets() of an rnd_*_item() pick (none for 0). */
const mongetsMuse = (ctx: GearCtx, monId: EntityId, otyp: DefId | null): void => {
  if (otyp !== null) mongets(ctx, monId, otyp);
};

/** The trolls' polearms, by m_initweap()'s rn2(4). ref: src/makemon.c m_initweap() S_TROLL */
const TROLL_POLEARMS = ['nh:ranseur', 'nh:partisan', 'nh:glaive', 'nh:spetum'] as const;

/** objects.h PARTISAN .. BEC_DE_CORBIN, in table order (all P_POLEARMS in 5.0). */
const PARTISAN_TO_BEC_DE_CORBIN = [
  'nh:partisan',
  'nh:ranseur',
  'nh:spetum',
  'nh:glaive',
  'nh:halberd',
  'nh:bardiche',
  'nh:voulge',
  'nh:fauchard',
  'nh:guisarme',
  'nh:bill_guisarme',
  'nh:lucern_hammer',
  'nh:bec_de_corbin',
] as const;

const isPolearm = (ctx: GearCtx, id: string): boolean =>
  objDef(ctx, id)?.weapon?.skill === 'polearms';

/**
 * A soldier's or watchman's random polearm: `do w1 = rn1(BEC_DE_CORBIN - PARTISAN + 1,
 * PARTISAN); while (objects[w1].oc_skill != P_POLEARMS)`. When the table has none of them (a
 * mod removed them) it is a spear, with no roll.
 */
function randomPolearm(ctx: GearCtx): string {
  if (!PARTISAN_TO_BEC_DE_CORBIN.some((id) => isPolearm(ctx, id))) return 'nh:spear';
  for (;;) {
    const w = PARTISAN_TO_BEC_DE_CORBIN[ctx.rng.rn2(PARTISAN_TO_BEC_DE_CORBIN.length)];
    if (w && isPolearm(ctx, w)) return w;
  }
}

/** `mongets()` of `otyp` when it exists, else of `fallback` (a table that lacks it). */
const orElse = (ctx: GearCtx, otyp: string, fallback: string): string =>
  objDef(ctx, otyp) ? otyp : fallback;

/** ref: include/monsters.h PM_NINJA */
const NINJA = 'nh:ninja';

/**
 * A human quest leader or nemesis (after role_init()) while the hero is of `role`: C takes it for
 * an archetype of that role (the Arch Priest, a monk's Grand Master; any other role's human
 * leader or nemesis too, as C's macro reads). ref: src/makemon.c quest_mon_represents_role()
 */
function questMonRepresentsRole(ctx: GearCtx, def: MonsterDef, role: RoleKey): boolean {
  if (def.glyph.ch !== '@' || !roleIs(ctx.state, role)) return false;
  const s = questMonDef(ctx.state, def).sound;
  return s === 'leader' || s === 'nemesis';
}

/**
 * A quest guardian's gear by kind: the scholars a knife or dagger, a jacket or cloak, boots and a
 * potion of healing, each by chance; the fighters a sword and armor, maybe boots, a cloak and a
 * bow with arrows; the hunter a short sword or dagger, maybe leather armor, a bow and arrows; the
 * thug a club, a dagger or knife, maybe gloves, a jacket or armor; the neanderthal a club and
 * leather armor. ref: src/makemon.c m_initweap() S_HUMAN `ptr->msound == MS_GUARDIAN`
 */
function guardianWeapons(ctx: GearCtx, monId: EntityId, mm: DefId): void {
  const rng = ctx.rng;
  switch (mm) {
    case 'nh:student':
    case 'nh:attendant':
    case 'nh:abbot':
    case 'nh:acolyte':
    case 'nh:guide':
    case 'nh:apprentice':
      if (rng.rn2(2)) mongets(ctx, monId, rng.rn2(3) ? 'nh:dagger' : 'nh:knife');
      if (rng.rn2(5)) mongets(ctx, monId, rng.rn2(3) ? 'nh:leather_jacket' : 'nh:leather_cloak');
      if (rng.rn2(3)) mongets(ctx, monId, rng.rn2(3) ? 'nh:low_boots' : 'nh:high_boots');
      if (rng.rn2(3)) mongets(ctx, monId, 'nh:potion_of_healing');
      break;
    case 'nh:chieftain':
    case 'nh:page':
    case 'nh:roshi':
    case 'nh:warrior':
      mongets(ctx, monId, rng.rn2(3) ? 'nh:long_sword' : 'nh:short_sword');
      mongets(ctx, monId, rng.rn2(3) ? 'nh:chain_mail' : 'nh:leather_armor');
      if (rng.rn2(2)) mongets(ctx, monId, rng.rn2(2) ? 'nh:low_boots' : 'nh:high_boots');
      if (!rng.rn2(3)) mongets(ctx, monId, 'nh:leather_cloak');
      if (!rng.rn2(3)) {
        mongets(ctx, monId, 'nh:bow');
        mInitThrow(ctx, monId, 'nh:arrow', 12);
      }
      break;
    case 'nh:hunter':
      mongets(ctx, monId, rng.rn2(3) ? 'nh:short_sword' : 'nh:dagger');
      if (rng.rn2(2)) mongets(ctx, monId, rng.rn2(2) ? 'nh:leather_jacket' : 'nh:leather_armor');
      mongets(ctx, monId, 'nh:bow');
      mInitThrow(ctx, monId, 'nh:arrow', 12);
      break;
    case 'nh:thug':
      mongets(ctx, monId, 'nh:club');
      mongets(ctx, monId, rng.rn2(3) ? 'nh:dagger' : 'nh:knife');
      if (rng.rn2(2)) mongets(ctx, monId, 'nh:leather_gloves');
      mongets(ctx, monId, rng.rn2(2) ? 'nh:leather_jacket' : 'nh:leather_armor');
      break;
    case 'nh:neanderthal':
      mongets(ctx, monId, 'nh:club');
      mongets(ctx, monId, 'nh:leather_armor');
      break;
  }
}

/**
 * A mercenary's weapons. ref: src/makemon.c m_initweap() S_HUMAN `is_mercenary(ptr)`, for the
 * Watch and the soldiers and their officers. A table without the polearms, the flail, the
 * broadsword or the silver saber (a mod that removes them) falls back to a spear, init rolls only
 * and a long sword.
 */
function mercWeapons(ctx: GearCtx, monId: EntityId, def: MonsterDef): void {
  const rng = ctx.rng;
  let w1: string | null = null;
  let w2: string | null = null;
  if (def.id === 'nh:watchman' || def.id === 'nh:soldier') {
    if (rng.rn2(3) === 0) {
      // "lance and dwarvish mattock used to be in midst of the polearms but use different
      // skills from polearms and aren't appropriates choices for human soldiers"
      w1 = randomPolearm(ctx);
      w2 = rng.rn2(2) !== 0 ? 'nh:dagger' : 'nh:knife';
    } else w1 = rng.rn2(2) !== 0 ? 'nh:spear' : 'nh:short_sword';
  } else if (def.id === 'nh:sergeant') {
    // FLAIL : MACE
    if (rng.rn2(2)) getsOrBurn(ctx, monId, 'nh:flail');
    else w1 = 'nh:mace';
  } else if (def.id === 'nh:lieutenant') {
    w1 = rng.rn2(2) ? orElse(ctx, 'nh:broadsword', 'nh:long_sword') : 'nh:long_sword';
  } else if (def.id === 'nh:captain' || def.id === 'nh:watch_captain') {
    w1 = rng.rn2(2) ? 'nh:long_sword' : orElse(ctx, 'nh:silver_saber', 'nh:long_sword');
  } else {
    // default: other mercenaries (the vault guard)
    if (rng.rn2(4) === 0) w1 = 'nh:dagger';
    if (rng.rn2(7) === 0) w2 = 'nh:spear';
  }
  if (w1) mongets(ctx, monId, w1);
  if (!w2 && w1 !== 'nh:dagger' && rng.rn2(4) === 0) w2 = 'nh:knife';
  if (w2) mongets(ctx, monId, w2);
}

/** The armor class each mercenary's armor approximates. ref: m_initinv() `mac` */
const MERC_AC: Readonly<Record<string, number>> = {
  'nh:soldier': 3,
  'nh:sergeant': 0,
  'nh:lieutenant': -2,
  'nh:captain': -3,
  'nh:watchman': 3,
  'nh:watch_captain': -2,
  'nh:guard': -1,
};

/**
 * A mercenary's armor, in five rounds that stop once it is armored enough, then the watchman's
 * tin whistle, the vault guard's cursed one, or the soldiers' K- and C-rations and their
 * officers' bugle. ref: src/makemon.c m_initinv() S_HUMAN `is_mercenary(ptr)`. An object
 * missing from the table (a mod that removes it) is not given; armor then makes no creation
 * rolls, the rations and the bugle make theirs.
 */
function mercArmor(ctx: GearCtx, monId: EntityId, def: MonsterDef): void {
  const rng = ctx.rng;
  let mac = MERC_AC[def.id] ?? 0;
  // add_ac(): the armor's bonus counts toward the target
  const add = (otyp: string): void => {
    const id = mongets(ctx, monId, otyp);
    const o = id === null ? undefined : ctx.state.entities[String(id)];
    if (o) mac += armorBonus(ctx, o);
  };
  // round 1: body armor
  if (mac < -1 && rng.rn2(5) !== 0)
    add(rng.rn2(5) !== 0 ? 'nh:plate_mail' : 'nh:crystal_plate_mail');
  else if (mac < 3 && rng.rn2(5) !== 0) add(rng.rn2(3) !== 0 ? 'nh:splint_mail' : 'nh:banded_mail');
  else if (rng.rn2(5) !== 0) add(rng.rn2(3) !== 0 ? 'nh:ring_mail' : 'nh:studded_leather_armor');
  else add('nh:leather_armor');
  // rounds 2 to 5: helmet, shield, boots, gloves or cloak
  const rounds: [string, string][] = [
    ['nh:helmet', 'nh:dented_pot'],
    ['nh:small_shield', 'nh:large_shield'],
    ['nh:low_boots', 'nh:high_boots'],
    ['nh:leather_gloves', 'nh:leather_cloak'],
  ];
  for (const [first, second] of rounds) {
    if (mac < 10 && rng.rn2(3) !== 0) add(first);
    else if (mac < 10 && rng.rn2(2) !== 0) add(second);
  }
  // watch captains get a better weapon instead; most watchmen carry a whistle
  if (def.id === 'nh:watchman') {
    if (rng.rn2(3)) mongets(ctx, monId, 'nh:tin_whistle');
  } else if (def.id === 'nh:guard') {
    // "if hero teleports out of a vault while being confronted by the vault's guard, there is
    // a shrill whistling sound, so guard evidently carries a cursed whistle"
    // (mksobj(TIN_WHISTLE, TRUE, FALSE), curse(), mpickobj())
    const id = mongets(ctx, monId, 'nh:tin_whistle');
    const it = id === null ? undefined : ctx.state.entities[String(id)]?.c.item;
    if (it) it.buc = 'cursed';
  } else if (def.id !== 'nh:watch_captain') {
    // soldiers and their officers: a K-ration, a C-ration, a bugle for officers
    const getsOrRolls = (otyp: string, cls: 'food' | 'tool', material: string): void => {
      if (mongets(ctx, monId, otyp) === null) burnObj(ctx, cls, material);
    };
    if (!rng.rn2(3)) getsOrRolls('nh:k_ration', 'food', 'veggy');
    if (!rng.rn2(2)) getsOrRolls('nh:c_ration', 'food', 'veggy');
    if (def.id !== 'nh:soldier' && !rng.rn2(3)) getsOrRolls('nh:bugle', 'tool', 'copper');
  }
}

/**
 * The extra items of a monster, and its pocket money.
 * ref: src/makemon.c m_initinv(); `depth` is level_difficulty(). Asmodeus gets wands of cold
 * and fire; mummies get their wrapping, nymphs roll for a mirror and a potion of object
 * detection (neither is in the table yet: only the rolls), leprechauns get d(depth, 30) gold,
 * giants gems, minotaurs 1 time in 8 a wand of digging, and gnomes a candle (1 in 20 in the
 * Mines while `inMklev`, else 1 in 60; lit in the dark); then, but for most soldiers
 * (`rn2(13)`), a defensive and a misc item by m_lev. Nothing on the Rogue level.
 */
export function mInitInv(
  ctx: GearCtx,
  monId: EntityId,
  depth: number,
  opts: { inMklev?: boolean } = {},
): void {
  const { e, def } = monOf(ctx, monId);
  if (onRogueLevel(ctx, e)) return;
  const rng = ctx.rng;
  if (def.glyph.ch === '@' && isMercenary(def)) mercArmor(ctx, monId, def);
  else if (def.id === SHOPKEEPER) {
    // ref: m_initinv() S_HUMAN PM_SHOPKEEPER: a skeleton key, then from rn2(4) on (falling
    // through): a wand of magic missile, a potion of extra healing, of healing, a wand of striking
    mongets(ctx, monId, 'nh:skeleton_key');
    const r = rng.rn2(4);
    if (r <= 0) mongets(ctx, monId, 'nh:wand_of_magic_missile');
    if (r <= 1) mongets(ctx, monId, 'nh:potion_of_extra_healing');
    if (r <= 2) mongets(ctx, monId, 'nh:potion_of_healing');
    mongets(ctx, monId, 'nh:wand_of_striking');
  } else if (def.id === ALIGNED_CLERIC || questMonRepresentsRole(ctx, def, 'priest')) {
    // ref: m_initinv() S_HUMAN `MS_PRIEST || quest_mon_represents_role(ptr, PM_CLERIC)`: a robe, or 1 time in 7 a cloak of protection (2 in 3)
    // or of magic resistance (a table without them gives the robe), a small shield and
    // rn1(10, 20) gold
    const cloak = rng.rn2(7)
      ? 'nh:robe'
      : rng.rn2(3)
        ? 'nh:cloak_of_protection'
        : 'nh:cloak_of_magic_resistance';
    mongets(ctx, monId, orElse(ctx, cloak, 'nh:robe'));
    mongets(ctx, monId, 'nh:small_shield');
    mkmonmoney(ctx, monId, rng.rn2(10) + 20);
  } else if (questMonRepresentsRole(ctx, def, 'monk')) {
    // ref: m_initinv() S_HUMAN quest_mon_represents_role(ptr, PM_MONK): a robe, 1 time in 11 a
    // cloak of magic resistance
    mongets(ctx, monId, rng.rn2(11) ? 'nh:robe' : 'nh:cloak_of_magic_resistance');
  }
  // ref: m_initinv() S_LICH: a master lich 1 time in 13 an athame (or 1 time in 7 a wand of
  // nothing, which this port lacks: only its init rolls); an arch-lich 1 time in 3 an athame (2
  // in 3) or a quarterstaff, at least +1 (rnd(3) when under +2), erodeproof 1 time in 4 (the
  // mksobj() arguments drawn left to right)
  if (def.id === 'nh:master_lich' && !rng.rn2(13)) {
    if (rng.rn2(7)) mongets(ctx, monId, 'nh:athame');
    else if (mongets(ctx, monId, 'nh:wand_of_nothing') === null) burnObj(ctx, 'wand', 'wood');
  } else if (def.id === 'nh:arch_lich' && !rng.rn2(3)) {
    const odef = objDef(ctx, rng.rn2(3) ? 'nh:athame' : 'nh:quarterstaff');
    const artif = !rng.rn2(13);
    if (odef) {
      const oid = mksobj(ctx, odef, { artif, carriedBy: monId });
      const it = ctx.state.entities[String(oid)]?.c.item;
      if (it && (it.spe ?? 0) < 2) it.spe = rng.rnd(3);
      if (it && !rng.rn2(4)) it.erodeproof = true;
    }
  }
  // ref: m_initinv() S_MUMMY
  if (def.glyph.ch === 'M' && rng.rn2(7)) mongets(ctx, monId, 'nh:mummy_wrapping');
  // ref: m_initinv() S_NYMPH, S_LEPRECHAUN
  if (def.glyph.ch === 'n') {
    if (!rng.rn2(2)) mongets(ctx, monId, 'nh:mirror');
    if (!rng.rn2(2)) mongets(ctx, monId, 'nh:potion_of_object_detection');
  }
  if (def.glyph.ch === 'l') mkmonmoney(ctx, monId, rng.d(depth, 30));
  // ref: m_initinv() S_DEMON: the ice devil's spear 1 time in 4, Asmodeus's wands of cold and fire
  if (def.id === 'nh:ice_devil' && !rng.rn2(4)) {
    mongets(ctx, monId, 'nh:spear');
  } else if (def.id === 'nh:asmodeus') {
    mongets(ctx, monId, 'nh:wand_of_cold');
    mongets(ctx, monId, 'nh:wand_of_fire');
  }
  // ref: m_initinv() S_WRAITH: the Nazgul carries a cursed ring of invisibility (not worn)
  if (def.id === 'nh:nazgul') {
    const ring = objDef(ctx, 'nh:ring_of_invisibility');
    if (ring) {
      const rid = mksobj(ctx, ring, { init: false, carriedBy: monId });
      const it = ctx.state.entities[String(rid)]?.c.item;
      if (it) it.buc = 'cursed'; // curse(otmp)
    }
  }
  // ref: m_initinv() S_GNOME: a candle, more often in the Mines while the level is made; lit
  // when the gnome stands in the dark (mpickobj() may merge it away: then it stays unlit)
  if (def.glyph.ch === 'G') {
    const e = ctx.state.entities[String(monId)];
    const pos = e?.c.pos;
    const level = pos ? ctx.state.levels[pos.level] : undefined;
    const inMines = level?.dungeon === MINES && opts.inMklev === true;
    if (!rng.rn2(inMines ? 20 : 60)) {
      const odef = objDef(ctx, rng.rn2(4) ? 'nh:tallow_candle' : 'nh:wax_candle');
      if (odef) {
        const cid = mksobj(ctx, odef, { quantity: 1 });
        const stack = addToInventory(ctx, monId, cid);
        const candle = ctx.state.entities[String(cid)];
        if (stack === cid && candle && pos && level && level.lit[pos.y * level.width + pos.x] !== 1)
          beginBurn(ctx, candle, false);
      }
    }
  }
  // ref: m_initinv() S_GIANT: a minotaur gets a wand of digging 1 time in 8 (always when made
  // with the Plane of Earth); is_giant(): rn2(m_lev / 2) stacks of 3..4 gems or glass
  if (def.id === 'nh:minotaur') {
    const e = ctx.state.entities[String(monId)];
    if (!rng.rn2(8) || (opts.inMklev === true && e && isEarthLevel(ctx.state, levelOf(ctx, e))))
      mongets(ctx, monId, 'nh:wand_of_digging');
  } else if (def.glyph.ch === 'H' && isGiant(def)) {
    const e = ctx.state.entities[String(monId)];
    const lev = Math.trunc((e?.c.monster?.level ?? def.level) / 2);
    for (let cnt = lev > 0 ? rng.rn2(lev) : 0; cnt; cnt--) {
      const otyp = rndClass(
        rng,
        ctx.defs,
        [...REAL_GEMS, ...GLASS_GEMS],
        gemLedger(ctx.state, e?.c.pos?.level ?? ctx.state.currentLevel),
      );
      const id = mksobj(ctx, ctx.defs.object(otyp), { init: false });
      const it = ctx.state.entities[String(id)]?.c.item;
      if (it) it.quantity = rng.rn2(2) + 3; // rn1(2, 3)
      addToInventory(ctx, monId, id);
    }
  }
  // ordinary soldiers rarely have access to magic (or gold :-)
  if (def.id === 'nh:soldier' && rng.rn2(13)) return;
  // ref: m_initinv() `m_lev > rn2(50)`, `m_lev > rn2(100)`
  if (monLevel(ctx, monId) > rng.rn2(50)) mongetsMuse(ctx, monId, rndDefensiveItem(ctx, monId));
  if (monLevel(ctx, monId) > rng.rn2(100)) mongetsMuse(ctx, monId, rndMiscItem(ctx, monId));
  if (likesGold(def) && !findGold(ctx, monId) && rng.rn2(5) === 0) {
    const has = inventoryOf(ctx.state, monId).length > 0;
    mkmonmoney(ctx, monId, rng.d(depth, has ? 5 : 10));
  }
}

// ---------------------------------------------------------------------------------------------
// armor

const armorBonus = (ctx: Pick<GearCtx, 'defs'>, o: Entity): number =>
  (ctx.defs.object(o.def).armor?.ac ?? 0) + (o.c.item?.spe ?? 0);

/** ref: include/mondata.h cantweararm(): small (or tiny) monsters slip out of suits. */
const sliparm = (def: MonsterDef): boolean => def.size === 'tiny' || def.size === 'small';
const breakarm = (def: MonsterDef): boolean =>
  !sliparm(def) &&
  (def.size === 'large' ||
    def.size === 'huge' ||
    def.size === 'gigantic' ||
    (def.size !== 'small' && !hasFlag(def, 'humanoid')));
const cantWearArm = (def: MonsterDef): boolean => breakarm(def) || sliparm(def);
/** ref: include/obj.h WrappingAllowed() (cloaks): humanoid, small to huge */
const wrappingAllowed = (def: MonsterDef): boolean =>
  hasFlag(def, 'humanoid') && def.size !== 'tiny' && def.size !== 'gigantic';

type ArmorSlotName = 'amulet' | 'shirt' | 'cloak' | 'helm' | 'shield' | 'gloves' | 'boots' | 'body';

/** The amulets a monster puts on. ref: src/worn.c m_dowear_type() W_AMUL */
const MON_AMULETS: readonly string[] = [
  'nh:amulet_of_life_saving',
  'nh:amulet_of_reflection',
  'nh:amulet_of_guarding',
];
const AMULET_OF_GUARDING = 'nh:amulet_of_guarding';

/**
 * A monster not already fast prefers speed boots. ref: src/worn.c extra_pref() (its permspeed:
 * the speed the boots do not give)
 */
const extraPref = (ctx: GearCtx, monId: EntityId, o: Entity): number =>
  o.def === 'nh:speed_boots' && mspeed(ctx, monId) !== 'fast' ? 20 : 0;

/** One slot of m_dowear(); returns the item newly worn, if any. ref: src/worn.c m_dowear_type() */
function mDoWearType(
  ctx: GearCtx,
  monId: EntityId,
  slot: ArmorSlotName,
  creation: boolean,
  racialException: boolean,
): boolean {
  const { def } = monOf(ctx, monId);
  const mon = ctx.state.entities[String(monId)];
  if (!mon) return false;
  const items = minvent(ctx, monId);
  const old = items.find((o) => o.c.item?.equipped === slot) ?? null;
  if (old?.c.item?.buc === 'cursed') return false;
  // no amulet better than life-saving or reflection
  if (old && slot === 'amulet' && old.def !== AMULET_OF_GUARDING) return false;
  let best: Entity | null = old;
  for (const o of items) {
    if (slot === 'amulet') {
      if (!MON_AMULETS.includes(o.def)) continue;
      // for 'best' to be non-null, it must be an amulet of guarding; life-saving and reflection
      // don't get here due to early return and other amulets of guarding can't be any better
      if (!best || o.def !== AMULET_OF_GUARDING) {
        best = o;
        if (best.def !== AMULET_OF_GUARDING) break; // life-saving or reflection; use it
      }
      continue;
    }
    const od = ctx.defs.object(o.def);
    if (od.armor?.slot !== slot) continue;
    // mummy wrapping is the only cloak allowed when bigger than human
    if (
      slot === 'cloak' &&
      (def.size === 'large' || def.size === 'huge' || def.size === 'gigantic') &&
      o.def !== 'nh:mummy_wrapping'
    )
      continue;
    // avoid a mummy wrapping if it will let the hero see the monster (unless this is a new mummy)
    if (
      slot === 'cloak' &&
      o.def === 'nh:mummy_wrapping' &&
      monInvisible(ctx, mon) &&
      !seeInvisible(ctx.state) &&
      !creation
    )
      continue;
    // ref: m_dowear_type() W_ARM with the racial exception: hobbits wear elven armor
    if (slot === 'body' && racialException && !(def.id === 'nh:hobbit' && /elven/.test(o.def)))
      continue;
    // changing alignment is not implemented for monsters; priests and minions could change
    // alignment but wouldn't want to, so they reject helms of opposite alignment
    if (o.def === 'nh:helm_of_opposite_alignment' && (epriOf(ctx, monId) || emin(ctx.state, monId)))
      continue;
    if (o.c.item?.equipped) continue;
    if (
      best &&
      armorBonus(ctx, best) + extraPref(ctx, monId, best) >=
        armorBonus(ctx, o) + extraPref(ctx, monId, o)
    )
      continue;
    best = o;
  }
  if (!best || best === old) return false;
  // same auto-cursing behavior as for hero
  const autocurse =
    (best.def === 'nh:helm_of_opposite_alignment' || best.def === 'nh:dunce_cap') &&
    best.c.item?.buc !== 'cursed';

  const sawmon = canseemon(ctx, mon);
  if (!creation) {
    if (sawmon) {
      ctx.emit(
        old
          ? {
              type: 'msg',
              key: 'mon.removes_puts_on',
              params: {
                mon: `@${def.id}`,
                old: doname(ctx.state, ctx.defs, old),
                item: doname(ctx.state, ctx.defs, best),
              },
            }
          : {
              type: 'msg',
              key: 'mon.puts_on',
              params: { mon: `@${def.id}`, item: doname(ctx.state, ctx.defs, best) },
            },
      );
      if (autocurse)
        ctx.emit({
          type: 'msg',
          key: 'mon.helm_glows',
          params: {
            mon: `@${def.id}`,
            item: xnameOf(ctx.state, ctx.defs, best),
            color: color('black'), // (no hallucinated colours: no cosmetic rng here)
          },
        });
    }
  }
  if (autocurse && best.c.item) best.c.item.buc = 'cursed';
  if (old?.c.item) old.c.item.equipped = null;
  if (old) updateMonInvis(ctx, mon, old, false);
  const bi = best.c.item;
  if (bi) bi.equipped = slot;
  // ref: m_dowear_type(): gold dragon armor begins to shine as it is put on
  if (!creation && artifactLight(best) && mon.c.pos && sees(ctx, mon.c.pos)) {
    const how = `@arti.light.${artiLightRadius(best)}`;
    const item = xnameOf(ctx.state, ctx.defs, best);
    if (sawmon)
      ctx.emit({
        type: 'msg',
        key: 'mon.begins_to_shine',
        params: { mon: `@${def.id}`, item, how },
      });
    else if (canseemon(ctx, mon))
      ctx.emit({ type: 'msg', key: 'mon.is_shining', params: { mon: `@${def.id}`, item, how } });
  }
  updateMonInvis(ctx, mon, best, true);
  // if she couldn't see it but now can, or vice versa
  if (!creation && sawmon !== canseemon(ctx, mon) && monInvisible(ctx, mon)) {
    if (!seeInvisible(ctx.state)) {
      ctx.emit({ type: 'msg', key: 'mon.suddenly_unseen', params: { mon: `@${def.id}` } });
      discover(ctx, best.def);
    }
  }
  return true;
}

/**
 * The monster puts on the best armor it carries in each slot; returns whether anything changed.
 * ref: src/worn.c m_dowear(). Simplifications: the donning delay (mfrozen) is not applied, and
 * the other special cases do not exist. Amulets: life saving or reflection, else guarding.
 */
export function mDoWear(ctx: GearCtx, monId: EntityId, creation: boolean): boolean {
  const { def } = monOf(ctx, monId);
  if (def.size === 'tiny' || nohands(def) || hasFlag(def, 'animal')) return false;
  // give mummies a chance to wear their wrappings and let skeletons wear their initial armor
  if (hasFlag(def, 'mindless') && (!creation || (def.glyph.ch !== 'M' && def.id !== 'nh:skeleton')))
    return false;
  let changed = mDoWearType(ctx, monId, 'amulet', creation, false);
  const canWearArmor = !cantWearArm(def);
  if (canWearArmor && !whichArmor(ctx, monId, 'body'))
    changed = mDoWearType(ctx, monId, 'shirt', creation, false) || changed;
  if (canWearArmor || wrappingAllowed(def))
    changed = mDoWearType(ctx, monId, 'cloak', creation, false) || changed;
  changed = mDoWearType(ctx, monId, 'helm', creation, false) || changed;
  const wep = monWep(ctx, monId);
  if (!wep || !ctx.defs.object(wep.def).weapon?.bimanual)
    changed = mDoWearType(ctx, monId, 'shield', creation, false) || changed;
  changed = mDoWearType(ctx, monId, 'gloves', creation, false) || changed;
  if (!hasFlag(def, 'slithy'))
    changed = mDoWearType(ctx, monId, 'boots', creation, false) || changed;
  changed = mDoWearType(ctx, monId, 'body', creation, !canWearArmor) || changed;
  return changed;
}

/** Whether the hero can see the cell. */
function sees(ctx: Pick<GearCtx, 'state'>, pos: { level: string; x: number; y: number }): boolean {
  if (pos.level !== ctx.state.currentLevel) return false;
  const level = ctx.state.levels[pos.level];
  return level !== undefined && isVisible(ctx.state, cellIndex(level, pos.x, pos.y));
}
export { sees as heroSees };

// ---------------------------------------------------------------------------------------------
// weapons

const CORPSE = 'nh:corpse';

/**
 * Weapons in order of preference, a cockatrice corpse first. ref: src/weapon.c hwep[]. Entries
 * the table lacks are skipped by the lookup.
 */
const HWEP: readonly string[] = [
  CORPSE, // cockatrice corpse
  'nh:tsurugi',
  'nh:runesword',
  'nh:dwarvish_mattock',
  'nh:two_handed_sword',
  'nh:battle_axe',
  'nh:katana',
  'nh:unicorn_horn',
  'nh:crysknife',
  'nh:trident',
  'nh:long_sword',
  'nh:elven_broadsword',
  'nh:broadsword',
  'nh:scimitar',
  'nh:silver_saber',
  'nh:morning_star',
  'nh:elven_short_sword',
  'nh:dwarvish_short_sword',
  'nh:short_sword',
  'nh:orcish_short_sword',
  'nh:silver_mace',
  'nh:mace',
  'nh:axe',
  'nh:dwarvish_spear',
  'nh:silver_spear',
  'nh:elven_spear',
  'nh:spear',
  'nh:orcish_spear',
  'nh:flail',
  'nh:bullwhip',
  'nh:quarterstaff',
  'nh:javelin',
  'nh:aklys',
  'nh:club',
  'nh:pick_axe',
  'nh:rubber_hose',
  'nh:war_hammer',
  'nh:silver_dagger',
  'nh:elven_dagger',
  'nh:dagger',
  'nh:orcish_dagger',
  'nh:athame',
  'nh:scalpel',
  'nh:knife',
  'nh:worm_tooth',
];

/**
 * The best hand-to-hand weapon the monster carries. ref: src/weapon.c select_hwep(): an artifact
 * weapon it can touch comes first; giants prefer clubs, the balrog its bullwhip while she wields
 * a weapon; then a cockatrice corpse for a gloved or stoning-resistant monster; only strong
 * monsters without a shield may use two-handed weapons. A silver-hater skips silver.
 */
export function selectHwep(ctx: GearCtx, monId: EntityId): Entity | null {
  const { e, def } = monOf(ctx, monId);
  const strong = isStrong(def);
  const wearingShield = whichArmor(ctx, monId, 'shield') !== null;
  const items = minvent(ctx, monId);
  // prefer artifacts to everything else
  for (const o of items) {
    const od = objDef(ctx, o.def);
    if (
      od?.class === 'weapon' &&
      o.c.item?.artifact !== undefined &&
      monTouchArtifact(ctx, o, monId) &&
      ((strong && !wearingShield) || !od.weapon?.bimanual)
    )
      return o;
  }
  // "giants just love to use clubs"
  if (hasFlag(def, 'giant')) {
    const club = items.find((x) => x.def === 'nh:club');
    if (club) return club;
  } else if (
    def.id === 'nh:balrog' &&
    inventoryOf(ctx.state, ctx.state.playerId).some((o) => o.c.item?.equipped === 'weapon')
  ) {
    // `mtmp->data == &mons[PM_BALROG] && uwep`: Oselect(BULLWHIP)
    const whip = items.find((x) => x.def === 'nh:bullwhip');
    if (whip) return whip;
  }
  for (const id of HWEP) {
    if (id === CORPSE) {
      // `hwep[i] == CORPSE && !(mtmp->misc_worn_check & W_ARMG) && !resists_ston(mtmp)`
      if (!whichArmor(ctx, monId, 'gloves') && !resistsSton(ctx, e)) continue;
      // oselect(): "never select non-cockatrice corpses"; can_touch_safely()
      const o = items.find((x) => x.def === CORPSE && oselectCorpse(ctx, monId, x));
      if (o) return o;
      continue;
    }
    const od = objDef(ctx, id);
    if (!od?.weapon) continue;
    if (!((strong && !wearingShield) || !od.weapon.bimanual)) continue;
    if (od.material === 'silver' && monHatesSilver(ctx, e)) continue;
    // oselect(): an artifact that would not let it touch it is passed over
    const o = items.find((x) => x.def === id && monTouchArtifact(ctx, x, monId));
    if (o) return o;
  }
  return null;
}

/**
 * oselect(mtmp, CORPSE)'s test of one corpse: a cockatrice's (touch_petrifies()) that the monster
 * can touch safely (can_touch_safely(): gloves or stoning resistance, no Rider, an artifact).
 * ref: src/weapon.c oselect()
 */
function oselectCorpse(ctx: GearCtx, monId: EntityId, o: Entity): boolean {
  const of = o.c.item?.corpseOf;
  if (of === undefined || !ctx.defs.isMonster(of) || !touchPetrifies(ctx.defs.monster(of)))
    return false;
  return !mpickstuffSkipsTouch(ctx, monId, o);
}

/** ref: include/obj.h mwelded(): a wielded cursed weapon cannot be put down */
const welded = (o: Entity): boolean => o.c.item?.buc === 'cursed' && o.c.item.equipped === 'weapon';

/**
 * The monster wields its best hand-to-hand weapon; returns true if that cost it its move
 * (it wielded something, or tried and found its weapon welded).
 * ref: src/weapon.c mon_wield_item() with weapon_check == NEED_HTH_WEAPON. A monster whose
 * weapon is welded stops trying (NO_WEAPON_WANTED, the `nowep` flag).
 */
export function monWieldItem(ctx: GearCtx, monId: EntityId): boolean {
  if (monFlag(ctx, 'nowep', monId)) return false;
  const obj = selectHwep(ctx, monId);
  if (!obj) return false;
  return monWield(ctx, monId, obj);
}

/**
 * The common tail of mon_wield_item(): wield `obj` (already chosen by select_hwep() or
 * select_rwep(), or a digging tool), unless it is wielded already. Returns true if that cost the
 * monster its move. `exclaim`: "wields X!" when it means to attack, "wields X." when it only plans
 * to dig. ref: src/weapon.c mon_wield_item()
 */
export function monWield(ctx: GearCtx, monId: EntityId, obj: Entity, exclaim = true): boolean {
  const { e, def } = monOf(ctx, monId);
  const cur = monWep(ctx, monId);
  // already wielding it (`obj == mw_tmp`; an ordinary stack of the same type counts as the same
  // weapon, an artifact only as itself)
  const arti = (o: Entity): boolean => o.c.item?.artifact !== undefined;
  if (
    cur &&
    (cur.id === obj.id ||
      (cur.def === obj.def &&
        !arti(cur) &&
        !arti(obj) &&
        cur.c.item?.corpseOf === obj.c.item?.corpseOf))
  )
    return false;
  const pos = e.c.pos;
  const seen = pos !== undefined && sees(ctx, pos);
  if (cur && welded(cur)) {
    if (seen) {
      ctx.emit({
        type: 'msg',
        key: 'mon.tries_to_wield',
        params: { mon: `@${def.id}`, item: doname(ctx.state, ctx.defs, obj) },
      });
      ctx.emit({
        type: 'msg',
        key: (cur.c.item?.quantity ?? 1) > 1 ? 'mon.weapon_welded_plural' : 'mon.weapon_welded',
        params: { mon: `@${def.id}`, obj: xnameOf(ctx.state, ctx.defs, cur), his: mhis(ctx, e) },
      });
    }
    setMonFlag(ctx, 'nowep', monId, true);
    return true;
  }
  if (seen) {
    ctx.emit({
      type: 'msg',
      key: exclaim ? 'mon.wields' : 'mon.wields_dig',
      params: { mon: `@${def.id}`, item: doname(ctx.state, ctx.defs, obj) },
    });
  }
  if (cur?.c.item) cur.c.item.equipped = null;
  if (obj.c.item) obj.c.item.equipped = 'weapon';
  if (welded(obj) && seen) {
    ctx.emit({
      type: 'msg',
      key: (obj.c.item?.quantity ?? 1) > 1 ? 'mon.welds_plural' : 'mon.welds',
      params: { mon: `@${def.id}`, obj: xnameOf(ctx.state, ctx.defs, obj) },
    });
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// picking things up

/** ref: src/mon.c max_mon_load(); MAX_CARR_CAP 1000, WT_HUMAN 1450 */
export function maxMonLoad(def: MonsterDef): number {
  const MAX_CARR_CAP = 1000;
  const WT_HUMAN = 1450;
  let maxload: number;
  if (!def.weight) {
    const MZ = { tiny: 0, small: 1, medium: 2, large: 3, huge: 4, gigantic: 7 } as const;
    maxload = Math.trunc((MAX_CARR_CAP * MZ[def.size]) / MZ.medium);
  } else if (!isStrong(def) || def.weight > WT_HUMAN) {
    maxload = Math.trunc((MAX_CARR_CAP * def.weight) / WT_HUMAN);
  } else maxload = MAX_CARR_CAP;
  if (!isStrong(def)) maxload = Math.trunc(maxload / 2);
  return Math.max(maxload, 1);
}

/** ref: src/mon.c curr_mon_load(): boulders weigh nothing for a monster that throws rocks */
export function currMonLoad(ctx: Pick<GearCtx, 'state' | 'defs'>, id: EntityId): number {
  const e = ctx.state.entities[String(id)];
  const thrower = e?.c.monster !== undefined && throwsRocks(ctx.defs.monster(e.def));
  let n = 0;
  for (const o of inventoryOf(ctx.state, id))
    if (o.def !== BOULDER || !thrower) n += weight(ctx.defs, o, ctx.state);
  return n;
}

/** ref: src/monmove.c magical[]: the classes a magic lover (M2_MAGIC) takes */
const MAGICAL: readonly string[] = ['amulet', 'potion', 'scroll', 'wand', 'ring', 'spellbook'];

/**
 * Whether the monster would love to have the floor item. ref: src/monmove.c
 * mon_would_take_item(): never her attached ball or chain; a pet takes nothing cursed; unicorns take only gemstones; thinking
 * monsters take what they can use (searches_for_item()); gold for the greedy; gems for
 * jewel lovers (not stones); weapons, armor, gems and food (`practical[]`) for object lovers;
 * amulets, potions, scrolls, wands, rings and spellbooks (`magical[]`) for magic lovers;
 * boulders for rock throwers (`likerock`) while under half their load and not on a level with
 * Sokoban's rules; all only while the monster's load is under a limit. Not ported: gelatinous
 * cubes.
 */
export function monWouldTakeItem(
  ctx: Pick<GearCtx, 'state' | 'defs'>,
  monId: EntityId,
  item: Entity,
): boolean {
  const { e, def } = monOf(ctx, monId);
  const od = ctx.defs.object(item.def);
  const pctload = Math.trunc((currMonLoad(ctx, monId) * 100) / maxMonLoad(def));
  if (isBallOrChain(ctx.state, item.id)) return false;
  // "note: will get overridden if mtmp will eat otmp"
  if (e.c.monster?.tame && item.c.item?.buc === 'cursed') return false;
  // a unicorn wants nothing but gemstones (not glass)
  if (isUnicorn(def) && od.material !== 'gemstone') return false;
  if (
    !hasFlag(def, 'mindless') &&
    !hasFlag(def, 'animal') &&
    pctload < 75 &&
    searchesForItem(ctx, e, item)
  )
    return true;
  if (likesGold(def) && od.class === 'coin' && pctload < 95) return true;
  if (likesGems(def) && od.class === 'gem' && od.material !== 'mineral' && pctload < 85)
    return true;
  if (
    likesObjs(def) &&
    (od.class === 'weapon' || od.class === 'armor' || od.class === 'gem' || od.class === 'food') &&
    pctload < 75
  )
    return true;
  if (hasFlag(def, 'magic') && MAGICAL.includes(od.class) && pctload < 85) return true;
  if (throwsRocks(def) && item.def === BOULDER && pctload < 50) {
    const level = e.c.pos ? ctx.state.levels[e.c.pos.level] : undefined;
    if (!level || !isSokoban(level)) return true;
  }
  return false;
}

/**
 * How many of the stack the monster could carry (0 = none). ref: src/mon.c can_carry(): nothing
 * it cannot touch (an artifact that would blast it), handless monsters take one, peacefuls (not
 * pets) take nothing, boulder throwers carry any number of boulders, and the load must stay under
 * the maximum.
 */
export function canCarry(
  ctx: Pick<GearCtx, 'state' | 'defs'>,
  monId: EntityId,
  item: Entity,
): number {
  const { e, def } = monOf(ctx, monId);
  // can_touch_safely(): the artifact part (the corpse and silver checks are mpickstuffSkips())
  if (!monTouchArtifact(ctx, item, monId)) return 0;
  const iquan = item.c.item?.quantity ?? 1;
  if (iquan > 1 && nohands(def)) return 1; // M1_NOHANDS: M1_NOLIMBS has its bit
  if (e.c.monster?.peaceful && !e.c.monster.tame) return 0; // mpeaceful && !mtame
  // special--boulder throwers carry unlimited amounts of boulders
  if (throwsRocks(def) && item.def === BOULDER) return iquan;
  // nymphs deal in stolen merchandise, but not boulders or statues
  if (def.glyph.ch === 'n') return ctx.defs.object(item.def).class === 'rock' ? 0 : iquan;
  if (currMonLoad(ctx, monId) + weight(ctx.defs, item, ctx.state) > maxMonLoad(def)) return 0;
  return iquan;
}

/**
 * Whether mpickstuff() passes over an item the monster would take: nymphs take everything, most
 * monsters no corpse but a cockatrice's, a lizard's or an acidic one's (the ones muse uses), and
 * nothing it cannot touch safely (a cockatrice corpse without gloves, a Rider's corpse, silver for
 * a silver-hater, an artifact that would blast it).
 * ref: src/mon.c mpickstuff(), can_touch_safely()
 */
export function mpickstuffSkips(
  ctx: Pick<GearCtx, 'state' | 'defs'>,
  monId: EntityId,
  o: Entity,
): boolean {
  const { def } = monOf(ctx, monId);
  const of = o.c.item?.corpseOf;
  const pm = o.def === 'nh:corpse' && of && ctx.defs.isMonster(of) ? ctx.defs.monster(of) : null;
  // "let a handful of corpse types thru to can_carry()"
  if (
    o.def === 'nh:corpse' &&
    def.glyph.ch !== 'n' &&
    !(pm && (touchPetrifies(pm) || pm.id === 'nh:lizard' || pm.flags.includes('acid')))
  )
    return true;
  return mpickstuffSkipsTouch(ctx, monId, o);
}

/**
 * Not can_touch_safely(): a cockatrice corpse without gloves or stoning resistance, a Rider's
 * corpse, silver for a silver-hater (not the covetous with the Bell of Opening: no such object),
 * an artifact that would blast it. ref: src/mon.c can_touch_safely()
 */
function mpickstuffSkipsTouch(
  ctx: Pick<GearCtx, 'state' | 'defs'>,
  monId: EntityId,
  o: Entity,
): boolean {
  const { e } = monOf(ctx, monId);
  const of = o.c.item?.corpseOf;
  const pm = o.def === 'nh:corpse' && of && ctx.defs.isMonster(of) ? ctx.defs.monster(of) : null;
  // a cockatrice corpse without gloves
  if (pm && touchPetrifies(pm) && !whichArmor(ctx, monId, 'gloves') && !resistsSton(ctx, e))
    return true;
  // a Rider's corpse
  if (isRider(pm)) return true;
  // silver burns a silver-hater; an artifact that would blast it
  if (objDef(ctx, o.def)?.material === 'silver' && monHatesSilver(ctx, e)) return true;
  return !monTouchArtifact(ctx, o, monId);
}

/**
 * The monster could pick up objects at (nx, ny): not under water unless it swims, not in lava
 * unless it likes lava, not under a boulder unless it throws rocks.
 * ref: src/dogmove.c could_reach_item()
 */
export function couldReachItem(
  ctx: Pick<GearCtx, 'state' | 'defs'>,
  mon: Entity,
  level: Level,
  nx: number,
  ny: number,
): boolean {
  const def = ctx.defs.monster(mon.def);
  return (
    (!isPool(ctx, level, nx, ny) || isSwimmer(def)) &&
    (!isLava(ctx, level, nx, ny) || likesLava(def)) &&
    (boulderAt(ctx, level.id, nx, ny) === null || throwsRocks(def))
  );
}

/**
 * The monster picks up one item stack from the cell it stands on.
 * ref: src/mon.c mpickstuff(). A shopkeeper in his shop never picks up, and other monsters but
 * pets rarely do in a shop; nothing it could not reach (could_reach_item()). Corpses and untouchable items as mpickstuffSkips(). The monster then
 * wants to re-check its gear.
 */
export function mpickstuff(ctx: GearCtx, monId: EntityId): boolean {
  const { e, def } = monOf(ctx, monId);
  const pos = e.c.pos;
  if (!pos) return false;
  // prevent shopkeepers from leaving the door of their shop
  if (eshkOf(ctx, monId) && inhishop(ctx, monId)) return false;
  // non-tame monsters normally don't go shopping
  const level = ctx.state.levels[pos.level];
  if (!e.c.monster?.tame && level && inAnyShop(level, pos.x, pos.y) && ctx.rng.rn2(25) !== 0)
    return false;
  // item in a pool, but monster can't swim
  if (level && !couldReachItem(ctx, e, level, pos.x, pos.y)) return false;
  for (const o of itemsAt(ctx.defs, ctx.state, pos.level, pos.x, pos.y)) {
    if (!monWouldTakeItem(ctx, monId, o)) continue;
    if (mpickstuffSkips(ctx, monId, o)) continue;
    const carry = canCarry(ctx, monId, o);
    if (carry === 0) continue;
    let take = o.id;
    if (carry !== (o.c.item?.quantity ?? 1)) take = splitStack(ctx, o.id, carry);
    if (sees(ctx, pos)) {
      const shown = ctx.state.entities[String(take)];
      if (shown) {
        ctx.emit({
          type: 'msg',
          key: 'mon.picks_up',
          params: { mon: `@${def.id}`, item: doname(ctx.state, ctx.defs, shown) },
        });
      }
    }
    addToInventory(ctx, monId, take);
    setMonFlag(ctx, 'gearchk', monId, true); // check_gear_next_turn()
    setMonFlag(ctx, 'nowep', monId, false); // weapon_check = NEED_WEAPON
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// dropping

/**
 * Drops everything the monster carries onto the floor where it is (or `at`), newest item
 * first, so the oldest ends on top. `monMoving` (svc.context.mon_moving: a drop during the
 * monsters' turn) shows the drops on an altar the hero sees. `isPet` (relobj()'s is_pet, from
 * dog_invent()) keeps what the pet wields or wears, its saddle too. ref: src/steal.c relobj() /
 * mdrop_obj() -> src/do.c flooreffects()
 */
export function relobj(
  ctx: Ctx,
  monId: EntityId,
  at?: { level: string; x: number; y: number },
  monMoving = false,
  isPet = false,
): void {
  const pos = at ?? ctx.state.entities[String(monId)]?.c.pos;
  // vault guard's gold goes away rather than be dropped...
  const mon = ctx.state.entities[String(monId)];
  if (mon && egdOf(ctx.state, monId)) {
    const gold = minvent(ctx, monId).filter((o) => objDef(ctx, o.def)?.class === 'coin');
    if (gold.length > 0 && canseemon(ctx, mon))
      ctx.emit({ type: 'msg', key: 'vault.guard_gold_vanishes', params: { mon: `@${mon.def}` } });
    for (const o of gold) {
      removeFromInventory(ctx, o.id);
      ctx.remove(o.id);
    }
  }
  // a pet keeps its wielded and worn things (droppables())
  const drops = minvent(ctx, monId).filter(
    (o) => !isPet || (o.c.item?.equipped === null && !isWornSaddle(ctx.state, o)),
  );
  for (const o of drops) {
    if (pos && monMoving) monFloorEffects(ctx, o, pos);
    if (pos && pos.level === ctx.state.currentLevel) {
      // mdrop_obj(): flooreffects() (water or lava under it)
      removeFromInventory(ctx, o.id);
      if (floorEffectsLate(ctx, o, pos.x, pos.y, 'fall')) continue;
    }
    if (pos) placeOnFloor(ctx, o.id, pos.level, pos.x, pos.y);
    else {
      removeFromInventory(ctx, o.id);
      ctx.remove(o.id);
    }
  }
}

/** Gear step for a freshly made monster. ref: src/makemon.c makemon() "allow_minvent" */
export function givePossessions(
  ctx: GearCtx,
  monId: EntityId,
  depth: number,
  opts: { inMklev?: boolean } = {},
): void {
  const { def } = monOf(ctx, monId);
  if (isArmed(def)) mInitWeap(ctx, monId, opts);
  mInitInv(ctx, monId, depth, opts);
  mDoWear(ctx, monId, true);
}
