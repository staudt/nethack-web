// How a pet moves: hunger, eating, fetching, choosing a goal, fighting other monsters.
// ref: src/dogmove.c dog_move(), dog_goal(), dog_invent(), dog_eat(), dog_nutrition(),
// dog_hunger(), dog_starve(), can_reach_location(), could_reach_item(); src/mhitm.c
// max_passive_dmg()
import { deaf } from './deafstate';
import { monSound } from './questmon';
import { findPortal } from './portal';
import { resistsSton, touchPetrifies } from './stonestate';
import {
  cellIndex,
  cellRules,
  getLevel,
  getPlayer,
  inBounds,
  isVisible,
  itemsAt,
  trapAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Level,
  type ObjectClass,
  type Pos,
  reindex,
  floorItemsOn,
  heldBy,
} from '@nh/core';
import { blockersOf, boulderAt } from './boulder';
import { isSokoban } from './sokoban';
import {
  ACCFOOD,
  APPORT,
  CADAVER,
  DOGFOOD,
  MANFOOD,
  UNDEF,
  dogNutrition,
  dogfood,
  edogOf,
  ensureEdog,
  meating,
  setMeating,
  whimper,
  type Edog,
} from './dog';
import { addToInventory, isWornSaddle, splitStack } from './items';
import { M_ATTK, mattackSteed, mattackm, mdisplacem, mondied } from './mhitm';
import { fleeTime, halveFleeTime, isFleeing } from './monflee';
import { canCarry, couldReachItem, minvent, relobj } from './mongear';
import { monsterAttack, outOfReachUnderwater } from './combat';
import {
  MTSZ,
  clearPath,
  dist2,
  disturb,
  getTrack,
  fogUnderDoor,
  mfndpos,
  monAllowU,
  postmovDoorDig,
  shouldDisplace,
  trackAdd,
  undesirableDisp,
  type Candidate,
} from './monmove';
import { tunnels } from './mdig';
import { isRogueLevel } from './levelflags';
import { mintrap, trapRemovedMon } from './trap';
import { goodposMon } from './teleport';
import { doname } from './objnam';
import { canSpotMon, monNam } from './perception';
import { getMleash, mleashed, oUnleash } from './leashstate';
import { mhis } from './pronoun';
import { P, conflictOn, heroHas, resistConflict } from './props';
import { isMinion } from './emin';
import { loseGuardianAngel } from './minion';
import { onscary } from './scary';
import { isFrozen, isMConfused, isMStunned, mcansee, setMConfused, setMStunned } from './mstate';
import { mConsumeObj } from './meat';
import { canseemon } from './invis';
import { monInvisible, perceives } from './invis';
import { monReflects } from './musestate';
import { stopOccupation } from './eat';
import { isSteed, withSteedAt } from './steedstate';
import { gettrack } from './track';
import { bestTarget, petRangedAttk } from './dogranged';

const DOG_WEAK = 500;
const DOG_STARVE = 750;
const SQSRCHRADIUS = 5;

/** A quest leader or guardian (C's `msound == MS_LEADER || MS_GUARDIAN` after role_init()). */
const questFriend = (ctx: Ctx, def: DefId): boolean => {
  const s = monSound(ctx, ctx.defs.monster(def));
  return s === 'leader' || s === 'guardian';
};

export type DogMoveStatus = 'moved' | 'nothing' | 'done' | 'died';

const say = (ctx: Ctx, key: string, params?: Record<string, string>): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const helpless = (ctx: Ctx, mon: Entity): boolean =>
  mon.c.monster?.asleep === true || isFrozen(ctx, mon.id);

/** The pet's carried things that it may drop (not worn, wielded or a worn saddle). ref: droppables() */
const droppables = (ctx: Ctx, id: EntityId): Entity[] =>
  minvent(ctx, id).filter((o) => o.c.item?.equipped === null && !isWornSaddle(ctx.state, o));

/**
 * The pet eats `obj` (on its square): hunger, tameness and the message. Returns 'died' if it
 * died. A tunneller "digs in"; a rust monster spits a rustproofed object out, stunned, and only
 * its rustproofing is gone. ref: src/dogmove.c dog_eat(), m_consume_obj(). Not ported: shop
 * costs, royal jelly, the corpse's effects on the pet (mon_givit).
 */
