// Globs: what a gray ooze, brown or black pudding or green slime leaves when it dies. Globs of
// one kind (and the same curse state) coalesce: the heavier absorbs the lighter, on her square
// and the squares around it, in her pack when she picks one up; and each shrinks by one unit of
// weight about every 25 turns until it is gone. The weight table and the timer's start live in
// globstate.ts (a leaf); items.ts' merged() reaches the absorbing through setGlobMeld().
// ref: src/mon.c make_corpse() (the pudding case); src/mkobj.c shrink_glob(),
// shrinking_glob_gone(), obj_nexto(), obj_nexto_xy(), obj_absorb(), obj_meld(),
// pudding_merge_message(); src/do.c flooreffects() (globby); src/invent.c merged() (globby)
//
// Not ported: the catch-up for time spent off the level (shrink timers keep running while she is
// away, plan m32 Q9: DEVIATIONS "Lamps"), `orotten` (no such flag yet).
import {
  cellIndex,
  getPlayer,
  heroBlind,
  inBounds,
  isVisible,
  itemsAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Json,
  type LevelId,
  type ModApi,
  type Msg,
} from '@nh/core';
import {
  SHRINK_GLOB,
  globOf,
  globOwt,
  isGlob,
  setGlobOwt,
  startGlobTimeout,
  stopGlobTimer,
} from './globstate';
import { mergable, mksobj, placeObject, removeFromInventory, setGlobMeld, weight } from './items';
import { maybeUnhideAt } from './hide';
import { youHear } from './hear';
import { P, hasProp } from './props';
import { encumberMsg } from './itemactions';
import { nearCapacity } from './stats';
import { topContainer } from './price';
import { billUsedUp, globbyBillFixup } from './shk';
import { stopOccupation } from './eat';
import { hungerData } from './uhunger';
import { xnameOf } from './objnam';
import { isGreased, setGreased } from './greasestate';
import { isIce } from './liquid';
import { buriedLoc, extractBuried } from './buriedstate';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const owtOf = (ctx: Pick<Ctx, 'state' | 'defs'>, obj: Entity): number =>
  globOwt(ctx.state, obj, ctx.defs.object(obj.def).weight);

/** On the floor (not carried, contained or detached). */
const onFloor = (obj: Entity): boolean =>
  !!obj.c.pos && obj.c.item?.carriedBy === null && obj.c.item.containedIn === undefined;

/** Detached: C's OBJ_FREE (being dropped, thrown or kicked). */
const isFree = (obj: Entity): boolean =>
  !obj.c.pos && obj.c.item?.carriedBy === null && obj.c.item.containedIn === undefined;

/**
 * A glob of the same kind that `obj` could merge with at (x, y), else (`recurs`) on a square
 * around it, searched in a random order; null for none. ref: src/mkobj.c obj_nexto_xy()
 */
export function objNextoXy(
  ctx: Ctx,
  obj: Entity,
  x: number,
  y: number,
  recurs: boolean,
): Entity | null {
  const level = ctx.state.levels[ctx.state.currentLevel];
  if (!level) return null;
  // check under our "feet" first
  for (const otmp of itemsAt(ctx.defs, ctx.state, level.id, x, y)) {
    // don't be clever and find ourselves
    if (otmp.def === obj.def && otmp.id !== obj.id && mergable(ctx.defs, otmp, obj, ctx.state))
      return otmp;
  }
  if (!recurs) return null;
  // search in a random order
  const dx = ctx.rng.rn2(2) ? -1 : 1;
  const dy = ctx.rng.rn2(2) ? -1 : 1;
  const ex = x - dx;
  const ey = y - dy;
  for (let fx = ex; Math.abs(fx - ex) < 3; fx += dx)
    for (let fy = ey; Math.abs(fy - ey) < 3; fy += dy) {
      // 0, 0 was checked above
      if (inBounds(level, fx, fy) && (fx !== x || fy !== y)) {
        const otmp = objNextoXy(ctx, obj, fx, fy, false);
        if (otmp) return otmp;
      }
    }
  return null;
}

