// #untrap: disarming a seen trap under the hero or next to her (arrow and dart traps give up
// their ammunition, bear traps and land mines become objects), helping a trapped monster out of
// a pit, a bear trap or a web, removing webs, checking the boxes at her feet and an adjacent
// door for traps. Failing may set the trap off.
// ref: src/trap.c dountrap(), could_untrap(), untrap_prob(), cnv_trap_obj(), into_vs_onto(),
// move_into_trap(), try_disarm(), reward_untrap(), disarm_holdingtrap(), disarm_landmine(),
// disarm_squeaky_board(), disarm_shooting_trap(), try_lift(), help_monster_out(), disarm_box(),
// untrap_box(), untrap()
//
// Not ported (see DEVIATIONS.md): Sting and fire artifacts on webs (left out of m20), mimics
// (they exist since m13, the untrap checks for them are not ported), cockatrices,
// polymorphed forms, Fumbling.
// Riding (m28): " while mounted" and the unskilled rider's reach (try_disarm()), a web sticking
// to her throws her off.
// A shop door she blows up is scheduled for repair, free (C: "probably ought to charge
// for this").
import { CAN_OF_GREASE } from './greasestate';
import { punished } from './ballstate';
import { dragBall, moveBc } from './drag';
import { setPoisoned } from './poisonstate';
import { levelDifficulty } from './levdiff';
import { hasMagicKey } from './artifact';
import {
  DIRS,
  DIR_LIST,
  NORMAL_SPEED,
  cellIndex,
  cellRules,
  checkStep,
  getLevel,
  getPlayer,
  inBounds,
  inventoryOf,
  isPlainFloor,
  rnl,
  trapAt,
  type ActionDef,
  type Ctx,
  type DefId,
  type Dir,
  type Entity,
  type EntityId,
  type Json,
  type Level,
  type Msg,
  type Offer,
  type PromptOption,
  type Trap,
  reindex,
} from '@nh/core';
import { WT_TOOMUCH_DIAGONAL, badRock } from './actions';
import { boulderAt } from './boulder';
import {
  boxTknown,
  doorTrapped,
  isBoxTrapped,
  setBoxTknown,
  setBoxTrapped,
  setDoorTrapped,
} from './btrapstate';
import { bTrapped, blowDoor } from './btrapped';
import { killedByHero } from './buzz';
import { chestTrap } from './chesttrap';
import { monsterIdAt } from './combat';
import { abuseDog } from './dog';
import { fillPit } from './flooreffects';
import { ustuck } from './hackmove';
import { gainExperience } from './hero';
import { invOption, lookHere } from './itemactions';
import { POT_OIL } from './dilute';
import { discover } from './o_init';
import { floorBoxes } from './lock';
import { A_LAWFUL } from './aligntyp';
import { adjalign, luckOf, uState } from './luck';
import { checkCapacity, useup } from './magic';
import { isWeaponOrWeptool } from './material';
import { frozenTime, isFrozen, unfreezeMonst } from './mstate';
import { doname, xnameOf } from './objnam';
import { monNam } from './perception';
import { P, hasProp } from './props';
import { checkSpecialRoom } from './rooms';
import { checkUnpaid, helpless, sellobj, sellobjState } from './shk';
import { calcCapacity, invWeight, weightCap } from './stats';
import { T } from './terrain';
import { TRAP, dataOf, deltrap, dotrap, maketrap } from './trap';
import { isBlade } from './skills';
import { swapWep, uTwoweap } from './wield';
import { isMtrapped, isPit, levitating, setMtrapped, setUtrap, utrap } from './trapstate';
import { dismountSteed, riding, unskilledRider } from './steedstate';
import { riderCantReach } from './reach';
import { mksobj, placeObject, stackobj, weight } from './items';
import { buryAnObj } from './bury';
import { roleIs } from './urole';
import { uHave } from './uhave';
import { exercise } from './exercise';

export const UNTRAP_ID: DefId = 'nh:untrap';

/** The objects a disarmed trap leaves. ref: include/objects.h BEARTRAP, LAND_MINE, ARROW, DART */
export const BEARTRAP: DefId = 'nh:beartrap';
export const LAND_MINE: DefId = 'nh:land_mine';

/** ref: include/hack.h HVY_ENCUMBER (Strained); include/global.h MAXULEV */
const HVY_ENCUMBER = 3;
const MAXULEV = 30;

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const trapName = (t: Trap): string => `@${t.def}`;

const hero = (ctx: Pick<Ctx, 'state'>): Entity => getPlayer(ctx.state);
function heroPos(ctx: Pick<Ctx, 'state'>): { level: string; x: number; y: number } {
  const p = hero(ctx).c.pos;
  if (!p) throw new Error('untrap: the hero has no position');
  return p;
}
const ulevel = (ctx: Pick<Ctx, 'state'>): number => hero(ctx).c.experience?.level ?? 1;
/** ref: Confusion || Hallucination */
const confusedNow = (ctx: Pick<Ctx, 'state'>): boolean =>
  hasProp(hero(ctx), P.CONFUSION) || hasProp(hero(ctx), P.HALLUC);

/** the_your[ttmp->madeby_u] */
const whichOf = (t: Trap): Msg => ({ key: dataOf(t).madeby_u ? 'untrap.your' : 'untrap.the' });

function monAt(ctx: Ctx, levelId: string, x: number, y: number): Entity | null {
  const id = monsterIdAt(ctx, { x, y }, levelId);
  return id === null || id === ctx.state.playerId ? null : (ctx.state.entities[String(id)] ?? null);
}

/**
 * The wielded weapon if it is a blade, else the second of two weapons if that one is.
 * ref: src/trap.c untrap_prob(), disarm_holdingtrap()
 * `(uwep && is_blade(uwep)) ? uwep : (uswapwep && u.twoweap && is_blade(uswapwep)) ? uswapwep : NULL`
 */
function bladeWielded(ctx: Ctx): Entity | null {
  const w = inventoryOf(ctx.state, ctx.state.playerId).find((o) => o.c.item?.equipped === 'weapon');
  if (w && isBlade(ctx.defs.object(w.def))) return w;
  const sw = uTwoweap(ctx.state) ? swapWep(ctx) : null;
  return sw && isBlade(ctx.defs.object(sw.def)) ? sw : null;
}