export function dogEat(
  ctx: Ctx,
  id: EntityId,
  objIn: Entity,
  from: Pos,
  devour: boolean,
): 'ate' | 'died' {
  const mon = ctx.state.entities[String(id)];
  const e = edogOf(ctx, id);
  if (!mon?.c.monster || !e) return 'ate';
  const now = ctx.state.turn;
  if (e.hungrytime < now) e.hungrytime = now;
  let nutrit = dogNutrition(ctx, mon, objIn);
  if (devour) {
    const t = meating(ctx, id);
    if (t > 1) setMeating(ctx, id, Math.trunc(t / 2));
    if (nutrit > 1) nutrit = Math.trunc((nutrit * 3) / 4);
  }
  e.hungrytime += nutrit;
  setMConfused(ctx, id, false);
  if (e.mhpmaxPenalty) {
    // no longer starving
    const hp = mon.c.hp;
    if (hp) hp.max += e.mhpmaxPenalty;
    e.mhpmaxPenalty = 0;
  }
  if (isFleeing(ctx, id) && fleeTime(ctx, id) > 1) halveFleeTime(ctx, id); // mfleetim /= 2
  const m = mon.c.monster;
  if ((m.tame ?? 0) < 20) m.tame = (m.tame ?? 0) + 1;
  // food items are eaten one at a time
  let obj = objIn;
  const odef = ctx.defs.object(obj.def);
  if ((obj.c.item?.quantity ?? 1) > 1 && odef.class === 'food') {
    const one = ctx.state.entities[String(splitStack(ctx, obj.id, 1))];
    if (one) obj = one;
  }
  // observe the action if the pet or the food is in view
  const pos = mon.c.pos;
  const level = pos ? ctx.state.levels[pos.level] : undefined;
  const seeobj = !!pos && !!level && isVisible(ctx.state, cellIndex(level, pos.x, pos.y));
  const sawpet =
    !!level && isVisible(ctx.state, cellIndex(level, from.x, from.y)) && canSpotMon(ctx, mon);
  if (sawpet || (seeobj && canSpotMon(ctx, mon))) {
    if (tunnels(ctx.defs.monster(mon.def))) say(ctx, 'dog.digs_in', { mon: monNam(ctx, mon) });
    else
      say(ctx, devour ? 'dog.devours' : 'dog.eats', {
        mon: monNam(ctx, mon),
        item: doname(ctx.state, ctx.defs, obj) as never,
      });
  } else if (seeobj) {
    say(ctx, devour ? 'dog.it_devours' : 'dog.it_eats', {
      item: doname(ctx.state, ctx.defs, obj) as never,
    });
  }
  const it = obj.c.item;
  if (mon.def === 'nh:rust_monster' && it?.erodeproof) {
    // the object's rustproofing is gone now
    delete it.erodeproof;
    setMStunned(ctx, id, true);
    if (canseemon(ctx, mon))
      say(ctx, 'meat.spits', {
        mon: monNam(ctx, mon),
        item: doname(ctx.state, ctx.defs, obj) as never,
      });
    return 'ate';
  }
  // a reward if it is DOGFOOD the hero dropped or threw (she had it: it has a letter)
  if (dogfood(ctx, mon, obj) === DOGFOOD && it?.letter) {
    e.apport += Math.trunc(200 / (e.dropdist + now - e.droptime));
    if (e.apport <= 0) e.apport = 1;
  }
  mConsumeObj(ctx, mon, obj);
  return ctx.state.entities[String(id)]?.c.monster ? 'ate' : 'died';
}

/** ref: src/dogmove.c dog_starve() */
function dogStarve(ctx: Ctx, mon: Entity): void {
  const p = mon.c.pos;
  const level = p ? ctx.state.levels[p.level] : undefined;
  if (mleashed(ctx, mon.id) && !isSteed(ctx.state, mon.id)) say(ctx, 'leash.goes_slack');
  else if (p && level && isVisible(ctx.state, cellIndex(level, p.x, p.y)))
    say(ctx, 'dog.starves', { mon: monNam(ctx, mon) });
  else say(ctx, heroHas(ctx.state, P.HALLUC) ? 'dog.feel_bummed' : 'dog.feel_sad');
  mondied(ctx, mon.id);
}

/**
 * Hunger: past DOG_WEAK a pet loses two thirds of its maximum HP; past DOG_STARVE it starves.
 * Returns true if it starved; a pet weak from hunger is confused (until it eats).
 * ref: src/dogmove.c dog_hunger()
 */
function dogHunger(ctx: Ctx, mon: Entity, e: Edog): boolean {
  const now = ctx.state.turn;
  if (now <= e.hungrytime + DOG_WEAK) return false;
  const def = ctx.defs.monster(mon.def);
  const hp = mon.c.hp;
  if (!def.flags.some((f) => f === 'carnivore' || f === 'herbivore' || f === 'omnivore')) {
    e.hungrytime = now + DOG_WEAK;
  } else if (!e.mhpmaxPenalty && hp) {
    const newmax = Math.trunc(hp.max / 3);
    setMConfused(ctx, mon.id, true);
    e.mhpmaxPenalty = hp.max - newmax;
    hp.max = newmax;
    if (hp.cur > hp.max) hp.cur = hp.max;
    if (hp.cur < 1) {
      dogStarve(ctx, mon);
      return true;
    }
    const p = mon.c.pos;
    const level = p ? ctx.state.levels[p.level] : undefined;
    if (p && level && isVisible(ctx.state, cellIndex(level, p.x, p.y)))
      say(ctx, 'dog.confused_hunger', { mon: monNam(ctx, mon) });
    else say(ctx, 'dog.worried', { mon: `@${mon.def}` });
    stopOccupation(ctx);
  } else if (now > e.hungrytime + DOG_STARVE || (hp && hp.cur < 1)) {
    dogStarve(ctx, mon);
    return true;
  }
  return false;
}

/**
 * Whether the square can be walked to, square by square, always getting closer, over squares
 * where it could reach an item. ref: src/dogmove.c can_reach_location() (no digging here, so
 * the Rogue level's "tunnelling monsters can't do that" needs nothing)
 */
