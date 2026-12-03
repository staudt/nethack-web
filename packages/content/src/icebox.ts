// The ice box: what lies inside does not age, so a corpse there neither rots nor revives until it
// is taken out. While inside, an object's `age` holds its actual age (turns since it was made)
// rather than the turn it was made; taking it out turns that back into a (later) turn and starts
// a corpse's timers again.
// ref: src/pickup.c in_container() (Icebox), removed_from_icebox(); src/mkobj.c mkbox_cnts()
// ICE_BOX; include/obj.h age_is_relative()
//
// Not ported: peek_at_iced_corpse_age() (nothing in the port reads the age of an object that is
// still inside: pets, eating and sacrifice only see floor and carried corpses).
import type { Ctx, DefId, Entity, EntityId } from '@nh/core';
import { startCorpseTimeout } from './corpses';
import { uncancelMtraits } from './omonst';
import { isGlob, startGlobTimeout, stopGlobTimer } from './globstate';

export const ICE_BOX: DefId = 'nh:ice_box';
const CORPSE: DefId = 'nh:corpse';

/**
 * Object ages that count fuel left, not the turn made: not moved onto another clock (bones) nor
 * frozen in an ice box. ref: include/obj.h age_is_relative()
 */
const RELATIVE_AGE: ReadonlySet<DefId> = new Set<DefId>([
  'nh:brass_lantern',
  'nh:oil_lamp',
  'nh:candelabrum_of_invocation',
  'nh:tallow_candle',
  'nh:wax_candle',
  'nh:potion_of_oil',
]);

/** ref: include/obj.h age_is_relative() */
export const ageIsRelative = (def: DefId): boolean => RELATIVE_AGE.has(def);

/** The timers an ice box stops: `stop_timer(ROT_CORPSE)` and `stop_timer(REVIVE_MON)`. */
const ICED_TIMERS: readonly string[] = ['nh:rot_corpse', 'nh:revive_mon'];

/** ref: src/timeout.c stop_timer() for a corpse's rot and revive timers */
export function stopCorpseTimers(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  ctx.state.timers = ctx.state.timers.filter(
    (t) => !(ICED_TIMERS.includes(t.kind) && (t.data as { id?: unknown } | null)?.id === id),
  );
}

/**
 * An object goes into an ice box: its age becomes its actual age; a corpse's rot and revive
 * timers stop, as does a glob's shrinking. ref: src/pickup.c in_container() `if (Icebox && !age_is_relative(obj))`
 */
export function intoIcebox(ctx: Pick<Ctx, 'state'>, obj: Entity): void {
  const it = obj.c.item;
  if (!it || ageIsRelative(obj.def)) return;
  it.age = ctx.state.turn - (it.age ?? 0); // actual age
  // stop any corpse timeouts when frozen
  if (obj.def === CORPSE) {
    stopCorpseTimers(ctx, obj.id);
    // if this is the corpse of a cancelled ice troll, uncancel it
    if (it.corpseOf === 'nh:ice_troll') uncancelMtraits(ctx, obj.id);
  }
  // a glob stops shrinking
  else if (isGlob(obj.def)) stopGlobTimer(ctx, obj.id);
}

/**
 * An object comes out of an ice box: its age is a turn again (as old as when it went in), and a
 * corpse starts its rot (or revive) timer anew, a glob its shrinking. ref: src/pickup.c removed_from_icebox()
 */
export function removedFromIcebox(
  ctx: Pick<Ctx, 'state' | 'rng' | 'schedule' | 'defs'>,
  obj: Entity,
): void {
  const it = obj.c.item;
  if (!it || ageIsRelative(obj.def)) return;
  it.age = ctx.state.turn - (it.age ?? 0);
  // C marks every corpse but an ice troll's `norevive` here, so another troll's corpse rots
  // away; `norevive` is not kept (corpses.ts startCorpseTimeout()): any troll may revive
  // (DEVIATIONS "Containers")
  if (obj.def === CORPSE) startCorpseTimeout(ctx, obj.id);
  // non-frozen globs gradually shrink away to nothing
  else if (isGlob(obj.def)) startGlobTimeout(ctx, obj.id, 0);
}
