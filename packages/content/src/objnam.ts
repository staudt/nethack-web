// Naming objects for the player. ref: src/objnam.c xname(), doname(), obj_is_pname(),
// not_fully_identified()
import { uLefty } from './handed';
import { BELL_OF_OPENING, CANDELABRUM } from './uhave';
import { boxTknown, isBoxTrapped } from './btrapstate';
import { isHistoric } from './statuestate';
import { isPoisoned } from './poisonstate';
import { isGreased } from './greasestate';
import { globOwt, isGlob } from './globstate';
import { objPmnameKey } from './gender';
import type {
  ArmorSlot,
  Entity,
  GameState,
  ItemNamer,
  Msg,
  ObjectDef,
  Params,
  Registry,
} from '@nh/core';
import { contents } from '@nh/core';
import { bknownOf, isCandle, objKnown, rknown } from './items';
import { roleIs } from './urole';
import { OPT, optOf } from './opt';
import { JAPANESE_ITEMS } from './kittab';
import { artiLightRadius, artifactLight, burnRec } from './burnstate';
import { P, hasProp } from './props';
import { EGG, knowsEgg } from './eggstate';
import {
  isCorrodeable,
  isCrackable,
  isDamageable,
  isFlammable,
  isRottable,
  isRustprone,
  isWeaponOrWeptool,
  isWeptool,
} from './material';
import { isKnown } from './o_init';
import { isUnpaid, shopItemCost, unpaidCost } from './price';
import { CHARGED_RINGS, CHARGED_TOOLS } from './objects';
import { isDiluted } from './dilute';
import { vegetarian } from './mondata';
import { HOMEMADE_TIN, ROTTEN_TIN, SPINACH_TIN, TIN, TINTXT, tinVariety } from './tins';
import { isSwapWep, uTwoweap } from './wield';
import { isQuiver, quiverSuffixKey } from './quiver';
import { CANDY_BAR, candyWrapperKey } from './candy';
import { SLIME_MOLD, fruitName } from './fruit';
import { makesingular } from './singular';

const AKLYS = 'nh:aklys';
import { LEASH, leashMon } from './leashstate';
import { ballOwt, isUball, isUchain } from './ballstate';
import { artiOf, bareArtifactName, undiscoveredArtifact } from './artistate';

/**
 * The message for the item's name without quantity, BUC or suffixes (xname()): the real name
 * when the hero knows the object type, else its appearance (potions, scrolls) or fixed
 * description ("crude dagger"). Plural (`.plural` keys) when the quantity is not 1. Gems follow
 * xname()'s GEM_CLASS rule through their catalog keys: "white gem" or "gray stone" (mineral)
 * unidentified; "diamond", "jade stone" (GemStone()) or "worthless piece of white glass" known.
 * Boots and gloves read "pair of ..." in the catalog's names. Corpses nest the monster as `mon`.
 */
function xname(
  state: Readonly<GameState>,
  defs: Registry,
  def: ObjectDef,
  item: Entity,
  noPoison = false,
): Msg {
  const it = item.c.item;
  // ref: xname() `if (obj_is_pname(obj)) goto nameit;`: a fully identified artifact is its name
  // alone, without a leading "The" (doname() puts "the " before it)
  if (it?.name && objIsPname(state, defs, item))
    return { key: 'obj.pname', params: { name: `=${it.name.replace(/^the /i, '')}` } };
  let name = xnameBase(state, defs, def, item);
  // ref: xname() BALL_CLASS: "very heavy iron ball" once it got heavier than oc_weight
  if (def.class === 'ball' && ballOwt(state, item, def.weight) > def.weight)
    name = { key: 'obj.very_heavy', params: { name } };
  // ref: xname() WEAPON_CLASS: "poisoned " first (`is_poisonable(obj) && obj->opoisoned`);
  // doname() moves it before the erosion words, docall_xname() and killer_xname() drop it
  if (!noPoison && def.class === 'weapon' && isPoisoned(state, item))
    name = { key: 'obj.poisoned', params: { name } };
  // ref: xname() POTION_CLASS "diluted " (dknown is always set here); TOOL_CLASS a wet towel's
  // "moist "/"wet " (is_wet_towel(): spe > 0)
  if (it && def.class === 'potion' && isDiluted(it))
    name = { key: 'obj.diluted', params: { name } };
  else if (it && def.id === TOWEL && it.spe > 0)
    name = { key: it.spe < 3 ? 'obj.moist' : 'obj.wet', params: { name } };
  // ref: xname() once the game is over: a candy bar's ' labeled "Apollo"' (the shirts' texts are
  // not disclosed here)
  const label = it && def.id === CANDY_BAR && state.gameOver !== null ? candyWrapperKey(it) : null;
  if (label !== null) name = { key: 'obj.labeled', params: { name, label: { key: label } } };
  // ref: xname() `if (has_oname(obj) && dknown)` " named X" (dknown is always set here); an
  // artifact's "The ..." is downcased ("luckstone named the Heart of Ahriman")
  if (it?.name) {
    const oname = it.artifact !== undefined ? it.name.replace(/^The /, 'the ') : it.name;
    name = { key: 'obj.named', params: { name, oname: `=${oname}` } };
  }
  return name;
}