/**
 * Where the glob is for the merge message: its square, her square when she carries it, else
 * (detached) `at`, the square it is landing on (C reads the stale ox, oy).
 */
function globSpot(ctx: Ctx, obj: Entity, at: { x: number; y: number } | null) {
  if (obj.c.pos) return { x: obj.c.pos.x, y: obj.c.pos.y, level: obj.c.pos.level };
  const hp = getPlayer(ctx.state).c.pos;
  if (obj.c.item?.carriedBy === ctx.state.playerId && hp) return hp;
  return at && hp ? { ...at, level: hp.level } : null;
}

/**
 * She notices two globs merging: "The globs of gray ooze coalesce." (the "adjacent" ones when
 * neither is on her square; "inside your pack" when she carries one), hallucinating "You see
 * parts of the floor melting!" or "Your pack reaches out and grabs something!"; unseen "You hear
 * a faint sloshing sound." ref: src/mkobj.c pudding_merge_message()
 */
export function puddingMergeMessage(
  ctx: Ctx,
  otmp: Entity,
  otmp2: Entity,
  at: { x: number; y: number } | null = null,
): void {
  const s1 = globSpot(ctx, otmp, at);
  const s2 = globSpot(ctx, otmp2, at);
  const cansee = (s: { x: number; y: number; level: string } | null): boolean => {
    const level = ctx.state.levels[ctx.state.currentLevel];
    return (
      !!s && !!level && s.level === level.id && isVisible(ctx.state, cellIndex(level, s.x, s.y))
    );
  };
  const visible = cansee(s1) || cansee(s2);
  const floor = onFloor(otmp) || onFloor(otmp2);
  const pid = ctx.state.playerId;
  const inpack = otmp.c.item?.carriedBy === pid || otmp2.c.item?.carriedBy === pid;
  // the player will know something happened inside his own inventory
  if ((!heroBlind(ctx.defs, ctx.state) && visible) || inpack) {
    if (hasProp(getPlayer(ctx.state), P.HALLUC)) {
      if (floor) say(ctx, 'glob.floor_melting');
      else if (inpack) say(ctx, 'glob.pack_grabs');
    } else if (floor || inpack) {
      const hp = getPlayer(ctx.state).c.pos;
      const atHer = (s: { x: number; y: number } | null): boolean =>
        !!s && !!hp && s.x === hp.x && s.y === hp.y;
      const adj = !atHer(s1) && !atHer(s2);
      say(ctx, 'glob.coalesce', {
        adj: floor && adj ? '@glob.adjacent' : '',
        globs: `@${ctx.defs.object(otmp.def).nameKey}.plural`,
        pack: inpack ? '@glob.in_pack' : '',
      });
    }
  } else youHear(ctx, 'glob.sloshing');
}

/**
 * `obj1` absorbs `obj2`: their weights add up (their nutrition left too, when either is partly
 * eaten), the age is the weight-averaged one, unknown curse states stay unknown, differing grease
 * is lost, and the
 * survivor's shrink timer is the average of the two; `obj2` is gone. Returns `obj1`.
 * ref: src/mkobj.c obj_absorb()
 */
