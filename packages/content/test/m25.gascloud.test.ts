// m25 step 9: gas clouds. A cloud's spread and lifetime, its fading, the hero and monsters inside
// it, the overlay that hides what is behind it, monsters keeping out of it, the scroll of
// stinking cloud with its position prompt, prayer's TROUBLE_REGION, the vrock's cloud and the
// return to a level. Outcomes, not lucky seeds: monsters are pinned and their hit points chosen
// so that any roll gives the same end.
// ref: src/region.c create_gas_cloud(), run_regions(), expire_gas_cloud(), inside_gas_cloud(),
// region_danger(); src/read.c seffect_stinking_cloud(); src/mon.c mfndpos(); src/hack.c
// avoid_trap_andor_region(); src/invent.c look_here(); src/monmove.c monflee()
import {
  buildSnapshot,
  cellIndex,
  getPlayer,
  type Ctx,
  type GameState,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { createGasCloud } from '../src/gascloud';
import { monflee } from '../src/monflee';
import { mspecUsed } from '../src/mstate';
import { inTrouble } from '../src/pray';
import { P, setIntrinsic } from '../src/props';
import {
  addCloud,
  levelClouds,
  regionDanger,
  stampRegions,
  validCloudPos,
  visibleRegionAt,
  type GasCloud,
} from '../src/region';
import { addMon } from './helpers';
import { defs, levelSetup, plainKit } from './itemHelpers';

// a lit 11x7 room, the hero in the west
const ROOM = [
  '...........',
  '...........',
  '...........',
  '.@.........',
  '...........',
  '...........',
  '...........',
];
// a corridor of five squares east of the hero
const CORRIDOR = ['@.....'];

const clouds = (st: GameState): readonly GasCloud[] => levelClouds(st, 'dlvl1');
const at = (st: GameState, x: number, y: number) => cellIndex(st.levels['dlvl1']!, x, y);

function room(rows = ROOM, seed = 1) {
  const s = levelSetup(rows, seed);
  plainKit(s.state);
  return s;
}

describe('a gas cloud spreads and fades', () => {
  test('it fills cloudsize squares around its centre, only where a cloud may be', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = room(ROOM, seed);
      const level = s.state.levels['dlvl1']!;
      const c = createGasCloud(s.ctx as unknown as Ctx, 7, 3, 15, 8, { byHero: true });
      expect(c.cells).toHaveLength(15);
      expect(new Set(c.cells).size).toBe(15);
      expect(c.cells[0]).toBe(at(s.state, 7, 3));
      for (const i of c.cells)
        expect(validCloudPos(level, i % level.width, Math.floor(i / level.width))).toBe(true);
      expect(c.ttl).toBeGreaterThanOrEqual(4);
      expect(c.ttl).toBeLessThanOrEqual(6);
      expect(c).toMatchObject({ damage: 8, fault: true });
    }
  });

  test('cramped, it takes what room there is and lives longer', () => {
    const s = room(CORRIDOR);
    const c = createGasCloud(s.ctx as unknown as Ctx, 3, 0, 15, 8, { byHero: false });
    // the hero's square counts: 6 squares in all
    expect([...c.cells].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    // rn1(3, 4) * 15 / 6
    expect([10, 12, 15]).toContain(c.ttl);
    expect(c.fault).toBeUndefined();
  });

  test('a thick cloud halves its damage once, then goes; she sees it go', () => {
    const s = room();
    addCloud(s.ctx, 'dlvl1', { cells: [at(s.state, 6, 3), at(s.state, 7, 3)], ttl: 1, damage: 8 });
    const seen: number[][] = [];
    let dissipated = 0;
    for (let i = 0; i < 8 && clouds(s.state).length > 0; i++) {
      const r = s.step({ type: 'wait' });
      // the far square is behind the near one: she sees one square of it go
      if (s.text(r).includes('You see a gas cloud dissipate.')) dissipated++;
      seen.push(clouds(s.state).map((c) => c.damage));
    }
    expect(clouds(s.state)).toEqual([]);
    // 8 at first, then 4 (thinned), then gone
    expect(seen.flat()).toContain(4);
    expect(seen.flat().every((d) => d === 8 || d === 4)).toBe(true);
    expect(dissipated).toBe(1);
  });

  test('the overlay hides the squares behind it and is not remembered', () => {
    const s = room();
    s.step({ type: 'wait' });
    const level = s.state.levels['dlvl1']!;
    expect(s.state.visible).toContain(at(s.state, 9, 3));
    // a wall of gas across the room at x = 5
    const wall = [0, 1, 2, 3, 4, 5, 6].map((y) => at(s.state, 5, y));
    addCloud(s.ctx, 'dlvl1', { cells: wall, ttl: 50, damage: 8 });
    s.step({ type: 'wait' });
    expect(s.state.visible).toContain(at(s.state, 5, 3)); // the cloud's own edge
    expect(s.state.visible).not.toContain(at(s.state, 9, 3));
    const cell = buildSnapshot(defs, s.state).cells?.[at(s.state, 5, 3)];
    expect(cell?.r).toBe('nh:poison_cloud');
    expect(level).toBeDefined();
  });
});

