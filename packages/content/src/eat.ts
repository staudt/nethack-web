// Eating: the eat action, meals that take several turns, choking, rotten food and corpses.
// ref: src/eat.c doeat(), start_eating(), eatfood(), done_eating(), bite(), choke(),
// rottenfood(), eatcorpse(), cprefx()/cpostfx(), fprefx()/fpostfx(); shop food: touchfood()'s
// costly_alteration(COST_BITE), useupf(). Tins are opened by tin.ts (start_tin(), late-bound).
import { ucreamed } from './creamed';
import { deaf, incrDeaf } from './deaf';
import { youHear } from './hear';
import { apAsThing } from './mimicstate';
import { engulferOf } from './engulfstate';
import {
  NORMAL_SPEED,
  getLevel,
  getPlayer,
  inRooms,
  itemsAt,
  type ActionDef,
  type Ctx,
  type Entity,
  type EntityId,
  type Msg,
  type ModApi,
  type MonsterDef,
  type ObjectDef,
  type Offer,
  type PlayerAction,
  sortedIds,
} from '@nh/core';
import {
  hungerData,
  isHelpless,
  isSick,
  lesshungry,
  makeSick,
  makeVomiting,
  morehungry,
  newuhs,
  nomulNow,
  SICK_ALL,
  vomit,
  type Victual,
} from './hunger';
import { cpostfxOf } from './givit';
import { die, losehp, losestr } from './hp';
import { gainExperience } from './hero';
import { done } from './end';
import { fixPetrification, fleshPetrifies, isStoned, makeStoned } from './stonestate';
import { EGG, PYROLISK, eggExplodeLate, killEgg, staleEgg } from './eggstate';
import {
  P,
  hasProp,
  isStrangled,
  makeBlinded,
  makeConfused,
  setIntrinsic,
  timeoutLeft,
} from './props';
import { adjalign, changeLuck, uState, violatedVegetarian } from './luck';
import { addToInventory, bcsign, nhData, placeOnFloor, splitStack } from './items';
import { outrumorCookie } from './rumors';
import { bumpConduct } from './conduct';
import { encumberMsg } from './itemactions';
import { levitating } from './trapstate';
import { riding } from './steedstate';
import {
  carnivorous,
  herbivorous,
  humanoid,
  isRider,
  olfaction,
  vegan,
  vegetarian,
} from './mondata';
import { reviveCorpseLate } from './rider';
import { monflee } from './monflee';
import { onscary } from './scary';
import { isWere, ulycn, wereBeastie, youUnwere } from './werestate';
import { cannibalAllowed, polydRace, sameRace, yourRace } from './race';
import { raceIs, roleIs } from './urole';
import { A_LAWFUL } from './aligntyp';
import { heroForm, polymonLate, rehumanize, uPolyStoneGolem, upolyOf } from './upoly';
import { adjattrib } from './attrstate';
import { healLegs } from './legs';
import { xnameOf } from './objnam';
import { HERE } from './priority';
import { costlySpot, isShopType, uShops } from './eshk';
import { addtobill, billUsedUp, costlyAlteration, stolenValue } from './shk';
import { OPENTIN_ID, TIN, openingTin, setTinCtx, tinCtx } from './tins';
import { exercise } from './exercise';
import { CANDY_BAR } from './candy';
import { currentFruit, fruitOf } from './fruit';
import { globOwt, isGlob } from './globstate';
import { isSlimed, makeSlimed, slimeproof } from './slimestate';

/** tin.ts's start_tin(): it sits above this module (it eats through cprefx()/cpostfx()). */
type StartTin = (ctx: Ctx, tin: Entity) => void;
let startTinFn: StartTin | null = null;
export function setStartTin(fn: StartTin): void {
  startTinFn = fn;
}

// ---------------------------------------------------------------------------------------------
// helpers

/** ref: PM_LIZARD */
const LIZARD = 'nh:lizard';
const hero = (ctx: Ctx): Entity => getPlayer(ctx.state);
const say = (ctx: Ctx, key: string, params?: Record<string, Msg | string | number>): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

function itemArg(action: PlayerAction): number | undefined {
  if (action.type !== 'mod') return undefined;
  const a = action.args as { item?: unknown } | undefined;
  return typeof a?.item === 'number' ? a.item : undefined;
}

/** The food's singular name without article ("food ration", "newt corpse"). ref: food_xname() */
function foodName(ctx: Ctx, e: Entity): Msg {
  const it = e.c.item;
  if (!it || it.quantity === 1) return xnameOf(ctx.state, ctx.defs, e);
  return xnameOf(ctx.state, ctx.defs, { ...e, c: { ...e.c, item: { ...it, quantity: 1 } } });
}

const isCorpse = (e: Entity): boolean => e.def === 'nh:corpse';
/** C's `otmp->otyp == CORPSE || otmp->globby`: eaten through eatcorpse(), cprefx() and cpostfx() */
const corpseOrGlob = (e: Entity): boolean => isCorpse(e) || isGlob(e.def);

/**
 * Whether the item is carried by the hero or lies on her square. `feeding`: choosing what to eat,
 * when a rider eats only what she carries (floorfood()'s `feeding && u.usteed`).
 */
function reachable(ctx: Ctx, e: Entity, feeding = false): boolean {
  const it = e.c.item;
  if (!it) return false;
  if (it.carriedBy !== null) return it.carriedBy === ctx.state.playerId;
  if (feeding && riding(ctx.state)) return false;
  const hp = hero(ctx).c.pos;
  const p = e.c.pos;
  // a floating or swallowed hero cannot reach the floor (floorfood(), eatfood():
  // can_reach_floor(TRUE))
  return (
    !!hp &&
    !!p &&
    p.level === hp.level &&
    p.x === hp.x &&
    p.y === hp.y &&
    !levitating(ctx) &&
    engulferOf(ctx.state) === null
  );
}

/** ref: src/eat.c obj_nutrition() (the race's lembas and cram are adj_victual_nutrition()'s) */
function objNutrition(ctx: Ctx, e: Entity): number {
  const it = e.c.item;
  if (isCorpse(e) && it?.corpseOf && ctx.defs.isMonster(it.corpseOf))
    return ctx.defs.monster(it.corpseOf).nutrition;
  // a glob's nutrition is its weight
  if (isGlob(e.def)) return globOwt(ctx.state, e, ctx.defs.object(e.def).weight);
  return ctx.defs.object(e.def).food?.nutrition ?? 0;
}