/**
 * Whether obj->known matters for the type (oc_uses_known; for the others NetHack sets it at
 * creation): weapons, armor, wands, charged rings and eggs.
 */
export const usesKnown = (def: ObjectDef): boolean =>
  def.id === EGG ||
  isWeaponOrWeptool(def) ||
  def.class === 'armor' ||
  def.class === 'wand' ||
  CHARGED_RINGS.has(def.id);

/**
 * Not everything about the object is known: its BUC, enchantment, type, a container's contents
 * or lock, or which artifact it is. ref: src/objnam.c not_fully_identified(), without its rknown
 * test (see items.ts rknown(): the flag is only recorded for erodeproof items)
 */
export function notFullyIdentified(state: Readonly<GameState>, defs: Registry, e: Entity): boolean {
  const it = e.c.item;
  if (!it) return false;
  const def = defs.object(e.def);
  // gold doesn't have any interesting attributes [yet?]
  if (def.class === 'coin') return false;
  // check fundamental ID hallmarks first
  if (!bknownOf(state, defs, e)) return true;
  if (usesKnown(def) && !it.known.spe) return true;
  if (!isKnown(state, defs, def)) return true;
  // ref: (!cknown && Is_container) || (!lknown && Is_box)
  if (
    (!!def.container && !objKnown(state, 'cknown', e.id)) ||
    (!!def.container?.box && !objKnown(state, 'lknown', e.id))
  )
    return true;
  return it.artifact !== undefined && undiscoveredArtifact(state, it.artifact);
}

/**
 * The object is called by its artifact name alone: an artifact once fully identified (or when
 * the game is over). ref: src/objnam.c obj_is_pname()
 */
export function objIsPname(state: Readonly<GameState>, defs: Registry, item: Entity): boolean {
  const it = item.c.item;
  if (it?.artifact === undefined || !it.name) return false;
  return state.gameOver !== null || !notFullyIdentified(state, defs, item);
}

/**
 * A known tin's name: "tin of spinach", "empty tin", "tin of newt meat", "tin of lichen" (a
 * vegetarian monster), with its variety once its contents are known (cknown): "smoked", or
 * "homemade"/"rotten" before the word tin. ref: src/eat.c tin_details()
 */
function tinName(state: Readonly<GameState>, defs: Registry, item: Entity, plural: string): Msg {
  const it = item.c.item;
  if (!it) return { key: `nh:tin${plural}` };
  const r = tinVariety(null, it, true);
  if (r === SPINACH_TIN) return { key: `nh:tin.spinach${plural}` };
  const mon = it.corpseOf;
  if (mon === undefined || !defs.isMonster(mon)) return { key: `nh:tin.empty${plural}` };
  const what: Msg | string = vegetarian(defs.monster(mon))
    ? `@${mon}`
    : { key: 'nh:tin.meat', params: { mon: `@${mon}` } };
  if (objKnown(state, 'cknown', item.id) && it.spe < 0) {
    const variety = { key: TINTXT[r]?.txtKey ?? 'tin.variety.0' };
    // put these before the word tin
    const pre = r === ROTTEN_TIN || r === HOMEMADE_TIN;
    return {
      key: `nh:tin.${pre ? 'variety_of' : 'of_variety'}${plural}`,
      params: { variety, what },
    };
  }
  return { key: `nh:tin.of${plural}`, params: { what } };
}

