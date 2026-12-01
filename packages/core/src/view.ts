import { inventoryOf, isItem, itemShownId, topObjectEntities } from './objects';
import { registeredLevelDef } from './leveldefs';
import { isMarker } from './memory';
import { heroOverlays, heroWindow, heroXray, selfView, shownAs, showsMonster } from './perception';
import { getLevel, getPlayer } from './state';
import type { DefId, Glyph } from './types/common';
import type { Registry, SymsetDef } from './types/mod';
import type { GameState } from './types/state';
import type {
  Status,
  ViewCell,
  ViewDelta,
  ViewEntity,
  ViewItem,
  ViewSnapshot,
  ViewUpdate,
} from './types/view';
import { coversObjects } from './traps';
import { sortedIds } from './util';

/** Bottom-line values (ref: src/botl.c); absent components are simply left out. */
function statusOf(registry: Registry, state: GameState, depth: number): Status {
  const c = getPlayer(state).c;
  const status: Status = { dlvl: depth, turn: state.turn };
  // "Brunhilde the Stripling" and the stone: the player's name, as typed (the ui capitalises it
  // as do_statusline1() does). ref: src/botl.c do_statusline1() plname
  if (c.player?.name !== undefined) status['name'] = c.player.name;
  if (c.hp) Object.assign(status, { hp: c.hp.cur, hpmax: c.hp.max });
  if (c.experience) Object.assign(status, { xl: c.experience.level, xp: c.experience.points });
  if (c.attributes) Object.assign(status, c.attributes);
  if (state.gameOver) {
    const g = state.gameOver;
    Object.assign(status, {
      dead: g.kind,
      killer: g.killer,
      endTurn: g.turn,
      endDepth: g.depth,
      endLevel: g.level,
    });
  }
  for (const d of registry.statuses) {
    const v = d.value(state, registry);
    if (v === null) delete status[d.field];
    else status[d.field] = v;
  }
  return status;
}

/**
 * A legend entry drawn through a symbol set: its own character for the id, else its class's for
 * an object or a (non-marker) appearance, else the def's; the set's colour, else the def's.
 * ref: src/symbols.c assign_graphics(ROGUESET); src/display.c reset_glyphmap() (GMAP_ROGUELEVEL
 * without rogue colour: NO_COLOR for every glyph)
 */
function symsetGlyph(registry: Registry, set: SymsetDef, id: DefId, g: Glyph): Glyph {
  let ch = set.glyphs?.[id];
  if (ch === undefined && set.classes) {
    const cls = registry.isObject(id)
      ? registry.object(id).class
      : registry.isAppearance(id) && registry.appearance(id).marker !== true
        ? registry.appearance(id).class
        : undefined;
    if (cls !== undefined) ch = set.classes[cls];
  }
  return { ch: ch ?? g.ch, fg: set.fg ?? g.fg };
}