const FORTUNE_COOKIE = 'nh:fortune_cookie';
const SLIME_MOLD = 'nh:slime_mold';
const EUCALYPTUS_LEAF = 'nh:eucalyptus_leaf';

/** ref: include/hack.h nonrotting_food() */
const nonrottingFood = (def: ObjectDef): boolean =>
  def.id === 'nh:lembas_wafer' || def.id === 'nh:cram_ration';

/** ref: src/hack.c rounddiv() for non-negative arguments */
function rounddiv(x: number, y: number): number {
  const r = Math.trunc(x / y);
  return 2 * (x % y) >= y ? r + 1 : r;
}

/**
 * Uses up one of the item (a stack of one is removed). Unpaid food stays on the bill, used up;
 * shop food eaten off a costly floor square is billed first. ref: useup() / useupf(), obfree()
 */
export function useup(ctx: Ctx, e: Entity): void {
  const it = e.c.item;
  if (it && it.quantity > 1) {
    it.quantity -= 1;
    return;
  }
  const p = e.c.pos;
  if (it && it.carriedBy === null && p && costlySpot(ctx, p.x, p.y)) {
    // useupf(): billed when the hero is in that shop (C: `strchr(u.urooms, ...)`), else stolen
    const level = getLevel(ctx.state);
    const room = inRooms(level, p.x, p.y).find((r) => isShopType(level.rooms[r]?.type));
    if (room !== undefined && uShops(ctx).includes(room)) addtobill(ctx, e, false, false, false);
    else stolenValue(ctx, e, p.x, p.y, false, false);
  }
  billUsedUp(ctx, e);
  ctx.remove(e.id);
}

export { losehp };

// ---------------------------------------------------------------------------------------------
// the meal

function victualOf(ctx: Ctx): Victual | null {
  return hungerData(ctx).victual;
}

/** ref: src/eat.c do_reset_eat() / reset_eat() */
function resetEat(ctx: Ctx): void {
  hungerData(ctx).victual = null;
}

/**
 * Reduces the piece's nutrition left (`oeaten`): amt > 0 halves it that many times, amt < 0
 * subtracts. It never reaches 0. ref: src/eat.c consume_oeaten()
 */
function consumeOeaten(ctx: Ctx, e: Entity, amt: number): void {
  const it = e.c.item;
  if (!it || !objNutrition(ctx, e)) return;
  const v = victualOf(ctx);
  it.eaten ??= objNutrition(ctx, e);
  if (amt > 0) it.eaten >>= amt;
  else if (it.eaten > -amt) it.eaten += amt;
  else it.eaten = 0;
  if (it.eaten === 0) {
    if (v && v.piece === e.id) v.reqtime = v.usedtime;
    it.eaten = 1;
  }
}

/**
 * Marks the item partly eaten and splits one off a stack. Returns the single piece being eaten.
 * ref: src/eat.c touchfood()
 */
function touchfood(ctx: Ctx, e: Entity): Entity {
  const it = e.c.item;
  if (!it) return e;
  let piece = e;
  if (it.quantity > 1) {
    const childId = splitStack(ctx, e.id, 1);
    const child = ctx.state.entities[String(childId)];
    if (child?.c.item) {
      // You bite that, you pay for it! (the piece lies where the stack does)
      if (!child.c.item.eaten)
        costlyAlteration(ctx, child, 'bite', it.carriedBy !== null ? null : (e.c.pos ?? null));
      child.c.item.eaten = child.c.item.eaten || objNutrition(ctx, child);
      const carried = it.carriedBy;
      const placed =
        carried !== null
          ? addToInventory(ctx, carried, childId)
          : (() => {
              const p = e.c.pos;
              return p ? placeOnFloor(ctx, childId, p.level, p.x, p.y) : childId;
            })();
      piece = ctx.state.entities[String(placed)] ?? child;
    }
  } else if (!it.eaten) {
    costlyAlteration(ctx, e, 'bite', it.carriedBy !== null ? null : (e.c.pos ?? null));
    it.eaten = objNutrition(ctx, e);
  }
  return piece;
}

/**
 * The nutrition of the next bite: an elf (form or race) gets more out of lembas, an orc less, a
 * dwarf more out of cram. ref: src/eat.c adj_victual_nutrition()
 */
function adjVictualNutrition(ctx: Ctx, v: Victual): number {
  let nut = -v.nmod;
  const piece = ctx.state.entities[String(v.piece)];
  if (piece?.def === 'nh:lembas_wafer') {
    if (polydRace(ctx, 'elf'))
      nut += Math.trunc((nut + 2) / 4); // 800 -> 1000
    else if (polydRace(ctx, 'orc')) nut -= Math.trunc((nut + 2) / 4); // 800 -> 600
  } else if (piece?.def === 'nh:cram_ration') {
    if (polydRace(ctx, 'dwarf')) nut += Math.trunc((nut + 3) / 6); // 600 -> 700
  }
  return Math.max(nut, 1);
}

/**
 * What the hero can eat: food, but a ghoul form only non-vegan corpses and eggs.
 * ref: src/eat.c is_edible() (no unique objects; the metallivore, gelatinous cube and
 * fire elemental forms' non-food meals are not ported)
 */
export function isEdible(ctx: Pick<Ctx, 'state' | 'defs'>, obj: Entity): boolean {
  const form = heroForm(ctx);
  if (form?.id === 'nh:ghoul') {
    const of = obj.c.item?.corpseOf;
    return (
      (isCorpse(obj) && !!of && ctx.defs.isMonster(of) && !vegan(ctx.defs.monster(of))) ||
      obj.def === EGG
    );
  }
  return ctx.defs.object(obj.def).class === 'food';
}

/** ref: src/eat.c choke() for a satiated hero eating `food` */
function choke(ctx: Ctx, food: Entity | null): void {
  const h = hero(ctx);
  if (h.c.hunger?.state !== 'satiated') return;
  if (roleIs(ctx.state, 'knight') && uState(ctx.state).alignType === A_LAWFUL) {
    adjalign(ctx, -1); // gluttony is unchivalrous
    say(ctx, 'eat.glutton');
  }
  exercise(ctx, 'con', false);
  // Breathless: the amulet of magical breathing (no breathless forms)
  const hunger = hasProp(h, P.HUNGER);
  if (hasProp(h, P.MAGICAL_BREATHING) || hunger || (!isStrangled(h) && ctx.rng.rn2(20) === 0)) {
    // You stuff yourself and then vomit voluminously.
    say(ctx, 'eat.stuff');
    morehungry(ctx, hunger ? (h.c.hunger?.nutrition ?? 0) - 60 : 1000); // just got very sick!
    vomit(ctx);
    return;
  }
  const killer = food ? `@killer.choked.${food.def}` : '@killer.choked.snack';
  if (food) say(ctx, 'eat.choke_over', { item: foodName(ctx, food) });
  else say(ctx, 'eat.choke_over_it');
  die(ctx, killer, 'choking');
}

