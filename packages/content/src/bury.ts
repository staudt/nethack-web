// Burying and unearthing objects: a boulder filling a pit or pool, water freezing over them,
// magical digging's trap objects, the sink's ring bury them; a pit, hole or trap door made over
// them, liquid flowing in and ice melting unearth them. Buried organic objects rot away (a rotted
// container's contents are buried in turn); buried corpses keep their own timers.
// ref: src/dig.c bury_an_obj(), bury_objs(), unearth_objs(), rot_organic(),
// wiz_debug_cmd_bury() (wizard/bury.ts)
//
// The table of buried objects is buriedstate.ts's (a leaf). This module sits below trap.ts
// (maketrap() unearths), liquidflow.ts, flooreffects.ts, ice.ts, sink.ts and dig.ts, and above
// shk.ts (bury_objs()'s shop bill).
// Burying her attached iron ball frees her of the chain and tethers her to it (TT_BURIEDBALL:
// ball.ts buriedBall()). Not ported: rusting of buried metal (C's `#if 0`).
import {
  contents,
  itemsAt,
  takeOut,
  type Ctx,
  type Entity,
  type Json,
  type LevelId,
  type ModApi,
} from '@nh/core';
import { BOULDER } from './boulder';
import { endBurn } from './burnstate';
import { addToBuried, buriedAt, buriedBallNear, buriedLoc, extractBuried } from './buriedstate';
import { buriedBallToPunishmentLate, isUball, isUchain, unpunishLate } from './ballstate';
import { setUtrap, utrap } from './trapstate';
import { POT_OIL } from './dilute';
import { delEngrAt } from './engr';
import { maybeUnhideAt } from './hide';
import { placeObject, removeFromInventory, stackobj } from './items';
import { LEASH, leashMon, oUnleash } from './leashstate';
import { isIce } from './liquid';
import { isOrganic, objResists } from './material';
import { buryBilling } from './shk';

/** ref: src/timeout.c timeout_funcs[] ROT_ORGANIC */
export const ROT_ORGANIC = 'nh:rot_organic';

const ROCK = 'nh:rock';

/** Takes the object off its square, carrier or container (obj_extract_self()). */
function extractSelf(ctx: Ctx, obj: Entity): void {
  const it = obj.c.item;
  if (!it) return;
  delete obj.c.pos;
  if (it.carriedBy !== null) removeFromInventory(ctx, obj.id);
  if (it.containedIn !== undefined) takeOut(ctx.state, obj.id);
  extractBuried(ctx, obj.id);
}

/**
 * Buries the object where it lies (or at `at`, for a container's contents: C's ox, oy):
 * 'kept' when it resists (the Amulet, the invocation items, a Rider's corpse:
 * `obj_resists(otmp, 0, 0)`, which draws); a leash comes off its pet, a lit lamp goes out (not
 * burning oil); a rock (not under ice) or a boulder merges into the burying material ('gone');
 * anything else is buried ('buried'), organic objects (potions under ice) starting to rot
 * (`250 + rnd(250)` turns, `rnd(250)` under ice) unless `obj_resists(otmp, 5, 95)`. Corpses
 * keep their own timers. Her attached ball: she is unpunished and tethered to it for
 * `rn1(50, 20)` turns, "The iron ball gets buried!"; the chain (gone with the unpunishment, or
 * attached to a ball that is not buried) stays. ref: src/dig.c bury_an_obj()
 */
export function buryAnObj(
  ctx: Ctx,
  obj: Entity,
  at?: { level: LevelId; x: number; y: number },
): 'buried' | 'gone' | 'kept' {
  const it = obj.c.item;
  const where = obj.c.pos ?? at;
  if (!it || !where || !ctx.state.entities[String(obj.id)]) return 'kept';
  if (isUball(ctx.state, obj.id)) {
    unpunishLate(ctx);
    setUtrap(ctx, ctx.rng.rn2(50) + 20, 'buriedball'); // rn1(50, 20)
    ctx.emit({ type: 'msg', key: 'ball.gets_buried' });
  }
  // after unpunish(), or might get deallocated chain
  if (!ctx.state.entities[String(obj.id)] || isUchain(ctx.state, obj.id)) return 'kept';
  // obj_resists(,0,0) prevents Rider corpses from being buried; it also prevents The Amulet
  // and invocation tools from being buried
  if (objResists(ctx, obj, 0, 0)) return 'kept';
  if (obj.def === LEASH && leashMon(ctx, obj.id) !== null) oUnleash(ctx, obj.id);
  if (it.lit && obj.def !== POT_OIL) endBurn(ctx, obj, true);
  extractSelf(ctx, obj);
  const level = ctx.state.levels[where.level];
  const underIce = !!level && isIce(ctx, level, where.x, where.y);
  if ((obj.def === ROCK && !underIce) || obj.def === BOULDER) {
    // merges into burying material; boulder removal is for #wizbury
    ctx.remove(obj.id);
    return 'gone';
  }
  // start a rot on organic material; not corpses -- they are already handled
  if (obj.def !== 'nh:corpse') {
    const od = ctx.defs.object(obj.def);
    if ((underIce ? od.class === 'potion' : isOrganic(od)) && !objResists(ctx, obj, 5, 95))
      ctx.schedule((underIce ? 0 : 250) + ctx.rng.rnd(250), ROT_ORGANIC, { id: obj.id });
  }
  addToBuried(ctx, obj, where.level, where.x, where.y);
  return 'buried';
}