function canReachLocation(
  level: Level,
  ctx: Ctx,
  mon: Entity,
  mx: number,
  my: number,
  fx: number,
  fy: number,
): boolean {
  if (mx === fx && my === fy) return true;
  if (!inBounds(level, mx, my)) return false;
  const rules = cellRules(level, ctx.defs);
  const dist = dist2(mx, my, fx, fy);
  for (let i = mx - 1; i <= mx + 1; i++)
    for (let j = my - 1; j <= my + 1; j++) {
      if (!inBounds(level, i, j)) continue;
      if (dist2(i, j, fx, fy) >= dist) continue;
      const t = level.cells[cellIndex(level, i, j)] ?? 0;
      if (!rules.passable[t] && !rules.closedDoor[t]) continue; // IS_OBSTRUCTED
      if (rules.closedDoor[t]) continue; // closed or locked door
      if (!couldReachItem(ctx, mon, level, i, j)) continue;
      if (canReachLocation(level, ctx, mon, i, j, fx, fy)) return true;
    }
  return false;
}

/** The classes a pet never picks up. ref: src/dogmove.c nofetch[] */
const NOFETCH: readonly ObjectClass[] = ['ball', 'chain', 'rock'];

/**
 * Drop what it carries (near the hero), or eat or pick up what lies here. Returns 1 if it ate
 * (that is its move), 2 if it died. ref: src/dogmove.c dog_invent()
 */
function dogInvent(ctx: Ctx, mon: Entity, e: Edog, udist: number): 0 | 1 | 2 {
  if (helpless(ctx, mon) || meating(ctx, mon.id)) return 0;
  const pos = mon.c.pos;
  if (!pos) return 0;
  if (droppables(ctx, mon.id).length > 0) {
    if (ctx.rng.rn2(udist + 1) === 0 || ctx.rng.rn2(e.apport) === 0)
      if (ctx.rng.rn2(10) < e.apport) {
        relobj(ctx, mon.id, undefined, true, true);
        if (e.apport > 1) e.apport--;
        e.dropdist = udist;
        e.droptime = ctx.state.turn;
      }
    return 0;
  }
  const obj = itemsAt(ctx.defs, ctx.state, pos.level, pos.x, pos.y)[0];
  // ref: src/dogmove.c nofetch[]: BALL_CLASS, CHAIN_CLASS, ROCK_CLASS
  if (!obj || NOFETCH.includes(ctx.defs.object(obj.def).class)) return 0;
  const edible = dogfood(ctx, mon, obj);
  const lv = ctx.state.levels[pos.level];
  const reach = !!lv && couldReachItem(ctx, mon, lv, pos.x, pos.y);
  if ((edible <= CADAVER || (e.mhpmaxPenalty && edible === ACCFOOD)) && reach)
    return dogEat(ctx, mon.id, obj, pos, false) === 'died' ? 2 : 1;
  const carryamt = canCarry(ctx, mon.id, obj);
  if (carryamt > 0 && obj.c.item?.buc !== 'cursed' && reach) {
    if (ctx.rng.rn2(20) < e.apport + 3) {
      if (ctx.rng.rn2(udist) !== 0 || ctx.rng.rn2(e.apport) === 0) {
        let take = obj.id;
        if (carryamt !== (obj.c.item?.quantity ?? 1)) take = splitStack(ctx, obj.id, carryamt);
        const level = ctx.state.levels[pos.level];
        const shown = ctx.state.entities[String(take)];
        if (level && shown && isVisible(ctx.state, cellIndex(level, pos.x, pos.y)))
          say(ctx, 'mon.picks_up', {
            mon: monNam(ctx, mon),
            item: doname(ctx.state, ctx.defs, shown) as never,
          });
        addToInventory(ctx, mon.id, take);
      }
    }
  }
  return 0;
}

/**
 * One move of the steed she rides (it has no square: hers is lent for the move, withSteedAt()).
 * As dochug() a frozen steed does nothing and a sleeping one may wake (disturb()); as m_move() one
 * in the middle of a meal goes on eating; then dog_move()'s steed branch: hunger (it may starve
 * under her), Conflict ('thrown': the caller throws her off, "You are thrown off of the pony!"),
 * and what lies on her square (dog_invent() with udist 1: it eats it, picks it up or drops what
 * it carries). It never moves of its own will (dog_goal()'s "steeds don't move on their own
 * will"). Returns what became of it.
 * ref: src/monmove.c dochug(), m_move(); src/dogmove.c dog_move(), dog_goal(), dog_invent()
 */
export function steedTurn(ctx: Ctx, id: EntityId): 'done' | 'died' | 'thrown' {
  return withSteedAt(ctx, () => {
    const mon = ctx.state.entities[String(id)];
    const m = mon?.c.monster;
    if (!mon || !m) return 'died';
    if (isFrozen(ctx, id)) return 'done';
    if (m.asleep && !disturb(ctx, id)) return 'done';
    // m_move(): still eating
    const meal = meating(ctx, id);
    if (meal) {
      setMeating(ctx, id, meal - 1);
      return 'done';
    }
    const e = edogOf(ctx, id);
    if (e && dogHunger(ctx, mon, e)) return 'died'; // starved
    // let steeds eat and maybe throw rider during Conflict
    if (conflictOn(ctx.state) && !resistConflict(ctx, mon)) return 'thrown';
    if (e && dogInvent(ctx, mon, e, 1) === 2) return 'died';
    return 'done';
  });
}