/**
 * Takes one bite: checks for choking and gives this bite's nutrition. Returns true if the hero
 * choked and survived. ref: src/eat.c bite()
 */
function bite(ctx: Ctx): boolean {
  const v = victualOf(ctx);
  const piece = v ? ctx.state.entities[String(v.piece)] : undefined;
  if (!v || !piece) return false;
  const choker = (c: Ctx): void => choke(c, piece);
  if (v.canchoke && (hero(ctx).c.hunger?.nutrition ?? 0) >= 2000) {
    choke(ctx, piece);
    return true;
  }
  if (v.nmod < 0) {
    lesshungry(ctx, adjVictualNutrition(ctx, v), true, (c) => {
      choker(c);
      resetEat(c);
    });
    consumeOeaten(ctx, piece, v.nmod);
  } else if (v.nmod > 0 && v.usedtime % v.nmod) {
    lesshungry(ctx, 1, true, (c) => {
      choker(c);
      resetEat(c);
    });
    consumeOeaten(ctx, piece, -1);
  }
  return false;
}

/** ref: src/eat.c done_eating() */
function doneEating(ctx: Ctx, message: boolean): void {
  const v = victualOf(ctx);
  const piece = v ? ctx.state.entities[String(v.piece)] : undefined;
  if (!v || !piece) {
    resetEat(ctx);
    return;
  }
  v.eating = false; // do this early, so newuhs() knows we're done
  newuhs(ctx, false);
  const data = nhData(ctx);
  if (data.nomovemsg) {
    if (message) say(ctx, data.nomovemsg.key, data.nomovemsg.params);
    data.nomovemsg = null;
  } else if (message) {
    say(ctx, 'eat.finish', { item: foodName(ctx, piece) });
  }
  const carried = piece.c.item?.carriedBy === ctx.state.playerId;
  if (corpseOrGlob(piece)) cpostfx(ctx, piece);
  else fpostfx(ctx, piece);
  useup(ctx, piece);
  resetEat(ctx);
  if (carried) encumberMsg(ctx);
}

/** Called each move while eating. ref: src/eat.c eatfood() */
function eatfood(ctx: Ctx): number {
  const v = victualOf(ctx);
  const piece = v ? ctx.state.entities[String(v.piece)] : undefined;
  if (!v || !piece || !reachable(ctx, piece)) {
    resetEat(ctx);
    return 0;
  }
  v.pending = false;
  if (!v.eating) return 0;
  if (++v.usedtime <= v.reqtime) {
    if (bite(ctx)) v.eating = false;
    return NORMAL_SPEED;
  }
  doneEating(ctx, true);
  return NORMAL_SPEED;
}

/**
 * Stops what the hero is doing because something happened (a monster attacked). If she is
 * eating, says so and leaves the partly eaten food. ref: src/allmain.c stop_occupation()
 */
export function stopOccupation(ctx: Ctx): void {
  stopOpeningTin(ctx);
  ctx.interrupt();
  interruptMeal(ctx);
}

/**
 * The tin part of stop_occupation(): "You stop opening the tin." (the tin is not opened; eating
 * it again starts over). ref: src/allmain.c stop_occupation() with occtxt "opening the tin"
 */
function stopOpeningTin(ctx: Ctx): void {
  if (!openingTin(ctx.state)) return;
  setTinCtx(ctx, null);
  say(ctx, 'tin.stop');
}

/**
 * Whether opening the tin goes on after this move: it is not done and no hostile monster came
 * next to her ("You stop opening the tin.").
 * ref: src/allmain.c moveloop_core() `if (go.occupation && monster_nearby()) stop_occupation()`
 */
export function continuesOpening(ctx: Ctx): boolean {
  if (!openingTin(ctx.state) || ctx.state.gameOver || isHelpless(ctx)) return false;
  if (monsterNearby(ctx)) {
    stopOccupation(ctx);
    return false;
  }
  return true;
}

/** The meal part of stop_occupation(): "You stop eating the X." and the food stays partly eaten. */
function interruptMeal(ctx: Ctx): void {
  const v = victualOf(ctx);
  if (!v || !v.eating) return;
  v.eating = false;
  v.pending = false;
  const piece = ctx.state.entities[String(v.piece)];
  if (!piece) return;
  // ref: src/eat.c maybe_finished_meal(): the last bite may already be gone
  if (v.usedtime >= v.reqtime) {
    v.eating = true;
    eatfood(ctx);
    return;
  }
  say(ctx, 'eat.stop', { item: foodName(ctx, piece) });
}

/**
 * The engine drops `state.occupation` when any other action arrives (input cancels a meal) and
 * also when something interrupted it. The meal itself lives in mod data, so before the next
 * action that is not the meal's own `continue` we notice a meal still marked in progress and stop
 * it like stop_occupation() does. A `continue` carries occupation data set by `continues`.
 */
export function registerEat(api: ModApi): void {
  api.on('beforeAction', (ctx, act) => {
    const v = victualOf(ctx);
    if (v?.eating && v.pending && ctx.state.occupation?.data == null) interruptMeal(ctx);
    // any other action ends an attempt to open a tin (input cancels the occupation)
    if (tinCtx(ctx.state) && !(act.type === 'mod' && act.action === OPENTIN_ID))
      setTinCtx(ctx, null);
    return 'continue';
  });
}

/**
 * A visible hostile monster next to the hero, not scared by her square (a scroll of scare
 * monster, her Elbereth). ref: src/hack.c monster_nearby()
 */
export function monsterNearby(ctx: Ctx): boolean {
  const pos = hero(ctx).c.pos;
  if (!pos) return false;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      for (const m of ctx.query.describe({ x: pos.x + dx, y: pos.y + dy }).entities) {
        const e = ctx.state.entities[String(m.id)];
        const mon = e?.c.monster;
        if (
          e &&
          mon &&
          !mon.peaceful &&
          !mon.asleep &&
          !apAsThing(ctx, m.id) &&
          !onscary(ctx, pos.x, pos.y, e)
        )
          return true;
      }
    }
  return false;
}

// ---------------------------------------------------------------------------------------------
// rotten food