/** ref: src/wield.c welded(uwep) && bimanual(uwep) (welded() reveals the curse) */
function weldedBimanual(ctx: Ctx): boolean {
  const w = inventoryOf(ctx.state, ctx.state.playerId).find((o) => o.c.item?.equipped === 'weapon');
  const def = w ? ctx.defs.object(w.def) : null;
  if (!w?.c.item || !def || w.c.item.buc !== 'cursed' || !isWeaponOrWeptool(def)) return false;
  w.c.item.known.buc = true;
  return def.weapon?.bimanual === true;
}

/**
 * The checks before untrapping: too strained, held by a monster or a welded two-handed weapon.
 * ref: src/trap.c could_untrap() (no polymorphed forms; the floor is checked by untrap())
 */
export function couldUntrap(ctx: Ctx, verbosely: boolean): boolean {
  let key: string | null = null;
  if (calcCapacity(ctx.state, ctx.defs, ctx.state.playerId) >= HVY_ENCUMBER)
    key = 'untrap.too_strained';
  else if (ustuck(ctx) !== null || weldedBimanual(ctx)) key = 'untrap.hands_busy';
  if (key === null) return true;
  if (verbosely) say(ctx, key);
  return false;
}

/**
 * Whether disarming fails: 0 is success. The chance is 1 in 3 (a web: 1 in 7 unless she wields a
 * blade and nothing is caught in it), worse while confused, hallucinating, blind or stunned,
 * better for a trap she set, twice as bad while fumbling. ref: src/trap.c untrap_prob() (no Sting
 * or fire artifact bonus, left out of m20; she is never a webmaker; the Ranger and Rogue cases,
 * the Rogue's with her quest artifact, are kept for those roles)
 */
export function untrapProb(ctx: Ctx, t: Trap): number {
  let chance = 3;
  const h = hero(ctx);
  // non-spiders are less adept at dealing with webs
  if (t.def === TRAP.web) {
    // a blade keeps 3 (Sting or a fire artifact would make it 1 in C: left out of m20)
    if (!bladeWielded(ctx) || monAt(ctx, heroPos(ctx).level, t.x, t.y)) chance = 7;
  }
  if (confusedNow(ctx)) chance++;
  if (hasProp(h, P.BLINDED)) chance++;
  if (hasProp(h, P.STUNNED)) chance += 2;
  if (hasProp(h, P.FUMBLING)) chance *= 2;
  // Your own traps are better known than others.
  if (dataOf(t).madeby_u) chance--;
  if (roleIs(ctx.state, 'ranger') && t.def === TRAP.bear && chance <= 3) return 0;
  if (roleIs(ctx.state, 'rogue')) {
    if (ctx.rng.rn2(2 * MAXULEV) < ulevel(ctx)) chance--;
    if (uHave(ctx.state, 'questart') && chance > 1) chance--;
  } else if (roleIs(ctx.state, 'ranger') && chance > 1) chance--;
  if (chance < 1) chance = 1;
  return ctx.rng.rn2(chance);
}

/**
 * The trap becomes `cnt` objects on its square (merged into a pile there), or with `buryIt`
 * buried there (magical digging and melting ice: they come up again with the pit or the water);
 * whoever it held is free. One she set, in a shop she is in, is sold to the keeper ("Sell your
 * own traps only..."). ref: src/trap.c cnv_trap_obj()
 */
export function cnvTrapObj(
  ctx: Ctx,
  levelId: string,
  t: Trap,
  otyp: DefId,
  cnt: number,
  buryIt = false,
): void {
  const id = mksobj(ctx, ctx.defs.object(otyp), { quantity: cnt, level: levelId });
  // only dart traps are capable of being poisonous
  if (otyp !== 'nh:dart') setPoisoned(ctx, id, false);
  placeObject(ctx, id, levelId, t.x, t.y);
  const o = ctx.state.entities[String(id)];
  if (o && buryIt) {
    // magical digging first disarms this trap, then will unearth it
    buryAnObj(ctx, o);
  } else if (o) {
    // sell your own traps only...
    if (dataOf(t).madeby_u && levelId === ctx.state.currentLevel)
      sellobj(ctx, o, t.x, t.y, sellobjState('normal'));
    stackobj(ctx, id);
  }
  const p = heroPos(ctx);
  const u = utrap(ctx);
  if (u && p.level === levelId && p.x === t.x && p.y === t.y) setUtrap(ctx, 0, u.type);
  const mon = monAt(ctx, levelId, t.x, t.y);
  if (mon && isMtrapped(ctx, mon.id)) setMtrapped(ctx, mon.id, false);
  deltrap(ctx, levelId, t);
}

/** ref: src/trap.c into_vs_onto() (no magic portals) */
const intoVsOnto = (def: DefId): boolean =>
  def === TRAP.bear ||
  def === TRAP.web ||
  isPit(def) ||
  def === TRAP.hole ||
  def === TRAP.tele ||
  def === TRAP.levelTele;

/**
 * "Whoops..." while disarming an adjacent trap: she moves onto it and sets it off (unless the
 * move is not possible, or the ball cannot be dragged: "Fortunately, you don't move onto it.").
 * ref: src/trap.c move_into_trap() (no steed)
 */