/** Whether the hero is on a "room" square (not a corridor or doorway). ref: IS_ROOM() */
function heroInRoom(ctx: Ctx, level: Level, hp: Pos): boolean {
  const id = level.palette[level.cells[cellIndex(level, hp.x, hp.y)] ?? 0];
  if (!id) return false;
  const t = ctx.defs.terrain(id);
  return t.passable && t.door === undefined && id !== 'nh:corridor';
}

/** ref: src/vision.c circle_data[] radius 9: the largest |dx| at each |dy| */
const CIRCLE9: readonly number[] = [9, 9, 9, 9, 8, 8, 7, 6, 5, 3];

/**
 * Of the squares within radius 9 that the pet could see from (omx,omy) (a clear line, lit or
 * not), the one nearest to the hero (the first in row order on a tie), or null.
 * ref: src/dogmove.c wantdoor() through src/vision.c do_clear_area() (view_from() off the hero;
 * the line test is clear_path()'s, as the port's in_masters_sight)
 */
function wantdoor(
  level: Level,
  opaque: readonly boolean[],
  blocked: ReadonlySet<number>,
  omx: number,
  omy: number,
  hp: Pos,
): Pos | null {
  let best: Pos | null = null;
  let fardist = Infinity;
  const r = CIRCLE9.length - 1;
  for (let y = Math.max(0, omy - r); y <= Math.min(level.height - 1, omy + r); y++) {
    const off = CIRCLE9[Math.abs(y - omy)] ?? 0;
    for (let x = Math.max(1, omx - off); x <= Math.min(level.width - 1, omx + off); x++) {
      const ndist = dist2(x, y, hp.x, hp.y);
      if (ndist >= fardist) continue; // cheap test before the line of sight
      if (!clearPath(level, opaque, omx, omy, x, y, blocked)) continue;
      best = { x, y };
      fardist = ndist;
    }
  }
  return best;
}

/**
 * Where the pet wants to go, and whether to approach (1), keep away (-1) or wander (0) toward
 * it; -2 means stay. Out of her sight it follows her trail, else its previous goal, else the
 * square it can see nearest to her. ref: src/dogmove.c dog_goal()
 */
