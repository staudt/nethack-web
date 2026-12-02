// m31 step 2: the bones payload. A played level (Minetown's shop and temple, a buried object, a
// lit lamp, an egg about to hatch, a saddled pony, a long worm with its tail) is cut out of one
// game (extractBones()) and brought into another at another dlevel (importBones() from a
// `loadLevel` hook): fresh ids, every reference remapped, timers on the new clock, invariants
// clean. ref: src/restore.c getlev() (ghostly)
import {
  BONES_TABLES,
  addToBuried,
  attachEggHatchTimeout,
  catchLit,
  extractBones,
  importBones,
  makemon,
  mksobj,
  putSaddleOnMon,
  setBonesStrict,
  vanillaMod,
  type BonesData,
} from '@nh/content';
import {
  createEngine,
  entitiesAt,
  getLevel,
  getPlayer,
  type Ctx,
  type DefId,
  type EntityId,
  type GameState,
  type Json,
  type LevelRef,
  type Mod,
  type Pos,
} from '@nh/core';
import { afterEach, describe, expect, test } from 'vitest';
import { checkInvariants } from '../src/index';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'bt',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'bt:run',
      labelKey: 'bt',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};

/** The payload the next level made at `ref` is to be (a stand-in for getbones(), step 4). */
const pending: { ref: LevelRef | null; data: BonesData | null; map: Record<string, number> } = {
  ref: null,
  data: null,
  map: {},
};
const bonesMod: Mod = {
  id: 'btbones',
  version: '1',
  register(api) {
    api.on('loadLevel', (ctx, at, install) => {
      const { ref, data } = pending;
      if (!ref || !data || at.ref.dungeon !== ref.dungeon || at.ref.dlevel !== ref.dlevel)
        return false;
      pending.map = importBones(ctx, data, at, install);
      pending.data = null;
      return true;
    });
  },
};

const engine = createEngine([vanillaMod, probeMod, bonesMod]);
const run = (state: GameState, fn: (ctx: Ctx) => void): void => {
  probe.fn = fn;
  engine.step(state, { type: 'mod', action: 'bt:run' as DefId });
};

type Nh = Record<string, Json>;
const nh = (s: GameState): Nh => s.modData['nh'] as Nh;
const table = (s: GameState, k: string): Record<string, Json> =>
  (nh(s)[k] ?? {}) as Record<string, Json>;

const minetown = (s: GameState): number | undefined =>
  s.dungeons.find((d) => d.id === 'nh:mines')?.special.find((p) => p.id === 'nh:minetown')?.dlevel;

/** Free floor squares of the hero's level, farthest from her last. */
function freeSpots(ctx: Ctx): Pos[] {
  const level = getLevel(ctx.state);
  const out: Pos[] = [];
  for (let y = 1; y < level.height - 1; y++)
    for (let x = 1; x < level.width - 1; x++) {
      const t = ctx.defs.terrain(level.palette[level.cells[y * level.width + x] ?? 0] as DefId);
      if (t.id !== 'nh:floor' || entitiesAt(ctx.state, level.id, x, y).length > 0) continue;
      if (level.traps.some((tr) => tr.x === x && tr.y === y)) continue;
      out.push({ x, y });
    }
  return out;
}