function moveIntoTrap(ctx: Ctx, level: Level, t: Trap): void {
  const h = hero(ctx);
  const pos = heroPos(ctx);
  const from = { x: pos.x, y: pos.y };
  const dir = DIR_LIST.find(
    (d) => DIRS[d].x === Math.sign(t.x - from.x) && DIRS[d].y === Math.sign(t.y - from.y),
  );
  // test_move() && (!Punished || drag_ball(x, y, ...)): a refused drag keeps her here
  const ok = !!dir && checkStep(level, cellRules(level, ctx.defs), from, dir).ok;
  const drag = ok && punished(ctx.state) ? dragBall(ctx, t.x, t.y, true) : null;
  if (!ok || (punished(ctx.state) && !drag)) {
    say(ctx, intoVsOnto(t.def) ? 'untrap.fortunately_into' : 'untrap.fortunately_onto');
    return;
  }
  h.c.pos = { level: pos.level, x: t.x, y: t.y }; // u_on_newpos()
  reindex(ctx.state, h);
  ctx.emit({ type: 'moved', id: h.id, from, to: { x: t.x, y: t.y } });
  if (drag) moveBc(ctx, false, drag); // `if (Punished) move_bc(0, ...)`
  checkSpecialRoom(ctx, false, from);
  // marking the trap unseen makes dotrap() treat it as a new discovery
  t.seen = false;
  // spoteffects(TRUE) with iflags.failing_untrap: dotrap(FAILEDUNTRAP) is forced
  if (isPit(t.def)) {
    dotrap(ctx, t, { force: true, from });
    if (!ctx.state.gameOver) lookHere(ctx);
  } else {
    lookHere(ctx);
    if (!ctx.state.gameOver) dotrap(ctx, t, { force: true, from });
  }
  const here = heroPos(ctx);
  const now = ctx.state.levels[here.level];
  const t2 = now ? trapAt(now, here.x, here.y) : undefined;
  if (t2) t2.seen = true;
  exercise(ctx, 'wis', false);
}

/**
 * One try at disarming `t`: 0 when she does not even try (a monster or boulder in the way, out
 * of reach), 1 when she tries and fails ("Whoops..." sets it off 4 times in 5 with Luck 0, a
 * trapped monster takes the bear trap's bite instead, or the web may spread to her square and
 * catch her too: a rider caught so falls off), 2 when she succeeds. An unskilled rider cannot
 * reach the floor ("You aren't skilled enough to reach from your pony."). ref: src/trap.c
 * try_disarm() (no polymorphed forms; of can_reach_floor() only Levitation and the rider)
 */
function tryDisarm(
  ctx: Ctx,
  level: Level,
  t: Trap,
  forceFailure: boolean,
  here: boolean,
): 0 | 1 | 2 {
  const mon = monAt(ctx, level.id, t.x, t.y);
  const holdingtrap = t.def === TRAP.bear || t.def === TRAP.web;
  // Test for monster first, monsters are displayed instead of trap.
  if (mon && (!isMtrapped(ctx, mon.id) || !holdingtrap)) {
    say(ctx, 'untrap.in_the_way', { mon: monNam(ctx, mon) });
    return 0;
  }
  // We might be forced to move onto the trap's location.
  if (boulderAt(ctx, level.id, t.x, t.y) && !here) {
    say(ctx, 'untrap.boulder_in_way');
    return 0;
  }
  // duplicate tight-space checks from test_move
  const p = heroPos(ctx);
  if (
    t.x !== p.x &&
    t.y !== p.y &&
    badRock(ctx, level, p.x, t.y) &&
    badRock(ctx, level, t.x, p.y)
  ) {
    const id = ctx.state.playerId;
    if (
      inventoryOf(ctx.state, id).length > 0 &&
      invWeight(ctx.state, ctx.defs, id) + weightCap(ctx.state, ctx.defs, id) > WT_TOOMUCH_DIAGONAL
    ) {
      say(ctx, 'untrap.unable_to_reach', { trap: trapName(t) });
      return 0;
    }
  }
  // untrappable traps are located on the ground
  if (levitating(ctx) || unskilledRider(ctx.state)) {
    if (unskilledRider(ctx.state)) riderCantReach(ctx);
    else say(ctx, 'untrap.unable_to_reach', { trap: trapName(t) });
    return 0;
  }
  // Will our hero succeed?
  if (forceFailure || untrapProb(ctx, t)) {
    if (rnl(ctx.rng, 5, luckOf(ctx.state))) {
      say(ctx, 'untrap.whoops');
      if (mon) {
        // must be a trap that holds monsters
        if (t.def === TRAP.bear) {
          if (mon.c.monster?.tame) abuseDog(ctx, mon.id);
          const hp = mon.c.hp;
          if (hp) {
            hp.cur -= ctx.rng.rnd(4);
            if (hp.cur <= 0) killedByHero(ctx, mon);
          }
        } else {
          // don't always try to spread the web; a trap already at her spot is not clobbered
          // (she is never a webmaker)
          let t2: Trap | undefined = trapAt(level, p.x, p.y);
          if (ctx.rng.rn2(3) === 0) {
            // (maketrap() fails on stairs; core keeps traps off doorways too)
            if (!t2 && isPlainFloor(ctx.defs, level, p.x, p.y)) {
              // make a new web to trap hero in
              maketrap(ctx, level.id, p.x, p.y, TRAP.web);
              t2 = trapAt(level, p.x, p.y);
            }
            if (t2?.def === TRAP.web) {
              say(ctx, 'untrap.web_sticks');
              dotrap(ctx, t2, { noWebMsg: true });
              // you, not steed, are trapped
              if (riding(ctx.state) && utrap(ctx)) dismountSteed(ctx, 'fell');
            }
          }
          if (isMtrapped(ctx, mon.id))
            say(ctx, 'untrap.remains_entangled', { mon: monNam(ctx, mon) });
        }
      } else if (here) dotrap(ctx, t, { force: true });
      else moveIntoTrap(ctx, level, t);
    } else {
      say(ctx, t.def === TRAP.web ? 'untrap.difficult_remove' : 'untrap.difficult', {
        which: {
          key: dataOf(t).madeby_u
            ? 'untrap.which.your'
            : here
              ? 'untrap.which.this'
              : 'untrap.which.that',
        },
        trap: trapName(t),
      });
    }
    return 1;
  }
  return 2;
}

/**
 * A monster helped out of a trap may become peaceful ("The jackal is grateful."), and a lawful
 * hero may feel she did the right thing. ref: src/trap.c reward_untrap()
 */