function dogGoal(
  ctx: Ctx,
  mon: Entity,
  e: Edog | null,
  udist: number,
  whappr: boolean,
  goal: Pos,
): number {
  const pos = mon.c.pos as Pos & { level: string };
  const level = getLevel(ctx.state, pos.level);
  const rules = cellRules(level, ctx.defs);
  const hero = getPlayer(ctx.state);
  const hp = hero.c.pos as Pos;
  const omx = pos.x;
  const omy = pos.y;
  const blocked = blockersOf(ctx, level.id);
  const inMastersSight = clearPath(level, rules.opaque, hp.x, hp.y, omx, omy, blocked);
  const hasMinvent = droppables(ctx, mon.id).length > 0;
  let gtyp = UNDEF;
  let gx = 0;
  let gy = 0;
  const ddist = (x: number, y: number): number => dist2(x, y, omx, omy);
  const minX = Math.max(1, omx - SQSRCHRADIUS);
  const maxX = Math.min(level.width - 1, omx + SQSRCHRADIUS);
  const minY = Math.max(0, omy - SQSRCHRADIUS);
  const maxY = Math.min(level.height - 1, omy + SQSRCHRADIUS);
  // nearby food is the first choice, then other objects (fobj order: newest first)
  const floor = floorItemsOn(ctx.state, pos.level).sort(
    (a, b) => (b.c.item?.placed ?? 0) - (a.c.item?.placed ?? 0) || b.id - a.id,
  );
  // he's not going anywhere... (nor is a guardian angel, with no pet record)
  const leashed = mleashed(ctx, mon.id);
  if (!e || leashed) {
    gtyp = APPORT;
    gx = hp.x;
    gy = hp.y;
  }
  for (const obj of !e || leashed ? [] : floor) {
    const op = obj.c.pos as Pos;
    const nx = op.x;
    const ny = op.y;
    if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
    const otyp = dogfood(ctx, mon, obj);
    if (otyp > gtyp || otyp === UNDEF) continue;
    // avoid cursed items unless starving
    const cursedHere = itemsAt(ctx.defs, ctx.state, pos.level, nx, ny).some(
      (o) => o.c.item?.buc === 'cursed',
    );
    if (cursedHere && !(e?.mhpmaxPenalty && otyp < MANFOOD)) continue;
    // skip completely unreachable goals
    if (
      !couldReachItem(ctx, mon, level, nx, ny) ||
      !canReachLocation(level, ctx, mon, omx, omy, nx, ny)
    )
      continue;
    if (otyp < MANFOOD) {
      if (otyp < gtyp || ddist(nx, ny) < ddist(gx, gy)) {
        gx = nx;
        gy = ny;
        gtyp = otyp;
      }
    } else if (
      gtyp === UNDEF &&
      inMastersSight &&
      !hasMinvent &&
      (!level.lit[cellIndex(level, omx, omy)] || level.lit[cellIndex(level, hp.x, hp.y)]) &&
      (otyp === MANFOOD || clearPath(level, rules.opaque, omx, omy, nx, ny, blocked)) &&
      (e?.apport ?? 0) > ctx.rng.rn2(8) &&
      canCarry(ctx, mon.id, obj) > 0
    ) {
      gx = nx;
      gy = ny;
      gtyp = APPORT;
    }
  }

  let appr: number;
  // follow the hero if appropriate
  if (
    gtyp === UNDEF ||
    (gtyp !== DOGFOOD && gtyp !== APPORT && ctx.state.turn < (e?.hungrytime ?? 0))
  ) {
    gx = hp.x;
    gy = hp.y;
    appr = udist >= 9 ? 1 : isFleeing(ctx, mon.id) ? -1 : 0;
    if (udist > 1) {
      if (
        !heroInRoom(ctx, level, hp) ||
        ctx.rng.rn2(4) === 0 ||
        whappr ||
        (hasMinvent && e && ctx.rng.rn2(e.apport) !== 0)
      )
        appr = 1;
    }
    // if the hero has dog food it follows more closely; if she is on stairs (or a ladder) or on
    // or next to a magic portal, it behaves as if she had dog food
    if (appr === 0) {
      const here = level.palette[level.cells[cellIndex(level, hp.x, hp.y)] ?? 0];
      if (here && ctx.defs.terrain(here).stairs !== undefined) appr = 1;
      else {
        for (const o of heldBy(ctx.state, hero.id))
          if (dogfood(ctx, mon, o) === DOGFOOD) {
            appr = 1;
            break;
          }
        // "assume at most one magic portal per level" (seen or not, as C)
        const t = appr === 0 ? findPortal(level) : null;
        if (t && dist2(t.x, t.y, hp.x, hp.y) <= 2) appr = 1;
      }
    }
  } else appr = 1;
  // ref: dog_goal(): `if (mtmp->mconf) appr = 0;`
  if (isMConfused(ctx, mon.id) || isMStunned(ctx, mon.id)) appr = 0;

  // out of her sight with her as the goal: her trail next to it, else its previous goal once
  // (assume she hasn't moved far), else the square it could see nearest to her (wantdoor()),
  // else her (a pet in a vault)
  if (gx === hp.x && gy === hp.y && !inMastersSight) {
    const cp = gettrack(ctx.state, omx, omy);
    if (cp) {
      gx = cp.x;
      gy = cp.y;
      if (e) e.ogoal = [0, e.ogoal[1]];
    } else if (e && e.ogoal[0] > 0 && (e.ogoal[0] !== omx || e.ogoal[1] !== omy)) {
      gx = e.ogoal[0];
      gy = e.ogoal[1];
      e.ogoal = [0, e.ogoal[1]];
    } else {
      const w = wantdoor(level, rules.opaque, blocked, omx, omy, hp);
      if (w === null || (w.x === omx && w.y === omy)) {
        gx = hp.x;
        gy = hp.y;
      } else {
        gx = w.x;
        gy = w.y;
        if (e) e.ogoal = [gx, gy];
      }
    }
  } else if (e) e.ogoal = [0, e.ogoal[1]];
  goal.x = gx;
  goal.y = gy;
  return appr;
}

/**
 * The most passive damage the pet could take for attacking `mdef` once with all its attacks.
 * ref: src/mhitm.c max_passive_dmg()
 */
function maxPassiveDmg(ctx: Ctx, mdef: Entity, magr: Entity): number {
  const adef = ctx.defs.monster(magr.def);
  const ddef = ctx.defs.monster(mdef.def);
  const multi2 = adef.attacks.filter((a) =>
    [
      'claw',
      'bite',
      'kick',
      'butt',
      'touch',
      'sting',
      'hug',
      'engulf',
      'tentacle',
      'weapon',
    ].includes(a.at),
  ).length;
  let dmg = 0;
  for (const a of ddef.attacks) {
    if (a.at !== 'passive' && a.at !== 'boom') continue;
    const r = (mr: string): boolean => adef.resists.includes(mr);
    if (
      (a.ad === 'acid' && !r('acid')) ||
      (a.ad === 'cold' && !r('cold')) ||
      (a.ad === 'fire' && !r('fire')) ||
      (a.ad === 'elec' && !r('elec')) ||
      a.ad === 'phys'
    ) {
      dmg = a.n || (mdef.c.monster?.level ?? ddef.level) + 1;
      dmg *= a.d;
    } else dmg = 0;
    break;
  }
  return dmg * multi2;
}

/**
 * In Sokoban a calm tame or peaceful monster keeps off the square two steps from the hero with a
 * boulder between, so it does not block her push; not under Conflict.
 * ref: src/monmove.c m_avoid_soko_push_loc()
 */
function avoidSokoPushLoc(
  ctx: Ctx,
  level: Level,
  mon: Entity,
  hp: Pos,
  nx: number,
  ny: number,
): boolean {
  const m = mon.c.monster;
  return (
    isSokoban(level) &&
    !!m &&
    (m.peaceful || (m.tame ?? 0) > 0) &&
    !isMConfused(ctx, mon.id) &&
    !isMStunned(ctx, mon.id) &&
    !conflictOn(ctx.state) &&
    dist2(nx, ny, hp.x, hp.y) === 4 &&
    boulderAt(ctx, level.id, nx + Math.sign(hp.x - nx), ny + Math.sign(hp.y - ny)) !== null
  );
}