/** A game on Minetown with a shop and a temple, at turn 1000, and the things to carry. */
function sourceGame(): {
  state: GameState;
  ids: Record<
    'shk' | 'priest' | 'billed' | 'buried' | 'lamp' | 'egg' | 'pony' | 'saddle' | 'worm',
    EntityId
  >;
} | null {
  for (let seed = 1; seed < 60; seed++) {
    const { state } = engine.newGame({ seed });
    const dl = minetown(state);
    if (dl === undefined) continue;
    state.turn = 1000;
    run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:mines', dlevel: dl }, 'up'));
    const lid = state.currentLevel;
    const shk = Object.keys(table(state, 'eshk')).find(
      (k) => (table(state, 'eshk')[k] as Nh)['shoplevel'] === lid && state.entities[k],
    );
    const priest = Object.keys(table(state, 'epri')).find(
      (k) => (table(state, 'epri')[k] as Nh)['shrlevel'] === lid && state.entities[k],
    );
    if (!shk || !priest) continue;
    // a floor object in his shop goes on his bill (as if she had dropped it unpaid... a bill
    // line naming a level object)
    const eshk = table(state, 'eshk')[shk] as Nh;
    const room = getLevel(state).rooms[eshk['shoproom'] as number];
    if (!room) continue;
    const billed = Object.values(state.entities).find((e) => {
      const p = e.c.pos;
      return (
        e.c.item &&
        p?.level === lid &&
        p.x >= room.lx &&
        p.x <= room.hx &&
        p.y >= room.ly &&
        p.y <= room.hy
      );
    });
    if (!billed) continue;
    (eshk['bill'] as Json[]).push({ oid: billed.id, bquan: 1, price: 10, useup: false });
    const ids = { shk: Number(shk), priest: Number(priest), billed: billed.id } as Record<
      string,
      EntityId
    >;
    run(state, (ctx) => {
      const spots = freeSpots(ctx).reverse();
      const take = (): Pos => spots.pop() as Pos;
      const obj = (id: string) => ctx.defs.object(id as DefId);
      const dagger = mksobj(ctx, obj('nh:dagger'), { init: false });
      const b = take();
      addToBuried(ctx, ctx.state.entities[String(dagger)]!, lid, b.x, b.y);
      ids['buried'] = dagger;
      const lamp = mksobj(ctx, obj('nh:oil_lamp'), { at: { level: lid, ...take() } });
      catchLit(ctx, ctx.state.entities[String(lamp)]!);
      ids['lamp'] = lamp;
      const egg = mksobj(ctx, obj('nh:egg'), { init: false, at: { level: lid, ...take() } });
      attachEggHatchTimeout(ctx, egg, 77);
      ids['egg'] = egg;
      const pony = makemon(ctx, ctx.defs.monster('nh:pony' as DefId), take())!;
      const saddle = mksobj(ctx, obj('nh:saddle'), { init: false });
      putSaddleOnMon(ctx, saddle, pony);
      ids['pony'] = pony;
      // (addToInventory() may hand back another id)
      const worn = Object.entries(table(ctx.state, 'saddled')).find(([, m]) => m === pony);
      ids['saddle'] = Number(worn?.[0]);
      // the worm far from everything, with room for the tail makemon() gives it
      ids['worm'] = makemon(ctx, ctx.defs.monster('nh:long_worm' as DefId), spots[0]!)!;
    });
    const segs = (table(state, 'worms')[String(ids['worm'])] as { segs?: number[] } | undefined)
      ?.segs;
    if (!ctx0Lit(state, ids['lamp']!) || !segs?.length) continue;
    return { state, ids: ids as never };
  }
  return null;
}

const ctx0Lit = (s: GameState, id: EntityId): boolean =>
  s.entities[String(id)]?.c.item?.lit === true;

afterEach(() => setBonesStrict(true));