/**
 * The type's real name key: a Samurai calls some things by their Japanese names ("wakizashi",
 * "gunyoki"; `<nameKey>.j`). ref: src/objnam.c xname(), obj_typename() Japanese_item_name()
 */
export function actualNameKey(state: Readonly<GameState>, def: ObjectDef): string {
  return roleIs(state, 'samurai') && JAPANESE_ITEMS.includes(def.id)
    ? `${def.nameKey}.j`
    : def.nameKey;
}

/** The type's description key; a Samurai sees a harp as a "koto". ref: xname() `dn = "koto"` */
export function descNameKey(state: Readonly<GameState>, def: ObjectDef): string | undefined {
  return roleIs(state, 'samurai') && (def.id === 'nh:wooden_harp' || def.id === 'nh:magic_harp')
    ? 'nh:harp.desc.j'
    : def.descKey;
}

function xnameBase(state: Readonly<GameState>, defs: Registry, def: ObjectDef, item: Entity): Msg {
  const it = item.c.item;
  const plural = it !== undefined && it.quantity !== 1 ? '.plural' : '';
  const actualn = actualNameKey(state, def);
  const dn = descNameKey(state, def) ?? actualn;
  // the monster by the object's gender: "gnome lady corpse" (obj_pmname())
  if (def.id === 'nh:corpse' && it?.corpseOf) {
    return {
      key: `${def.nameKey}${plural}`,
      params: { mon: `@${objPmnameKey(state, item.id, it.corpseOf)}` },
    };
  }
  // ref: xname() STATUE: "statue of a newt", "statue of the Oracle" (the_unique_pm()),
  // "statue of Medusa" (type_is_pname()); an Archeologist sees a "historic statue of ..."
  if (def.id === 'nh:statue' && it?.corpseOf) {
    const m = defs.isMonster(it.corpseOf) ? defs.monster(it.corpseOf) : null;
    const pname = m?.flags.includes('pname') === true;
    const uniq = !pname && m?.genFlags.includes('uniq') === true;
    const hist = roleIs(state, 'archeologist') && isHistoric(state, item.id);
    return {
      key: `nh:statue.of${uniq ? '.the' : ''}${plural}`,
      params: {
        mon: `${pname ? '=' : ''}@${objPmnameKey(state, item.id, it.corpseOf)}`,
        historic: hist ? { key: 'nh:statue.historic' } : '',
      },
    };
  }
  // ref: xname() TOOL_CLASS FIGURINE: "figurine of a kitten" (just_an(); never a unique)
  if (def.id === 'nh:figurine' && it?.corpseOf) {
    return {
      key: `nh:figurine.of${plural}`,
      params: { mon: `@${objPmnameKey(state, item.id, it.corpseOf)}` },
    };
  }
  // ref: xname() FOOD_CLASS globby: "small", "medium", "large" or "very large" by weight (5.0
  // added "medium" to replace no prefix)
  if (isGlob(def.id) && it) {
    const owt = globOwt(state, item, def.weight);
    const size = owt <= 100 ? 'small' : owt <= 300 ? 'medium' : owt <= 500 ? 'large' : 'very_large';
    return {
      key: 'obj.glob',
      params: { size: { key: `obj.glob.${size}` }, name: { key: actualn } },
    };
  }
  // ref: xname() FOOD_CLASS SLIME_MOLD: its fruit's name (fruit_from_indx()), made singular
  // then plural for a stack (no artifact-named fruit formatting)
  if (def.id === SLIME_MOLD && it) {
    const name = fruitName(state, it.spe);
    return plural
      ? { key: 'obj.fruit.plural', params: { name: makesingular(name) } }
      : { key: 'obj.fruit', params: { name } };
  }
  // ref: xname() FOOD_CLASS: `if (typ == TIN && known) tin_details()` (obj->known)
  if (def.id === TIN && it?.known.spe) return tinName(state, defs, item, plural);
  // ref: xname() AMULET_CLASS: the Amulet and the imitation are identified one by one
  // (obj->known)
  if (def.id === FAKE_AMULET || def.id === AMULET_OF_YENDOR) {
    return { key: `${it?.known.spe ? def.nameKey : (def.descKey ?? def.nameKey)}${plural}` };
  }
  if (isKnown(state, defs, def)) {
    // ref: objnam.c xname() POTION_CLASS: holy/unholy water when the BUC is known
    if (def.id === 'nh:potion_of_water' && bknownOf(state, defs, item) && it?.buc !== 'uncursed') {
      return { key: `obj.${it?.buc === 'blessed' ? 'holy' : 'unholy'}_water${plural}` };
    }
    return { key: `${actualn}${plural}` };
  }
  const un = calledName(state, def);
  if (un !== null) {
    // ref: xname() "xcalled(buf, size, prefix, un)": "<description> called <name>"; potions and
    // scrolls (and the other shuffled classes) give just their class ("potion called healing?"), armor its simple name
    const pre: Msg =
      def.class === 'potion' ||
      def.class === 'scroll' ||
      def.class === 'ring' ||
      def.class === 'amulet' ||
      def.class === 'wand' ||
      def.class === 'spellbook'
        ? { key: `obj.generic.${def.class}${plural}` }
        : def.class === 'gem' // ref: xname() GEM_CLASS: xcalled(buf, rock, un)
          ? { key: `obj.generic.${def.material === 'mineral' ? 'stone' : 'gem'}${plural}` }
          : def.class === 'armor' && def.armor
            ? { key: `kind.${ARMOR_SIMPLE[def.armor.slot]}` }
            : { key: `${dn}${plural}` };
    return { key: 'obj.called', params: { pre, name: un } };
  }
  const app = state.appearances[def.id];
  const base = app !== undefined && defs.isAppearance(app) ? defs.appearance(app).nameKey : null;
  return { key: `${base ?? dn}${plural}` };
}