/**
 * The pet's move. Under Conflict (or confused) it may pick her square and attack her (mattacku),
 * and it attacks peacefuls; another pet only while confused (mfndpos()'s ALLOW_TM; under
 * Conflict fightm() does the rest). A guardian angel (a tame minion, no pet record) eats and fetches
 * nothing, stays close by choice, and under Conflict leaves her, sending hostile Angels.
 * A displacer pet moves a monster out of its way when that is its best way (mdisplacem()).
 * Before it steps it may breathe, spit or shoot at a monster lined up with it (petRangedAttk()).
 * ref: src/dogmove.c dog_move(). Not ported: whistles,
 * kicked-square avoidance, traps, long worms; a target's "has it already moved
 * this turn" check (mlstmv) is skipped for the return attack.
 */
export function dogMove(ctx: Ctx, id: EntityId): DogMoveStatus {
  const mon = ctx.state.entities[String(id)];
  const pos = mon?.c.pos;
  const hero = getPlayer(ctx.state);
  const hp = hero.c.pos;
  if (!mon?.c.monster || !pos || !hp) return 'nothing';
  // a tame Angel (the guardian angel) is a minion with no pet record: it needs no food and
  // fetches nothing, and spends all its energy defending her
  const e = edogOf(ctx, id) ?? (isMinion(ctx.state, id) ? null : ensureEdog(ctx, id));
  const omx = pos.x;
  const omy = pos.y;
  if (e && dogHunger(ctx, mon, e)) return 'died';
  const udist = dist2(omx, omy, hp.x, hp.y);
  if (!udist) return 'nothing';

  let nix = omx;
  let niy = omy;
  let chi = -1; // index of the chosen square
  let doEat: Entity | null = null;
  const level = getLevel(ctx.state, pos.level);
  const cursemsg = new Set<number>();

  const j0 = e ? dogInvent(ctx, mon, e, udist) : 0;
  if (j0 === 2) return 'died';
  const eating = j0 === 1;
  const goal: Pos = { x: 0, y: 0 };
  if (!eating) {
    const whappr = e ? ctx.state.turn - e.whistletime < 5 : false;
    const appr = dogGoal(ctx, mon, e, udist, whappr, goal);
    if (appr === -2) return 'nothing';
    if (conflictOn(ctx.state) && !resistConflict(ctx, mon) && !e) {
      // Guardian angel refuses to be conflicted; rather, it disappears, angrily, and sends in
      // some nasties
      loseGuardianAngel(ctx, mon);
      return 'died'; // current monster is gone
    }
    const rules = cellRules(level, ctx.defs);
    const cands = mfndpos(ctx, level, rules, id, hp, {
      allowM: true,
      allowTraps: true,
      allowU: monAllowU(ctx, mon),
    });
    const cnt = cands.length;
    const cursedAt = (x: number, y: number): boolean =>
      itemsAt(ctx.defs, ctx.state, pos.level, x, y).some((o) => o.c.item?.buc === 'cursed');
    // ref: dog_move(): every square mfndpos() gave (an occupied one has ALLOW_M or ALLOW_MDISP)
    // without a cursed object
    let uncursedcnt = 0;
    for (const c of cands) if (!cursedAt(c.x, c.y)) uncursedcnt++;
    const betterWithDisplacing = shouldDisplace(ctx, mon, cands, goal.x, goal.y);
    let chcnt = 0;
    const gdist = (x: number, y: number): number => dist2(x, y, goal.x, goal.y);
    let nidist = gdist(nix, niy);
    const track = getTrack(ctx, id);
    const mhp = mon.c.hp ?? { cur: 1, max: 1 };
    const leashed = mleashed(ctx, id);
    for (let i = 0; i < cnt; i++) {
      const c = cands[i] as Candidate;
      const nx = c.x;
      const ny = c.y;
      // if leashed, we drag him along (no square more than distance squared 4 from her)
      if (leashed && dist2(nx, ny, hp.x, hp.y) > 4) continue;
      // if a guardian, try to stay close by choice
      if (!e && dist2(nx, ny, hp.x, hp.y) > 16 && dist2(nx, ny, hp.x, hp.y) >= udist) continue;
      if (c.mon !== undefined && c.m) {
        const mtmp2 = ctx.state.entities[String(c.mon)];
        const m2 = mtmp2?.c.monster;
        if (!mtmp2 || !m2) continue;
        // the pet's audacity: it balks at foes its level or more above its health allows; a
        // peaceful quest leader or guardian is never attacked
        const balk = (mon.c.monster.level ?? 0) + Math.trunc((5 * mhp.cur) / mhp.max) - 2;
        const conflict = conflictOn(ctx.state);
        if (
          m2.level >= balk ||
          ((m2.tame ?? 0) > 0 && !conflict) ||
          maxPassiveDmg(ctx, mtmp2, mon) >= mhp.cur ||
          ((mhp.cur * 4 < mhp.max || questFriend(ctx, mtmp2.def)) && m2.peaceful && !conflict)
        )
          continue;
        // a floating eye the pet would see (and that sees it) unless it reflects, a gelatinous
        // cube 9 times in 10 and a cockatrice it does not resist are not fought hand to hand
        if (
          (mtmp2.def === 'nh:floating_eye' &&
            ctx.rng.rn2(10) !== 0 &&
            mcansee(ctx, id) &&
            !ctx.defs.monster(mon.def).flags.includes('noeyes') &&
            mcansee(ctx, mtmp2.id) &&
            (!monInvisible(ctx, mtmp2) || perceives(ctx.defs.monster(mon.def))) &&
            !monReflects(ctx, mon, null)) ||
          (mtmp2.def === 'nh:gelatinous_cube' && ctx.rng.rn2(10) !== 0) ||
          (touchPetrifies(ctx.defs.monster(mtmp2.def)) && !resistsSton(ctx, mon))
        ) {
          // only skip this foe if a ranged attack isn't viable (C's `ranged_only` is not used
          // as intended yet: the foe is skipped either way, after best_target()'s draws when it
          // is not next to the pet, a long worm's head beyond its tail)
          const p2 = mtmp2.c.pos;
          if (p2 && dist2(omx, omy, p2.x, p2.y) > 2) bestTarget(ctx, mon, false);
          continue;
        }
        const mstatus = mattackm(ctx, id, mtmp2.id);
        if (mstatus & M_ATTK.AGR_DIED) return 'died';
        if (
          (mstatus & (M_ATTK.HIT | M_ATTK.DEF_DIED)) === M_ATTK.HIT &&
          ctx.rng.rn2(4) !== 0 &&
          ctx.state.entities[String(id)]?.c.monster &&
          !onscary(ctx, omx, omy, mtmp2) // ref: !onscary(mtmp->mx, mtmp->my, mtmp2)
        ) {
          const back = mattackm(ctx, mtmp2.id, id); // return attack
          if (back & M_ATTK.DEF_DIED) return 'died';
        }
        return 'done';
      }
      // ref: dog_move(): ALLOW_MDISP, when displacing is the better way and not undesirable
      if (c.mon !== undefined && c.mdisp) {
        if (betterWithDisplacing && !undesirableDisp(ctx, mon, nx, ny)) {
          const mstatus = mdisplacem(ctx, id, c.mon, false);
          if (mstatus & (M_ATTK.AGR_DIED | M_ATTK.DEF_DIED)) return 'died';
          return 'nothing';
        }
        continue; // never onto the other monster's square
      }
      if (avoidSokoPushLoc(ctx, level, mon, hp, nx, ny)) continue;
      // ref: dog_move(): "Dog avoids harmful traps, but perhaps it has to pass one in order to
      // follow player." It avoids only traps the hero has seen, and 1 time in 40 steps on anyway.
      // A leashed pet is pulled onto it, whimpering.
      if (c.trap) {
        const trap = trapAt(level, nx, ny);
        if (leashed) {
          if (!deaf(ctx.state)) whimper(ctx, mon);
        } else if (trap?.seen && ctx.rng.rn2(40) !== 0) continue;
      }
      // the dog eschews cursed objects, but likes dog food (a minion isn't interested)
      let food: Entity | null = null;
      const canReachFood = couldReachItem(ctx, mon, level, nx, ny);
      for (const obj of e ? itemsAt(ctx.defs, ctx.state, pos.level, nx, ny) : []) {
        if (obj.c.item?.buc === 'cursed') cursemsg.add(i);
        else if (canReachFood) {
          const otyp = dogfood(ctx, mon, obj);
          if (otyp < MANFOOD && (otyp < ACCFOOD || (e?.hungrytime ?? 0) <= ctx.state.turn)) {
            food = obj;
            break;
          }
        }
      }
      if (food) {
        nix = nx;
        niy = ny;
        chi = i;
        doEat = food;
        cursemsg.delete(i);
        break;
      }
      // didn't find something to eat; usually keep looking rather than step on a cursed item
      if (cursemsg.has(i) && !leashed && uncursedcnt > 0 && ctx.rng.rn2(13 * uncursedcnt) !== 0)
        continue;
      // lessen the chance of backtracking when far from the hero (not when leashed)
      if (!leashed && Math.max(Math.abs(omx - hp.x), Math.abs(omy - hp.y)) > 5) {
        const k = e ? uncursedcnt : cnt;
        let skip = false;
        for (let j = 0; j < MTSZ && j < k - 1 && !skip; j++)
          if (nx === track[2 * j] && ny === track[2 * j + 1] && ctx.rng.rn2(MTSZ * (k - j)) !== 0)
            skip = true;
        if (skip) continue;
      }
      const ndist = gdist(nx, ny);
      const j = (ndist - nidist) * appr;
      if (
        (j === 0 && ctx.rng.rn2(++chcnt) === 0) ||
        j < 0 ||
        (j > 0 &&
          !whappr &&
          ((omx === nix && omy === niy && ctx.rng.rn2(3) === 0) || ctx.rng.rn2(12) === 0))
      ) {
        nix = nx;
        niy = ny;
        nidist = ndist;
        if (j < 0) chcnt = 0;
        chi = i;
      }
    }
    // Pet hasn't attacked anything but is considering moving - now's the time for ranged
    // attacks (not when it found food: C goes straight to newdogpos)
    if (!doEat) {
      const r = petRangedAttk(ctx, id, false);
      if (r !== 'nothing') return r;
    }
  }

  // newdogpos:
  if ((nix !== omx || niy !== omy) && chi >= 0) {
    // ALLOW_U (Conflict): the pet attacks her instead of moving
    if (nix === hp.x && niy === hp.y) {
      // play it safe
      const l = getMleash(ctx, id);
      if (l !== null) {
        say(ctx, 'leash.breaks_loose', { mon: monNam(ctx, mon), his: mhis(ctx, mon) });
        oUnleash(ctx, l);
      }
      // mattacku(): not under water unless it swims; while she rides, it may go for her steed
      if (!outOfReachUnderwater(ctx, mon) && mattackSteed(ctx, id) === null) monsterAttack(ctx, id);
      return 'done';
    }
    const wasseen = canSpotMon(ctx, mon);
    // m_move()'s, before dog_move(); nothing tunnels on the Rogue level
    const canTunnel = tunnels(ctx.defs.monster(mon.def)) && !isRogueLevel(level);
    const from = { x: omx, y: omy };
    pos.x = nix;
    pos.y = niy;
    reindex(ctx.state, ctx.state.entities[String(id)]);
    ctx.emit({ type: 'moved', id, from, to: { x: nix, y: niy } });
    // ref: postmov() (m_move() goes there after dog_move()): a vampshifter onto a closed door
    // becomes a fog cloud and flows under it
    fogUnderDoor(ctx, mon, wasseen);
    if (cursemsg.has(chi) && (wasseen || canSpotMon(ctx, mon))) {
      const top = itemsAt(ctx.defs, ctx.state, pos.level, nix, niy)[0];
      say(ctx, 'dog.reluctantly', {
        mon: monNam(ctx, mon),
        item: top ? (doname(ctx.state, ctx.defs, top) as never) : '@dog.something',
      });
    }
    trackAdd(ctx, id, omx, omy);
    if (doEat && dogEat(ctx, id, doEat, from, false) === 'died') return 'died';
    // ref: m_move() postmov: mintrap() for the pet's new square
    if (trapRemovedMon(mintrap(ctx, id))) return 'died';
    // ref: m_move(): `postmov(mtmp, ..., dog_move(mtmp, after), ..., can_tunnel, ...)` with
    // `can_tunnel = tunnels(ptr)`: a pet that stepped onto a closed door opens it (or oozes
    // under it, or a tunneller breaks it) as any monster does
    if (postmovDoorDig(ctx, id, level, cellRules(level, ctx.defs), canTunnel)) return 'died';
  } else if (mleashed(ctx, id) && dist2(omx, omy, hp.x, hp.y) > 4) {
    // an incredible kludge, but the only way to keep pooch near after it spends time eating or
    // in a trap, etc.
    const to = leashKludgeSpot(ctx, level, id, omx, omy, hp);
    if (to.x !== omx || to.y !== omy) {
      // (m_in_out_region(): no regions on a pet's move here)
      const from = { x: omx, y: omy };
      pos.x = to.x;
      pos.y = to.y;
      reindex(ctx.state, mon);
      ctx.emit({ type: 'moved', id, from, to });
    }
  }
  return 'moved';
}