describe('m31 bones payload', () => {
  test('a played Minetown comes into another game at another dlevel', () => {
    const src = sourceGame();
    expect(src).not.toBeNull();
    const { state, ids } = src!;
    expect(checkInvariants(state, engine.registry)).toEqual([]);
    const worms = table(state, 'worms')[String(ids.worm)] as { segs: number[] };
    expect(worms.segs.length).toBeGreaterThan(0);
    expect(table(state, 'saddled')[String(ids.saddle)]).toBe(ids.pony);
    const eggTimer = state.timers.find((t) => t.kind === 'nh:hatch_egg')!;
    const burnTimer = state.timers.find((t) => t.kind === 'nh:burn_object')!;

    // the level's own records: a graveyard, a wand of stasis, shop damage, a parked guard (no
    // entity: his corridor still to be taken back), a level flag and her VISITED mark
    const was = state.currentLevel;
    const n = nh(state);
    n['graveyard'] = [was];
    n['stasis'] = { [was]: state.turn + 40 };
    n['damage'] = { [was]: [{ x: 3, y: 3, when: state.turn - 5, cost: 0, typ: 'nh:floor' }] };
    const gone = state.nextEntityId++;
    n['egd'] = { [String(gone)]: { gdlevel: was, fakecorr: [], parked: true } };
    n['levflags'] = { [was]: { temperature: 1, visited: true } };
    const data = extractBones(state, state.currentLevel, state.turn);
    // plain data: a JSON round trip changes nothing
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    // not her or her things
    const hero = state.playerId;
    for (const e of data.entities) {
      expect(e.id).not.toBe(hero);
      expect(e.c.item?.carriedBy ?? null).not.toBe(hero);
    }
    const carried = new Set(data.entities.map((e) => e.id));
    for (const k of Object.values(ids)) expect(carried.has(k)).toBe(true);
    for (const seg of worms.segs) expect(carried.has(seg)).toBe(true);
    // her own tables stay behind
    for (const k of ['u', 'conduct', 'skills', 'mapseen', 'arti'])
      expect(data.tables[k]).toBeUndefined();

    // a game whose Minetown is elsewhere: another dlevel at another depth
    let dest: GameState | null = null;
    const srcDl = minetown(state)!;
    const srcDepth = state.levels[state.currentLevel]!.depth;
    const minesDepth = (g: GameState, dl: number): number =>
      g.dungeons.find((x) => x.id === 'nh:mines')!.depthStart + dl - 1;
    for (let seed = 100; seed < 200 && !dest; seed++) {
      const g = engine.newGame({ seed }).state;
      const dl = minetown(g);
      if (dl !== undefined && dl !== srcDl && minesDepth(g, dl) !== srcDepth) dest = g;
    }
    expect(dest).not.toBeNull();
    const d = dest!;
    const destDl = minetown(d)!;
    d.turn = 300;
    const firstNew = d.nextEntityId;
    pending.ref = { dungeon: 'nh:mines', dlevel: destDl };
    pending.data = data;
    run(d, (ctx) => ctx.goToLevel({ dungeon: 'nh:mines', dlevel: destDl }, 'up'));
    expect(pending.data).toBeNull();
    const map = pending.map;
    const lid = d.currentLevel;
    const level = d.levels[lid]!;
    expect(level.dlevel).toBe(destDl);
    expect(level.depth).not.toBe(state.levels[state.currentLevel]!.depth);
    expect(level.cells).toEqual(data.level.cells);

    // fresh ids, the same things, in their old order
    const olds = data.entities.map((e) => e.id);
    expect(Object.keys(map).length).toBe(olds.length);
    olds.forEach((old, i) => {
      const id = map[String(old)]!;
      expect(id).toBe(firstNew + i);
      expect(d.entities[String(id)]?.def).toBe(data.entities[i]!.def);
    });
    const at = (old: EntityId): EntityId => map[String(old)]!;
    // the shopkeeper's and the priest's level, the bill
    const eshk = table(d, 'eshk')[String(at(ids.shk))] as Nh;
    expect(eshk['shoplevel']).toBe(lid);
    expect((eshk['bill'] as { oid: number }[]).map((b) => b.oid)).toEqual([at(ids.billed)]);
    expect((table(d, 'epri')[String(at(ids.priest))] as Nh)['shrlevel']).toBe(lid);
    // the buried dagger
    const buried = table(d, 'buried')[lid] as { id: number }[];
    expect(buried.map((b) => b.id)).toContain(at(ids.buried));
    // the saddle on the pony, the worm's tail
    expect(table(d, 'saddled')[String(at(ids.saddle))]).toBe(at(ids.pony));
    expect(d.entities[String(at(ids.saddle))]?.c.item?.carriedBy).toBe(at(ids.pony));
    const w = table(d, 'worms')[String(at(ids.worm))] as { segs: number[] };
    expect(w.segs).toEqual(worms.segs.map(at));
    for (const seg of w.segs) expect(table(d, 'wormTail')[String(seg)]).toBe(at(ids.worm));
    // the egg hatches and the lamp burns down as long from now as they had left
    const egg = d.timers.find((t) => t.kind === 'nh:hatch_egg');
    expect(egg?.data).toEqual({ id: at(ids.egg) });
    expect(egg!.at - d.turn).toBe(eggTimer.at - state.turn);
    const lamp = d.timers.find((t) => t.kind === 'nh:burn_object');
    expect((lamp?.data as Nh)['item']).toBe(at(ids.lamp));
    expect(lamp!.at - d.turn).toBe(burnTimer.at - state.turn);
    const rec = table(d, 'burn')[String(at(ids.lamp))] as { due: number; tok: number };
    expect(rec.due).toBe(lamp!.at);
    expect(nh(d)['burnTok']).toBeGreaterThanOrEqual(rec.tok);
    // object ages move onto the new clock (the lamp's is its fuel)
    const age = (s: GameState, id: EntityId) => s.entities[String(id)]?.c.item?.age;
    expect(age(d, at(ids.egg))).toBe(age(state, ids.egg)! + d.turn - state.turn);
    expect(age(d, at(ids.lamp))).toBe(age(state, ids.lamp));
    // the level's records under its new id, stamps on the new clock
    const shift = d.turn - state.turn;
    expect(nh(d)['graveyard']).toContain(lid);
    expect(table(d, 'stasis')[lid]).toBe(state.turn + 40 + shift);
    expect((table(d, 'damage')[lid] as { when: number }[])[0]?.when).toBe(state.turn - 5 + shift);
    expect(table(d, 'levflags')[lid]).toEqual({ temperature: 1 });
    const guards = Object.entries(table(d, 'egd'));
    expect(guards.length).toBe(1);
    expect(Number(guards[0]![0])).toBeGreaterThanOrEqual(firstNew + olds.length);
    expect((guards[0]![1] as Nh)['gdlevel']).toBe(lid);
    // nothing of the dead game's hero came along
    expect(getPlayer(d).id).toBe(d.playerId);
    expect(Object.values(d.entities).filter((e) => e.c.player).length).toBe(1);

    // (the doors as the level came; one set across observations, as a long run passes it: a
    // wall dug beside a door becomes a doorway, as C's mdig_tunnel(): seed 1's Minetown has one
    // dug in its 30 turns since m32 step 6 moved the new-game draws)
    const doorsChecked = new Set<string>();
    expect(checkInvariants(d, engine.registry, { doorsChecked })).toEqual([]);
    // and the level plays on
    for (let i = 0; i < 30 && !d.gameOver; i++) engine.stepAll(d, { type: 'search' });
    expect(checkInvariants(d, engine.registry, { doorsChecked })).toEqual([]);
  });

  test('an unclassified table throws in strict mode and stays behind in play', () => {
    const { state } = engine.newGame({ seed: 1 });
    nh(state)['someNewTable'] = { [String(state.playerId)]: 1 };
    expect(() => extractBones(state, state.currentLevel, state.turn)).toThrow(/someNewTable/);
    setBonesStrict(false);
    // the level's own records: a graveyard, a wand of stasis, shop damage, a parked guard (no
    // entity: his corridor still to be taken back), a level flag and her VISITED mark
    const was = state.currentLevel;
    const n = nh(state);
    n['graveyard'] = [was];
    n['stasis'] = { [was]: state.turn + 40 };
    n['damage'] = { [was]: [{ x: 3, y: 3, when: state.turn - 5, cost: 0, typ: 'nh:floor' }] };
    const gone = state.nextEntityId++;
    n['egd'] = { [String(gone)]: { gdlevel: was, fakecorr: [], parked: true } };
    n['levflags'] = { [was]: { temperature: 1, visited: true } };
    const data = extractBones(state, state.currentLevel, state.turn);
    expect(data.tables['someNewTable']).toBeUndefined();
    expect(Object.hasOwn(BONES_TABLES, 'someNewTable')).toBe(false);
  });

  test('an unclassified timer kind throws in strict mode', () => {
    const { state } = engine.newGame({ seed: 1 });
    state.timers.push({ at: state.turn + 5, seq: state.seq++, kind: 'bt:unknown', data: {} });
    expect(() => extractBones(state, state.currentLevel, state.turn)).toThrow(/bt:unknown/);
  });
});