export function rewardUntrap(ctx: Ctx, t: Trap, mon: Entity): void {
  if (dataOf(t).madeby_u) return;
  const m = mon.c.monster;
  const def = ctx.defs.monster(mon.def);
  if (
    rnl(ctx.rng, 10, luckOf(ctx.state)) < 8 &&
    m &&
    !m.peaceful &&
    !helpless(ctx, mon.id) &&
    !isFrozen(ctx, mon.id) &&
    !def.flags.includes('mindless') &&
    !def.genFlags.includes('uniq') &&
    def.glyph.ch !== '@'
  ) {
    m.peaceful = true; // (set_malign(): computed when it is needed)
    say(ctx, 'untrap.grateful', { mon: monNam(ctx, mon) });
  }
  // Helping someone out of a trap is a nice thing to do.
  // A lawful may be rewarded, but not too often.
  if (
    !ctx.rng.rn2(3) &&
    !rnl(ctx.rng, 8, luckOf(ctx.state)) &&
    uState(ctx.state).alignType === A_LAWFUL
  ) {
    adjalign(ctx, 1);
    say(ctx, 'untrap.right_thing');
  }
}

/**
 * A bear trap or web: a monster caught in it is extracted, else the bear trap becomes a beartrap
 * object and the web is gone ("You cut through the web." with a blade wielded, else "You succeed
 * in removing the web."). ref: src/trap.c disarm_holdingtrap() (no "Sting cuts through the web!":
 * left out of m20)
 */
function disarmHoldingtrap(ctx: Ctx, level: Level, t: Trap, here: boolean): number {
  const fails = tryDisarm(ctx, level, t, false, here);
  if (fails < 2) return fails;
  // ok, disarm it; untrap the monster, if any
  const mon = monAt(ctx, level.id, t.x, t.y);
  if (mon) {
    setMtrapped(ctx, mon.id, false);
    say(ctx, 'untrap.extract', {
      mon: monNam(ctx, mon),
      which: whichOf(t),
      trap: `@${t.def === TRAP.bear ? TRAP.bear : TRAP.web}`,
    });
    rewardUntrap(ctx, t, mon);
  } else if (t.def === TRAP.bear) {
    say(ctx, 'untrap.disarm_bear', { which: whichOf(t) });
    cnvTrapObj(ctx, level.id, t, BEARTRAP, 1);
  } else {
    say(ctx, bladeWielded(ctx) ? 'untrap.cut_web' : 'untrap.remove_web', { which: whichOf(t) });
    deltrap(ctx, level.id, t);
  }
  return 1;
}

/** ref: src/trap.c disarm_landmine() */
function disarmLandmine(ctx: Ctx, level: Level, t: Trap, here: boolean): number {
  const fails = tryDisarm(ctx, level, t, false, here);
  if (fails < 2) return fails;
  say(ctx, 'untrap.disarm_landmine', { which: whichOf(t) });
  cnvTrapObj(ctx, level.id, t, LAND_MINE, 1);
  return 1;
}

/**
 * A squeaky board needs a can of grease or a potion of oil: "What do you want to untrap with?"
 * lists her cans of grease and potions ("You don't have anything to untrap with." without any);
 * the answer takes the time. ref: src/trap.c disarm_squeaky_board(), unsqueak_ok() (C suggests
 * the can and a known potion of oil and downplays the other potions: all of them are listed here)
 */
function disarmSqueakyBoard(ctx: Ctx, t: Trap, here: boolean): number {
  const potions = inventoryOf(ctx.state, ctx.state.playerId).filter(
    (e) => e.def === CAN_OF_GREASE || ctx.defs.object(e.def).class === 'potion',
  );
  if (potions.length === 0) {
    say(ctx, 'untrap.nothing_to_untrap_with');
    return 0;
  }
  ask(
    ctx,
    {
      id: 'untrap-with',
      kind: 'menu',
      key: 'untrap.with_what',
      cancellable: true,
      options: potions.map((e) => invOption(ctx, e)),
    },
    { stage: 'oil', x: t.x, y: t.y, here },
  );
  return 0;
}

/**
 * The can or potion chosen for a squeaky board: anything but an unlit, uncursed potion of oil or
 * an uncursed can of grease with grease left fails (try_disarm()'s forced failure); oil or grease
 * repairs it ("You repair the squeaky board."), the can losing a charge and the oil used up and
 * identified, and she gains 1 experience point. ref: src/trap.c disarm_squeaky_board()
 */
function oilSqueakyBoard(ctx: Ctx, potion: Entity, x: number, y: number, here: boolean): number {
  const level = getLevel(ctx.state, heroPos(ctx).level);
  const t = trapAt(level, x, y);
  if (!t || t.def !== TRAP.squeaky) return 0;
  const it = potion.c.item;
  const badTool =
    it?.buc === 'cursed' ||
    ((potion.def !== POT_OIL || it?.lit === true) &&
      (potion.def !== CAN_OF_GREASE || !(it?.spe ?? 0)));
  const fails = tryDisarm(ctx, level, t, badTool, here);
  if (fails < 2) return fails ? NORMAL_SPEED : 0;
  // successfully used oil or grease to fix squeaky board
  if (potion.def === CAN_OF_GREASE && it) {
    // consume_obj_charge()
    checkUnpaid(ctx, potion);
    it.spe -= 1;
  } else {
    useup(ctx, potion.id);
    discover(ctx, POT_OIL); // makeknown(POT_OIL)
  }
  say(ctx, 'untrap.repair_squeaky'); // no madeby_u
  deltrap(ctx, level.id, t);
  gainExperience(ctx, ctx.state.playerId, 1, 5); // more_experienced(1, 5), newexplevel()
  return NORMAL_SPEED;
}

/** Arrow and dart traps: `50 - rnl(50)` arrows or darts. ref: src/trap.c disarm_shooting_trap() */
function disarmShootingTrap(ctx: Ctx, level: Level, t: Trap, here: boolean, otyp: DefId): number {
  const fails = tryDisarm(ctx, level, t, false, here);
  if (fails < 2) return fails;
  say(ctx, 'untrap.disarm_trap', { which: whichOf(t) });
  cnvTrapObj(ctx, level.id, t, otyp, 50 - rnl(ctx.rng, 50, luckOf(ctx.state)));
  return 1;
}

/**
 * Whether she can lift the monster (`xtraWt`: its corpse weight, plus its inventory when
 * `stuff`). ref: src/trap.c try_lift()
 */
