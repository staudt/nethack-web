// m27 step 3: the other six themed fills and the post-level pass. Each fill is forced with the
// wizard's choice (modData.nh.themerm, C's THEMERMFILL) on new Dungeons of Doom levels, and its
// things are checked in the themed rooms; the buried zombies are run on a level by hand (their
// rising: m30.zombies.test.ts; the buried treasure: m30.graves.test.ts).
// ref: dat/themerms.lua "Ice room", "Cloud room", "Garden", "Buried treasure", "Buried zombies",
// "Teleportation hub", make_garden_walls(), make_dig_engraving(), make_a_trap(),
// post_level_generate(); src/region.c create_gas_cloud_selection(); src/mkmaze.c set_levltyp()
import {
  createEngine,
  getLevel,
  getPlayer,
  newMemory,
  sortedIds,
  type Ctx,
  type DefId,
  type Entity,
  type GameState,
  type Level,
  type Mod,
  type Room,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod, wizardMod } from '../src/index';
import { MELT_ICE_AWAY } from '../src/icestate';
import { levelDifficulty } from '../src/levdiff';
import { levelClouds } from '../src/region';
import { selRoom } from '../src/selection';
import { isSdoorId, T, terrainIdAt } from '../src/terrain';
import { makeThemeFills } from '../src/themefill';
import { buriedOn } from '../src/buriedstate';
import { ZOMBIFY_MON } from '../src/zombify';
import { dataOf, TRAP, teleTrap } from '../src/trap';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'tp',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'tp:run',
      labelKey: 'tp',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const engine = createEngine([vanillaMod, wizardMod, probeMod]);
const run = (state: GameState, fn: (ctx: Ctx) => void): void => {
  probe.fn = fn;
  engine.step(state, { type: 'mod', action: 'tp:run' as DefId });
};

interface FillRoom {
  state: GameState;
  level: Level;
  room: Room;
  index: number;
  /** the turn the level was made */
  turn: number;
}

/** The themed rooms of new DoD levels `dlevels` made with the wizard's fill, over games `seeds`. */
function fillRooms(fill: string, dlevels: number[], seeds: number[]): FillRoom[] {
  const out: FillRoom[] = [];
  for (const seed of seeds) {
    const { state } = engine.newGame({ seed });
    (state.modData['nh'] as Record<string, unknown>)['themerm'] = { fill };
    for (const dlevel of dlevels) {
      const turn = state.turn;
      run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel }, 'random'));
      const level = getLevel(state);
      expect(level.dlevel).toBe(dlevel);
      expect(state.modData['nh']).not.toHaveProperty('themePost'); // transient
      level.rooms.forEach((room, index) => {
        if (room.themed) out.push({ state, level, room, index, turn });
      });
    }
  }
  return out;
}

const inRoom = (r: Room, x: number, y: number): boolean =>
  x >= r.lx && x <= r.hx && y >= r.ly && y <= r.hy;
const monsters = (f: FillRoom): Entity[] =>
  sortedIds(f.state)
    .map((id) => f.state.entities[String(id)] as Entity)
    .filter((e) => {
      const p = e.c.pos;
      return e.c.monster && p?.level === f.level.id && inRoom(f.room, p.x, p.y);
    });
const cellsOf = (f: FillRoom): number => selRoom(f.level, f.index).filter(Boolean).length;
/** The room's floor cells as `y * width + x`. */
const floorOf = (f: FillRoom): number[] =>
  selRoom(f.level, f.index).flatMap((v, i) => (v ? [i] : []));
/** The ring of wall squares around the room (its walls, corners and doors). */
function ring(r: Room): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let x = r.lx - 1; x <= r.hx + 1; x++)
    for (let y = r.ly - 1; y <= r.hy + 1; y++) if (!inRoom(r, x, y)) out.push({ x, y });
  return out;
}

