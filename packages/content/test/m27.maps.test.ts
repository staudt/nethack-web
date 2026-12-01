// m27 step 5: the map-shaped rooms of themerms.lua. Each is forced with the wizard's choice
// (modData.nh.themerm, C's THEMERM: half the room passes make it) on new Dungeons of Doom levels:
// its floor is the flood of its map from filler_region()'s spot, its walls are joined by the
// wall pass, a corridor reaches it through its own walls, and it is stocked as an ordinary room
// (themed with a fill 30% of the time; step 6: an ordinary one may become a special room,
// m27.special.test.ts). The water-surrounded vault is closed, holds four chests
// (one with an escape item) and a nasty undead, and no random arrival lands in it.
// ref: dat/themerms.lua the map rooms, filler_region(), "Water-surrounded vault"; src/sp_lev.c
// lspo_map(), lspo_region(), lspo_exclusion(); src/mkmaze.c is_exclusion_zone()
import {
  createEngine,
  getLevel,
  roomHas,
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
import { pickRoom } from '../src/mkroom';
import { MAP_ROOMS } from '../src/themerms';
import { THEMEROOMS } from '../src/themetable';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'ts',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'ts:run',
      labelKey: 'ts',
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
  engine.step(state, { type: 'mod', action: 'ts:run' as DefId });
};
const defs = engine.registry;

interface Made {
  state: GameState;
  level: Level;
}

/** New DoD levels `dlevels` of games `seeds`, made with the wizard's room `room`. */
function levels(room: string, dlevels: number[], seeds: number[]): Made[] {
  const out: Made[] = [];
  for (const seed of seeds) {
    const { state } = engine.newGame({ seed });
    (state.modData['nh'] as Record<string, unknown>)['themerm'] = { room };
    for (const dlevel of dlevels) {
      run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel }, 'random'));
      const level = getLevel(state);
      if (level.def === undefined) out.push({ state, level });
    }
  }
  return out;
}

const at = (level: Level, x: number, y: number): DefId =>
  level.palette[level.cells[y * level.width + x] ?? -1] ?? 'nh:stone';
const xyOf = (level: Level, c: number) => ({ x: c % level.width, y: Math.floor(c / level.width) });
const isDoorId = (id: DefId): boolean => defs.terrain(id).door !== undefined || /sdoor/.test(id);
const isWallLike = (id: DefId): boolean => /wall|corn|sdoor|tree/.test(id) || isDoorId(id);
const shaped = (level: Level): number[] => level.rooms.flatMap((r, i) => (r.cells ? [i] : []));

/** themerms.lua's maps (the L, T, S, Z, circles, cross, clover, blocked centre). */
const MAPS = THEMEROOMS.slice(11, 29).map((e) => e.name);

