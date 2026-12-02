// m31 step 7: the overview's final resting places and the bones objects picked up again. A level
// made from bones holds its dead heroes' records; the overview lists one once she has seen the
// spot where that hero died (always in wizard mode and at the end of the game), and at her own
// death "you" first. A bow from a bones file is adjusted to her hand when she picks it up.
// ref: src/dungeon.c recalc_mapseen(), interest_mapseen(), print_mapseen(); src/bones.c
// fix_ghostly_obj(); src/pickup.c pickup_object()
import { describe, expect, test } from 'vitest';
import {
  createEngine,
  getLevel,
  type Ctx,
  type DefId,
  type GameEvent,
  type GameState,
  type Level,
  type Mod,
  type Msg,
} from '@nh/core';
import { vanillaMod } from '../src/index';
import { cemeteryOf, type Cemetery } from '../src/bonesopt';
import { clearGhostly, isGhostly, setGhostly } from '../src/ghostly';
import { splitStack } from '../src/items';
import { mapseenOf } from '../src/mapseen';
import { discloseOverview, showOverview } from '../src/overview';
import { T } from '../src/terrain';
import { levelSetup, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'rp',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'rp:run',
      labelKey: 'rp',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
/** Wizard mode is the `wiz` mod being loaded (knoxstate.ts wizardMode()). */
const wizStub: Mod = { id: 'wiz', version: '1', register: () => undefined };
const engine = createEngine([vanillaMod, probeMod]);
const wizEngine = createEngine([vanillaMod, probeMod, wizStub]);
type Eng = typeof engine;

const run = (eng: Eng, state: GameState, fn: (ctx: Ctx) => void): GameEvent[] => {
  probe.fn = fn;
  return eng.step(state, { type: 'mod', action: 'rp:run' as DefId }).events;
};
const overview = (eng: Eng, state: GameState, why: 0 | 1 | 2 = 0): string[] => {
  let out: Msg[] = [];
  run(eng, state, (ctx) => {
    out = showOverview(ctx, why);
  });
  return out.map((m) => render(m));
};
const levelOf = (state: GameState, dlevel: number): Level => {
  const l = Object.values(state.levels).find((x) => x.dungeon === 'nh:main' && x.dlevel === dlevel);
  if (!l) throw new Error(`no level ${dlevel}`);
  return l;
};
const forget = (state: GameState, level: Level): void => {
  state.memory[level.id] = new Array<number>(level.width * level.height).fill(-1);
  const ms = mapseenOf(state, level.id) as { rooms?: unknown } | null;
  if (ms) delete ms.rooms;
};
const go = (eng: Eng, state: GameState, dlevel: number): void => {
  run(eng, state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel }, 'up'));
};

const RISEN = `@killer.ebones_of|${JSON.stringify({
  key: 'bones.mon_of',
  params: { mon: '@nh:human_zombie', name: '=Gudrun' },
})}`;

/**
 * A game on DL2 whose level holds two dead heroes (as a level made from bones does): Brunhilde,
 * killed by a jackal at a floor spot away from the stairs, and before her Gudrun, killed by a
 * risen hero. Her memory of DL2 is blank.
 */
function bonesGame(eng: Eng, seed = 3): { state: GameState; dl2: Level; spot: number } {
  const { state } = eng.newGame({ seed });
  go(eng, state, 2);
  const dl2 = getLevel(state);
  const spot = dl2.cells.findIndex((c, i) => {
    const x = i % dl2.width;
    const y = Math.floor(i / dl2.width);
    return dl2.palette[c] === T.floor && (x !== dl2.up?.x || y !== dl2.up.y);
  });
  const x = spot % dl2.width;
  const y = Math.floor(spot / dl2.width);
  const records: Cemetery[] = [
    { who: 'Brunhilde-Val-Hum-Fem-Neu', killer: '@nh:jackal', how: 'died', x, y, turn: 900 },
    { who: 'Gudrun-Val-Dwa-Fem-Law', killer: RISEN, how: 'died', x, y, turn: 400 },
  ];
  (state.modData['nh'] as Record<string, unknown>)['cemetery'] = { [dl2.id]: records };
  forget(state, dl2);
  return { state, dl2, spot };
}

const RESTING = [
  '      Final resting place for',
  '         Brunhilde-Val-Hum-Fem-Neu, killed by a jackal,',
  '         Gudrun-Val-Dwa-Fem-Law, killed by a human zombie of Gudrun.',
];