function tryLift(ctx: Ctx, mon: Entity, t: Trap, xtraWt: number, stuff: boolean): boolean {
  if (calcCapacity(ctx.state, ctx.defs, ctx.state.playerId, xtraWt) < HVY_ENCUMBER) return true;
  say(ctx, stuff ? 'untrap.carrying_too_much' : 'untrap.too_heavy', { mon: monNam(ctx, mon) });
  const m = mon.c.monster;
  const def = ctx.defs.monster(mon.def);
  if (
    !dataOf(t).madeby_u &&
    m &&
    !m.peaceful &&
    !isFrozen(ctx, mon.id) &&
    !def.flags.includes('mindless') &&
    def.glyph.ch !== '@' &&
    rnl(ctx.rng, 10, luckOf(ctx.state)) < 3
  ) {
    m.peaceful = true;
    say(ctx, 'untrap.nice_to_try', { mon: monNam(ctx, mon) });
  }
  return false;
}

/** ref: "Xyz awakens." / "Xyz stirs." */
function wakeHelped(ctx: Ctx, mon: Entity, stir: boolean): void {
  const m = mon.c.monster;
  if (!m) return;
  if (m.asleep) {
    m.asleep = false;
    say(ctx, 'untrap.awakens', { mon: monNam(ctx, mon) });
  } else if (stir) {
    const f = frozenTime(ctx, mon.id);
    // After such manhandling, perhaps the effect wears off
    if (f && !ctx.rng.rn2(f)) {
      unfreezeMonst(ctx, mon.id);
      say(ctx, 'untrap.stirs', { mon: monNam(ctx, mon) });
    }
  }
}

/**
 * Pulling a trapped monster out of a pit: it may back away, slip from her grasp or be too heavy;
 * then it is free and may be grateful. ref: src/trap.c help_monster_out() (no cockatrices exist)
 */
export function helpMonsterOut(ctx: Ctx, mon: Entity, t: Trap): number {
  if (!isMtrapped(ctx, mon.id)) {
    say(ctx, 'untrap.isnt_trapped', { mon: monNam(ctx, mon) });
    return 0;
  }
  // Do you have the necessary capacity to lift anything?
  if (checkCapacity(ctx)) return 1;
  // Will our hero succeed?
  const uprob = untrapProb(ctx, t);
  if (uprob && !helpless(ctx, mon.id)) {
    say(ctx, 'untrap.backs_away', { mon: monNam(ctx, mon) });
    return 1;
  }
  if (uprob) {
    say(ctx, 'untrap.no_grasp', { mon: monNam(ctx, mon) });
    wakeHelped(ctx, mon, false);
    return 1;
  }
  say(ctx, 'untrap.grab', { mon: monNam(ctx, mon) });
  wakeHelped(ctx, mon, true);
  // is the monster too heavy?
  let xtraWt = ctx.defs.monster(mon.def).weight;
  if (!tryLift(ctx, mon, t, xtraWt, false)) return 1;
  // monster without its inventory isn't too heavy; if it carries anything, include that
  // minvent weight and check again
  const minvent = inventoryOf(ctx.state, mon.id);
  if (minvent.length > 0) {
    for (const o of minvent) xtraWt += invItemWeight(ctx, o);
    if (!tryLift(ctx, mon, t, xtraWt, true)) return 1;
  }
  say(ctx, 'untrap.pull_out', { mon: monNam(ctx, mon) });
  setMtrapped(ctx, mon.id, false);
  rewardUntrap(ctx, t, mon);
  const p = mon.c.pos;
  if (p) fillPit(ctx, p.x, p.y);
  return 1;
}

/** obj->owt */
const invItemWeight = (ctx: Ctx, o: Entity): number => weight(ctx.defs, o, ctx.state);

// ---------------------------------------------------------------------------------------------
// boxes and doors

/**
 * Disarming a box known to be trapped: `rnd(75 + difficulty / 2) > Dex + level` (doubled for a
 * Rogue) or confusion sets it off. ref: src/trap.c disarm_box()
 */
function disarmBox(ctx: Ctx, box: Entity, force: boolean, confused: boolean): void {
  if (isBoxTrapped(ctx.state, box.id)) {
    let ch = (hero(ctx).c.attributes?.dex ?? 10) + ulevel(ctx); // ACURR(A_DEX) + u.ulevel
    if (roleIs(ctx.state, 'rogue')) ch *= 2;
    if (
      !force &&
      (confused ||
        hasProp(hero(ctx), P.FUMBLING) ||
        ctx.rng.rnd(
          75 + Math.trunc(levelDifficulty(ctx, ctx.state.levels[heroPos(ctx).level]) / 2),
        ) > ch)
    ) {
      chestTrap(ctx, box, 'finger', true); // 'box' might be gone now
    } else {
      say(ctx, 'untrap.disarm_it');
      setBoxTrapped(ctx, box.id, false);
      setBoxTknown(ctx, box.id, true);
      gainExperience(ctx, ctx.state.playerId, 8); // more_experienced(8, 0), newexplevel()
    }
    exercise(ctx, 'dex', true);
  } else {
    say(ctx, 'untrap.box_not_trapped', { box: xnameOf(ctx.state, ctx.defs, box) });
    setBoxTknown(ctx, box.id, true); // known not trapped
  }
}

/**
 * Checking a box for a trap: found (always when known, else `rn2(MAXULEV + 1 - level) < 10`),
 * then "Disarm it?". Returns the time taken now (0 while the question is open: its answer
 * takes the turn). ref: src/trap.c untrap_box()
 */