/** ref: src/decl.c xdir[], ydir[] (W, NW, N, NE, E, SE, S, SW) */
const XDIR = [-1, -1, 0, 1, 1, 1, 0, -1] as const;
const YDIR = [0, -1, -1, -1, 0, 1, 1, 1] as const;

/**
 * Where the kludge puts a leashed pet left behind: the square next to her on its side, else
 * (in C's order) the next ones around it, else where it is. C's loops start at DIR_LEFT(i) and
 * stop before DIR_RIGHT(i) without wrapping (kept), but read dirtocoord()'s bare offsets as
 * squares; the port takes them next to her, as the first test does (DEVIATIONS "Pets").
 * ref: src/dogmove.c dog_move() (the "incredible kludge")
 */
function leashKludgeSpot(
  ctx: Ctx,
  level: Level,
  id: EntityId,
  omx: number,
  omy: number,
  hp: Pos,
): Pos {
  const good = (x: number, y: number): boolean =>
    inBounds(level, x, y) && goodposMon(ctx, level, x, y, id);
  const nx = Math.sign(omx - hp.x);
  const ny = Math.sign(omy - hp.y);
  if (good(hp.x + nx, hp.y + ny)) return { x: hp.x + nx, y: hp.y + ny };
  const i = XDIR.findIndex((dx, k) => dx === nx && YDIR[k] === ny); // xytodir()
  for (const [lo, hi] of [
    [(i + 7) % 8, (i + 1) % 8], // DIR_LEFT(i) .. DIR_RIGHT(i)
    [(i + 6) % 8, (i + 2) % 8], // DIR_LEFT2(i) .. DIR_RIGHT2(i)
  ] as const)
    for (let j = lo; j < hi; j++) {
      const x = hp.x + (XDIR[j] ?? 0);
      const y = hp.y + (YDIR[j] ?? 0);
      if (good(x, y)) return { x, y };
    }
  return { x: omx, y: omy };
}