/**
 * Everything on the floor at (x, y) of the hero's level is buried (top of the pile first): in
 * a shop, the hero (not a monster's doing: `monMoving`) owes the keeper for his goods ("You owe
 * Izchak 12 zorkmids for burying merchandise."); the engraving there goes and a monster hiding
 * under the objects comes out. ref: src/dig.c bury_objs()
 */
export function buryObjs(ctx: Ctx, x: number, y: number, monMoving = false): void {
  const levelId = ctx.state.currentLevel;
  const level = ctx.state.levels[levelId];
  if (!level) return;
  const bill = monMoving ? null : buryBilling(ctx, x, y);
  let loss = 0;
  for (const otmp of itemsAt(ctx.defs, ctx.state, levelId, x, y)) {
    if (bill) loss += bill.charge(ctx, otmp);
    buryAnObj(ctx, otmp);
  }
  // don't expect any engravings here, but just in case
  delEngrAt(ctx, level, x, y);
  maybeUnhideAt(ctx, levelId, x, y);
  if (bill && loss) bill.owe(ctx, loss);
}

/**
 * The objects buried at (x, y) of `level` (the hero's by default) come back onto the floor,
 * stacking with what is there; their rot stops, the engraving there goes. The ball she is
 * tethered to comes up as her ball and chain again. The caller converting ice to something else
 * handles the ice's own effects. ref: src/dig.c unearth_objs()
 */
export function unearthObjs(ctx: Ctx, x: number, y: number, levelId?: LevelId): void {
  const lid = levelId ?? ctx.state.currentLevel;
  const level = ctx.state.levels[lid];
  if (!level) return;
  // buried_ball(): only while she is not held by another kind of trap
  const ut = utrap(ctx);
  const bball =
    lid === ctx.state.currentLevel && (!ut || ut.type === 'buriedball')
      ? buriedBallNear(ctx.state, lid, x, y)
      : null;
  for (const otmp of buriedAt(ctx.state, lid, x, y)) {
    if (bball && otmp.id === bball.ball.id && utrap(ctx)?.type === 'buriedball') {
      buriedBallToPunishmentLate(ctx);
      continue;
    }
    extractBuried(ctx, otmp.id);
    stopRotOrganic(ctx, otmp.id);
    placeObject(ctx, otmp.id, lid, x, y);
    stackobj(ctx, otmp.id);
  }
  delEngrAt(ctx, level, x, y);
}

/** stop_timer(ROT_ORGANIC, obj). */
function stopRotOrganic(ctx: Pick<Ctx, 'state'>, id: number): void {
  const i = ctx.state.timers.findIndex(
    (t) => t.kind === ROT_ORGANIC && (t.data as { id?: unknown } | null)?.id === id,
  );
  if (i >= 0) ctx.state.timers.splice(i, 1);
}

/**
 * A buried organic object has rotted away; a container's contents are buried in its place
 * first (and may rot in turn). ref: src/dig.c rot_organic()
 */
function rotOrganic(ctx: Ctx, data: Json): void {
  const id = (data as { id?: unknown } | null)?.id;
  if (typeof id !== 'number') return;
  const obj = ctx.state.entities[String(id)];
  const loc = obj ? buriedLoc(ctx.state, id) : null;
  if (!obj || !loc) return; // unearthed (its timer stopped) or gone
  // everything which can be held in a container can also be buried, so bury_an_obj()'s
  // obj_extract_self() ensures that the contents eventually run out
  for (let inner = contents(ctx.state, id); inner.length > 0; inner = contents(ctx.state, id)) {
    const first = inner[0] as Entity;
    if (buryAnObj(ctx, first, loc) === 'kept') {
      // a resisting object stays in the container (C's loop would never end: no such
      // object fits in one)
      takeOut(ctx.state, first.id);
      addToBuried(ctx, first, loc.level, loc.x, loc.y);
    }
  }
  extractBuried(ctx, id);
  ctx.remove(id);
}

/** Registers the rot timer of buried objects. */
export function registerBury(api: ModApi): void {
  api.defineTimer({ id: ROT_ORGANIC, fire: rotOrganic });
}