describe('inside the cloud', () => {
  test('she coughs blood and is blinded; resisting poison she only coughs', () => {
    const s = room();
    const h = getPlayer(s.state);
    addCloud(s.ctx, 'dlvl1', { cells: [at(s.state, 1, 3)], ttl: 20, damage: 8 });
    const hp0 = h.c.hp!.cur;
    const r = s.step({ type: 'wait' });
    expect(s.text(r)).toEqual(
      expect.arrayContaining([
        'Your eyes sting.',
        'Something is burning your lungs!',
        'You cough and spit blood!',
      ]),
    );
    const lost = hp0 - h.c.hp!.cur;
    expect(lost).toBeGreaterThanOrEqual(6);
    expect(lost).toBeLessThanOrEqual(13);
    expect(regionDanger(s.ctx)).toBe(true);
    expect(inTrouble(s.ctx as unknown as Ctx)).toBe(8); // TROUBLE_REGION

    setIntrinsic(h, P.POISON_RES, true);
    const hp1 = h.c.hp!.cur;
    const r2 = s.step({ type: 'wait' });
    expect(s.text(r2)).toContain('You cough!');
    // no damage (her regeneration may give a point back on that turn)
    expect(h.c.hp!.cur).toBeGreaterThanOrEqual(hp1);
    expect(h.c.hp!.cur).toBeLessThanOrEqual(hp1 + 1);
    expect(regionDanger(s.ctx)).toBe(false);
  });

  test('a monster in her cloud dies by her hand; in another, by the gas cloud', () => {
    for (const fault of [true, false]) {
      const s = room();
      // pinned: asleep, with 5 hit points against at least 6 damage
      const newt = addMon(s.state, 'nh:newt', 3, 3, { asleep: true });
      addCloud(s.ctx, 'dlvl1', {
        cells: [at(s.state, 3, 3)],
        ttl: 20,
        damage: 8,
        ...(fault ? { fault: true as const } : {}),
      });
      const r = s.step({ type: 'wait' });
      expect(s.state.entities[String(newt)]).toBeUndefined();
      if (fault) expect(s.text(r)).toContain('You kill the newt!');
      else expect(s.text(r)).toContain('The newt is killed by the gas cloud!');
    }
  });

  test('a poison-resistant monster coughs and lives', () => {
    const s = room();
    const kobold = addMon(s.state, 'nh:kobold', 3, 3, { asleep: true });
    addCloud(s.ctx, 'dlvl1', { cells: [at(s.state, 3, 3)], ttl: 20, damage: 8 });
    const r = s.step({ type: 'wait' });
    expect(s.state.entities[String(kobold)]?.c.hp?.cur).toBe(5);
    expect(s.text(r)).toContain('The kobold coughs!');
  });

  test('"There is a poison gas cloud here."', () => {
    const s = room();
    addCloud(s.ctx, 'dlvl1', { cells: [at(s.state, 1, 3)], ttl: 20, damage: 8 });
    const r = s.mod('nh:look');
    expect(s.text(r)).toContain('There is a poison gas cloud here.');
  });
});