function untrapBox(ctx: Ctx, box: Entity, o: UntrapOpts, confused: boolean): number {
  const force = forceOf(ctx, o);
  const otrapped = isBoxTrapped(ctx.state, box.id);
  const tknown = boxTknown(ctx.state, box.id);
  if (tknown && !otrapped) {
    say(ctx, 'untrap.know_not_trapped', { box: xnameOf(ctx.state, ctx.defs, box) });
    return NORMAL_SPEED;
  }
  if (
    (otrapped && (force || (!confused && ctx.rng.rn2(MAXULEV + 1 - ulevel(ctx)) < 10))) ||
    (tknown && otrapped) ||
    (!force && confused && !ctx.rng.rn2(3))
  ) {
    // (dknown: boxes have no unidentified appearance)
    say(ctx, tknown ? 'untrap.theres_trap_on' : 'untrap.find_trap_on', {
      box: xnameOf(ctx.state, ctx.defs, box),
    });
    setBoxTknown(ctx, box.id, true);
    if (!confused) exercise(ctx, 'wis', true);
    ask(
      ctx,
      { id: 'untrap-disarm', kind: 'yn', key: 'untrap.disarm_q', cancellable: true },
      {
        stage: 'boxdisarm',
        box: box.id,
        ...o,
      },
    );
    return 0;
  }
  say(ctx, 'untrap.no_traps_on', { box: xnameOf(ctx.state, ctx.defs, box) });
  return NORMAL_SPEED;
}

/**
 * The door at x,y: "You find a trap on the door!" (a trapped one is found when
 * `rn2(MAXULEV - level + 11) < 10`; confused, 1 in 3 she imagines one), then "Disarm it?".
 * ref: src/trap.c untrap() door part
 */
function untrapDoor(
  ctx: Ctx,
  level: Level,
  x: number,
  y: number,
  trapSkipped: boolean,
  o: UntrapOpts,
): number {
  const id = level.palette[level.cells[cellIndex(level, x, y)] ?? 0];
  const door = id !== undefined && ctx.defs.hasTerrain(id) ? ctx.defs.terrain(id).door : undefined;
  // a secret door is not a door (IS_DOOR is false for SDOOR)
  if (!door) {
    if (!trapSkipped) say(ctx, 'untrap.know_of_no_traps');
    return 0;
  }
  if (door === 'doorway') {
    // D_NODOOR and D_BROKEN: a doorway stands for both
    say(ctx, hasProp(hero(ctx), P.BLINDED) ? 'untrap.feel_no_door' : 'untrap.see_no_door');
    return 0;
  }
  if (door === 'open') {
    say(ctx, 'untrap.safely_open');
    return 0;
  }
  const confused = confusedNow(ctx);
  const force = forceOf(ctx, o);
  if (
    (doorTrapped(ctx, level.id, x, y) &&
      (force || (!confused && ctx.rng.rn2(MAXULEV - ulevel(ctx) + 11) < 10))) ||
    (!force && confused && !ctx.rng.rn2(3))
  ) {
    say(ctx, 'untrap.find_trap_door');
    exercise(ctx, 'wis', true);
    ask(
      ctx,
      { id: 'untrap-door', kind: 'yn', key: 'untrap.disarm_q', cancellable: true },
      {
        stage: 'door',
        x,
        y,
        ...o,
      },
    );
    return 0;
  }
  say(ctx, 'untrap.no_traps_door');
  return NORMAL_SPEED;
}

/** "Disarm it?" answered for a door. ref: src/trap.c untrap() after `ynq("Disarm it?")` */
function disarmDoor(ctx: Ctx, x: number, y: number, force: boolean): number {
  const level = getLevel(ctx.state, heroPos(ctx).level);
  if (doorTrapped(ctx, level.id, x, y)) {
    const ch = 15 + (roleIs(ctx.state, 'rogue') ? ulevel(ctx) * 3 : ulevel(ctx));
    exercise(ctx, 'dex', true);
    if (
      !force &&
      (confusedNow(ctx) ||
        hasProp(hero(ctx), P.FUMBLING) ||
        ctx.rng.rnd(
          75 + Math.trunc(levelDifficulty(ctx, ctx.state.levels[heroPos(ctx).level]) / 2),
        ) > ch)
    ) {
      say(ctx, 'untrap.set_it_off');
      blowDoor(ctx, level, x, y, 0); // D_NODOOR (probably ought to charge for this damage...)
      bTrapped(ctx, 'door', true); // FINGER
    } else {
      say(ctx, 'untrap.disarm_it');
      setDoorTrapped(ctx, level.id, x, y, false);
      gainExperience(ctx, ctx.state.playerId, 8); // more_experienced(8, 0), newexplevel()
    }
  } else say(ctx, 'untrap.door_not_trapped');
  return NORMAL_SPEED;
}

// ---------------------------------------------------------------------------------------------
// untrap()

/**
 * How this untrap goes: `force` is #invoke's (the Master Key of Thievery: every trap found and
 * disarmed); `invoked` the artifact whose rest is undone when she changes her mind.
 */
interface UntrapOpts {
  force?: true;
  invoked?: EntityId;
}

/** `force`, or carrying the Master Key of Thievery makes it so. ref: src/trap.c untrap() */
const forceOf = (ctx: Ctx, o: UntrapOpts): boolean =>
  o.force === true || hasMagicKey(ctx, ctx.state.playerId) !== null;

interface AskData extends UntrapOpts {
  stage: 'dir' | 'floor' | 'box' | 'boxdisarm' | 'door' | 'oil';
  /** 'box': the boxes still to ask about, the current one first; 'boxdisarm': the box. */
  boxes?: EntityId[];
  box?: EntityId;
  trapSkipped?: boolean;
  x?: number;
  y?: number;
  /** 'oil': the squeaky board is under her. */
  here?: boolean;
}

function ask(ctx: Ctx, prompt: Parameters<Ctx['ask']>[0], data: AskData): void {
  ctx.ask(prompt, UNTRAP_ID, data as unknown as Json);
}

const UNTRAP_DIRECTIONS: PromptOption[] = [
  ...DIR_LIST.map((d) => ({ value: d, key: `dir.${d}` })),
  { value: 'self', key: 'untrap.dir.here' },
];

/** Boxes at her feet she does not know to be safe. */
const uncheckedBoxes = (ctx: Ctx): Entity[] =>
  floorBoxes(ctx).filter((b) => !(boxTknown(ctx.state, b.id) && !isBoxTrapped(ctx.state, b.id)));

/**
 * The floor trap she chose to deal with (a seen one, here or next to her).
 * ref: src/trap.c untrap() `switch (ttmp->ttyp)`
 */
