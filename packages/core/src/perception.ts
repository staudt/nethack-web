// The hero's perception beyond plain sight, from the registered PerceptionDefs.
// ref: src/display.c, src/vision.c (Blind, sensemon(), Hallucination)
import type { DefId, LevelId, Msg } from './types/common';
import type { Entity } from './types/entity';
import type { CellOverlay, LightSource, Registry, SelfView } from './types/mod';
import type { GameState } from './types/state';
import { inBounds } from './util';
import { MAX_LIGHT_RADIUS } from './vision';

/** True when some perception def blinds the hero. */
export function heroBlind(registry: Registry, state: Readonly<GameState>): boolean {
  return registry.perceptions.some((p) => p.blind?.(state, registry) === true);
}

/** True when some perception def lets the hero sense this monster without seeing it. */
export function senses(registry: Registry, state: Readonly<GameState>, mon: Entity): boolean {
  return registry.perceptions.some((p) => p.senses?.(state, registry, mon) === true);
}

/** True when some perception def hides this monster from sight (invisible). ref: mon_visible() */
export function hides(registry: Registry, state: Readonly<GameState>, mon: Entity): boolean {
  return registry.perceptions.some((p) => p.hides?.(state, registry, mon) === true);
}

/**
 * Whether the hero perceives this monster, given whether its cell is visible: seen on a visible
 * cell unless hidden, or sensed anywhere (`senses` overrides `hides`).
 * ref: src/display.c newsym() see_it (mon_visible() || tp_sensemon() || warned)
 */
export function perceivesMonster(
  registry: Registry,
  state: Readonly<GameState>,
  mon: Entity,
  cellVisible: boolean,
): boolean {
  if (cellVisible && !hides(registry, state, mon)) return true;
  return senses(registry, state, mon);
}

/** How the hero is shown: the first non-null `self` answer, else null. ref: display_self() */
export function selfView(registry: Registry, state: Readonly<GameState>): SelfView | null {
  for (const p of registry.perceptions) {
    const v = p.self?.(state, registry);
    if (v !== null && v !== undefined) return v;
  }
  return null;
}

/** The id to show for a creature or floor object: the first perception override, else `fallback`. */
export function shownAs(
  registry: Registry,
  state: Readonly<GameState>,
  e: Entity,
  fallback: DefId,
): DefId {
  for (const p of registry.perceptions) {
    const id = p.shownAs?.(state, registry, e);
    if (id !== null && id !== undefined) return id;
  }
  return fallback;
}

/**
 * m32: the hero's description of a creature shown as itself, or of herself: the first non-null
 * `lookAt` answer, else null. ref: src/pager.c look_at_monster(), self_lookat()
 */
export function lookAt(registry: Registry, state: Readonly<GameState>, e: Entity): Msg | null {
  for (const p of registry.perceptions) {
    const m = p.lookAt?.(state, registry, e);
    if (m !== null && m !== undefined) return m;
  }
  return null;
}

/**
 * Light sources on the hero's current level from every perception def, in def order.
 * ref: src/light.c do_light_sources()
 */
export function heroLights(registry: Registry, state: Readonly<GameState>): LightSource[] {
  const out: LightSource[] = [];
  for (const p of registry.perceptions) {
    for (const l of p.lights?.(state, registry) ?? []) {
      if (l.level === state.currentLevel) out.push(l);
    }
  }
  return out;
}

/**
 * The cell overlays of `level` from every perception def, by cell: the first def's overlay on a
 * cell gives its id; the cell is opaque when any overlay on it is. Throws when an id is not an
 * AppearanceDef or a cell is not on the level (a mod bug). ref: src/region.c visible_region_at()
 */
export function heroOverlays(
  registry: Registry,
  state: Readonly<GameState>,
  level: LevelId,
): Map<number, CellOverlay> {
  const out = new Map<number, CellOverlay>();
  const lv = state.levels[level];
  if (!lv) return out;
  const n = lv.width * lv.height;
  for (const p of registry.perceptions) {
    if (!p.overlays) continue;
    for (const o of p.overlays(state, registry, level)) {
      if (!registry.isAppearance(o.id))
        throw new Error(`Perception '${p.id}': overlay id '${o.id}' is not an AppearanceDef`);
      if (!Number.isInteger(o.cell) || o.cell < 0 || o.cell >= n)
        throw new Error(`Perception '${p.id}': overlay cell ${o.cell} is not on level '${level}'`);
      const old = out.get(o.cell);
      if (!old) out.set(o.cell, o.opaque ? { cell: o.cell, id: o.id, opaque: true } : o);
      else if (o.opaque && !old.opaque) out.set(o.cell, { ...old, opaque: true });
    }
  }
  return out;
}

