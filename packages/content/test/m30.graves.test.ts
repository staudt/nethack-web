// m30 step 2: graves, minerals and buried treasure keep what level creation buries. mkgrave()
// buries its gold (1 time in 3) and up to four cursed objects and leaves a bell on a "Saved by
// the bell!" grave; digging the grave up brings them onto the pit. mineralize() buries a third
// of its gold and gems in the rock, where digging down finds them. The themed "Buried treasure"
// room buries its chest of 3..12 objects and burns "Dig N east M south" at a random floor spot,
// pointing at it. Outcomes over many made levels and rooms, not one lucky seed.
// ref: src/mklev.c mkgrave(), mineralize(); dat/themerms.lua "Buried treasure",
// make_dig_engraving(); src/sp_lev.c create_object(); src/dig.c dig_up_grave(), dighole()
import {
  contents,
  createEngine,
  getLevel,
  getPlayer,
  itemsAt,
  sortedIds,
  type Ctx,
  type DefId,
  type Entity,
  type GameState,
  type Level,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod, wizardMod } from '../src/index';
import { ROT_ORGANIC } from '../src/bury';
import { buriedAt, buriedOn } from '../src/buriedstate';
import { dighole } from '../src/dig';
import { engrAt, engravingsOn } from '../src/engr';
import { isGrave } from '../src/grave';
import { mkgrave } from '../src/mklev';
import { T, setTerrain, terrainIdAt } from '../src/terrain';
import { digText } from '../src/themepost';
import { levelSetup, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'gv',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'gv:run',
      labelKey: 'gv',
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
/** Runs `fn` with a step's ctx (a probe step costs no time); the rendered messages. */
function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return engine
    .step(state, { type: 'mod', action: 'gv:run' as DefId })
    .events.flatMap((e) =>
      e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
    );
}
const floorItems = (state: GameState, level: string): Entity[] =>
  sortedIds(state)
    .map((id) => state.entities[String(id)] as Entity)
    .filter((e) => e.c.item && e.c.pos?.level === level);

const ROOM = ['.......', '.......', '.......', '.......', '.......'];

/** A new 7x5 ordinary room (seed `seed`) with mkgrave() run in it: the grave's square. */
function graveRoom(seed: number) {
  const s = levelSetup(ROOM, seed);
  const level = s.state.levels['dlvl1'] as Level;
  level.rooms.push({ lx: 0, ly: 0, hx: 6, hy: 4, lit: true });
  run(s.state, (ctx) => mkgrave(ctx, getLevel(ctx.state), level.rooms[0]!));
  const [g] = engravingsOn(s.ctx, level).filter(({ e }) => e.type === 'headstone');
  if (!g) throw new Error('no grave');
  return { s, level, x: g.x, y: g.y, bell: g.e.text === 'Saved by the bell!' };
}