describe('m31 the final resting places', () => {
  test('a dead hero is listed once she has seen the spot where that hero died', () => {
    const { state, dl2, spot } = bonesGame(engine);
    // not seen: nothing
    expect(overview(engine, state).filter((l) => l.includes('resting'))).toEqual([]);
    // seen (C's lastseentyp): both records, whose spot it is
    state.memory[dl2.id]![spot] = dl2.cells[spot]!;
    const lines = overview(engine, state);
    const at = lines.indexOf(RESTING[0]!);
    expect(lines.slice(at)).toEqual(RESTING);
    // the overview's copy is known; the level's own records never are (a later death's file
    // carries them unknown, as C's level.bonesinfo)
    expect(mapseenOf(state, dl2.id)?.bones?.map((b) => b.known)).toEqual([true, true]);
    expect(cemeteryOf(state, dl2.id).some((b) => b.known)).toBe(false);
    // once known, always: a level listed for it alone, after she has forgotten the map
    go(engine, state, 3);
    go(engine, state, 4);
    forget(state, dl2);
    const later = overview(engine, state);
    const l2 = later.indexOf('   Level 2:');
    expect(later.slice(l2, l2 + 4)).toEqual(['   Level 2:', ...RESTING]);
  });

  test('a level whose dead she has not found is not listed, unless in wizard mode', () => {
    const plain = bonesGame(engine);
    go(engine, plain.state, 3);
    go(engine, plain.state, 4);
    forget(plain.state, plain.dl2);
    forget(plain.state, levelOf(plain.state, 3));
    expect(overview(engine, plain.state)).not.toContain('   Level 2:');

    const wiz = bonesGame(wizEngine);
    go(wizEngine, wiz.state, 3);
    go(wizEngine, wiz.state, 4);
    forget(wiz.state, wiz.dl2);
    const lines = overview(wizEngine, wiz.state);
    const l2 = lines.findIndex((l) => l.startsWith('   Level 2:'));
    expect(l2).toBeGreaterThanOrEqual(0);
    expect(lines.slice(l2 + 1, l2 + 4)).toEqual(RESTING);
  });

  test('at her death the disclosure lists her first, then every dead hero there', () => {
    const { state } = bonesGame(engine);
    const ev = run(engine, state, (ctx) => discloseOverview(ctx, '@nh:soldier_ant'));
    const list = ev.find((e) => e.type === 'list');
    const lines = list?.type === 'list' ? list.items.map((m) => render(m)) : [];
    const at = lines.indexOf(RESTING[0]!);
    expect(lines.slice(at)).toEqual([
      RESTING[0],
      '         you, killed by a soldier ant,',
      RESTING[1],
      RESTING[2],
    ]);
    // she did not die on DL1: no line there
    expect(lines.slice(0, at).some((l) => l.includes('you,'))).toBe(false);
  });
});

describe('m31 fix_ghostly_obj()', () => {
  test('a bow from a bones file is adjusted to her hand when picked up, once', () => {
    const s = levelSetup();
    const bow = s.floor('nh:bow');
    setGhostly(s.ctx, bow);
    const r = s.mod('nh:pickup');
    expect(s.text(r)).toContain('You make adjustments to the bow to suit your right hand.');
    expect(isGhostly(s.state, bow)).toBe(false);
    // dropped and picked up again: no adjustment
    s.mod('nh:drop', { item: bow });
    expect(s.state.entities[String(bow)]?.c.pos).toBeDefined();
    expect(s.text(s.mod('nh:pickup')).some((t) => t.includes('adjustments'))).toBe(false);
  });

  test('any other object loses the mark silently; a split stack keeps it', () => {
    const s = levelSetup();
    const dagger = s.floor('nh:dagger');
    setGhostly(s.ctx, dagger);
    const r = s.mod('nh:pickup');
    expect(s.text(r).some((t) => t.includes('adjustments'))).toBe(false);
    expect(isGhostly(s.state, dagger)).toBe(false);
    expect(s.state.modData['nh'] as Record<string, unknown>).not.toHaveProperty('ghostly');

    const arrows = s.floor('nh:arrow', { quantity: 5 });
    setGhostly(s.ctx, arrows);
    const part = splitStack(s.ctx, arrows, 2);
    expect(isGhostly(s.state, part)).toBe(true);
    clearGhostly(s.ctx, arrows);
    expect(isGhostly(s.state, part)).toBe(true);
  });
});