export function objAbsorb(ctx: Ctx, obj1: Entity, obj2: Entity): Entity {
  const a = obj1.c.item;
  const b = obj2.c.item;
  if (!a || !b || obj1.id === obj2.id) return obj1;
  globbyBillFixup(ctx, obj1, obj2);
  if (a.known.buc !== b.known.buc) a.known.buc = b.known.buc = false;
  if (isGreased(ctx.state, obj1.id) !== isGreased(ctx.state, obj2.id)) {
    setGreased(ctx, obj1.id, false);
    setGreased(ctx, obj2.id, false);
  }
  const w1 = owtOf(ctx, obj1);
  const w2 = owtOf(ctx, obj2);
  const o1wt = a.eaten ? a.eaten : w1;
  const o2wt = b.eaten ? b.eaten : w2;
  // averaging the relative ages is less likely to overflow than averaging the absolute ages
  const now = ctx.state.turn;
  const agetmp = Math.trunc(
    ((now - (a.age ?? 0)) * o1wt + (now - (b.age ?? 0)) * o2wt) / (o1wt + o2wt),
  );
  a.age = now - agetmp;
  setGlobOwt(ctx, obj1.id, w1 + o2wt);
  if (a.eaten || b.eaten) a.eaten = o1wt + o2wt;
  a.quantity = 1;
  // average (not weighted) the two globs' shrink timers and give obj1 a new timer
  const tm1 = stopGlobTimer(ctx, obj1.id);
  const tm2 = stopGlobTimer(ctx, obj2.id);
  startGlobTimeout(ctx, obj1.id, Math.trunc(((tm1 || 25) + (tm2 || 25) + 1) / 2));
  // get rid of the second glob
  if (b.carriedBy !== null) removeFromInventory(ctx, obj2.id);
  setGlobOwt(ctx, obj2.id, null);
  ctx.remove(obj2.id);
  return obj1;
}

/**
 * The heavier glob absorbs the lighter (a tie is a coin flip), except that a detached one
 * (dropped, thrown, kicked) always goes into the one on the floor; a hider under the glob that
 * went away may come out. Returns the survivor. ref: src/mkobj.c obj_meld()
 */
export function objMeld(ctx: Ctx, obj1: Entity, obj2: Entity): Entity {
  if (obj1.id === obj2.id) return obj1;
  const w1 = owtOf(ctx, obj1);
  const w2 = owtOf(ctx, obj2);
  let gone: Entity;
  let result: Entity;
  if (!(onFloor(obj2) && isFree(obj1)) && (w1 > w2 || (w1 === w2 && ctx.rng.rn2(2)))) {
    gone = obj2;
    result = objAbsorb(ctx, obj1, obj2);
  } else {
    gone = obj1;
    result = objAbsorb(ctx, obj2, obj1);
  }
  // a hides-under monster might be hiding under the glob that went away
  const p = gone.c.pos;
  if (p) maybeUnhideAt(ctx, p.level, p.x, p.y);
  return result;
}

/**
 * A new glob on the floor coalesces with any around it, again and again from wherever the
 * survivor lies; returns the survivor. ref: src/mon.c make_corpse() (the pudding loop)
 */
export function meldNewGlob(ctx: Ctx, glob: Entity): Entity {
  let obj: Entity | undefined = glob;
  for (;;) {
    const p: Entity['c']['pos'] = obj.c.pos;
    if (!p) return obj;
    const otmp = objNextoXy(ctx, obj, p.x, p.y, true);
    if (!otmp) return obj;
    puddingMergeMessage(ctx, obj, otmp);
    obj = objMeld(ctx, obj, otmp);
  }
}

/**
 * A killed pudding leaves its glob at (x, y) (made with init, placed without stacking), which
 * then coalesces with its neighbours; returns the glob that is left.
 * ref: src/mon.c make_corpse() PM_GRAY_OOZE..PM_BLACK_PUDDING
 */
export function makeGlob(
  ctx: Ctx,
  mon: DefId,
  at: { level: LevelId; x: number; y: number },
): EntityId | null {
  const def = globOf(mon);
  if (!def) return null;
  const id = mksobj(ctx, ctx.defs.object(def), { level: at.level });
  placeObject(ctx, id, at.level, at.x, at.y);
  const glob = ctx.state.entities[String(id)];
  return glob ? meldNewGlob(ctx, glob).id : null;
}

/**
 * A detached glob lands on (x, y): it sticks to a glob there or around (which absorbs it).
 * True when it is gone. ref: src/do.c flooreffects() `obj->globby`
 */