const FAKE_AMULET = 'nh:fake_amulet_of_yendor';
const AMULET_OF_YENDOR = 'nh:amulet_of_yendor';
const TOWEL = 'nh:towel';
const HORN_OF_PLENTY = 'nh:horn_of_plenty';
const BAG_OF_TRICKS = 'nh:bag_of_tricks';

/** ref: src/objnam.c armor_simple_name(): the `kind.*` word for an armor slot */
const ARMOR_SIMPLE: Record<ArmorSlot, string> = {
  body: 'suit',
  cloak: 'cloak',
  shirt: 'shirt',
  helm: 'helm',
  gloves: 'gloves',
  boots: 'boots',
  shield: 'shield',
};

/** The plain word for a piece of armor ("cloak", "suit"). ref: src/objnam.c armor_simple_name() */
export function armorSimpleName(def: ObjectDef): Msg {
  const slot = def.armor?.slot;
  return { key: `kind.${slot ? ARMOR_SIMPLE[slot] : 'suit'}` };
}

/**
 * The name the hero gave this unidentified type (oc_uname), or null. Only classes the call
 * command accepts (see call.ts) show it. Read-only: never creates the mod data.
 */
function calledName(state: Readonly<GameState>, def: ObjectDef): string | null {
  const md = state.modData['nh'] as unknown as { called?: Record<string, string> } | undefined;
  const un = md?.called?.[def.id];
  return un !== undefined && un !== '' ? un : null;
}

/**
 * The item's name without article, quantity, BUC or suffixes. `noPoison`: without "poisoned "
 * (docall_xname()'s and killer_xname()'s `opoisoned = 0`). ref: src/objnam.c xname()
 */
