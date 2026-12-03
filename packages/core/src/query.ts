import type { DefId } from './types/common';
import { cellRules } from './movement';
import { isItem, itemShownId, itemsAt } from './objects';
import {
  heroOverlays,
  heroWindow,
  heroXray,
  lookAt,
  perceivesMonster,
  selfView,
  shownAs,
  showsMonster,
} from './perception';
import { findPath } from './path';
import { optionValue, optionViews } from './options';
import { getLevel, isVisible, playerPos } from './state';
import { coversObjects, trapAt } from './traps';
import type { Pos } from './types/common';
import type { Ctx, Registry } from './types/mod';
import type { CoreQuery, Description, Target } from './types/query';
import type { GameState } from './types/state';
import { cellIndex, inBounds, sortedIds, withIdCache } from './util';
import type { Rng } from './types/rng';

const NO_RNG: Rng = new Proxy({} as Rng, {
  get() {
    throw new Error('Queries must not use the RNG');
  },
});

const shownTerrain = (registry: Registry, id: DefId | undefined): DefId | null =>
  id === undefined ? null : (registry.terrain(id).looksLike ?? id);

const forbidden = (what: string) => (): never => {
  throw new Error(`offer() must not ${what}`);
};

/** Read-only queries, answered from player knowledge (memory + current vision). */
export function createQuery(registry: Registry, state: GameState): CoreQuery {
  /** An entity target the hero may ask about: a creature on her level she sees or senses. */
  const entityShown = (id: number): boolean => {
    const e = state.entities[String(id)];
    const p = e?.c.pos;
    if (!e || isItem(registry, e)) return true; // items and unknown ids: the offers decide
    if (!p || p.level !== state.currentLevel) return false;
    const level = getLevel(state);
    // her sight confined (Underwater): nothing outside the confined cells is shown
    if (heroWindow(registry, state)?.has(cellIndex(level, p.x, p.y)) === false) return false;
    return perceivesMonster(registry, state, e, isVisible(state, cellIndex(level, p.x, p.y)));
  };

  const query: CoreQuery = {
    describe(pos: Pos): Description {
      const level = getLevel(state);
      const none: Description = {
        terrain: null,
        remembered: false,
        visible: false,
        entities: [],
        objects: [],
        trap: null,
      };
      if (!inBounds(level, pos.x, pos.y)) return none;
      const i = cellIndex(level, pos.x, pos.y);
      // ref: src/display.c under_water(): while her sight is confined (Underwater) every other
      // cell is blank on the map, so there is nothing to describe there
      if (heroWindow(registry, state)?.has(i) === false) return none;
      const mem = state.memory[level.id]?.[i] ?? -1;
      const visible = isVisible(state, i);
      // ref: src/display.c newsym(), src/pager.c lookat(): a visible region is what she sees
      // there ("gas cloud"), over all but the monsters that override it
      const overlay = visible ? heroOverlays(registry, state, level.id).get(i) : undefined;
      const xray = overlay ? heroXray(registry, state) : 0;
      // Creatures are listed when seen or sensed (telepathy); perception may disguise them.
      const entities = sortedIds(state).flatMap((id) => {
        const e = state.entities[String(id)];
        const p = e?.c.pos;
        if (!e || !p || p.level !== level.id || p.x !== pos.x || p.y !== pos.y) return [];
        if (isItem(registry, e)) return [];
        // m32: the far look's words for a creature shown as itself (never a disguise) and for
        // the hero (ref: src/pager.c lookat())
        if (id === state.playerId) {
          const name = lookAt(registry, state, e);
          const def = selfView(registry, state)?.g ?? e.def;
          return [name ? { id: e.id, def, name } : { id: e.id, def }];
        }
        if (!showsMonster(registry, state, e, visible, overlay !== undefined, xray)) return [];
        const def = shownAs(registry, state, e, e.def);
        const name = def === e.def ? lookAt(registry, state, e) : null;
        return [name ? { id: e.id, def, name } : { id: e.id, def }];
      });
      // under an overlay nothing is mapped unless a monster shows over it
      const seen = visible && (!overlay || entities.some((e) => e.id !== state.playerId));
      // ref: src/display.c covers_objects(), covers_traps(): nothing in a liquid shows
      const covered = coversObjects(registry, level, i);
      const objects =
        seen && !covered
          ? itemsAt(registry, state, level.id, pos.x, pos.y).map((e) => ({
              id: e.id,
              def: shownAs(registry, state, e, itemShownId(registry, state, e)),
              name: registry.itemName(state, e),
            }))
          : [];
      return {
        terrain: mem >= 0 ? shownTerrain(registry, level.palette[mem]) : null,
        remembered: mem >= 0,
        visible,
        entities,
        objects,
        trap: covered ? null : (query.trapAt(level.id, pos)?.def ?? null),
        ...(overlay ? { overlay: overlay.id } : {}),
      };
    },

    actionsFor(target: Target) {
      const t: Target =
        target.kind === 'entity' && target.id === state.playerId ? { kind: 'self' } : target;
      const ctx: Ctx = {
        state,
        rng: NO_RNG,
        cosmetic: NO_RNG,
        defs: registry,
        query,
        emit: forbidden('emit events'),
        schedule: forbidden('schedule timers'),
        spawn: forbidden('spawn entities'),
        remove: forbidden('remove entities'),
        goToLevel: forbidden('change level'),
        placeTrap: forbidden('place traps'),
        removeTrap: forbidden('remove traps'),
        ask: forbidden('ask prompts'),
        interrupt: forbidden('interrupt'),
        multi: () => state.occupation?.count ?? 0,
        endGame: forbidden('end the game'),
        loadBones: forbidden('load bones'),
        saveBones: forbidden('save bones'),
        option: (id) => optionValue(registry, state, id),
        setOption: forbidden('set options'),
      };
      if (state.gameOver || state.pendingPrompt) return [];
      if (t.kind === 'item' && state.entities[String(t.id)]?.c.item?.carriedBy !== state.playerId)
        return [];
      // ref: src/display.h canspotmon(): no offers about a creature the hero neither sees nor senses
      if (t.kind === 'entity' && !entityShown(t.id)) return [];
      // a stable sort: equal priorities keep registration order; offers change nothing, so
      // sortedIds() is cached across them (util.ts IdCache)
      return withIdCache(() =>
        registry.actions
          .flatMap((def) => def.offer(ctx, t).map((o) => ({ ...o, source: def.mod })))
          .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)),
      );
    },

    pathTo(pos: Pos) {
      const level = getLevel(state);
      const memory = state.memory[level.id];
      if (!memory) return null;
      return findPath(level, cellRules(level, registry), memory, playerPos(state), pos);
    },

    trapAt(id, pos) {
      const level = state.levels[id];
      const t = level ? trapAt(level, pos.x, pos.y) : undefined;
      return t?.seen ? t : null;
    },

    options: () => optionViews(registry, state),
  };
  return query;
}
