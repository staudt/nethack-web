import {
  depthOf,
  dungeonLayout,
  levelIdFor,
  levelStairs,
  rollDungeons,
  specialLevelAt,
  rootDungeon,
} from './dungeon';
import {
  buildLevel,
  generateLevel,
  levelDefRectClamped,
  VANILLA_TERRAIN,
  type GenOptions,
  type LevelTerrain,
} from './levelgen/index';
import { cellRules } from './movement';
import { allContents, sightBlockers, topObjects } from './objects';
import { createQuery } from './query';
import { loadMods, requireTerrains } from './registry';
import { createRng, newRngStates } from './rng';
import { parseSave, sameMods, serializeSave, SAVE_VERSION } from './save';
import { getLevel, getPlayer, playerPos } from './state';
import { advanceTime } from './turn';
import type { PlayerAction } from './types/action';
import { BONES_FORMAT, type BonesFile, type BonesIO, type BonesSource } from './types/bones';
import type { DefId, Json, Pos } from './types/common';
import { NORMAL_SPEED } from './types/entity';
import type { Character } from './types/entity';
import type { GameEvent } from './types/event';
import type { Level, LevelRef } from './types/level';
import type {
  ActionDef,
  Ctx,
  LevelRect,
  Mod,
  NewLevelAt,
  Registry,
  TeleRegionDef,
} from './types/mod';
import type { Replay } from './types/protocol';
import type { Rng } from './types/rng';
import type { CoreQuery } from './types/query';
import type { GameState, StepResult } from './types/state';
import { DIR_LIST, DIRS, cellIndex, inBounds, sortedIds, withIdCache } from './util';
import { reindex } from './entindex';
import { computeVisible, confinedVisible, newMemory, updateMemory } from './vision';
import {
  heroBlind,
  heroConfine,
  heroLights,
  heroOverlays,
  heroWindow,
  heroXray,
  shownAs,
  showsMonster,
} from './perception';
import { isMarker } from './memory';
import { coversObjects, placeTrapOn, removeTrapOn, trapAt } from './traps';
import { resolveCharacter, welcomeParams } from './character';
import { optionValue, resolveOptions, storeOption } from './options';

export const DEFAULT_WIDTH = 80;
export const DEFAULT_HEIGHT = 21;
/** Upper bound on the moves `stepAll` performs for one multi-turn action. */
export const MAX_REPEAT = 1000;
/** m33: the largest repeat count of a `count` action (C's LARGEST_INT, get_count()'s limit). */
export const MAX_COUNT = 32767;
/** Action types a `count` may not repeat. */
const UNCOUNTED: ReadonlySet<string> = new Set(['count', 'option', 'answer', 'continue']);

export interface NewGameOptions {
  seed: number;
  width?: number;
  height?: number;
  /**
   * The hero's role, race, gender and alignment, and the player's name. What is left out takes
   * the defaults: the first registered role that goes with the rest, then its first race, gender
   * and alignment that make a whole character, and no name (`resolveCharacter()`). An unknown id,
   * a forbidden combination or a bad name throws.
   */
  character?: Partial<Character>;
  /**
   * m33: game options by option id (the device's preferences). The valid ones that differ from
   * the defaults go into `GameState.options` before the `newGame` hooks run; an unknown id or a
   * bad value is dropped (`resolveOptions()`).
   */
  options?: Record<DefId, Json>;
}

export interface Engine {
  readonly registry: Registry;
  newGame(opts: NewGameOptions): StepResult;
  /**
   * Mutates `state` in place and returns it in the result. A multi-turn action performs one
   * move; while `continuing`, send `{ type: 'continue' }` for each further move.
   */
  step(state: GameState, action: PlayerAction): StepResult;
  /** `step`, then `continue` until the multi-turn action ends; events are concatenated. */
  stepAll(state: GameState, action: PlayerAction): StepResult;
  query(state: GameState): CoreQuery;
  save(state: GameState, replay: Replay): string;
  load(text: string): { state: GameState; replay: Replay };
}

export interface EngineOptions {
  /** Terrain ids the level generator uses. Defaults to the vanilla `nh:` set. */
  terrain?: LevelTerrain;
  /**
   * m31: where `ctx.loadBones()` finds bones files (the host's pool from the device, or a
   * replay's `bones`). Without one no game ever finds bones (tests, soaks, the golden run).
   */
  bones?: BonesSource;
}

export class UnknownActionError extends Error {
  constructor(action: PlayerAction) {
    super(`No registered action handles ${JSON.stringify(action)}`);
    this.name = 'UnknownActionError';
  }
}