function floorTrap(ctx: Ctx, level: Level, t: Trap, here: boolean): number {
  if (utrap(ctx)) {
    say(ctx, here ? 'untrap.trapped_in_it' : 'untrap.trapped', { trap: trapName(t) });
    return NORMAL_SPEED;
  }
  // (C's mimic posing as furniture or an object here is not ported)
  let r: number;
  switch (t.def) {
    case TRAP.bear:
    case TRAP.web:
      r = disarmHoldingtrap(ctx, level, t, here);
      break;
    case TRAP.landmine:
      r = disarmLandmine(ctx, level, t, here);
      break;
    case TRAP.squeaky:
      r = disarmSqueakyBoard(ctx, t, here);
      break;
    case TRAP.dart:
      r = disarmShootingTrap(ctx, level, t, here, 'nh:dart');
      break;
    case TRAP.arrow:
      r = disarmShootingTrap(ctx, level, t, here, 'nh:arrow');
      break;
    case TRAP.pit:
    case TRAP.spikedPit: {
      if (here) {
        say(ctx, 'untrap.edge_of_pit');
        return 0;
      }
      const mon = monAt(ctx, level.id, t.x, t.y);
      if (!mon) {
        say(ctx, 'untrap.try_filling');
        return 0;
      }
      r = helpMonsterOut(ctx, mon, t);
      break;
    }
    default:
      say(ctx, here ? 'untrap.cannot_disable_this' : 'untrap.cannot_disable_that');
      return 0;
  }
  return r ? NORMAL_SPEED : 0;
}

/** The boxes at her feet, one question each; then the door part. */
function askBoxes(ctx: Ctx, boxes: EntityId[], trapSkipped: boolean, o: UntrapOpts): number {
  const id = boxes[0];
  const box = id === undefined ? undefined : ctx.state.entities[String(id)];
  if (!box) {
    say(ctx, 'untrap.no_other_boxes');
    const p = heroPos(ctx);
    return untrapDoor(ctx, getLevel(ctx.state, p.level), p.x, p.y, trapSkipped, o);
  }
  const known = boxTknown(ctx.state, box.id) && isBoxTrapped(ctx.state, box.id);
  ask(
    ctx,
    known
      ? {
          id: 'untrap-box',
          kind: 'yn',
          key: 'untrap.disarm_this_q',
          params: { box: xnameOf(ctx.state, ctx.defs, box) },
          cancellable: true,
        }
      : {
          id: 'untrap-box',
          kind: 'yn',
          key: 'untrap.check_box_q',
          params: { box: doname(ctx.state, ctx.defs, box) },
          cancellable: true,
        },
    { stage: 'box', boxes, trapSkipped, ...o },
  );
  return 0;
}

/**
 * Untrapping in direction `dir` ('self': her own square). Returns the time taken now; a
 * question's answer takes it later. ref: src/trap.c untrap() (no autounlock)
 */
export function untrap(ctx: Ctx, dir: Dir | 'self', o: UntrapOpts = {}): number {
  const p = heroPos(ctx);
  const d = dir === 'self' ? { x: 0, y: 0 } : DIRS[dir];
  const x = p.x + d.x;
  const y = p.y + d.y;
  const level = getLevel(ctx.state, p.level);
  if (!inBounds(level, x, y)) {
    say(ctx, 'untrap.beyond_grasp');
    return 0;
  }
  const raw = trapAt(level, x, y);
  const t = raw?.seen ? raw : undefined;
  const here = dir === 'self';
  // are there one or more containers here?
  const boxes = here ? uncheckedBoxes(ctx).map((b) => b.id) : [];
  const boxcnt = boxes.length;

  if (levitating(ctx) || unskilledRider(ctx.state)) {
    // !can_reach_floor() (" while mounted")
    if (t || boxcnt) {
      const what = t
        ? boxcnt
          ? boxcnt > 1
            ? 'trap_boxes'
            : 'trap_box'
          : 'trap'
        : boxcnt > 1
          ? 'boxes'
          : 'box';
      say(ctx, `untrap.cant_reach.${what}`, {
        ...(t ? { trap: trapName(t) } : {}),
        where: { key: here ? 'untrap.here' : 'untrap.there' },
        mounted: riding(ctx.state) ? '@untrap.while_mounted' : '',
      });
    }
    return untrapDoor(ctx, level, x, y, t !== undefined, o);
  }
  if (t) {
    if (boxcnt) {
      if (isPit(t.def)) {
        say(ctx, utrap(ctx) ? 'untrap.cant_do_much_stuck' : 'untrap.cant_do_much_edge', {
          trap: trapName(t),
        });
        return askBoxes(ctx, boxes, true, o);
      }
      ask(
        ctx,
        {
          id: 'untrap-floor',
          kind: 'yn',
          key: `${boxcnt === 1 ? 'untrap.floor_q_box' : 'untrap.floor_q_boxes'}${t.def === TRAP.web ? '_remove' : ''}`,
          params: { trap: trapName(t) },
          cancellable: true,
        },
        { stage: 'floor', boxes, ...o },
      );
      return 0;
    }
    return floorTrap(ctx, level, t, here);
  }
  if (boxcnt) return askBoxes(ctx, boxes, false, o);
  return untrapDoor(ctx, level, x, y, false, o);
}