export function xnameOf(
  state: Readonly<GameState>,
  defs: Registry,
  item: Entity,
  opts: { noPoison?: boolean } = {},
): Msg {
  return xname(state, defs, defs.object(item.def), item, opts.noPoison === true);
}

/**
 * The full item name, nested in the message `obj.doname` whose template joins the pieces:
 * `{count}{buc}{eaten}{erosion}{spe}{name}{charges}{worn}`. Each piece is '' or carries its own spacing
 * (count and prefixes end with a space, suffixes start with one). The name has no article; the
 * UI adds it with the `{item|an}` modifier, which must not add one when the text starts with a
 * digit (a counted stack). ref: src/objnam.c doname_base() (implicit_uncursed as set), with no
 * prices, and `dknown` always true.
 */
export function doname(
  state: Readonly<GameState>,
  defs: Registry,
  item: Entity,
  opts: { noPrice?: boolean } = {},
): Msg {
  const it = item.c.item;
  if (!it) return { key: item.def };
  const def = defs.object(item.def);
  const params: Params = {
    count: '',
    buc: '',
    eaten: '',
    erosion: '',
    spe: '',
    name: '',
    charges: '',
    worn: '',
    price: '',
  };

  params.name = xname(state, defs, def, item, true);
  if (it.quantity !== 1) params.count = { key: 'obj.count', params: { n: it.quantity } };
  // ref: doname_base(): `obj_is_pname(obj)` takes "the " ("the +0 Excalibur")
  else if (objIsPname(state, defs, item)) params.count = 'the ';

  // A Priest sees the BUC of everything (bknownOf()).
  const bknown = bknownOf(state, defs, item);
  // Known holy/unholy water says so in its name instead of a BUC prefix.
  const holyWater =
    def.id === 'nh:potion_of_water' && isKnown(state, defs, def) && bknown && it.buc !== 'uncursed';
  // With implicit_uncursed, "uncursed" is printed unless the item is charged and fully known;
  // only rings are oc_charged here, and rings always print it. Neither Amulet says "uncursed";
  // the real one is always "the Amulet of Yendor", the imitation while unidentified
  // (the_unique_obj()). The Book of the Dead is unique and a spellbook is always `known`: "the
  // papyrus spellbook" too.
  const real = def.id === AMULET_OF_YENDOR;
  const fake = def.id === FAKE_AMULET;
  // The Candelabrum and the Bell of Opening (oc_unique, oc_uses_known) are "the" once their
  // charge is known.
  if (
    real ||
    (fake && !it.known.spe) ||
    def.id === 'nh:book_of_the_dead' ||
    ((def.id === CANDELABRUM || def.id === BELL_OF_OPENING) && it.known.spe)
  )
    params.count = 'the ';
  // A wand or a charged tool is oc_charged: once its charges are known, "uncursed" is implied.
  // For a Priest "uncursed" is always implied (`&& !Role_if(PM_CLERIC)`).
  // With implicit_uncursed off "uncursed" is always printed (`!flags.implicit_uncursed || ...`).
  const charged = def.class === 'wand' || CHARGED_TOOLS.has(def.id);
  const implicit = optOf(state, defs, OPT.implicitUncursed) === true;
  const impliedUncursed =
    implicit &&
    it.buc === 'uncursed' &&
    ((charged && it.known.spe) || roleIs(state, 'priest') || fake || real);
  if (bknown && def.class !== 'coin' && !holyWater && !impliedUncursed)
    params.buc = { key: `obj.buc.${it.buc}` };

  if (def.class === 'food' && it.eaten) params.eaten = { key: 'obj.eaten' };

  // ref: doname_base() EGG: "cockatrice egg" when known (obj->known) or recognised
  // (MV_KNOWS_EGG), and " (laid by you)"; the stale prefix is #if 0 in C
  if (def.id === EGG && it.corpseOf && (it.known.spe || knowsEgg(state, it.corpseOf))) {
    params.name = {
      key: `${def.nameKey}.of${it.quantity !== 1 ? '.plural' : ''}`,
      params: { mon: `@${it.corpseOf}` },
    };
    if (it.spe === 1) params.charges = { key: 'obj.laid_by_you' };
  }

  // ref: doname_base(): "empty " goes before the BUC (containers never stack, so it takes the
  // count's place), "locked "/"unlocked "/"broken " after it, " containing N items" after the
  // name; a burning lamp is " (lit)"
  if (def.container) {
    const cknown = objKnown(state, 'cknown', item.id);
    const n = cknown ? contents(state, item.id).length : 0;
    // (a bag of tricks is "empty" by its charges, below)
    if (cknown && n === 0 && it.quantity === 1 && def.id !== BAG_OF_TRICKS)
      params.count = { key: 'obj.empty' };
    if (def.container.box && objKnown(state, 'lknown', item.id))
      params.eaten = { key: it.broken ? 'obj.broken' : it.locked ? 'obj.locked' : 'obj.unlocked' };
    // "trapped " before the lock word (obj->otrapped && obj->tknown)
    if (def.container.box && isBoxTrapped(state, item.id) && boxTknown(state, item.id))
      params.eaten = { key: 'obj.trapped', params: { lock: params.eaten ?? '' } };
    if (n > 0)
      params.charges = { key: n === 1 ? 'obj.containing1' : 'obj.containing', params: { n } };
  }
  // ref: doname_base() "empty " for a bag of tricks or horn of plenty known to be empty whose
  // charges are not known (cknown && spe == 0 && !known)
  if (
    (def.id === BAG_OF_TRICKS || def.id === HORN_OF_PLENTY) &&
    objKnown(state, 'cknown', item.id) &&
    it.spe === 0 &&
    !it.known.spe &&
    it.quantity === 1
  )
    params.count = { key: 'obj.empty' };
  // ref: doname_base() TOOL_CLASS: a candle with less than its full burn time left is "partly
  // used" (a lit one counts the time its burn timer still holds)
  if (isCandle(def.id)) {
    const burn = burnRec(state, item.id);
    const left = (it.age ?? 0) + (it.lit && burn ? burn.due - state.turn : 0);
    if (left < 20 * def.cost) params.eaten = { key: 'obj.partly_used' };
  }
  // ref: doname_base(): "greased " after the lock words, before "partly eaten"/"partly used"
  if (isGreased(state, item.id))
    params.eaten = def.container
      ? { key: 'obj.greased', params: { pre: params.eaten ?? '', rest: '' } }
      : { key: 'obj.greased', params: { pre: '', rest: params.eaten ?? '' } };
  // ref: doname_base() TOOL_CLASS: " (3 of 7 candles attached)", " (7 of 7 candles, lit)"
  if (def.id === CANDELABRUM)
    params.charges = {
      key: `obj.menorah${it.lit ? '_lit' : ''}${it.spe !== 1 ? '_pl' : ''}`,
      params: { n: it.spe },
    };
  else if (it.lit) params.charges = { key: 'obj.lit' };
  // ref: doname_base() TOOL_CLASS: a leash in use is " (attached to the kitten)"
  const lmon = def.id === LEASH ? leashMon({ state }, item.id) : null;
  const lent = lmon === null ? undefined : state.entities[String(lmon)];
  if (lent?.c.monster) params.worn = { key: 'obj.attached', params: { mon: `@${lent.def}` } };

  // ref: doname_base() ARMOR_CLASS / WEAPON_CLASS (a weapon-tool counts as a weapon),
  // BALL_CLASS / CHAIN_CLASS: add_erosion_words() before the enchantment
  if (
    isWeaponOrWeptool(def) ||
    def.class === 'armor' ||
    def.class === 'ball' ||
    def.class === 'chain'
  )
    params.erosion = erosionWords(state, defs, item);
  // ref: doname_base() BALL_CLASS / CHAIN_CLASS: W_BALL " (chained to you)", W_CHAIN
  // " (attached to you)"
  if (isUball(state, item.id)) params.charges = { key: 'obj.chained_to_you' };
  else if (isUchain(state, item.id)) params.charges = { key: 'obj.attached_to_you' };
  // ref: doname_base() WEAPON_CLASS: "poisoned " before the erosion words (xname()'s, moved);
  // not for a fully identified Grimtooth, whose xname() is its name alone
  if (
    def.class === 'weapon' &&
    isPoisoned(state, item) &&
    !(it.name && objIsPname(state, defs, item))
  )
    params.erosion = { key: 'obj.poisoned', params: { name: params.erosion ?? '' } };

  if (
    (isWeaponOrWeptool(def) || def.class === 'armor' || CHARGED_RINGS.has(def.id)) &&
    it.known.spe
  ) {
    params.spe = `${it.spe >= 0 ? '+' : '-'}${Math.abs(it.spe)} `; // "%+d "
  }

  // ref: doname_base() WAND_CLASS and oc_charged tools: " (%d:%d)" recharged:spe when known
  if (charged && it.known.spe)
    params.charges = { key: 'obj.charges', params: { recharged: it.recharged ?? 0, spe: it.spe } };

  if (it.equipped === 'weapon') {
    // ref: doname_base() W_WEP: stacks, non-weapons, ammo and missiles are "(wielded)" (but the
    // primary of two weapons is always "(wielded in right hand)"); a single weapon is "(weapon
    // in right hand)" (her dominant hand: "left" when left-handed), "(weapon in hands)" when
    // bimanual, an aklys "(tethered to right hand)"
    const twoweapPrimary = it.carriedBy === state.playerId && uTwoweap(state);
    const role = def.weapon?.role;
    if (
      (it.quantity !== 1 ||
        (def.class === 'weapon' ? role === 'ammo' || role === 'missile' : !isWeptool(def))) &&
      !twoweapPrimary
    )
      params.worn = { key: 'obj.wielded' };
    else if (def.weapon?.bimanual) {
      params.worn = { key: def.id === AKLYS ? 'obj.tethered_to_hands' : 'obj.weapon_in_hands' };
    } else {
      const lefty = uLefty(state);
      params.worn = {
        key:
          def.id === AKLYS
            ? lefty
              ? 'obj.tethered_to_left_hand'
              : 'obj.tethered_to_hand'
            : twoweapPrimary
              ? lefty
                ? 'obj.wielded_in_left_hand'
                : 'obj.wielded_in_right_hand'
              : lefty
                ? 'obj.weapon_in_left_hand'
                : 'obj.weapon_in_hand',
      };
    }
  } else if (it.equipped === 'ringL' || it.equipped === 'ringR') {
    // ref: doname_base() RING_CLASS: "(on left hand)"
    params.worn = { key: it.equipped === 'ringL' ? 'obj.on_left_hand' : 'obj.on_right_hand' };
  } else if (it.equipped !== null) {
    // "(being worn)"; no donning/doffing state yet; shining gold dragon armor adds ", brilliantly
    // lit" unless she is blind (doname_base() ARMOR_CLASS: arti_light_description())
    params.worn =
      artifactLight(item) && !hasProp(state.entities[String(state.playerId)], P.BLINDED)
        ? { key: 'obj.worn_lit', params: { how: `@arti.light.${artiLightRadius(item)}` } }
        : { key: 'obj.worn' };
  } else if (isSwapWep(state, item)) {
    // ref: doname_base() W_SWAPWEP: "(wielded in left hand)" with two weapons, else "(alternate
    // weapon; not wielded)"
    params.worn = uTwoweap(state)
      ? { key: uLefty(state) ? 'obj.wielded_in_right_hand' : 'obj.wielded_in_left_hand' }
      : { key: `obj.alternate${it.quantity !== 1 ? '.plural' : ''}` };
  } else if (isQuiver(state, item)) {
    // ref: doname_base() W_QUIVER: " (in quiver)", " (in quiver pouch)" or " (at the ready)"
    params.worn = { key: quiverSuffixKey(def) };
  }
  if (!opts.noPrice) params.price = priceSuffix(state, defs, item);
  return { key: 'obj.doname', params };
}