describe('the other six fills', () => {
  test('ice room: the floor iced over; a quarter of the rooms get melt timers', () => {
    const rooms = fillRooms('Ice room', [2, 3, 5, 8, 11], [1, 2, 3, 4]);
    expect(rooms.length).toBeGreaterThan(8);
    let timed = 0;
    for (const f of rooms) {
      for (const i of floorOf(f)) {
        const id = f.level.palette[f.level.cells[i] ?? -1];
        if (id !== T.stairs_up && id !== T.stairs_down) expect(id).toBe(T.ice);
      }
      const timers = f.state.timers.filter((t) => {
        const d = t.data as { level?: string; x?: number; y?: number };
        return t.kind === MELT_ICE_AWAY && d.level === f.level.id && inRoom(f.room, d.x!, d.y!);
      });
      if (timers.length === 0) continue;
      timed++;
      expect(timers).toHaveLength(cellsOf(f)); // every square of the room
      const mintime = 1000 - levelDifficulty({ state: f.state }, f.level) * 100;
      for (const t of timers) {
        expect(t.at - f.turn).toBeGreaterThanOrEqual(Math.max(1, mintime));
        expect(t.at - f.turn).toBeLessThanOrEqual(Math.max(1, mintime + 999));
      }
    }
    expect(timed).toBeGreaterThan(0);
    expect(timed).toBeLessThan(rooms.length / 2);
  });

  test('cloud room: a harmless cloud over the room that never thins, sleeping fog clouds', () => {
    const rooms = fillRooms('Cloud room', [2, 3, 4], [1, 2, 3]);
    expect(rooms.length).toBeGreaterThan(3);
    let fogs = 0;
    for (const f of rooms) {
      const floor = floorOf(f).sort((a, b) => a - b);
      const cloud = levelClouds(f.state, f.level.id).find(
        (c) => [...c.cells].sort((a, b) => a - b).join() === floor.join(),
      );
      expect(cloud).toBeDefined();
      expect(cloud!.damage).toBe(0);
      expect(cloud!.ttl).toBe(-1);
      expect(cloud!.fault).toBeUndefined();
      const fog = monsters(f).filter((m) => m.def === 'nh:fog_cloud');
      expect(fog.length).toBeLessThanOrEqual(Math.floor(cellsOf(f) / 4));
      for (const m of fog) expect(m.c.monster!.asleep).toBe(true);
      fogs += fog.length;
    }
    expect(fogs).toBeGreaterThan(0);
  });

  test('garden: lit; sleeping wood nymphs, fountains; walls of trees, arboreal secret doors', () => {
    const rooms = fillRooms('Garden', [3, 4, 5, 6], [1, 2, 3, 4]);
    expect(rooms.length).toBeGreaterThan(8);
    let nymphs = 0;
    let fountains = 0;
    let arboreal = 0;
    let gardens = 0;
    for (const f of rooms) {
      const ny = monsters(f).filter((m) => m.def === 'nh:wood_nymph');
      // only lit rooms get the fill; an unlit fill room stays bare
      if (!f.room.lit) {
        expect(ny).toEqual([]);
        continue;
      }
      gardens++;
      expect(ny.length).toBeLessThanOrEqual(Math.floor(cellsOf(f) / 6));
      for (const m of ny) expect(m.c.monster!.asleep).toBe(true);
      nymphs += ny.length;
      const ft = floorOf(f).filter((i) => f.level.palette[f.level.cells[i]!] === T.fountain);
      expect(ft.length).toBeLessThanOrEqual(ny.length);
      fountains += ft.length;
      for (const { x, y } of ring(f.room)) {
        const id = terrainIdAt(f.level, x, y);
        const door = id !== undefined && engine.registry.terrain(id).door !== undefined;
        expect(id === T.tree || door || isSdoorId(id), `${id} at ${x},${y}`).toBe(true);
        if (isSdoorId(id)) {
          expect(String(id)).toMatch(/^nh:sdoor_tree_/);
          arboreal++;
        }
      }
    }
    expect(gardens).toBeGreaterThan(4);
    expect(nymphs).toBeGreaterThan(0);
    expect(fountains).toBeGreaterThan(0);
    expect(arboreal).toBeGreaterThan(0);
  });

  test('teleportation hub: up to 4 seen teleporters, each with a fixed destination', () => {
    const rooms = fillRooms('Teleportation hub', [2, 3, 4], [1, 2, 3]);
    expect(rooms.length).toBeGreaterThan(3);
    let tested = false;
    let total = 0;
    for (const f of rooms) {
      const traps = f.level.traps.filter((t) => inRoom(f.room, t.x, t.y));
      // 2 + rn2(3) spots, but none in the room's first column (the Lua's `pos.x > 0`)
      expect(traps.length).toBeLessThanOrEqual(4);
      total += traps.length;
      for (const t of traps) {
        expect(t.x).toBeGreaterThan(f.room.lx);
        expect(t.def).toBe(TRAP.tele);
        expect(t.seen).toBe(true);
        const dest = dataOf(t).teledest!;
        expect(dest).toBeDefined();
        expect(dest.x).not.toBe(t.x);
        expect(dest.y).not.toBe(t.y);
        expect(terrainIdAt(f.level, dest.x, dest.y)).toBe(T.floor);
      }
      // the hero on one goes to its destination, every time
      if (tested || f.level.id !== f.state.currentLevel) continue;
      tested = true;
      const t = traps[0]!;
      const dest = dataOf(t).teledest!;
      for (let i = 0; i < 2; i++) {
        run(f.state, (ctx) => {
          const p = getPlayer(ctx.state).c.pos!;
          p.x = t.x;
          p.y = t.y;
          teleTrap(ctx, f.level.id, t);
        });
        const p = getPlayer(f.state).c.pos!;
        expect([p.x, p.y]).toEqual([dest.x, dest.y]);
      }
    }
    expect(tested).toBe(true);
    expect(total).toBeGreaterThan(1.5 * rooms.length);
  });

  test('buried zombies: corpses buried in the room, each waiting 990..1010 turns to rise', () => {
    // the buried treasure keeps its chest since m30 step 2: m30.graves.test.ts
    const { state } = engine.newGame({ seed: 5 });
    run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel: 8 }, 'random'));
    const fill = 'nh:buried_zombies' as DefId;
    run(state, (ctx) => {
      const level = getLevel(ctx.state);
      const room = level.rooms.findIndex((r) => r.type === undefined);
      const r = level.rooms[room]!;
      const before = new Set(buriedOn(ctx.state, level.id).map((b) => b.id));
      level.themeFills = [{ room, fill }];
      makeThemeFills(ctx, level);
      delete level.themeFills;
      const added = buriedOn(ctx.state, level.id).filter((b) => !before.has(b.id));
      expect(added).toHaveLength(Math.floor(((1 + r.hx - r.lx) * (1 + r.hy - r.ly)) / 2));
      for (const b of added) {
        const corpse = ctx.state.entities[String(b.id)]!;
        expect(corpse.def).toBe('nh:corpse');
        expect(corpse.c.pos).toBeUndefined();
        // inside the room
        expect(b.x >= r.lx && b.x <= r.hx && b.y >= r.ly && b.y <= r.hy).toBe(true);
        // (ettins and giants too past difficulty 6)
        expect([
          'nh:kobold',
          'nh:gnome',
          'nh:orc',
          'nh:dwarf',
          'nh:elf',
          'nh:human',
          'nh:ettin',
          'nh:giant',
        ]).toContain(corpse.c.item?.corpseOf);
        // its rot timer was replaced by the zombify timer
        const mine = ctx.state.timers.filter((t) => (t.data as { id?: number }).id === b.id);
        expect(mine.map((t) => t.kind)).toEqual([ZOMBIFY_MON]);
        const left = mine[0]!.at - ctx.state.turn;
        expect(left >= 990 && left <= 1010).toBe(true);
      }
      expect((ctx.state.modData['nh'] as Record<string, unknown>)['themePost']).toBeUndefined();
    });
  });
});

