// Globs (C's `obj->globby`): what gray oozes, brown and black puddings and green slimes leave
// instead of a corpse. A glob always has quantity 1; its size is its weight (`obj->owt`), which
// grows when globs coalesce and shrinks by one every ~25 turns (`nh:shrink_glob`). The core item
// has no weight field, so the weight lives in `modData.nh.globOwt` by item id (as poisonstate.ts
// keeps `opoisoned`); a bones file carries it (bonestab.ts `entity`). A leaf (core only) so that
// items.ts, objnam.ts, price.ts and eat.ts can read it; glob.ts holds the melding and the timer.
// ref: include/obj.h globby, Is_pudding(); src/mkobj.c start_glob_timeout()
import type { Ctx, DefId, Entity, EntityId, GameState, Json } from '@nh/core';

/** The glob objects, in the pudding monsters' order. ref: include/objects.h GLOB_OF_GRAY_OOZE.. */
export const GLOBS: readonly DefId[] = [
  'nh:glob_of_gray_ooze',
  'nh:glob_of_brown_pudding',
  'nh:glob_of_green_slime',
  'nh:glob_of_black_pudding',
];
/** The monsters that leave them. ref: include/monsters.h PM_GRAY_OOZE..PM_BLACK_PUDDING */
export const PUDDINGS: readonly DefId[] = [
  'nh:gray_ooze',
  'nh:brown_pudding',
  'nh:green_slime',
  'nh:black_pudding',
];
export const GLOB_OF_GREEN_SLIME: DefId = 'nh:glob_of_green_slime';
/** The shrink timer's kind (`{ id }`). ref: src/timeout.c SHRINK_GLOB */
export const SHRINK_GLOB: DefId = 'nh:shrink_glob';

/** ref: include/obj.h Is_pudding() (C's obj->globby is set for exactly these) */
export const isGlob = (def: DefId): boolean => GLOBS.includes(def);

/** The glob a pudding leaves, or null. ref: src/mon.c make_corpse() */
export function globOf(mon: DefId): DefId | null {
  const i = PUDDINGS.indexOf(mon);
  return i < 0 ? null : (GLOBS[i] ?? null);
}

/** The pudding a glob came from (C's `glob->corpsenm`). ref: src/mkobj.c mksobj_init() */
export function puddingOf(glob: DefId): DefId | null {
  const i = GLOBS.indexOf(glob);
  return i < 0 ? null : (PUDDINGS[i] ?? null);
}

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A glob's weight as recorded (obj->owt), or null when the table has none. */
export function globOwtOf(state: Readonly<GameState>, id: EntityId): number | null {
  const nh = state.modData['nh'];
  const t = isObj(nh) ? nh['globOwt'] : undefined;
  const v = isObj(t) ? t[String(id)] : undefined;
  return typeof v === 'number' ? v : null;
}

/** A glob's weight: the table's, else a fresh glob's (`base`, the object's oc_weight). */
export const globOwt = (state: Readonly<GameState>, item: Entity, base: number): number =>
  globOwtOf(state, item.id) ?? base;

/** Records a glob's weight; `null` drops the entry (the glob is gone). */
export function setGlobOwt(ctx: Pick<Ctx, 'state'>, id: EntityId, owt: number | null): void {
  let nh = ctx.state.modData['nh'];
  if (owt === null) {
    const t = isObj(nh) ? nh['globOwt'] : undefined;
    if (!isObj(nh) || !isObj(t) || t[String(id)] === undefined) return;
    delete t[String(id)];
    if (Object.keys(t).length === 0) delete nh['globOwt'];
    return;
  }
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  let t = nh['globOwt'];
  if (!isObj(t)) {
    t = {};
    nh['globOwt'] = t;
  }
  t[String(id)] = owt;
}

const isShrinkOf = (t: { kind: DefId; data: Json }, id: EntityId): boolean =>
  t.kind === SHRINK_GLOB && (t.data as { id?: unknown } | null)?.id === id;

/**
 * Stops a glob's shrink timer; returns the turns it had left (0 when none ran).
 * ref: src/timeout.c stop_timer(SHRINK_GLOB, ...)
 */
export function stopGlobTimer(ctx: Pick<Ctx, 'state'>, id: EntityId): number {
  const t = ctx.state.timers.find((x) => isShrinkOf(x, id));
  if (!t) return 0;
  ctx.state.timers = ctx.state.timers.filter((x) => !isShrinkOf(x, id));
  return Math.max(t.at - ctx.state.turn, 0);
}

/**
 * Schedules the timer that shrinks a glob by one unit of weight: in `when` turns, or 23..27 for
 * 0 (a new glob weighs 20 and so lasts about 500 turns, twice an average corpse). A running one
 * is replaced. ref: src/mkobj.c start_glob_timeout()
 */
export function startGlobTimeout(
  ctx: Pick<Ctx, 'state' | 'rng' | 'schedule'>,
  id: EntityId,
  when = 0,
): void {
  // sanity precaution
  stopGlobTimer(ctx, id);
  // caller usually passes 0; should never be negative
  if (when < 1) when = 25 + ctx.rng.rn2(5) - 2; // 25+[0..4]-2 => 23..27, avg 25
  ctx.schedule(when, SHRINK_GLOB, { id });
}