export function globFloorEffects(ctx: Ctx, obj: Entity, x: number, y: number): boolean {
  let glob: Entity | null = obj;
  while (glob) {
    const otmp = objNextoXy(ctx, glob, x, y, true);
    if (!otmp) break;
    puddingMergeMessage(ctx, glob, otmp, { x, y });
    const survivor = objMeld(ctx, glob, otmp);
    if (survivor.id !== glob.id) glob = null;
  }
  return glob === null;
}

/**
 * Whether the glob (or the outermost container holding it) lies on ice ('on') or is buried under
 * it ('under'). ref: src/mkobj.c item_on_ice()
 */
function itemOnIce(ctx: Ctx, obj: Entity): 'on' | 'under' | null {
  const top = topContainer(ctx.state, obj);
  const at = (p: { level: LevelId; x: number; y: number } | null | undefined): boolean => {
    const level = p ? ctx.state.levels[p.level] : undefined;
    return !!p && !!level && isIce(ctx, level, p.x, p.y);
  };
  if (onFloor(top)) return at(top.c.pos) ? 'on' : null;
  return at(buriedLoc(ctx.state, top.id)) ? 'under' : null;
}

/** She is eating this glob (C's occupation == eatfood on it). ref: src/eat.c eating_glob() */
function eatingGlob(ctx: Ctx, id: EntityId): boolean {
  const v = hungerData(ctx).victual;
  return !!v && v.eating && v.piece === id;
}

/** "Your [partly eaten] small glob of gray ooze" (Yname2() with the partly_eaten_hack). */
function yourGlob(ctx: Ctx, obj: Entity): Msg {
  return {
    key: 'glob.your',
    params: {
      eaten: obj.c.item?.eaten ? '@obj.eaten' : '',
      item: xnameOf(ctx.state, ctx.defs, obj),
    },
  };
}

/**
 * A glob has shrunk away to nothing: a worn one comes off (and stops what she is doing), an
 * unpaid one stays on the bill; it is deleted, and a monster hiding under it may come out.
 * ref: src/mkobj.c shrinking_glob_gone()
 */
function shrinkingGlobGone(ctx: Ctx, obj: Entity): void {
  const it = obj.c.item;
  if (!it) return;
  const p = onFloor(obj) ? obj.c.pos : undefined;
  if (it.carriedBy === ctx.state.playerId) {
    const worn = it.equipped !== null;
    removeFromInventory(ctx, obj.id);
    if (worn) stopOccupation(ctx);
  } else if (it.carriedBy !== null) removeFromInventory(ctx, obj.id);
  billUsedUp(ctx, obj);
  extractBuried(ctx, obj.id);
  setGlobOwt(ctx, obj.id, null);
  stopGlobTimer(ctx, obj.id); // obfree()'s obj_stop_timers()
  ctx.remove(obj.id);
  if (p) maybeUnhideAt(ctx, p.level, p.x, p.y);
}

/**
 * The shrink timer: the glob loses one unit of weight (and of its nutrition left when partly
 * eaten, never down to untouched); at 0 it is gone. Carried, she hears of it when it goes from
 * 20 to 19, 10 to 9 and so on ("Your small glob of gray ooze shrinks.") and when it goes ("...
 * dissolves completely."); in a container she carries, "Your sack becomes slightly lighter."
 * when that shows (or her load changes; "seems" when a bag of holding hides it); seen on the
 * floor, "A small glob of gray ooze fades away." Not while she is eating it.
 * ref: src/mkobj.c shrink_glob()
 */