/** ref: src/eat.c rottenfood(): returns true if the hero passed out */
function rottenfood(ctx: Ctx, e: Entity): boolean {
  const def = ctx.defs.object(e.def);
  const rottable = !nonrottingFood(def);
  say(ctx, rottable ? 'eat.rotten' : 'eat.awful');
  const roll = (n: number): boolean => ctx.rng.rn2(n) === 0;
  const rollAgain = roll; // a second, separate 1 in 4 roll
  const hero = getPlayer(ctx.state);
  if (roll(4)) {
    say(ctx, hasProp(hero, P.HALLUC) ? 'eat.rather_trippy' : 'eat.light_headed');
    makeConfused(ctx, timeoutLeft(ctx.state, hero, P.CONFUSION) + ctx.rng.d(2, 4), false);
  } else if (rollAgain(4) && !hasProp(hero, P.BLINDED)) {
    say(ctx, 'eat.goes_dark');
    makeBlinded(ctx, timeoutLeft(ctx.state, hero, P.BLINDED) + ctx.rng.d(2, 10), false);
  } else if (roll(3)) {
    const duration = ctx.rng.rnd(10);
    say(ctx, 'eat.world_spins');
    incrDeaf(ctx, duration);
    nomulNow(ctx, duration, 'helpless.rotten_food', { key: 'eat.conscious_again' }, 'hear_again');
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// corpses

const TASTES = ['okay', 'stringy', 'gamey', 'fatty', 'tough'] as const;

/**
 * Checks a corpse that is about to be eaten. Returns 0 (fine), 1 (the hero passed out; the
 * meal is not started) or 2 (the corpse is used up). ref: src/eat.c eatcorpse()
 * Globs come here too (their monster is the pudding): they are never tainted (they shrink
 * away instead), their killers are "acidic glob", "poisonous glob" and "rotted glob", and the
 * time they take is by their weight. Not ported: `orotten`. Lizards and lichens never
 * rot; a petrifying corpse is never "tainted" (cprefx() turns her to stone), nor is a green
 * slime's that would slime her.
 */
function eatcorpse(ctx: Ctx, e: Entity, v: Victual): number {
  const it = e.c.item;
  if (!it?.corpseOf || !ctx.defs.isMonster(it.corpseOf)) return 0;
  const mon = ctx.defs.monster(it.corpseOf);
  let retcode = 0;
  let tp = 0;
  const glob = isGlob(e.def);
  const stoneable = fleshPetrifies(mon) && !hasProp(hero(ctx), P.STONE_RES);
  const slimeable = mon.id === GREEN_SLIME && canSlime(ctx);
  if (!vegan(mon)) bumpConduct(ctx, 'unvegan');
  if (!vegetarian(mon)) violatedVegetarian(ctx);
  let rotted = 0;
  if (!nonrottingCorpse(mon.id)) {
    const age = it.age ?? 0;
    rotted = Math.trunc((ctx.state.turn - age) / (10 + ctx.rng.rn2(20)));
    if (it.buc === 'cursed') rotted += 2;
    else if (it.buc === 'blessed') rotted -= 2;
  }

  // 5.0: globs don't become tainted, they shrink away
  if (!glob && !stoneable && !slimeable && rotted > 5) {
    const cannibal = maybeCannibal(ctx, mon, false);
    say(ctx, cannibal ? 'eat.tainted_cannibal' : 'eat.tainted');
    // Sick_resistance does not exist
    let sickTime = 10 + ctx.rng.rn2(10); // rn1(10, 10)
    const old = hungerData(ctx).sick?.remaining ?? 0;
    // make sure new ill doesn't result in improvement
    if (old > 0 && sickTime > old) sickTime = old > 1 ? old - 1 : 1;
    makeSick(ctx, sickTime, `@killer.rotted.${mon.id}`, true);
    say(ctx, 'eat.tainted_note');
    useup(ctx, e);
    return 2;
  } else if (mon.flags.includes('acid') && !hasProp(hero(ctx), P.ACID_RES)) {
    tp++;
    say(ctx, 'eat.acid');
    losehp(ctx, ctx.rng.rnd(15), glob ? '@killer.acidic_glob' : '@killer.acidic_corpse');
  } else if (mon.flags.includes('pois') && ctx.rng.rn2(5) !== 0) {
    tp++;
    say(ctx, 'eat.poisonous');
    if (!hasProp(hero(ctx), P.POISON_RES)) {
      // poison_strdmg(rnd(4), rnd(15), ...)
      const strloss = ctx.rng.rnd(4);
      const dmg = ctx.rng.rnd(15);
      const killer = glob ? '@killer.poisonous_glob' : '@killer.poisonous_corpse';
      losestr(ctx, strloss, killer);
      if (!ctx.state.gameOver) losehp(ctx, dmg, killer);
    } else say(ctx, 'eat.poison_unaffected');
  } else if (rotted > 3 && ctx.rng.rn2(5) !== 0) {
    // (the original also tests rotted > 5, which the tainted branch above already took)
    // now any corpse left too long will make you mildly ill
    tp++;
    say(ctx, isSick(ctx) ? 'eat.feel_very_sick' : 'eat.feel_sick');
    losehp(ctx, ctx.rng.rnd(8), glob ? '@killer.rotted_glob' : '@killer.cadaver');
  }
  if (ctx.state.gameOver) return 2;

  // delay is weight dependent
  v.reqtime = 3 + ((glob ? globOwt(ctx.state, e, ctx.defs.object(e.def).weight) : mon.weight) >> 6);

  if (!tp && !nonrottingCorpse(mon.id) && ctx.rng.rn2(7) === 0) {
    if (rottenfood(ctx, e)) retcode = 1;
    if (!mon.nutrition) {
      // no nutrition: rots away, no message if you passed out
      if (!retcode) say(ctx, 'eat.rots_away_completely');
      useup(ctx, e);
      retcode = 2;
    }
    if (!retcode) consumeOeaten(ctx, e, 2); // oeaten >>= 2
  } else if (
    (mon.id === 'nh:cockatrice' || mon.id === 'nh:chickatrice') &&
    (hasProp(hero(ctx), P.STONE_RES) || hasProp(hero(ctx), P.HALLUC))
  ) {
    say(ctx, 'eat.chicken');
  } else if (mon.id === 'nh:floating_eye' && heroForm(ctx)?.id === 'nh:raven') {
    say(ctx, 'eat.peck_eyeball');
  } else if (tp) {
    // we've already delivered a message; don't add "it tastes okay"
  } else {
    // the diet is her form's (her own: a human, an omnivore); yummy is always false for
    // omnivores, palatable always true
    const form = heroForm(ctx);
    const carn = form ? carnivorous(form) : true;
    const herb = form ? herbivorous(form) : true;
    const yummy = vegan(mon) ? !carn && herb : carn && !herb;
    const palatable =
      (vegetarian(mon) ? herb : carn) &&
      ctx.rng.rn2(10) !== 0 &&
      (rotted < 1 || ctx.rng.rn2(rotted + 1) === 0);
    // veggies are always just "okay"
    const idx = vegetarian(mon) ? 0 : ctx.rng.rn2(TASTES.length);
    const taste = TASTES[idx] ?? 'okay';
    say(
      ctx,
      yummy ? 'eat.corpse.delicious' : palatable ? `eat.corpse.${taste}` : 'eat.corpse.terrible',
      { item: foodName(ctx, e) },
    );
  }
  return retcode;
}

/**
 * Effects of finishing a corpse: stun from bats and a chance at an intrinsic.
 * ref: src/eat.c cpostfx(), see givit.ts for what is and is not ported.
 */
function cpostfx(ctx: Ctx, corpse: Entity): void {
  const of = corpse.c.item?.corpseOf;
  if (of && ctx.defs.isMonster(of)) cpostfxOf(ctx, ctx.defs.monster(of));
}

/** Domestic animals the hero should not eat. ref: src/eat.c cprefx() PM_LITTLE_DOG..PM_LARGE_CAT */
const DOMESTIC = new Set([
  'nh:little_dog',
  'nh:dog',
  'nh:large_dog',
  'nh:kitten',
  'nh:housecat',
  'nh:large_cat',
]);

/**
 * Eating a corpse of her own race (or, polymorphed, of her form's; or of her lycanthropy's kind):
 * "You cannibal!  You will regret this!" (when `allowmsg`; "You have a bad feeling deep
 * inside." first when polymorphed), the Aggravate_monster intrinsic and 2..5 points of Luck
 * lost. Cave dwellers and orcs may (CANNIBAL_ALLOWED()). True if it was cannibalism.
 * ref: src/eat.c maybe_cannibal() (the once-a-turn `ate_brains` guard is for a mind flayer's
 * tentacles and is not needed)
 */
function maybeCannibal(ctx: Ctx, mon: MonsterDef, allowmsg: boolean): boolean {
  const form = heroForm(ctx);
  const lycn = ulycn(ctx.state);
  if (
    !cannibalAllowed(ctx.state) &&
    (yourRace(ctx.state, mon) ||
      (form !== null && sameRace(ctx.defs, form, mon)) ||
      (lycn !== null && wereBeastie(mon.id) === lycn))
  ) {
    if (allowmsg) {
      if (form && yourRace(ctx.state, mon)) say(ctx, 'eat.bad_feeling_inside');
      say(ctx, 'eat.cannibal');
    }
    setIntrinsic(hero(ctx), P.AGGRAVATE_MONSTER, true);
    changeLuck(ctx, -(ctx.rng.rn2(4) + 2)); // -rn1(4, 2)
    return true;
  }
  return false;
}

/**
 * The first bite of a corpse: eating her own kind is cannibalism, a cockatrice's (or Medusa's)
 * flesh turns her to stone at once unless she resists, a dog or cat was a bad idea, and a
 * lizard's, or an acidic monster's, cures petrification in progress.
 * A Rider's is instantly fatal; with life saving the corpse rises.
 * A green slime's slimes her ("You don't feel very well.").
 * ref: src/eat.c cprefx()
 */
function cprefx(ctx: Ctx, corpse: Entity): void {
  const of = corpse.c.item?.corpseOf;
  if (of && ctx.defs.isMonster(of)) cprefxMon(ctx, ctx.defs.monster(of));
}

/**
 * cprefx() for a monster: also eating a tin's contents, when `useUpTin` uses the tin up early
 * (before turning to stone keeps it out of bones). ref: src/eat.c cprefx()
 */
export function cprefxMon(ctx: Ctx, mon: MonsterDef, useUpTin?: () => void): void {
  maybeCannibal(ctx, mon, true);
  if (fleshPetrifies(mon) && !hasProp(hero(ctx), P.STONE_RES) && !uPolyStoneGolem(ctx)) {
    // if food was a tin, use it up early to keep it out of bones
    useUpTin?.();
    say(ctx, 'stone.you_turn_eat');
    done(ctx, `@killer.ston.tasting.${mon.id}`, 'stoning');
    const v = victualOf(ctx);
    if (v) v.eating = false;
    return; // lifesaved
  }
  if (DOMESTIC.has(mon.id)) {
    // cannibals are allowed to eat domestic animals without penalty
    if (!cannibalAllowed(ctx.state)) {
      say(ctx, 'eat.domestic', { mon: `@${mon.id}` });
      setIntrinsic(hero(ctx), P.AGGRAVATE_MONSTER, true);
    }
  } else if (mon.id === LIZARD) {
    if (isStoned(ctx.state)) fixPetrification(ctx);
  } else if (isRider(mon)) {
    say(ctx, 'eat.rider_fatal');
    done(ctx, `!@killer.rider.ate_body|=@${mon.id}`);
    // life-saving needed to reach here; revive an actual corpse (a tin's contents cannot rise)
    if (!ctx.state.gameOver) exercise(ctx, 'wis', false);
    const v = victualOf(ctx);
    const piece = v ? ctx.state.entities[String(v.piece)] : undefined;
    if (piece?.def === 'nh:corpse' && reviveCorpseLate(ctx, piece)) hungerData(ctx).victual = null;
  } else {
    // ref: cprefx() PM_GREEN_SLIME (then the default case)
    if (mon.id === GREEN_SLIME && canSlime(ctx)) {
      say(ctx, 'eat.not_feel_well');
      makeSlimed(ctx, 10, null); // delayed_killer(SLIMED, KILLED_BY_AN, "")
    }
    if (mon.flags.includes('acid') && isStoned(ctx.state)) fixPetrification(ctx);
  }
}

const GREEN_SLIME = 'nh:green_slime';

/** `!Slimed && !Unchanging && !slimeproof(youmonst.data)` */
function canSlime(ctx: Ctx): boolean {
  const form = heroForm(ctx);
  return !isSlimed(ctx.state) && !hasProp(hero(ctx), P.UNCHANGING) && !(form && slimeproof(form));
}

/** A meal of `mon` chokes her when it bursts her stomach (no food item: "a quick snack"). */
export const chokeSnack = (ctx: Ctx): void => choke(ctx, null);

/** ref: src/eat.c nonrotting_corpse(): lizards, lichens and the Riders never rot */
export const nonrottingCorpse = (mon: string): boolean =>
  mon === LIZARD || mon === 'nh:lichen' || isRider(mon);

// ---------------------------------------------------------------------------------------------
// ordinary food

/** An orc's or elf's (form or race) lembas line, else null. ref: src/eat.c fprefx() LEMBAS_WAFER */
function lembasLine(ctx: Ctx): string | null {
  if (polydRace(ctx, 'orc')) return 'eat.lembas_orc';
  if (polydRace(ctx, 'elf')) return 'eat.lembas_elf';
  return null;
}

/** Messages on the first bite. ref: src/eat.c fprefx(). Returns false if eating cannot go on. */
function fprefx(ctx: Ctx, e: Entity, v: Victual): boolean {
  const h = hero(ctx);
  const nutrition = h.c.hunger?.nutrition ?? 0;
  const it = e.c.item;
  const halluc = hasProp(h, P.HALLUC);
  const item = foodName(ctx, e);
  switch (e.def) {
    case EGG:
      if (it?.corpseOf === PYROLISK) {
        // it explodes in her face: used up, and eating fails
        const p = h.c.pos;
        killEgg(ctx, e.id);
        useup(ctx, e);
        if (p) eggExplodeLate(ctx, p.x, p.y);
        return false;
      }
      if (it && staleEgg(ctx.state, it)) {
        say(ctx, 'egg.rotten'); // perhaps others like it
        // increasing existing nausea means that it will take longer before eventual vomit
        makeVomiting(ctx, hungerData(ctx).vomiting + ctx.rng.d(10, 4), true);
      } else giveFeedback(ctx, e, item);
      break;
    case 'nh:food_ration':
      // 200+800 remains below 1000+1, the satiation threshold
      if (nutrition <= 200) say(ctx, halluc ? 'eat.hits_spot_halluc' : 'eat.hits_spot');
      // 700-1+800 remains below 1500, the choking threshold
      else if (nutrition < 700) say(ctx, 'eat.satiates');
      break;
    case 'nh:tripe_ration': {
      // her form may be a carnivorous non-humanoid; an orc (form or race) likes it
      const form = heroForm(ctx);
      if (form && carnivorous(form) && !humanoid(form)) say(ctx, 'eat.tripe_good');
      else if (polydRace(ctx, 'orc'))
        say(ctx, hasProp(h, P.HALLUC) ? 'eat.tripe_orc_halluc' : 'eat.tripe_orc');
      else {
        say(ctx, 'eat.tripe_yak');
        gainExperience(ctx, h.id, 1);
        // not cannibalism, but similar criteria for deciding whether to be sickened
        if (ctx.rng.rn2(2) !== 0 && !cannibalAllowed(ctx.state))
          makeVomiting(ctx, 14 + ctx.rng.rn2(v.reqtime), false); // rn1(reqtime, 14)
      }
      break;
    }
    case 'nh:clove_of_garlic': {
      const form = heroForm(ctx);
      if (form && form.flags.includes('undead')) {
        makeVomiting(ctx, 5 + ctx.rng.rn2(v.reqtime), false); // rn1(reqtime, 5)
        break;
      }
      garlicBreath(ctx);
      defaultFeedback(ctx, e, item); // fall through
      break;
    }
    case 'nh:lembas_wafer':
      // an orc or elf form has its own line, else give_feedback
      if (lembasLine(ctx) !== null) say(ctx, lembasLine(ctx) as string);
      else giveFeedback(ctx, e, item);
      break;
    default:
      defaultFeedback(ctx, e, item);
      break;
  }
  return true;
}

/**
 * fprefx()'s default case: a slime mold of the current fruit's "My, this is a yummy kumquat!"
 * (another fruit, from bones or named before, gets give_feedback()), nothing yet for a cursed
 * apple she can fall asleep from, the UNIX apple's and pear's "Core dumped." (hallucinating, a fake a.out manual page's
 * "Segmentation fault -- core dumped."), else give_feedback.
 * ref: src/eat.c fprefx() default (the UNIX build's lines; not the Mac's Macintosh)
 */
function defaultFeedback(ctx: Ctx, e: Entity, item: Msg): void {
  const cursed = e.c.item?.buc === 'cursed';
  const halluc = hasProp(hero(ctx), P.HALLUC);
  if (
    e.def === SLIME_MOLD &&
    !cursed &&
    fruitOf(ctx.state, e.c.item?.spe ?? 0) === currentFruit(ctx.state)
  )
    say(ctx, halluc ? 'eat.primo' : 'eat.yummy', { item });
  else if (e.def === 'nh:apple' && cursed && !hasProp(hero(ctx), P.SLEEP_RES)) {
    // skip core joke; feedback deferred til fpostfx()
  } else if (e.def === 'nh:apple' || e.def === 'nh:pear') {
    if (!halluc) say(ctx, 'eat.core_dumped');
    else {
      // based on an old Usenet joke, a fake a.out manual page
      const x = ctx.rng.rnd(100);
      say(
        ctx,
        x <= 75 ? 'eat.core_dumped.segv' : x <= 99 ? 'eat.core_dumped.bus' : 'eat.core_dumped.mama',
      );
    }
  } else giveFeedback(ctx, e, item);
}

/**
 * "This {item} is delicious!" ("gnarly!" hallucinating), "terrible!" ("grody!") when cursed,
 * "bland." for the rations. ref: src/eat.c fprefx() give_feedback
 */
function giveFeedback(ctx: Ctx, e: Entity, item: Msg): void {
  const halluc = hasProp(hero(ctx), P.HALLUC);
  const key =
    e.c.item?.buc === 'cursed'
      ? halluc
        ? 'eat.grody'
        : 'eat.terrible'
      : e.def === 'nh:cram_ration' || e.def === 'nh:k_ration' || e.def === 'nh:c_ration'
        ? 'eat.bland'
        : halluc
          ? 'eat.gnarly'
          : 'eat.delicious';
  say(ctx, key, { item });
}

/**
 * Eating garlic scares the monsters near her that can smell it (distance squared under 7).
 * ref: src/eat.c garlic_breath() via iter_mons()
 */
function garlicBreath(ctx: Ctx): void {
  const u = hero(ctx).c.pos;
  if (!u) return;
  for (const id of sortedIds(ctx.state)) {
    const mon = ctx.state.entities[String(id)];
    const p = mon?.c.pos;
    if (!mon?.c.monster || !p || p.level !== u.level) continue;
    if (olfaction(ctx.defs.monster(mon.def)) && (p.x - u.x) ** 2 + (p.y - u.y) ** 2 < 7)
      monflee(ctx, id, 0, false, false);
  }
}

/** Effects of finishing ordinary food. ref: src/eat.c fpostfx() */
function fpostfx(ctx: Ctx, e: Entity): void {
  // ref: fpostfx() EGG: a cockatrice egg starts the stoning (a golem form becomes a stone golem);
  // note: no "tastes like chicken" message for eggs
  const of = e.def === EGG ? e.c.item?.corpseOf : undefined;
  if (of && ctx.defs.isMonster(of) && fleshPetrifies(ctx.defs.monster(of))) {
    if (!hasProp(hero(ctx), P.STONE_RES) && !uPolyStoneGolem(ctx) && !isStoned(ctx.state))
      makeStoned(ctx, 5, null, `@egg.killer.${of}`);
  }
  // ref: fpostfx() EUCALYPTUS_LEAF: unless cursed, cures sickness and vomiting
  if (e.def === EUCALYPTUS_LEAF && e.c.item?.buc !== 'cursed') {
    if (isSick(ctx)) makeSick(ctx, 0, '', true, SICK_ALL);
    if (hungerData(ctx).vomiting > 0) makeVomiting(ctx, 0, true);
  }
  // ref: fpostfx() SPRIG_OF_WOLFSBANE: cures lycanthropy (and a were form)
  if (e.def === 'nh:sprig_of_wolfsbane') {
    const form = heroForm(ctx);
    if (ulycn(ctx.state) !== null || (form && isWere(form))) youUnwere(ctx, true);
  }
  if (e.def === 'nh:apple' && e.c.item?.buc === 'cursed' && !hasProp(hero(ctx), P.SLEEP_RES)) {
    // Snow White
    if (raceIs(ctx.state, 'dwarf') && hasProp(hero(ctx), P.HALLUC)) say(ctx, 'eat.heigh_ho');
    else if (deaf(ctx.state)) say(ctx, 'sleepy.fall');
    else youHear(ctx, 'eat.sinister_laughter');
    nomulNow(ctx, 20 + ctx.rng.rn2(11), 'helpless.asleep', { key: 'eat.wake_up' }); // rn1(11, 20)
  }
  // ref: fpostfx() CARROT: make_blinded((long) u.ucreamed, TRUE) (the goop stays)
  if (e.def === 'nh:carrot') makeBlinded(ctx, ucreamed(ctx.state), true);
  // ref: fpostfx() FORTUNE_COOKIE: outrumor(bcsign(otmp), BY_COOKIE), then literate unless blind
  if (e.def === FORTUNE_COOKIE) {
    outrumorCookie(ctx, bcsign(e.c.item?.buc ?? 'uncursed') as -1 | 0 | 1);
    if (!hasProp(hero(ctx), P.BLINDED)) bumpConduct(ctx, 'literate');
  }
  if (e.def === 'nh:lump_of_royal_jelly') royalJelly(ctx, e.c.item?.buc === 'cursed');
}

/**
 * A lump of royal jelly: a killer bee becomes a queen bee; anyone else gains (cursed: loses) a
 * point of Str and `rnd(20)` hit points (cursed: loses them), the maximum going up by one 1 time
 * in 17 when they overflow it; her own hit points running out kill her ("rotten lump of royal
 * jelly"), her form's return her to her own; an uncursed lump heals wounded legs.
 * ref: src/eat.c fpostfx() LUMP_OF_ROYAL_JELLY
 */
function royalJelly(ctx: Ctx, cursed: boolean): void {
  const h = hero(ctx);
  if (
    heroForm(ctx)?.id === 'nh:killer_bee' &&
    !hasProp(h, P.UNCHANGING) &&
    polymonLate(ctx, 'nh:queen_bee')
  )
    return;
  // This stuff seems to be VERY healthy!
  adjattrib(ctx, 'str', cursed ? -1 : 1, true); // gainstr(otmp, 1, TRUE)
  const hp = h.c.hp; // u.mh when polymorphed, else u.uhp
  if (hp) {
    hp.cur += cursed ? -ctx.rng.rnd(20) : ctx.rng.rnd(20);
    if (hp.cur > hp.max) {
      if (!ctx.rng.rn2(17)) hp.max += 1; // setuhpmax(max + 1, FALSE)
      hp.cur = hp.max;
    } else if (hp.cur <= 0) {
      if (upolyOf(ctx.state)) rehumanize(ctx);
      else done(ctx, '@killer.royal_jelly', 'poisoning');
    }
  }
  if (!cursed) healLegs(ctx);
}

// ---------------------------------------------------------------------------------------------
// starting and resuming

/** Starts or continues eating `piece`. ref: src/eat.c start_eating() */
function startEating(ctx: Ctx, piece: Entity, alreadyPartlyEaten: boolean): void {
  const v = victualOf(ctx);
  if (!v) return;
  v.fullwarn = false;
  v.eating = true;
  if (corpseOrGlob(piece)) {
    cprefx(ctx, piece);
    // hero died and was lifesaved
    if (ctx.state.gameOver || !v.eating) return;
  }
  const data = nhData(ctx);
  const oldNomovemsg = data.nomovemsg ?? null;
  if (bite(ctx)) {
    // survived choking, finish off food that's nearly done
    v.eating = false;
    if (++v.usedtime >= v.reqtime) {
      const saved = data.nomovemsg ?? null;
      if (!oldNomovemsg) data.nomovemsg = null;
      doneEating(ctx, false);
      if (!oldNomovemsg) data.nomovemsg = saved;
    }
    return;
  }
  if (++v.usedtime >= v.reqtime) {
    // print "finish eating" message if they just resumed
    doneEating(ctx, v.reqtime > 1 || alreadyPartlyEaten);
    return;
  }
  // set_occupation(eatfood): v.eating stays true and `continues` keeps the meal going
}

/** Foods made with eggs or milk. ref: src/eat.c doeat() */
const ANIMAL_PRODUCTS: readonly string[] = [
  'nh:pancake',
  FORTUNE_COOKIE, // eggs
  'nh:cream_pie',
  CANDY_BAR, // milk
  'nh:lump_of_royal_jelly',
];

/** ref: src/eat.c doeat() for a food item the hero picked. Returns the energy cost. */
function doeat(ctx: Ctx, e: Entity): number {
  const it = e.c.item;
  const def = ctx.defs.object(e.def);
  if (!it || !reachable(ctx, e, true)) return 0;
  if (!isEdible(ctx, e)) {
    say(ctx, 'eat.cannot');
    return 0;
  }
  if (def.class !== 'food') return 0;
  const h = hero(ctx);
  const hd = hungerData(ctx);

  // Resuming the meal in progress.
  const cur = hd.victual;
  if (cur && cur.piece === e.id) {
    const oneBiteLeft = cur.usedtime + 1 >= cur.reqtime;
    // If they weren't able to choke, they don't suddenly become able to choke just because
    // they were interrupted.
    if (h.c.hunger?.state !== 'satiated') cur.canchoke = false;
    cur.pending = false;
    say(ctx, oneBiteLeft ? 'eat.resume_last' : 'eat.resume');
    startEating(ctx, e, false);
    return NORMAL_SPEED;
  }

  // nothing in progress - so try to find something.
  // tins are a special case
  if (e.def === TIN) {
    startTinFn?.(ctx, e);
    return NORMAL_SPEED;
  }
  bumpConduct(ctx, 'food'); // KMH, conduct
  const alreadyPartlyEaten = !!it.eaten;
  const piece = touchfood(ctx, e);
  const v: Victual = {
    piece: piece.id,
    usedtime: 0,
    reqtime: 0,
    nmod: 0,
    canchoke: false,
    fullwarn: false,
    eating: false,
    pending: false,
  };
  hd.victual = v;
  let dontStart = false;

  if (corpseOrGlob(piece)) {
    const tmp = eatcorpse(ctx, piece, v);
    if (tmp === 2) {
      resetEat(ctx); // used up
      return NORMAL_SPEED;
    } else if (tmp) dontStart = true;
    // if not used up, eatcorpse sets up reqtime and may modify oeaten
  } else {
    // meat breaks vegan conduct, and vegetarian unless it is an egg; the eggs and milk of
    // ANIMAL_PRODUCTS break vegan conduct
    if (def.material === 'flesh') {
      bumpConduct(ctx, 'unvegan');
      if (piece.def !== EGG) violatedVegetarian(ctx);
    } else if (ANIMAL_PRODUCTS.includes(piece.def)) bumpConduct(ctx, 'unvegan');
    const pit = piece.c.item;
    v.reqtime = def.delay;
    const old = ctx.state.turn - (pit?.age ?? 0) > (pit?.buc === 'blessed' ? 50 : 30);
    // a fortune cookie is never rotten (start_eating(): `otmp->otyp != FORTUNE_COOKIE`)
    if (
      piece.def !== FORTUNE_COOKIE &&
      (pit?.buc === 'cursed' || (!nonrottingFood(def) && old && ctx.rng.rn2(7) === 0))
    ) {
      if (rottenfood(ctx, piece)) dontStart = true;
      consumeOeaten(ctx, piece, 1); // oeaten >>= 1
    } else if (!alreadyPartlyEaten) {
      if (!fprefx(ctx, piece, v)) {
        resetEat(ctx);
        return NORMAL_SPEED;
      }
    } else {
      say(ctx, v.reqtime === 1 ? 'eat.eat_now' : 'eat.begin', {
        item: ctx.defs.itemName(ctx.state, piece),
      });
    }
  }

  // re-calc the nutrition
  const basenutrit = objNutrition(ctx, piece);
  const oeaten = piece.c.item?.eaten ?? basenutrit;
  v.reqtime = basenutrit === 0 ? 0 : rounddiv(v.reqtime * oeaten, basenutrit);
  // the nutrition per bite (not exact: a little is lost to the division)
  if (v.reqtime === 0 || oeaten === 0) v.nmod = 0;
  else if (oeaten >= v.reqtime) v.nmod = -Math.trunc(oeaten / v.reqtime);
  else v.nmod = v.reqtime % oeaten;
  v.canchoke = h.c.hunger?.state === 'satiated';

  if (!dontStart && !ctx.state.gameOver) startEating(ctx, piece, alreadyPartlyEaten);
  return NORMAL_SPEED;
}

// ---------------------------------------------------------------------------------------------
// the action

const eatOffer = (id: EntityId, labelKey: string, params?: Offer['params']): Offer => ({
  action: { type: 'mod', action: 'nh:eat', args: { item: id } },
  labelKey,
  ...(params ? { params } : {}),
});

const eat: ActionDef = {
  id: 'nh:eat',
  labelKey: 'action.nh:eat',
  handles: 'mod',
  offer(ctx, target) {
    if (target.kind === 'item') {
      const e = ctx.state.entities[String(target.id)];
      if (!e?.c.item || e.c.item.carriedBy !== ctx.state.playerId) return [];
      return isEdible(ctx, e) ? [eatOffer(e.id, 'action.nh:eat')] : [];
    }
    if (target.kind !== 'self') return [];
    const pos = hero(ctx).c.pos;
    if (!pos) return [];
    // "There is a X here; eat it?": one offer per food item on the floor
    return itemsAt(ctx.defs, ctx.state, pos.level, pos.x, pos.y)
      .filter((e) => isEdible(ctx, e) && reachable(ctx, e, true))
      .map((e) => ({
        ...eatOffer(e.id, 'action.nh:eat_here', { item: ctx.defs.itemName(ctx.state, e) }),
        priority: HERE,
      }));
  },
  perform(ctx, action) {
    const v = victualOf(ctx);
    // a `continue` move of the meal in progress (the engine keeps occupation.data non-null)
    if (v?.pending && ctx.state.occupation?.data != null) return eatfood(ctx);
    const id = itemArg(action);
    if (id === undefined) return 0;
    const e = ctx.state.entities[String(id)];
    if (!e) return 0;
    return doeat(ctx, e);
  },
  continues(ctx) {
    // a tin that takes a while to open: the opentin occupation runs from the next move
    if (openingTin(ctx.state)) return continuesOpening(ctx);
    const v = victualOf(ctx);
    if (!v || !v.eating || ctx.state.gameOver || isHelpless(ctx)) return false;
    // ref: src/allmain.c interrupt_occupation: a hostile monster next to the hero stops her
    if (monsterNearby(ctx)) {
      stopOccupation(ctx);
      return false;
    }
    v.pending = true;
    if (ctx.state.occupation) ctx.state.occupation.data = { meal: true };
    return true;
  },
};

export const EAT_ACTIONS: readonly ActionDef[] = [eat];