describe('mkgrave(): what the grave holds', () => {
  test('gold 1 time in 3, up to four cursed objects, all buried; the bell on top', () => {
    let gold = 0;
    let objs = 0;
    let bells = 0;
    let empty = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { s, level, x, y, bell } = graveRoom(seed);
      const buried = buriedAt(s.state, 'dlvl1', x, y);
      const coins = buried.filter((e) => e.def === 'nh:gold_piece');
      const rest = buried.filter((e) => e.def !== 'nh:gold_piece');
      expect(coins.length).toBeLessThanOrEqual(1);
      // rnd(20) + level_difficulty() * rnd(5), difficulty 1 here
      for (const c of coins) expect(c.c.item?.quantity).toBeGreaterThanOrEqual(2);
      for (const c of coins) expect(c.c.item?.quantity).toBeLessThanOrEqual(25);
      expect(rest.length).toBeLessThanOrEqual(4);
      for (const o of rest) expect(o.c.item?.buc).toBe('cursed');
      // nothing buried rots (add_to_buried() starts no timer)
      for (const o of buried)
        expect(s.state.timers.some((t) => (t.data as { id?: number })?.id === o.id)).toBe(false);
      // only the bell lies about, on the grave
      const loose = floorItems(s.state, 'dlvl1');
      if (bell) {
        bells++;
        expect(loose.map((e) => [e.def, e.c.pos?.x, e.c.pos?.y])).toEqual([['nh:bell', x, y]]);
      } else expect(loose).toEqual([]);
      expect(isGrave(level, x, y)).toBe(true);
      gold += coins.length;
      objs += rest.length;
      if (buried.length === 0) empty++;
    }
    expect(gold).toBeGreaterThan(8);
    expect(gold).toBeLessThan(35);
    expect(objs).toBeGreaterThan(60); // rn2(5) averages 2
    expect(empty).toBeGreaterThan(0);
    expect(bells).toBeGreaterThan(0);
    expect(bells).toBeLessThan(20);
  });

  test('digging the grave up: its owner, then the gold and the cursed objects on the pit', () => {
    let dug = 0;
    for (let seed = 1; dug < 5 && seed <= 60; seed++) {
      const { s, level, x, y } = graveRoom(seed);
      const buried = buriedAt(s.state, 'dlvl1', x, y);
      if (buried.length < 2) continue;
      dug++;
      const count = (list: Entity[], def: string): number =>
        list.filter((e) => e.def === def).reduce((a, e) => a + (e.c.item?.quantity ?? 0), 0);
      const want = buried.map((o) => [o.def, count(buried, o.def)] as const);
      const lines = run(s.state, (ctx) => void dighole(ctx, false, true, { x, y }));
      expect(
        lines.some((l) =>
          [
            'You unearth a corpse.',
            "The grave's owner is very upset!",
            "You've disturbed a tomb!",
            'The grave is unoccupied.  Strange...',
          ].includes(l),
        ),
      ).toBe(true);
      expect(isGrave(level, x, y)).toBe(false);
      expect(level.traps.find((t) => t.x === x && t.y === y)?.def).toBe('nh:pit');
      expect(buriedAt(s.state, 'dlvl1', x, y)).toEqual([]);
      // every buried object lies on the pit (twin stacks merge there, stackobj(): count by kind)
      const here = itemsAt(engine.registry, s.state, 'dlvl1', x, y);
      for (const [def, n] of want) expect(count(here, def)).toBe(n);
      for (const o of buried) if (o.def !== 'nh:gold_piece') expect(o.c.item?.buc).toBe('cursed');
    }
    expect(dug).toBe(5);
  });
});

describe('mineralize(): the buried third', () => {
  test('gold and gems buried in solid rock, a third of them; digging down there finds them', () => {
    let buried = 0;
    let embedded = 0;
    let checked = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const { state } = engine.newGame({ seed });
      for (let dlevel = 1; dlevel <= 3; dlevel++) {
        if (dlevel > 1) run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel }, 'up'));
        const level = getLevel(state);
        const stone = (x: number, y: number): boolean => terrainIdAt(level, x, y) === T.stone;
        for (const b of buriedOn(state, level.id)) {
          if (!stone(b.x, b.y)) continue; // a grave's or a buried treasure's
          buried++;
          const e = state.entities[String(b.id)] as Entity;
          expect(e.def === 'nh:gold_piece' || engine.registry.object(e.def).class === 'gem').toBe(
            true,
          );
          expect(e.def).not.toBe('nh:rock');
          for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++) expect(stone(b.x + dx, b.y + dy)).toBe(true);
        }
        for (const e of floorItems(state, level.id)) {
          const p = e.c.pos!;
          if (stone(p.x, p.y)) embedded++;
        }
        // dig down at the first buried spot (the rock dug out first: a corridor)
        const spot = buriedOn(state, level.id).find((b) => stone(b.x, b.y));
        if (!spot) continue;
        const count = (es: readonly Entity[]): Record<string, number> => {
          const n: Record<string, number> = {};
          for (const e of es) n[e.def] = (n[e.def] ?? 0) + (e.c.item?.quantity ?? 0);
          return n;
        };
        const there = count(buriedAt(state, level.id, spot.x, spot.y));
        const before = count(itemsAt(engine.registry, state, level.id, spot.x, spot.y));
        setTerrain(level, spot.x, spot.y, T.corr);
        // a pit (a hole would knock some of them down: impact_drop())
        run(state, (ctx) => void dighole(ctx, true, true, spot));
        expect(buriedAt(state, level.id, spot.x, spot.y)).toEqual([]);
        // on the floor now, stacked with what was embedded there
        const after = count(itemsAt(engine.registry, state, level.id, spot.x, spot.y));
        for (const def of Object.keys(there))
          expect(after[def]).toBe((before[def] ?? 0) + (there[def] ?? 0));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(6);
    expect(buried).toBeGreaterThan(10);
    // a third buried, two thirds embedded
    expect(embedded).toBeGreaterThan(buried);
    expect(embedded).toBeLessThan(4 * buried);
  });
});