/**
 * The shop suffix: " (unpaid, 13 zorkmids)" for the hero's unpaid goods (" (contents, ...)" for
 * her container holding some), " (for sale, 13 zorkmids)" for a shop object where it lies in the
 * shop she is in, " (no charge)" for her own there. ref: src/objnam.c doname_base() with
 * DONAME_WITH_PRICE, which every name gets here (get_cost_of_shop_item() limits it to the shop
 * the hero is in).
 */
function priceSuffix(state: Readonly<GameState>, defs: Registry, item: Entity): Msg | '' {
  if (isUnpaid(state, item)) {
    const n = unpaidCost(state, defs, item, 'contents');
    return {
      key: item.c.item?.unpaid ? 'obj.price.unpaid' : 'obj.price.contents',
      params: { n, zm: zorkmids(n) },
    };
  }
  const { cost, noCharge } = shopItemCost(state, defs, item);
  if (cost > 0)
    return {
      key: noCharge ? 'obj.price.contents' : 'obj.price.for_sale',
      params: { n: cost, zm: zorkmids(cost) },
    };
  return noCharge ? { key: 'obj.price.no_charge' } : '';
}

/** "zorkmid" / "zorkmids" as a param. ref: src/shk.c currency() (no hallucinated currency) */
export const zorkmids = (n: number): string => (n === 1 ? '@shk.zorkmid' : '@shk.zorkmids');