/** The floor a filler_region() at the map's spot floods: '.' squares 4-connected to it. */
function floodSize(rows: readonly string[], x0: number, y0: number): number {
  const seen = new Set<string>();
  const stack = [[x0, y0] as const];
  while (stack.length) {
    const [x, y] = stack.pop()!;
    if (seen.has(`${x},${y}`) || rows[y]?.[x] !== '.') continue;
    seen.add(`${x},${y}`);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen.size;
}

describe('the map-shaped rooms', () => {
  test('the eighteen maps are in the draw', () => {
    expect(MAPS).toHaveLength(18);
    expect(MAPS[0]).toBe('L-shaped');
    expect(MAPS[17]).toBe('Four-leaf clover');
    expect(floodSize(['-----', '|...|', '-----'], 1, 1)).toBe(3);
  });

  test.each(MAPS)('%s: its floor, joined walls, a door through its own wall, its fill', (name) => {
    const made = levels(name, [2, 3, 4], [1, 2]);
    let rooms = 0;
    for (const m of made) {
      const { level } = m;
      for (const i of shaped(level)) {
        const r = level.rooms[i] as Room;
        const cells = r.cells!;
        rooms++;
        // the flood of its map from filler_region()'s spot (some of the maps; the water vault's 4)
        const m0 = MAP_ROOMS[name]!;
        expect(cells.length === 4 ? r.themed : true).toBe(true);
        if (cells.length !== 4) expect(cells.length).toBe(floodSize(m0.map, m0.x, m0.y));
        expect(r.parent).toBeUndefined();
        expect(r.filled).toBeUndefined(); // filler_region(): filled = 1
        for (const c of cells) {
          const { x, y } = xyOf(level, c);
          expect(roomHas(level, i, x, y)).toBe(true);
          expect(level.lit[c]).toBe(r.lit ? 1 : 0);
        }
        // closed in by walls (doors, or a garden's trees), joined: corners where walls turn
        const edge = new Set<number>();
        for (const c of cells) {
          const { x, y } = xyOf(level, c);
          for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++) {
              const n = (y + dy) * level.width + x + dx;
              if (!cells.includes(n)) edge.add(n);
            }
        }
        const ids = [...edge].map((n) => level.palette[level.cells[n]!]!);
        const inner = ids.filter((id) => !isWallLike(id));
        // only the blocked centre has squares inside that are not walls (its lava or pool)
        expect(
          inner.filter((id) => !/lava|pool|stairs|fountain|sink|altar|grave|iron_bars/.test(id)),
        ).toEqual([]);
        if (!r.themed)
          expect(ids.filter((id) => /corn$/.test(id)).length).toBeGreaterThanOrEqual(4);
        // a door from a corridor next to its floor
        const doors = [...edge].filter((n) => {
          const id = level.palette[level.cells[n]!]!;
          if (!isDoorId(id)) return false;
          const { x, y } = xyOf(level, n);
          return [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(([dx, dy]) => roomHas(level, i, x + dx!, y + dy!));
        });
        expect(doors.length).toBeGreaterThan(0);
      }
    }
    expect(rooms).toBeGreaterThan(2);
  });

  test('the floods of the maps', () => {
    const size = (n: string): number =>
      floodSize(MAP_ROOMS[n]!.map, MAP_ROOMS[n]!.x, MAP_ROOMS[n]!.y);
    expect(Object.keys(MAP_ROOMS)).toEqual(MAPS);
    expect(size('L-shaped')).toBe(27); // 3x3, then 6x3
    expect(size('Circular, small')).toBe(13);
    expect(size('Blocked center')).toBe(72); // 9x9 less the 3x3 block
    expect(size('Four-leaf clover')).toBe(57);
  });

  test('filler_region(): stocked as ordinary rooms, themed with a fill 30% of the time', () => {
    let rooms = 0;
    let themed = 0;
    let stocked = 0;
    for (const name of ['Circular, big', 'Cross', 'Blocked center']) {
      for (const m of levels(name, [2, 3, 4, 5], [1, 2, 3])) {
        const { level, state } = m;
        for (const i of shaped(level)) {
          rooms++;
          const r = level.rooms[i]!;
          if (r.themed) themed++;
          // a themed one is never a special room (step 6: an ordinary one may be)
          if (r.themed) expect(r.type).toBeUndefined();
          const on = Object.values(state.entities).filter((e: Entity) => {
            const p = e.c.pos;
            return p?.level === level.id && roomHas(level, i, p.x, p.y) && e.id !== state.playerId;
          });
          if (on.length > 0) stocked++;
        }
      }
    }
    expect(rooms).toBeGreaterThan(30);
    expect(themed / rooms).toBeGreaterThan(0.1);
    expect(themed / rooms).toBeLessThan(0.55);
    expect(stocked).toBeGreaterThan(rooms / 3);
  });

  test('pickRoom() never picks a themed shaped room (step 6: an ordinary one, m27.special)', () => {
    for (const m of levels('Cross', [3, 4], [1, 2])) {
      run(m.state, (ctx) => {
        const level = getLevel(ctx.state);
        for (let k = 0; k < 30; k++) {
          const i = pickRoom(ctx, level, false);
          if (i !== null) expect(level.rooms[i]?.themed).toBeUndefined();
        }
      });
    }
  });
});

describe('the water-surrounded vault', () => {
  const ESCAPE = [
    'nh:scroll_of_teleportation',
    'nh:ring_of_teleportation',
    'nh:wand_of_teleportation',
    'nh:wand_of_digging',
  ];
  const UNDEAD = ['nh:giant_zombie', 'nh:ettin_zombie', 'nh:vampire_lord'];

  test('a moat round a closed room with four chests, an escape item and a nasty undead', () => {
    let vaults = 0;
    const items = new Set<DefId>();
    for (const { state, level } of levels('Water-surrounded vault', [2, 3, 4], [1, 2, 3])) {
      for (const i of shaped(level)) {
        const r = level.rooms[i]!;
        vaults++;
        expect(r).toMatchObject({ themed: true, joined: false, filled: false });
        expect(r.cells).toHaveLength(4);
        expect([r.hx - r.lx, r.hy - r.ly]).toEqual([1, 1]);
        expect(level.arrivalExclusions).toContainEqual([r.lx, r.ly, r.hx, r.hy]);
        // walls all round (no door), then the moat
        for (let x = r.lx - 1; x <= r.hx + 1; x++)
          for (let y = r.ly - 1; y <= r.hy + 1; y++)
            if (!roomHas(level, i, x, y)) expect(at(level, x, y)).toMatch(/wall|corn/);
        for (let x = r.lx - 2; x <= r.hx + 2; x++) {
          expect(at(level, x, r.ly - 2)).toBe('nh:moat');
          expect(at(level, x, r.hy + 2)).toBe('nh:moat');
        }
        const ents = Object.values(state.entities).filter(
          (e) =>
            e.c.pos?.level === level.id &&
            e.c.pos.x >= r.lx &&
            e.c.pos.x <= r.hx &&
            e.c.pos.y >= r.ly &&
            e.c.pos.y <= r.hy,
        );
        const chests = ents.filter((e) => e.def === 'nh:chest');
        expect(chests).toHaveLength(4);
        expect(new Set(chests.map((e) => `${e.c.pos!.x},${e.c.pos!.y}`)).size).toBe(4);
        const inside = Object.values(state.entities).filter((e) =>
          chests.some((c) => c.id === e.c.item?.containedIn && ESCAPE.includes(e.def)),
        );
        expect(inside.length).toBeGreaterThanOrEqual(1);
        for (const e of inside) items.add(e.def);
        const glass = inside.find((e) => defs.object(e.def).material === 'glass');
        if (glass) {
          const box = chests.find((c) => c.id === glass.c.item?.containedIn)!;
          expect(box.c.item?.locked).toBeUndefined();
        }
        const mons = ents.filter((e) => e.c.monster);
        // a vampire lord may already have taken another shape (newcham() at creation)
        const forms = [...UNDEAD, 'nh:vampire_bat', 'nh:fog_cloud', 'nh:wolf'];
        const undead = mons.filter((e) => forms.includes(e.def));
        expect(undead).toHaveLength(1);
        expect([undead[0]!.c.pos!.x, undead[0]!.c.pos!.y]).toEqual([r.lx, r.ly]);
      }
    }
    expect(vaults).toBeGreaterThan(5);
    expect(items.size).toBeGreaterThan(1);
  });

  test('no random arrival lands in it', () => {
    const made = levels('Water-surrounded vault', [3], [1, 2, 3, 4]);
    let checked = 0;
    for (const { state, level } of made) {
      const zones = level.arrivalExclusions ?? [];
      if (zones.length === 0) continue;
      for (let k = 0; k < 40; k++) {
        run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel: 2 }, 'random'));
        run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel: 3 }, 'random'));
        const p = state.entities[String(state.playerId)]!.c.pos!;
        checked++;
        expect(zones.some((z) => p.x >= z[0] && p.x <= z[2] && p.y >= z[1] && p.y <= z[3])).toBe(
          false,
        );
      }
    }
    expect(checked).toBeGreaterThan(40);
  });
});