describe('the buried treasure', () => {
  test('"Dig N east M south" is burned; there lies a buried chest of 3..12 objects', () => {
    expect(digText(3, 2)).toBe('Dig 3 east 2 south');
    expect(digText(-4, 0)).toBe('Dig 4 west');
    expect(digText(0, -1)).toBe('Dig 1 north');
    expect(digText(-2, -5)).toBe('Dig 2 west 5 north');
    expect(digText(0, 0)).toBe('Dig here');
    let chests = 0;
    let rotting = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { state } = engine.newGame({ seed });
      (state.modData['nh'] as Record<string, unknown>)['themerm'] = { fill: 'Buried treasure' };
      for (const dlevel of [2, 3]) {
        run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel }, 'random'));
        const level = getLevel(state);
        const digs = engravingsOn({ state }, level).filter(({ e }) => e.text.startsWith('Dig'));
        const buriedChests = buriedOn(state, level.id).filter(
          (b) => state.entities[String(b.id)]?.def === 'nh:chest',
        );
        // one engraving per chest (unless one is burned over another)
        expect(digs.length).toBeLessThanOrEqual(buriedChests.length);
        if (buriedChests.length > 0) expect(digs.length).toBeGreaterThan(0);
        for (const { x, y, e } of digs) {
          expect(e.type).toBe('burn');
          expect(terrainIdAt(level, x, y)).toBe(T.floor);
          const m = /^Dig(?: (\d+) (east|west))?(?: (\d+) (south|north))?$/.exec(e.text);
          const tx = m?.[1] ? Number(m[1]) * (m[2] === 'east' ? 1 : -1) : 0;
          const ty = m?.[3] ? Number(m[3]) * (m[4] === 'south' ? 1 : -1) : 0;
          if (e.text === 'Dig here') expect([tx, ty]).toEqual([0, 0]);
          else expect(m).not.toBeNull();
          const cx = x + tx;
          const cy = y + ty;
          const chest = buriedAt(state, level.id, cx, cy).find((o) => o.def === 'nh:chest');
          expect(chest).toBeDefined();
          if (!chest) continue;
          chests++;
          const inside = contents(state, chest.id);
          expect(inside.length).toBeGreaterThanOrEqual(3);
          expect(inside.length).toBeLessThanOrEqual(12);
          // the wooden chest rots in 251..500 turns unless it resists
          const rot = state.timers.find(
            (t) => t.kind === ROT_ORGANIC && (t.data as { id?: number }).id === chest.id,
          );
          if (rot) {
            rotting++;
            expect(rot.at - state.turn).toBeGreaterThan(250);
            expect(rot.at - state.turn).toBeLessThanOrEqual(500);
          }
          // digging there brings the chest up, its contents still inside
          // she digs from beside it: a hole under her own feet would drop her to the next level
          const hp = getPlayer(state).c.pos!;
          if (hp.x === cx && hp.y === cy) {
            const nb = [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ].find(([dx, dy]) => terrainIdAt(level, cx + dx!, cy + dy!) === T.floor);
            if (nb) Object.assign(hp, { x: cx + nb[0]!, y: cy + nb[1]! });
          }
          // a pit (a hole would knock the chest down 1 time in 3: impact_drop())
          run(state, (ctx) => void dighole(ctx, true, true, { x: cx, y: cy }));
          expect(buriedAt(state, level.id, cx, cy)).toEqual([]);
          expect(chest.c.pos).toMatchObject({ level: level.id, x: cx, y: cy });
          expect(contents(state, chest.id).map((o) => o.id)).toEqual(inside.map((o) => o.id));
          expect(engrAt({ state }, level, cx, cy)?.text ?? '').not.toMatch(/^Dig/);
        }
      }
    }
    expect(chests).toBeGreaterThan(3);
    expect(rotting).toBeGreaterThan(0);
  });
});