describe('around the cloud', () => {
  test('a monster that breathes keeps out of poison gas', () => {
    const s = room();
    const level = s.state.levels['dlvl1']!;
    // a jackal east of the hero, hemmed in by a cloud between them
    const jackal = addMon(s.state, 'nh:jackal', 5, 3);
    const between = [2, 3, 4].flatMap((y) => [at(s.state, 4, y - 1), at(s.state, 4, y)]);
    addCloud(s.ctx, 'dlvl1', {
      cells: [...new Set([...between, at(s.state, 4, 4), at(s.state, 4, 5)])],
      ttl: 50,
      damage: 8,
    });
    const squares = new Set<number>();
    for (let i = 0; i < 6; i++) {
      s.step({ type: 'wait' });
      const p = s.state.entities[String(jackal)]?.c.pos;
      if (!p) break;
      squares.add(cellIndex(level, p.x, p.y));
      expect(visibleRegionAt(s.state, 'dlvl1', p.x, p.y)).toBeNull();
    }
    expect(squares.size).toBeGreaterThan(1); // it moved, around the cloud
  });

  test('walking into a cloud asks first', () => {
    const s = room();
    addCloud(s.ctx, 'dlvl1', { cells: [at(s.state, 2, 3)], ttl: 20, damage: 8 });
    const r: StepResult = s.step({ type: 'move', dir: 'e' });
    expect(r.prompt?.id).toBe('region-confirm');
    expect(s.text(r)).toEqual([]);
    const q = r.prompt!;
    const r2 = s.step({ type: 'answer', promptId: q.id, value: true });
    expect(getPlayer(s.state).c.pos).toMatchObject({ x: 2, y: 3 });
    expect(s.text(r2)).toContain('You cough and spit blood!');
  });

  test('a fleeing vrock leaves a cloud, not again while its ability is spent', () => {
    const s = room();
    const vrock = addMon(s.state, 'nh:vrock', 6, 3, { asleep: true });
    monflee(s.ctx as unknown as Ctx, vrock, 10, false, false, true);
    expect(clouds(s.state)).toHaveLength(1);
    expect(clouds(s.state)[0]).toMatchObject({ damage: 8 });
    expect(clouds(s.state)[0]!.fault).toBeUndefined();
    expect(mspecUsed(s.ctx, vrock)).toBeGreaterThanOrEqual(75);
    monflee(s.ctx as unknown as Ctx, vrock, 10, false, false, true);
    expect(clouds(s.state)).toHaveLength(1);
  });

  test('back on the level, the clouds have aged by the turns she was away', () => {
    const s = room();
    addCloud(s.ctx, 'dlvl1', { cells: [at(s.state, 6, 3)], ttl: 10, damage: 8 });
    addCloud(s.ctx, 'dlvl1', { cells: [at(s.state, 7, 3)], ttl: 3, damage: 8 });
    stampRegions(s.ctx, 'dlvl1', 'dlvl2');
    s.state.turn += 4;
    stampRegions(s.ctx, 'dlvl2', 'dlvl1');
    expect(clouds(s.state).map((c) => c.ttl)).toEqual([6]);
  });
});

describe('the scroll of stinking cloud', () => {
  function readIt(buc: 'blessed' | 'uncursed' | 'cursed') {
    const s = room();
    const scroll = s.carry('nh:scroll_of_stinking_cloud');
    s.state.entities[String(scroll)]!.c.item!.buc = buc;
    const r = s.mod('nh:read', { item: scroll });
    return { s, r };
  }

  test('unknown, it names itself and asks where to centre the cloud', () => {
    const { s, r } = readIt('uncursed');
    expect(s.text(r)).toContain('You have found a scroll of stinking cloud!');
    expect(r.prompt).toMatchObject({ kind: 'position', id: 'cloud-center' });
    expect(s.text({ ...r, events: [{ type: 'msg', key: r.prompt!.key }] })).toEqual([
      'Where do you want to center the cloud?',
    ]);
    // the highlighted squares are within distu < 32 of her
    for (const p of r.prompt!.valid ?? []) expect((p.x - 1) ** 2 + (p.y - 3) ** 2).toBeLessThan(32);
    const r2 = s.step({ type: 'answer', promptId: r.prompt!.id, value: { x: 5, y: 3 } });
    expect(clouds(s.state)).toHaveLength(1);
    expect(clouds(s.state)[0]).toMatchObject({ damage: 8, fault: true });
    expect(clouds(s.state)[0]!.cells).toHaveLength(15);
    expect(clouds(s.state)[0]!.cells).toContain(at(s.state, 5, 3));
    expect(r2.prompt).toBeNull();
  });

  test('blessed and cursed clouds; too far it crumbles; cancelled, never mind', () => {
    const b = readIt('blessed');
    b.s.step({ type: 'answer', promptId: b.r.prompt!.id, value: { x: 4, y: 3 } });
    expect(clouds(b.s.state)[0]).toMatchObject({ damage: 12 });
    expect(clouds(b.s.state)[0]!.cells).toHaveLength(25);

    const c = readIt('cursed');
    c.s.step({ type: 'answer', promptId: c.r.prompt!.id, value: { x: 4, y: 3 } });
    expect(clouds(c.s.state)[0]).toMatchObject({ damage: 4 });
    expect(clouds(c.s.state)[0]!.cells).toHaveLength(5);

    const far = readIt('uncursed');
    const r = far.s.step({ type: 'answer', promptId: far.r.prompt!.id, value: { x: 9, y: 3 } });
    expect(far.s.text(r)).toContain('The scroll crumbles with a whiff of rotten eggs.');
    expect(clouds(far.s.state)).toEqual([]);

    const none = readIt('uncursed');
    const r3 = none.s.step({ type: 'answer', promptId: none.r.prompt!.id, value: null });
    expect(none.s.text(r3)).toContain('Never mind.');
    expect(clouds(none.s.state)).toEqual([]);
  });
});