/**
 * A position prompt's answer must be null (cancelled) or `{ x, y }`, integers inside `level`;
 * anything else throws before the handler sees it, and the prompt stays pending.
 */
function checkPosition(level: Level, value: Json): void {
  if (value === null) return;
  const p = value as { x?: unknown; y?: unknown };
  const ok =
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === 2 &&
    Number.isInteger(p.x) &&
    Number.isInteger(p.y) &&
    inBounds(level, p.x as number, p.y as number);
  if (!ok) throw new Error(`A position answer must be null or {x, y} on the level`);
}

/** A JSON deep copy (bones files and the state copy `saveBones()` builds on are JSON-plain). */
const jsonCopy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A bones file this game can load as `key`: the format, this save version, the same mods. */
function usableBones(file: BonesFile | null, key: string, state: GameState): file is BonesFile {
  return (
    typeof file === 'object' &&
    file !== null &&
    file.format === BONES_FORMAT &&
    file.version === SAVE_VERSION &&
    file.key === key &&
    typeof file.turn === 'number' &&
    file.data !== undefined &&
    Array.isArray(file.mods) &&
    sameMods(file.mods, state.mods)
  );
}

export function createEngine(mods: readonly Mod[], opts: EngineOptions = {}): Engine {
  const registry = loadMods(mods);
  const terrain = opts.terrain ?? VANILLA_TERRAIN;
  const bonesSource = opts.bones ?? null;
  requireTerrains(registry, Object.values(terrain), 'levelgen');

  /**
   * New level `ref`: its special level (the hero's role's `roleVariants` when it has some), else
   * its dungeon's `roleFiller` for the hero's role, else its filler LevelDef, else (below the
   * dungeon's `mazeFiller.below`, most of the time) the maze filler, else the rooms-and-corridors
   * generator (with the dungeon's themed rooms, m27).
   */
  const makeLevel = (
    state: GameState,
    rng: Rng,
    ref: LevelRef,
    width: number,
    height: number,
  ): Level => {
    const opts: GenOptions = {
      id: levelIdFor(state, ref),
      depth: depthOf(state, ref),
      ...ref,
      ...levelStairs(state, ref),
      width,
      height,
      terrain,
    };
    const dungeon = registry.dungeon(ref.dungeon);
    // the hero's role: her entity's def (ref: dungeon.c "x-" names with urole.filecode)
    const role = state.entities[String(state.playerId)]?.def;
    const at = specialLevelAt(state, ref);
    const special = at && dungeon.special?.find((s) => s.id === at.id);
    if (special) {
      // ref: src/mkmaze.c makemaz(): "%s-%d" with rnd(sp->rndlevs), before anything else; a
      // level without dungeon.lua's `nlevels` (rndlevs 0) draws nothing
      const byRole =
        role !== undefined && special.roleVariants && Object.hasOwn(special.roleVariants, role)
          ? special.roleVariants[role]
          : undefined;
      const variants = byRole ?? special.variants;
      const n = variants.length;
      const variant = variants[n > 1 ? rng.rnd(n) - 1 : 0] as DefId;
      const level = buildLevel(rng, opts, registry.level(variant));
      if (special.town === true) level.town = true;
      return level;
    }
    // ref: src/mklev.c makelevel(): In_quest(): "%s-fila" above the locate level, else "-filb"
    const rf = dungeon.roleFiller;
    const pair =
      rf && role !== undefined && Object.hasOwn(rf.byRole, role) ? rf.byRole[role] : undefined;
    const split = pair && dungeonLayout(state, ref.dungeon).special.find((s) => s.id === rf?.split);
    if (pair && split)
      return buildLevel(rng, opts, registry.level(ref.dlevel < split.dlevel ? pair[0] : pair[1]));
    if (dungeon.filler !== undefined) return buildLevel(rng, opts, registry.level(dungeon.filler));
    const mazes = dungeon.mazeFiller;
    const below =
      mazes && dungeonLayout(state, ref.dungeon).special.find((s) => s.id === mazes.below);
    // ref: src/mklev.c makelevel(): `rn2(5) && u.uz.dnum == medusa_level.dnum
    // && depth(&u.uz) > depth(&medusa_level)` makes a maze (makemaz(""))
    if (mazes && below && rng.rn2(mazes.roomsOneIn) !== 0 && ref.dlevel > below.dlevel)
      return buildLevel(rng, opts, registry.level(mazes.def));
    // m27: the dungeon's themed rooms, for its rooms-and-corridors levels only (ref: makerooms())
    const themes = dungeon.themeRooms;
    return generateLevel(
      rng,
      themes === undefined
        ? opts
        : { ...opts, themes: { def: registry.themeRooms(themes), state } },
    );
  };

  /** A creature (not an object) stands on x,y, other than `except`. ref: src/mon.c m_at() */
  const occupied = (
    state: GameState,
    level: Level,
    x: number,
    y: number,
    except: number,
  ): boolean =>
    sortedIds(state).some((id) => {
      const e = state.entities[String(id)];
      const p = e?.c.pos;
      return (
        id !== except &&
        !e?.c.item &&
        p !== undefined &&
        p.level === level.id &&
        p.x === x &&
        p.y === y
      );
    });

  /**
   * Nearest passable dry cell to `from` with no creature on it (objects do not count),
   * breadth-first. ref: src/teleport.c enexto(), goodpos() (no water or lava)
   */
  const nearestFree = (state: GameState, level: Level, from: Pos, except: number): Pos | null => {
    const rules = cellRules(level, registry);
    const seen = new Set<number>([cellIndex(level, from.x, from.y)]);
    const queue: Pos[] = [from];
    for (let q = 0; q < queue.length; q++) {
      const p = queue[q] as Pos;
      for (const dir of DIR_LIST) {
        const x = p.x + DIRS[dir].x;
        const y = p.y + DIRS[dir].y;
        const i = cellIndex(level, x, y);
        if (!inBounds(level, x, y) || seen.has(i)) continue;
        seen.add(i);
        const c = level.cells[i] ?? 0;
        if (!rules.passable[c] || rules.liquid[c] !== null) continue;
        if (!occupied(state, level, x, y, except)) return { x, y };
        queue.push({ x, y });
      }
    }
    return null;
  };

  /**
   * m31: the `loadLevel` hooks for the level `ref` about to be made (ref: src/mklev.c mklev():
   * getbones() before makelevel()): the level a hook installed, or null to generate it.
   */
  const supplyLevel = (
    state: GameState,
    ctx: Ctx,
    ref: LevelRef,
    width: number,
    height: number,
  ): Level | null => {
    const hooks = registry.hooks('loadLevel');
    if (hooks.length === 0) return null;
    const at: NewLevelAt = {
      id: levelIdFor(state, ref),
      ref: { dungeon: ref.dungeon, dlevel: ref.dlevel },
      depth: depthOf(state, ref),
      width,
      height,
    };
    const branch = levelStairs(state, ref).branch;
    const box: { level: Level | null } = { level: null };
    const install = (level: Level): Level => {
      if (box.level) throw new Error(`Level '${at.id}' was already installed`);
      if (level.width !== width || level.height !== height)
        throw new RangeError(
          `A ${level.width}x${level.height} level cannot be installed as '${at.id}' (${width}x${height})`,
        );
      // the new game's layout: its id, place and depth, and where its branch stairs lead
      level.id = at.id;
      level.dungeon = ref.dungeon;
      level.dlevel = ref.dlevel;
      level.depth = at.depth;
      if (level.branch && branch) level.branch = { ...level.branch, to: { ...branch.to } };
      state.levels[at.id] = level;
      state.memory[at.id] = newMemory(level);
      box.level = level;
      return level;
    };
    for (const h of hooks) {
      const took = h.fn(ctx, { ...at, ref: { ...at.ref } }, install);
      if (took && !box.level)
        throw new Error(`A loadLevel hook of '${h.mod}' returned true without installing a level`);
      if (took) return box.level;
      if (box.level)
        throw new Error(`A loadLevel hook of '${h.mod}' installed '${at.id}' but returned false`);
    }
    return null;
  };

  const makeCtx = (
    state: GameState,
    events: GameEvent[],
    io: BonesIO,
  ): Ctx & { interrupted: boolean } => {
    const ctx: Ctx & { interrupted: boolean } = {
      state,
      rng: createRng(state.rng.core),
      cosmetic: createRng(state.rng.cosmetic),
      defs: registry,
      query: createQuery(registry, state),
      interrupted: false,
      emit: (e) => void events.push(e),
      schedule(delay, kind, data: Json) {
        if (!Number.isInteger(delay) || delay < 1)
          throw new RangeError('Timer delay must be an integer >= 1');
        if (!registry.hasTimer(kind)) throw new Error(`Unknown timer '${kind}'`);
        const t = { at: state.turn + delay, seq: state.seq++, kind, data };
        const i = state.timers.findIndex((o) => o.at > t.at);
        state.timers.splice(i === -1 ? state.timers.length : i, 0, t);
      },
      spawn(e) {
        const id = state.nextEntityId++;
        state.entities[String(id)] = { ...e, id };
        return id;
      },
      remove(id) {
        if (id === state.playerId) throw new Error('The hero cannot be removed');
        // ref: src/shk.c obfree(): deleting a container deletes its contents
        for (const inner of allContents(state, id)) delete state.entities[String(inner)];
        delete state.entities[String(id)];
      },
      loadBones(key, o) {
        const file = bonesSource?.get(key) ?? null;
        if (!usableBones(file, key, state)) return null;
        const copy = jsonCopy(file);
        io.read.push({ file: copy, keep: o?.keep === true });
        return jsonCopy(copy.data);
      },
      saveBones(key, build, o) {
        // savebones() on a throwaway copy: the dying game's state, RNG and events never see it
        const copy = jsonCopy(state);
        const inner = makeCtx(copy, [], { read: [], made: [] });
        const refuse = (what: string) => (): never => {
          throw new Error(`saveBones() must not ${what}`);
        };
        inner.ask = refuse('ask prompts');
        inner.endGame = refuse('end the game');
        inner.goToLevel = refuse('change level');
        inner.loadBones = refuse('load bones');
        inner.saveBones = refuse('save bones');
        const data = withIdCache(() => build(inner));
        if (data === null) return;
        io.made.push({
          file: {
            format: BONES_FORMAT,
            version: SAVE_VERSION,
            mods: state.mods.map((m) => ({ id: m.id, version: m.version })),
            key,
            turn: state.turn,
            data: jsonCopy(data),
          },
          replace: o?.replace === true,
        });
      },
      goToLevel(to, where) {
        const layout = dungeonLayout(state, to.dungeon);
        if (
          !Number.isInteger(to.dlevel) ||
          to.dlevel < 1 ||
          to.dlevel > (layout.levels ?? Infinity)
        )
          throw new RangeError(`No level ${to.dlevel} in dungeon '${to.dungeon}'`);
        const id = levelIdFor(state, to);
        const current = getLevel(state);
        const fromPos = playerPos(state);
        let level = state.levels[id];
        if (!level) {
          // m31: a mod may supply the level (bones) instead of generating it
          level = supplyLevel(state, ctx, to, current.width, current.height) ?? undefined;
          if (!level) {
            level = makeLevel(state, ctx.rng, to, current.width, current.height);
            state.levels[id] = level;
            state.memory[id] = newMemory(level);
            for (const h of registry.hooks('newLevel')) h.fn(ctx, level);
          }
        }
        // ref: src/do.c goto_level(): `up = depth(newlevel) < depth(&u.uz)`; without stairs
        // (falling, level teleport) or a branch's stairs, u_on_rndspot(up) (u_on_sstairs())
        const up = level.depth < current.depth;
        // ref: src/do.c goto_level(): at_trapdoor/portal, `u_on_newpos(ttrap)` on the made
        // level's portal, else "goto_level: no corresponding portal!" and u_on_rndspot()
        let at: Exclude<typeof where, { trap: DefId }>;
        if (typeof where === 'object' && 'trap' in where) {
          const t = level.traps.find((x) => x.def === where.trap);
          at = t ? { x: t.x, y: t.y } : 'random';
        } else at = where;
        if (typeof at === 'object' && !inBounds(level, at.x, at.y))
          throw new RangeError(`(${at.x},${at.y}) is outside level '${level.id}'`);
        placeHero(
          state,
          level,
          typeof at === 'object'
            ? { x: at.x, y: at.y }
            : at === 'up'
              ? level.up
              : at === 'down'
                ? level.down
                : at === 'branch'
                  ? (level.branch?.pos ?? randomSpot(state, ctx.rng, level, up))
                  : randomSpot(state, ctx.rng, level, up),
        );
        const change = { from: current.id, fromPos: { x: fromPos.x, y: fromPos.y }, to: level.id };
        for (const h of registry.hooks('levelChange')) h.fn(ctx, change);
      },
      placeTrap(id, t) {
        placeTrapOn(registry, getLevel(state, id), t);
      },
      removeTrap(id, pos) {
        removeTrapOn(getLevel(state, id), pos.x, pos.y);
      },
      ask(prompt, handler, data) {
        const def = registry.actions.find((a) => a.id === handler);
        if (!def?.answer) throw new Error(`Prompt handler '${handler}' has no answer()`);
        state.pendingPrompt = { prompt, handler, data };
      },
      interrupt() {
        ctx.interrupted = true;
      },
      // m33: C's gm.multi; nomul(0) (an interrupt) clears it at once
      multi: () => (ctx.interrupted ? 0 : (state.occupation?.count ?? 0)),
      endGame(over) {
        if (state.gameOver) return;
        if (registry.hooks('beforeGameOver').some((h) => h.fn(ctx, over) === 'cancel')) return;
        state.gameOver = over;
      },
      option: (id) => optionValue(registry, state, id),
      setOption(id, value) {
        const moved = storeOption(registry, state, id, value);
        moved?.def.changed?.(ctx, moved.value, moved.old);
      },
    };
    return ctx;
  };

  /**
   * The hero's random arrival spot (u_on_rndspot()): inside the level's teleport region for the
   * way she came (the last `TeleRegionDef` whose `dir` fits: 'up' when she went up, 'down' when
   * she went down, or none) outside its exclusion, else anywhere on the level: room floor (or a
   * corridor of a corridor maze) with no trap, 200 random tries that also skip a monster, then
   * the first such cell in column order (a monster there is moved off by placeHero()); null for
   * none. Open air counts as floor (m23: the Planes of Air and Water). m27: never in one of the
   * level's `arrivalExclusions` (a themed room's `des.exclusion` type "teleport"). With no other
   * choice (a one-square region, whose monster is then moved off too, or the column-order pass)
   * a trap on the square is deleted unless its TrapDef is `undestroyable` (the Plane of Fire's
   * arrival square under a random fire trap).
   * ref: src/dungeon.c u_on_rndspot(); src/mkmaze.c place_lregion(), put_lregion_here(),
   * bad_location() (`CORR && is_maze_lev` is approximated by `Level.corrmaze`),
   * is_exclusion_zone()
   */
  const randomSpot = (state: GameState, rng: Rng, level: Level, up: boolean): Pos | null => {
    const def = level.def !== undefined ? registry.level(level.def) : undefined;
    let region: TeleRegionDef | undefined;
    for (const r of def?.teleportRegions ?? [])
      if (r.dir === undefined || r.dir === (up ? 'up' : 'down')) region = r;
    let [lx, ly, hx, hy]: LevelRect = [0, 0, level.width - 1, level.height - 1];
    let ex: LevelRect | null = null;
    if (def && region) {
      const r = levelDefRectClamped(def, level.width, level.height, region.area, region.coords);
      if (r) [lx, ly, hx, hy] = r;
      if (region.exclude)
        ex = levelDefRectClamped(
          def,
          level.width,
          level.height,
          region.exclude,
          region.excludeCoords,
        );
    }
    const corr = level.corrmaze === true;
    const zones = level.arrivalExclusions ?? [];
    const ok = (x: number, y: number): boolean => {
      const id = level.palette[level.cells[cellIndex(level, x, y)] ?? -1];
      return (
        (id === terrain.floor || id === terrain.air || (corr && id === terrain.corr)) &&
        trapAt(level, x, y) === undefined &&
        !(ex && x >= ex[0] && x <= ex[2] && y >= ex[1] && y <= ex[3]) &&
        !zones.some((z) => x >= z[0] && x <= z[2] && y >= z[1] && y <= z[3])
      );
    };
    // put_lregion_here(): with no other choice (a one-square region, or the column-order pass)
    // "avoid failure due to a misplaced trap": a trap that can be destroyed is deleted, then the
    // square is judged again (a monster held in it is freed by its own next mintrap())
    const here = (x: number, y: number, oneshot: boolean): boolean => {
      if (ok(x, y)) return true;
      if (!oneshot) return false;
      const t = trapAt(level, x, y);
      if (t && registry.trap(t.def).undestroyable !== true) removeTrapOn(level, x, y);
      return ok(x, y);
    };
    const oneshot = lx === hx && ly === hy;
    for (let tries = 0; tries < 200; tries++) {
      const x = lx + rng.rn2(hx - lx + 1);
      const y = ly + rng.rn2(hy - ly + 1);
      if (here(x, y, oneshot) && (oneshot || !occupied(state, level, x, y, state.playerId)))
        return { x, y };
    }
    for (let x = lx; x <= hx; x++)
      for (let y = ly; y <= hy; y++) if (here(x, y, true)) return { x, y };
    return null;
  };

  /**
   * Puts the hero on `target` (or any stairs) of `level` and makes it current. A monster on
   * that spot is moved to the nearest free cell; objects there stay under the hero.
   * ref: src/do.c goto_level() u_on_newpos(), mnexto()
   */
  const placeHero = (state: GameState, level: Level, target: Pos | null): void => {
    const spot = target ?? level.up ?? level.down ?? level.branch?.pos;
    if (!spot) throw new Error(`Level '${level.id}' has no stairs to arrive on`);
    const hero = getPlayer(state);
    for (const id of sortedIds(state)) {
      const e = state.entities[String(id)];
      const p = e?.c.pos;
      if (!e || id === hero.id || !p || p.level !== level.id || p.x !== spot.x || p.y !== spot.y)
        continue;
      if (e.c.item) continue; // only m_at() is moved
      const free = nearestFree(state, level, spot, id);
      if (free) {
        e.c.pos = { level: level.id, x: free.x, y: free.y };
        reindex(state, e);
      }
    }
    hero.c.pos = { level: level.id, x: spot.x, y: spot.y };
    reindex(state, hero);
    state.currentLevel = level.id;
  };

  const refreshVision = (state: GameState): void => {
    const level = getLevel(state);
    const xray = heroXray(registry, state);
    // ref: src/vision.c vision_recalc(): a blind hero sees no cell (content "feels" cells itself);
    // a confined one (Underwater) sees only the confined cells and her X-ray circle
    const confine = heroConfine(registry, state);
    const visible = heroBlind(registry, state)
      ? []
      : confine
        ? confinedVisible(level, playerPos(state), confine, xray)
        : computeVisible(
            level,
            cellRules(level, registry),
            playerPos(state),
            heroLights(registry, state),
            sightBlockers(registry, state, level.id),
            xray,
          );
    // ref: src/display.c newsym(): while Underwater nothing but the adjacent water and her own
    // square is drawn or mapped (an X-ray cell beyond is in sight, cansee(), but not shown)
    const viewable = heroWindow(registry, state, confine);
    const shownCells = viewable ? visible.filter((i) => viewable.has(i)) : visible;
    // ref: src/display.c newsym(): a cell in sight under a visible region shows the region
    // (show_region()) and maps nothing: its terrain, objects and monster are not remembered,
    // unless a monster there overrides the region (mon_overrides_region()), which maps the cell
    // under it as usual
    const overlays = heroOverlays(registry, state, level.id);
    const hp = playerPos(state);
    const heroAt = hp.y * level.width + hp.x;
    const vis = new Set(shownCells);
    const mons = new Map<number, DefId>();
    for (const id of sortedIds(state)) {
      const e = state.entities[String(id)];
      const p = e?.c.pos;
      if (!e || !p || p.level !== level.id || id === state.playerId || !registry.isMonster(e.def))
        continue;
      const i = p.y * level.width + p.x;
      // newsym() keeps the glyph that was displayed: a disguise, a warning digit or a
      // hallucinated monster is remembered as shown
      if (vis.has(i) && showsMonster(registry, state, e, true, overlays.has(i), xray))
        mons.set(i, shownAs(registry, state, e, e.def));
    }
    const mapped =
      overlays.size === 0 ? shownCells : shownCells.filter((i) => !overlays.has(i) || mons.has(i));
    const memory = (state.memory[level.id] ??= newMemory(level));
    updateMemory(memory, level, mapped);
    // ref: src/display.c map_object(): seen cells remember their top object (or its absence)
    const objMemory = (state.objectMemory[level.id] ??= {});
    const top = topObjects(registry, state, level);
    for (const i of mapped) {
      // ref: src/display.c covers_objects(): an object in a liquid is not seen
      const o = coversObjects(registry, level, i) ? undefined : top.get(i);
      if (o === undefined) delete objMemory[String(i)];
      else objMemory[String(i)] = o;
    }
    // ref: src/display.c newsym(): a monster's glyph stays on a cell until the cell is seen
    // again; on a seen cell a perceived monster is remembered (replacing a marker), a marker
    // (the remembered-unseen `I`) stays while no perceived monster is there, else it is cleared;
    // the hero's own seen cell never keeps one (map_invisible() skips it, newsym() maps over it)
    const monMemory = (state.monsterMemory[level.id] ??= {});
    for (const i of shownCells) {
      const m = mons.get(i);
      const k = String(i);
      if (m !== undefined) monMemory[k] = m;
      else {
        const old = monMemory[k];
        if (old !== undefined && (i === heroAt || !isMarker(registry, old))) delete monMemory[k];
      }
    }
    state.visible = visible;
  };

  const findHandler = (action: PlayerAction): ActionDef => {
    const def = registry.actions.find((a) =>
      action.type === 'mod'
        ? a.handles === 'mod' && a.id === action.action
        : a.handles === action.type,
    );
    if (!def) throw new UnknownActionError(action);
    return def;
  };

  const spend = (state: GameState, def: ActionDef, cost: number): void => {
    if (!Number.isInteger(cost) || cost < 0)
      throw new Error(`Action ${def.id} returned invalid energy cost ${cost}`);
    const actor = getPlayer(state).c.actor;
    if (!actor) throw new Error('Player has no actor component');
    actor.energy -= cost;
  };

  const result = (state: GameState, events: GameEvent[], io: BonesIO): StepResult => ({
    state,
    events,
    prompt: state.pendingPrompt?.prompt ?? null,
    continuing: state.occupation !== null,
    ...(io.read.length > 0 || io.made.length > 0 ? { bones: io } : {}),
  });

  function newGame({
    seed,
    width = DEFAULT_WIDTH,
    height = DEFAULT_HEIGHT,
    character,
    options,
  }: NewGameOptions): StepResult {
    // ref: src/role.c role_init(): the choice is checked before anything is made
    const player = resolveCharacter(registry, character);
    const roleDef = registry.role(player.role);
    const s = seed >>> 0;
    const state: GameState = {
      version: 13,
      seed: s,
      turn: 1,
      nextEntityId: 1,
      seq: 0,
      rng: newRngStates(s),
      mods: registry.mods.map((m) => ({ id: m.id, version: m.version })),
      entities: {},
      dungeons: [],
      levels: {},
      currentLevel: '',
      playerId: 0,
      memory: {},
      objectMemory: {},
      monsterMemory: {},
      appearances: {},
      discovered: [],
      visible: [],
      timers: [],
      modData: {},
      // m33: before anything is made, so the newGame hooks and generation can read them
      options: resolveOptions(registry, options),
      gameOver: null,
      pendingPrompt: null,
      occupation: null,
    };
    const events: GameEvent[] = [];
    const io: BonesIO = { read: [], made: [] };
    const ctx = makeCtx(state, events, io);
    // ref: src/allmain.c newgame(): u_init() before mklev() so generation can use the hero's level
    const id = state.nextEntityId++;
    state.playerId = id;
    state.entities[String(id)] = {
      id,
      def: roleDef.id,
      c: {
        // Hero can move on the first turn.
        actor: { energy: NORMAL_SPEED, speed: roleDef.speed },
        player,
      },
    };
    // ref: src/allmain.c newgame(): init_dungeons() before u_init()
    state.dungeons = rollDungeons(ctx.rng, registry.dungeons);
    for (const h of registry.hooks('newGame')) h.fn(ctx, id);
    const top = { dungeon: rootDungeon(state).id, dlevel: 1 };
    // m31: a mod may supply the first level too (bones on DL1)
    const loaded = supplyLevel(state, ctx, top, width, height);
    const level = loaded ?? makeLevel(state, ctx.rng, top, width, height);
    state.currentLevel = level.id;
    if (!loaded) {
      state.levels[level.id] = level;
      state.memory[level.id] = newMemory(level);
      for (const h of registry.hooks('newLevel')) h.fn(ctx, level);
    }
    // ref: src/allmain.c newgame() u_on_upstairs(), then makedog() and the like
    placeHero(state, level, level.up ?? level.branch?.pos ?? null);
    for (const h of registry.hooks('levelChange'))
      h.fn(ctx, { from: null, fromPos: null, to: level.id });
    refreshVision(state);
    events.unshift({ type: 'msg', key: 'welcome', params: welcomeParams(registry, player) });
    return result(state, events, io);
  }

  function step(state: GameState, action: PlayerAction): StepResult {
    if (state.gameOver) throw new Error('The game is over');
    const events: GameEvent[] = [];
    const io: BonesIO = { read: [], made: [] };
    const ctx = makeCtx(state, events, io);

    const pending = state.pendingPrompt;
    if (pending || action.type === 'answer') {
      if (!pending) throw new Error('There is no prompt to answer');
      if (action.type !== 'answer' || action.promptId !== pending.prompt.id)
        throw new Error(`Prompt '${pending.prompt.id}' must be answered first`);
      const def = registry.actions.find((a) => a.id === pending.handler);
      if (!def?.answer) throw new Error(`Prompt handler '${pending.handler}' has no answer()`);
      if (pending.prompt.kind === 'position') checkPosition(getLevel(state), action.value);
      state.pendingPrompt = null;
      state.occupation = null;
      // An answer may start a multi-turn action by setting `state.occupation` (e.g. a run).
      const cost = def.answer(ctx, action.value, pending.data);
      spend(state, def, cost);
      advanceTime(ctx);
      refreshVision(state);
      if (cost === 0 || ctx.interrupted || state.gameOver || state.pendingPrompt)
        state.occupation = null;
      return result(state, events, io);
    }

    // m33: setting an option takes no time and is not a turn: no hooks, no monster moves
    // (ref: src/options.c doset() returns ECMD_OK). Like any other action it ends an occupation.
    if (action.type === 'option') {
      ctx.setOption(action.id, action.value);
      state.occupation = null;
      refreshVision(state);
      return result(state, events, io);
    }

    // m33: a repeat count wraps another action (C's multi); refused before anything changes
    if (action.type === 'count') {
      if (!Number.isInteger(action.n) || action.n < 1 || action.n > MAX_COUNT)
        throw new RangeError(`A count must be an integer from 1 to ${MAX_COUNT}`);
      const inner = action.action as PlayerAction | undefined;
      if (!inner || typeof inner !== 'object' || UNCOUNTED.has(inner.type))
        throw new Error(`A count cannot repeat '${String(inner?.type)}'`);
    }

    // A multi-turn action runs one move per step: `continue` performs its next move, any
    // other action cancels it first (ref: NetHack interrupting an occupation).
    let act: PlayerAction = action;
    let count: number | undefined;
    if (action.type === 'continue') {
      if (!state.occupation) return result(state, events, io);
      act = state.occupation.action;
      // ref: src/allmain.c moveloop_core(): `--gm.multi` before the repeated command
      if (state.occupation.count !== undefined) state.occupation.count--;
    } else {
      state.occupation = null;
      // ref: src/cmd.c parse(): `gm.multi = gc.command_count; if (gm.multi) gm.multi--;`
      if (action.type === 'count') {
        act = action.action;
        count = action.n - 1;
      }
    }
    const def = findHandler(act);
    if (action.type !== 'continue' && (def.continues || count !== undefined))
      state.occupation = {
        action: JSON.parse(JSON.stringify(act)) as PlayerAction,
        data: null,
        ...(count !== undefined ? { count } : {}),
      };
    if (registry.hooks('beforeAction').some((h) => h.fn(ctx, act) === 'cancel')) {
      state.occupation = null;
      return result(state, events, io);
    }
    const cost = def.perform(ctx, act);
    spend(state, def, cost);
    refreshVision(state);
    for (const h of registry.hooks('afterAction')) h.fn(ctx, act);
    advanceTime(ctx);
    refreshVision(state);
    // m33: an action without `continues` may start another action's occupation (autodig's
    // walk into rock starts the dig): that action's `continues` decides, as after an answer
    const occ = state.occupation;
    // m33: a count goes on while repeats are left (a multi-turn action also by its own
    // `continues`); an action that replaced the count's occupation with its own ends the count
    const goesOn =
      occ?.count !== undefined
        ? occ.count > 0 && (def.continues?.(ctx, act) ?? true)
        : def.continues
          ? def.continues(ctx, act)
          : occ !== null && (findHandler(occ.action).continues?.(ctx, occ.action) ?? false);
    const keep =
      state.occupation !== null &&
      cost > 0 &&
      !ctx.interrupted &&
      !state.gameOver &&
      !state.pendingPrompt &&
      goesOn;
    if (!keep) state.occupation = null;
    return result(state, events, io);
  }

  const engine: Engine = {
    registry,
    // sortedIds() is cached for the length of a new game or a step (util.ts IdCache)
    newGame: (opts) => withIdCache(() => newGame(opts)),
    step: (state, action) => withIdCache(() => step(state, action)),

    stepAll(state, action) {
      let r = engine.step(state, action);
      const events = [...r.events];
      const io: BonesIO = { read: [...(r.bones?.read ?? [])], made: [...(r.bones?.made ?? [])] };
      for (let i = 0; r.continuing && i < MAX_REPEAT; i++) {
        r = engine.step(state, { type: 'continue' });
        events.push(...r.events);
        io.read.push(...(r.bones?.read ?? []));
        io.made.push(...(r.bones?.made ?? []));
      }
      const { bones: _last, ...rest } = r;
      return {
        ...rest,
        events,
        ...(io.read.length > 0 || io.made.length > 0 ? { bones: io } : {}),
      };
    },

    query: (state) => createQuery(registry, state),
    save: (state, replay) => serializeSave(state, replay),
    load: (text) => parseSave(text, registry),
  };
  return engine;
}