/** Builds the full player-facing view of the game. Never exposes unseen state. */
export function buildSnapshot(registry: Registry, state: GameState): ViewSnapshot {
  const level = getLevel(state);
  const player = getPlayer(state);
  const pos = player.c.pos;
  if (!pos) throw new Error('Player has no position');

  const glyphs: [DefId, Glyph][] = [
    ...registry.terrains.map((t): [DefId, Glyph] => [t.id, t.glyph]),
    ...registry.roles.map((r): [DefId, Glyph] => [r.id, r.glyph]),
    ...registry.monsters.map((m): [DefId, Glyph] => [m.id, m.glyph]),
    ...registry.objects.map((o): [DefId, Glyph] => [o.id, o.glyph]),
    ...registry.appearances.map((a): [DefId, Glyph] => [a.id, a.glyph]),
    ...registry.traps.map((t): [DefId, Glyph] => [t.id, t.glyph]),
  ];
  glyphs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const symsetId = registeredLevelDef(registry, level.def)?.symset;
  const symset = symsetId !== undefined ? registry.symset(symsetId) : undefined;
  const legend: Record<DefId, Glyph> = {};
  for (const [id, g] of glyphs)
    legend[id] = symset ? symsetGlyph(registry, symset, id, g) : { ch: g.ch, fg: g.fg };

  // Clients see hidden terrain as what it looks like.
  const shown = level.palette.map((id) => registry.terrain(id).looksLike ?? id);
  const memory = state.memory[level.id];
  const visible = state.visible;
  const n = level.width * level.height;
  const liveObjects = topObjectEntities(registry, state, level);
  const objMemory = state.objectMemory[level.id];
  const monMemory = state.monsterMemory[level.id];
  // ref: src/display.c map_trap(): a seen trap stays on the map, under any object
  const traps = new Map<number, DefId>();
  for (const t of level.traps) if (t.seen) traps.set(t.y * level.width + t.x, t.def);
  // ref: src/display.c newsym(): a visible region hides what lies under it (show_region()) and
  // every monster that does not override it (mon_overrides_region()); `r` is drawn over the
  // terrain, objects and traps, under markers and creatures
  const overlays = heroOverlays(registry, state, level.id);
  const xray = heroXray(registry, state);
  const isVis = new Set(visible);
  // ref: src/display.c under_water(), docrt(): while her sight is confined (Underwater) the map
  // is cleared (cls()) but for the confined cells and her own; memory is kept for her return
  const viewable = heroWindow(registry, state);
  const self = selfView(registry, state);
  const entities: ViewEntity[] = [];
  const shownMon = new Set<number>();
  for (const id of sortedIds(state)) {
    const e = state.entities[String(id)];
    const p = e?.c.pos;
    if (!e || !p || p.level !== level.id || isItem(registry, e)) continue;
    if (e.id === state.playerId) {
      // ref: src/display.c display_self(): her form's glyph; `unseen` when she can't spot herself
      const ve: ViewEntity = { id: e.id, g: self?.g ?? e.def, x: p.x, y: p.y };
      if (self?.unseen) ve.unseen = true;
      entities.push(ve);
      continue;
    }
    const i = p.y * level.width + p.x;
    if (viewable && !viewable.has(i)) continue;
    if (!showsMonster(registry, state, e, isVis.has(i), overlays.has(i), xray)) continue;
    const ve: ViewEntity = { id: e.id, g: shownAs(registry, state, e, e.def), x: p.x, y: p.y };
    if ((e.c.monster?.tame ?? 0) > 0) ve.tame = true;
    entities.push(ve);
    shownMon.add(i);
  }

  const cells: ViewCell[] = new Array<ViewCell>(n);
  let vp = 0;
  for (let i = 0; i < n; i++) {
    while (vp < visible.length && (visible[vp] as number) < i) vp++;
    const v = vp < visible.length && visible[vp] === i;
    if (viewable && !viewable.has(i)) {
      cells[i] = { g: null, v: false };
      continue;
    }
    const m = memory?.[i] ?? -1;
    const cell: ViewCell = { g: m >= 0 ? (shown[m] ?? null) : null, v };
    const ov = v ? overlays.get(i) : undefined;
    if (ov) cell.r = ov.id;
    // under an overlay nothing is mapped: the cell keeps what she remembers there
    const seen = v && (!ov || shownMon.has(i));
    // ref: src/display.c covers_objects(), covers_traps(): nothing in a liquid shows
    const covered = coversObjects(registry, level, i);
    const live = seen && !covered ? liveObjects.get(i) : undefined;
    const o = live
      ? shownAs(registry, state, live, itemShownId(registry, state, live))
      : seen || covered
        ? undefined
        : objMemory?.[String(i)];
    if (o !== undefined) cell.o = o;
    // a remembered monster only out of view; a marker (`I`) on any cell
    const mm = monMemory?.[String(i)];
    if (mm !== undefined && (!v || isMarker(registry, mm))) cell.m = mm;
    const t = covered ? undefined : traps.get(i);
    if (t !== undefined) cell.t = t;
    cells[i] = cell;
  }

  return {
    kind: 'full',
    levelId: level.id,
    width: level.width,
    height: level.height,
    legend,
    ...(symsetId !== undefined ? { symset: symsetId } : {}),
    cells,
    entities,
    player: { id: player.id, x: pos.x, y: pos.y },
    turn: state.turn,
    status: statusOf(registry, state, level.depth),
    inventory: inventoryOf(state, player.id).map((e): ViewItem => {
      const item = e.c.item;
      return {
        id: e.id,
        letter: item?.letter ?? null,
        g: itemShownId(registry, state, e),
        cls: registry.object(e.def).class,
        name: registry.itemName(state, e),
        equipped: item?.equipped ?? null,
      };
    }),
  };
}

/** A delta when the level shape (and symbol set) is unchanged, otherwise the full snapshot. */
export function diffSnapshot(prev: ViewSnapshot, next: ViewSnapshot): ViewUpdate {
  if (
    prev.levelId !== next.levelId ||
    prev.width !== next.width ||
    prev.height !== next.height ||
    prev.symset !== next.symset
  )
    return next;
  const cells: [number, ViewCell][] = [];
  for (let i = 0; i < next.cells.length; i++) {
    const a = prev.cells[i] as ViewCell;
    const b = next.cells[i] as ViewCell;
    if (a.g !== b.g || a.v !== b.v || a.o !== b.o || a.m !== b.m || a.t !== b.t || a.r !== b.r)
      cells.push([i, b]);
  }
  const delta: ViewDelta = {
    kind: 'delta',
    turn: next.turn,
    cells,
    entities: next.entities,
    player: next.player,
    status: next.status,
    inventory: next.inventory,
  };
  return delta;
}

/** Pure: returns a new snapshot; does not mutate `prev`. */
export function applyUpdate(prev: ViewSnapshot | null, u: ViewUpdate): ViewSnapshot {
  if (u.kind === 'full') return u;
  if (!prev) throw new Error('Cannot apply a delta without a previous snapshot');
  const cells = prev.cells.slice();
  for (const [i, c] of u.cells) cells[i] = c;
  return {
    ...prev,
    cells,
    entities: u.entities,
    player: u.player,
    status: u.status,
    turn: u.turn,
    inventory: u.inventory,
  };
}