/** The name without its shop price, for paying. ref: src/objnam.c paydoname() (no containers) */
export function paydoname(state: Readonly<GameState>, defs: Registry, item: Entity): Msg {
  return doname(state, defs, item, { noPrice: true });
}

/**
 * The namer's erosion prefix ("very rusty ", "thoroughly corroded ", "rustproof "), or ''.
 * ref: src/objnam.c add_erosion_words() (no crysknives)
 */
function erosionWords(state: Readonly<GameState>, defs: Registry, item: Entity): Msg | '' {
  const it = item.c.item;
  if (!it) return '';
  const def = defs.object(item.def);
  if (!isDamageable(def)) return '';
  const params: Msg['params'] = { a1: '', w1: '', a2: '', w2: '', proof: '' };
  const e = it.erosion;
  if (e?.e1) {
    if (e.e1 > 1) params['a1'] = { key: `erode.word.adv${e.e1}` };
    params['w1'] = {
      key: isRustprone(def)
        ? 'erode.word.rusty'
        : isCrackable(def)
          ? 'erode.word.cracked'
          : 'erode.word.burnt',
    };
  }
  if (e?.e2) {
    if (e.e2 > 1) params['a2'] = { key: `erode.word.adv${e.e2}` };
    params['w2'] = { key: isCorrodeable(def) ? 'erode.word.corroded' : 'erode.word.rotted' };
  }
  if (it.erodeproof && rknown(state, item.id)) {
    const proof = isRustprone(def)
      ? 'rustproof'
      : isCorrodeable(def)
        ? 'corrodeproof'
        : isFlammable(def)
          ? 'fireproof'
          : isCrackable(def)
            ? 'tempered'
            : isRottable(def)
              ? 'rotproof'
              : null;
    if (proof) params['proof'] = { key: `erode.word.${proof}` };
  }
  if (!params['w1'] && !params['w2'] && !params['proof']) return '';
  return { key: 'erode.words', params };
}

/** The item namer registered with the registry (`api.setItemNamer`). */
export const nameItem: ItemNamer = doname;

/**
 * `The(xname(obj))` as a message parameter: "The war hammer named Mjollnir", or for an artifact
 * known by its name alone C's the() of that name ("Mjollnir", "The Staff of Aesculapius"),
 * which the `{item|The}` modifier cannot see inside the name message.
 * ref: src/objnam.c The(), the(), xname()
 */
export function theXname(state: Readonly<GameState>, defs: Registry, obj: Entity): Msg | string {
  const a = artiOf(obj);
  if (a && objIsPname(state, defs, obj)) {
    const n = bareArtifactName(a);
    return `=${n.charAt(0).toUpperCase()}${n.slice(1)}`;
  }
  return { key: 'obj.the_item', params: { item: xnameOf(state, defs, obj) } };
}