/**
 * The hero's X-ray range: the largest `xray` answer, clamped to 0..15 (0: none).
 * ref: src/vision.c vision_recalc() u.xray_range
 */
export function heroXray(registry: Registry, state: Readonly<GameState>): number {
  let r = 0;
  for (const p of registry.perceptions) {
    const v = p.xray?.(state, registry);
    if (v !== undefined && Number.isFinite(v)) r = Math.max(r, Math.trunc(v));
  }
  return Math.min(r, MAX_LIGHT_RADIUS);
}

/**
 * Whether a monster on a visible cell with an overlay is shown over it: when sensed (not only
 * seen), or when seen (not hidden, not disguised as an object or furniture) within the hero's
 * X-ray range, at least next to her (`distu <= r * (r + 1)`, r = max(xray, 1)). `dist2` is the
 * squared distance from the hero. ref: src/display.c mon_overrides_region()
 */
export function monOverridesOverlay(
  registry: Registry,
  state: Readonly<GameState>,
  mon: Entity,
  dist2: number,
  xray: number,
): boolean {
  if (senses(registry, state, mon)) return true;
  if (hides(registry, state, mon)) return false;
  // a mimic posing as an object or furniture: M_AP_OBJECT, M_AP_FURNITURE
  if (!registry.isMonster(shownAs(registry, state, mon, mon.def))) return false;
  const r = Math.max(xray, 1);
  return dist2 <= r * (r + 1);
}

/**
 * Whether the view shows this monster: `perceivesMonster()`, and on a visible cell under an
 * overlay only when it overrides the overlay (`monOverridesOverlay()`). Content's own "can she
 * see it" questions keep using `perceivesMonster()`: in C a monster in a gas cloud is still
 * canseemon(), only its glyph is covered. ref: src/display.c newsym()
 */
export function showsMonster(
  registry: Registry,
  state: Readonly<GameState>,
  mon: Entity,
  cellVisible: boolean,
  overlaid: boolean,
  xray: number,
): boolean {
  if (!perceivesMonster(registry, state, mon, cellVisible)) return false;
  if (!cellVisible || !overlaid) return true;
  const hp = state.entities[String(state.playerId)]?.c.pos;
  const mp = mon.c.pos;
  if (!hp || !mp) return false;
  const dist2 = (hp.x - mp.x) ** 2 + (hp.y - mp.y) ** 2;
  return monOverridesOverlay(registry, state, mon, dist2, xray);
}

/**
 * The cells the hero's sight is confined to (`PerceptionDef.confine`: C's Underwater): the first
 * non-null answer as sorted, distinct cell indices of her current level (positions off the level
 * dropped), or null when no def confines her. ref: src/vision.c vision_recalc() (Underwater)
 */
export function heroConfine(registry: Registry, state: Readonly<GameState>): number[] | null {
  for (const p of registry.perceptions) {
    const cells = p.confine?.(state, registry);
    if (cells === null || cells === undefined) continue;
    const lv = state.levels[state.currentLevel];
    if (!lv) return [];
    const out = new Set<number>();
    for (const c of cells)
      if (Number.isInteger(c.x) && Number.isInteger(c.y) && inBounds(lv, c.x, c.y))
        out.add(c.y * lv.width + c.x);
    return [...out].sort((a, b) => a - b);
  }
  return null;
}

/**
 * The cells the view may show while the hero's sight is confined: the confined cells and her
 * own; null when she is not confined (every cell). Everything else is drawn blank, with its
 * memory kept. `cells` is `heroConfine()`'s answer when the caller has it. ref: src/display.c under_water(), newsym() (the Underwater test)
 */
export function heroWindow(
  registry: Registry,
  state: Readonly<GameState>,
  cells: readonly number[] | null = heroConfine(registry, state),
): Set<number> | null {
  if (cells === null) return null;
  const out = new Set(cells);
  const lv = state.levels[state.currentLevel];
  const hp = state.entities[String(state.playerId)]?.c.pos;
  if (lv && hp && hp.level === lv.id && inBounds(lv, hp.x, hp.y)) out.add(hp.y * lv.width + hp.x);
  return out;
}