export function shrinkGlob(ctx: Ctx, data: Json): void {
  const id = (data as { id?: unknown } | null)?.id;
  if (typeof id !== 'number') return;
  const obj = ctx.state.entities[String(id)];
  const it = obj?.c.item;
  if (!obj || !it || !isGlob(obj.def)) return; // the old timer is gone; don't start a new one
  // on ice it only shrinks every third try, buried under ice not at all (the timer stays); a
  // glob being eaten skips this one (to avoid messing up the meal)
  const globloc = itemOnIce(ctx, obj);
  if (
    eatingGlob(ctx, id) ||
    globloc === 'under' ||
    (globloc === 'on' && ctx.state.turn % 3 === 1)
  ) {
    startGlobTimeout(ctx, id, 0);
    return;
  }
  const pid = ctx.state.playerId;
  const ininv = it.carriedBy === pid;
  const top = it.containedIn !== undefined ? topContainer(ctx.state, obj) : null;
  const topInv = top !== null && top.c.item?.carriedBy === pid;
  const oldTopOwt = topInv && top ? weight(ctx.defs, top, ctx.state) : 0;
  const oldCap = nearCapacity(ctx.state, ctx.defs, pid);
  // the name before shrinking ("Your small glob of gray ooze")
  const globnam = ininv ? yourGlob(ctx, obj) : null;
  const floorNam = { eaten: it.eaten ? '@obj.eaten' : '', item: xnameOf(ctx.state, ctx.defs, obj) };
  const basewt = ctx.defs.object(obj.def).weight; // 20
  const msgwt = Math.trunc((Math.max(basewt, 1) + 1) / 2); // 10
  let owt = owtOf(ctx, obj);
  let shrink = false;
  if (owt > 0) {
    // two messages per fresh glob's worth: from 20 to 19 and from 10 to 9
    shrink = owt % msgwt === 0;
    owt -= 1;
    setGlobOwt(ctx, id, owt);
    // a partly eaten glob loses some of what is left (but never all of it)
    if ((it.eaten ?? 0) > 1) it.eaten = (it.eaten ?? 0) - 1;
  }
  const gone = owt === 0;
  let updinv = false;
  if (ininv) {
    if ((shrink || gone) && globnam)
      say(ctx, gone ? 'glob.dissolves' : 'glob.shrinks', { glob: globnam });
    updinv = true;
  } else if (topInv && top) {
    // the container's weight already counts the glob's new one (0 when gone)
    const changed = weight(ctx.defs, top, ctx.state) !== oldTopOwt;
    if (gone || (shrink && changed) || nearCapacity(ctx.state, ctx.defs, pid) !== oldCap)
      say(ctx, gone ? 'glob.box_lighter' : 'glob.box_slightly_lighter', {
        box: { key: 'glob.your_box', params: { item: xnameOf(ctx.state, ctx.defs, top) } },
        verb: changed ? '@glob.becomes' : '@glob.seems',
      });
    updinv = true;
  }
  if (gone) {
    // check the location for visibility before destroying the glob
    const p = onFloor(obj) ? obj.c.pos : undefined;
    const level = ctx.state.levels[ctx.state.currentLevel];
    const seeit =
      !!p && !!level && p.level === level.id && isVisible(ctx.state, cellIndex(level, p.x, p.y));
    const hp = getPlayer(ctx.state).c.pos;
    const atHer = !!p && !!hp && p.x === hp.x && p.y === hp.y;
    shrinkingGlobGone(ctx, obj);
    // fortunately none of the glob adjectives warrant "An "
    if (seeit) say(ctx, atHer ? 'glob.fades_the' : 'glob.fades_a', floorNam);
  } else {
    // schedule the next shrink ~25 turns from now
    startGlobTimeout(ctx, id, 0);
  }
  if (updinv) encumberMsg(ctx);
}

/** Registers the shrink timer and merged()'s glob case. */
export function registerGlobs(api: ModApi): void {
  api.defineTimer({ id: SHRINK_GLOB, fire: shrinkGlob });
  setGlobMeld((ctx, into, obj) => {
    puddingMergeMessage(ctx as Ctx, into, obj);
    objAbsorb(ctx as Ctx, into, obj);
  });
}