/** The answers to the untrap questions. */
function answerUntrap(ctx: Ctx, value: Json, raw: Json): number {
  const data = raw as unknown as AskData;
  const o: UntrapOpts = {
    ...(data.force ? { force: true as const } : {}),
    ...(data.invoked !== undefined ? { invoked: data.invoked } : {}),
  };
  const p = heroPos(ctx);
  const level = getLevel(ctx.state, p.level);
  switch (data.stage) {
    case 'dir': {
      if (value === 'self') return untrap(ctx, 'self', o);
      const dir = DIR_LIST.find((d) => d === value);
      return dir ? untrap(ctx, dir, o) : 0;
    }
    case 'floor': {
      if (value === null) return 0; // 'q'
      if (value === true) {
        const t = trapAt(level, p.x, p.y);
        return t?.seen ? floorTrap(ctx, level, t, true) : 0;
      }
      return askBoxes(ctx, data.boxes ?? [], true, o); // 'n'
    }
    case 'box': {
      if (value === null) return 0; // 'q'
      const boxes = data.boxes ?? [];
      const id = boxes[0];
      const box = id === undefined ? undefined : ctx.state.entities[String(id)];
      if (value === true && box) {
        const confused = confusedNow(ctx);
        if (boxTknown(ctx.state, box.id) && isBoxTrapped(ctx.state, box.id)) {
          disarmBox(ctx, box, forceOf(ctx, o), confused);
          return NORMAL_SPEED;
        }
        const r = untrapBox(ctx, box, o, confused);
        return r; // even for 'no' at the "Disarm it?" prompt (its answer takes the turn)
      }
      // 'n': next box
      return askBoxes(ctx, boxes.slice(1), data.trapSkipped === true, o);
    }
    case 'boxdisarm': {
      const box = data.box === undefined ? undefined : ctx.state.entities[String(data.box)];
      if (value === true && box) disarmBox(ctx, box, forceOf(ctx, o), confusedNow(ctx));
      return NORMAL_SPEED;
    }
    case 'door':
      if (value !== true || data.x === undefined || data.y === undefined) return NORMAL_SPEED;
      return disarmDoor(ctx, data.x, data.y, forceOf(ctx, o));
    case 'oil': {
      const potion = typeof value === 'number' ? ctx.state.entities[String(value)] : undefined;
      if (!potion || potion.c.item?.carriedBy !== ctx.state.playerId) return 0;
      if (data.x === undefined || data.y === undefined) return 0;
      return oilSqueakyBoard(ctx, potion, data.x, data.y, data.here === true);
    }
  }
  return 0;
}

/**
 * #invoke of the Master Key of Thievery: untrap(TRUE): the direction question, then every trap
 * there is found and disarmed (no could_untrap() check); when she changes her mind (nothing
 * done, no time taken) the key's rest is undone (`age = 0`). ref: src/artifact.c
 * invoke_untrap()
 */
export function invokeUntrap(ctx: Ctx, invoked: EntityId): number {
  ask(
    ctx,
    {
      id: 'untrap-direction',
      kind: 'direction',
      key: 'untrap.direction',
      options: UNTRAP_DIRECTIONS,
    },
    { stage: 'dir', force: true, invoked },
  );
  return 0;
}

/** The untrap answers, and #invoke's "don't charge for changing their mind". */
function answer(ctx: Ctx, value: Json, raw: Json): number {
  const r = answerUntrap(ctx, value, raw);
  const invoked = (raw as unknown as AskData).invoked;
  if (r === 0 && invoked !== undefined && ctx.state.pendingPrompt === null) {
    const it = ctx.state.entities[String(invoked)]?.c.item;
    if (it) it.age = 0;
  }
  return r;
}

// ---------------------------------------------------------------------------------------------
// the action

/**
 * The seen trap at `pos` an Untrap offer names: not the vibrating square (C's command menus offer
 * no "Attempt to disarm trap" on it). ref: src/cmd.c here_cmd_menu(), there_cmd_menu_next2u()
 */
function offeredTrap(ctx: Ctx, level: string, pos: { x: number; y: number }): Trap | null {
  const t = ctx.query.trapAt(level, pos);
  return t && t.def !== TRAP.vibrating ? t : null;
}

/**
 * Whether anything near her could be untrapped: a seen trap (not the vibrating square), a box
 * she has not cleared, a door.
 */
function somethingToUntrap(ctx: Ctx): boolean {
  const p = heroPos(ctx);
  if (uncheckedBoxes(ctx).length > 0) return true;
  for (const d of [{ x: 0, y: 0 }, ...DIR_LIST.map((k) => DIRS[k])]) {
    const pos = { x: p.x + d.x, y: p.y + d.y };
    if (offeredTrap(ctx, p.level, pos)) return true;
    if (d.x === 0 && d.y === 0) continue;
    if (ctx.query.describe(pos).terrain === T.door_closed) return true;
  }
  return false;
}

/**
 * #untrap. Offered on herself (the direction question, "here" included) while a seen trap, an
 * unchecked box or a closed door is within reach, and directly on an adjacent seen trap or
 * closed door; never for the vibrating square (#untrap on it still says "You cannot disable this
 * trap."). ref: src/trap.c dountrap(); src/cmd.c here_cmd_menu(), there_cmd_menu_next2u()
 */
const untrapAct: ActionDef = {
  id: UNTRAP_ID,
  labelKey: 'action.nh:untrap',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    if (target.kind === 'self') {
      if (!somethingToUntrap(ctx)) return [];
      return [{ action: { type: 'mod', action: UNTRAP_ID }, labelKey: 'action.nh:untrap' }];
    }
    if (target.kind !== 'cell') return [];
    const p = heroPos(ctx);
    const dx = target.pos.x - p.x;
    const dy = target.pos.y - p.y;
    const dir = DIR_LIST.find((k) => DIRS[k].x === dx && DIRS[k].y === dy);
    if (!dir) return [];
    const t = offeredTrap(ctx, p.level, target.pos);
    if (t)
      return [
        {
          action: { type: 'mod', action: UNTRAP_ID, args: { dir } },
          labelKey: 'action.nh:untrap_trap',
          params: { trap: trapName(t) },
        },
      ];
    if (ctx.query.describe(target.pos).terrain === T.door_closed)
      return [
        {
          action: { type: 'mod', action: UNTRAP_ID, args: { dir } },
          labelKey: 'action.nh:untrap_door',
        },
      ];
    return [];
  },
  perform(ctx, action) {
    if (action.type !== 'mod') return 0;
    if (!couldUntrap(ctx, true)) return 0;
    const raw = (action.args as { dir?: unknown } | undefined)?.dir;
    if (raw === 'self') return untrap(ctx, 'self');
    const dir = DIR_LIST.find((d) => d === raw);
    if (dir) return untrap(ctx, dir);
    ask(
      ctx,
      {
        id: 'untrap-direction',
        kind: 'direction',
        key: 'untrap.direction',
        options: UNTRAP_DIRECTIONS,
      },
      { stage: 'dir' },
    );
    return 0;
  },
  answer,
};

export const UNTRAP_ACTIONS: readonly ActionDef[] = [untrapAct];