describe('arboreal secret doors', () => {
  test('drawn as a tree, found by searching as a door', () => {
    const { state } = engine.newGame({ seed: 11 });
    for (const id of Object.keys(state.entities))
      if (Number(id) !== state.playerId) delete state.entities[id];
    const width = 9;
    const height = 5;
    const palette: DefId[] = [T.stone, T.floor, T.sdoor_tree_locked_h];
    const cells = new Array<number>(width * height).fill(0);
    for (let x = 1; x < 4; x++) cells[2 * width + x] = 1;
    cells[2 * width + 4] = 2;
    const level: Level = {
      id: 'dlvl1',
      depth: 1,
      dungeon: 'nh:main',
      dlevel: 1,
      width,
      height,
      palette,
      cells,
      lit: cells.map(() => 1),
      rooms: [],
      traps: [],
      branch: null,
      up: null,
      down: null,
    };
    state.levels['dlvl1'] = level;
    state.memory['dlvl1'] = newMemory(level);
    const pos = getPlayer(state).c.pos!;
    pos.x = 3;
    pos.y = 2;
    const def = engine.registry.terrain(T.sdoor_tree_locked_h);
    expect(def.looksLike).toBe(T.tree);
    expect(def.passable).toBe(false);
    for (let i = 0; i < 200 && terrainIdAt(getLevel(state), 4, 2) === T.sdoor_tree_locked_h; i++)
      engine.step(state, { type: 'search' });
    expect(terrainIdAt(getLevel(state), 4, 2)).toBe(T.door_locked);
  });
});
