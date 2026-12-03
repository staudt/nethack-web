// Milestone 6b1: Minetown in the Mines. Where the layout puts it, which variant a new level
// gets, that every variant builds a town at 80x21 and on bigger maps (stairs reachable from each
// other, a temple with a shrine altar, typed shops and a peaceful Watch), and that kicking a town door
// on a real Minetown warns, then angers the Watch.
import { ALIGNED_CLERIC, altarAlign, epriOf, vanillaMod } from '@nh/content';
import {
  DIRS,
  createEngine,
  getLevel,
  getPlayer,
  inRooms,
  inTown,
  inventoryOf,
  isPlainFloor,
  mapBlock,
  sortedIds,
  type Ctx,
  type DefId,
  type DungeonLayout,
  type GameState,
  type Level,
  type Mod,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { checkInvariants } from '../src/index';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'mt-probe',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'mt-probe:run',
      labelKey: 'mt-probe',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const engine = createEngine([vanillaMod, probeMod]);
const defs = engine.registry;

function run(state: GameState, fn: (ctx: Ctx) => void): void {
  probe.fn = fn;
  engine.step(state, { type: 'mod', action: 'mt-probe:run' });
}
const mines = (state: GameState): DungeonLayout => {
  const d = state.dungeons.find((x) => x.id === 'nh:mines');
  if (!d) throw new Error('no Mines');
  return d;
};

/** A new game (seed) with its Minetown made and the hero on it, at `width` x `height`. */
function minetown(seed: number, width = 80, height = 21): { state: GameState; level: Level } {
  const { state } = engine.newGame({ seed, width, height });
  const town = mines(state).special.find((s) => s.id === 'nh:minetown');
  if (!town) throw new Error(`seed ${seed}: no Minetown`);
  run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:mines', dlevel: town.dlevel }, 'up'));
  return { state, level: getLevel(state) };
}

/** The variants with a town (Orcish Town, minetn-1, is tested in content's orctown.test.ts). */
const VARIANTS = [
  'nh:minetn-2',
  'nh:minetn-3',
  'nh:minetn-4',
  'nh:minetn-5',
  'nh:minetn-6',
  'nh:minetn-7',
];
const SHOPS = [
  'nh:shop',
  'nh:tool_shop',
  'nh:food_shop',
  'nh:candle_shop',
  'nh:wand_shop',
  'nh:book_shop',
];

describe('Minetown placement', () => {
  test('exactly once, on Mines level 3 or 4, both over seeds', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 200; seed++) {
      const { state } = engine.newGame({ seed });
      const special = mines(state).special.filter((s) => s.id === 'nh:minetown');
      expect(special).toHaveLength(1);
      const dl = special[0]?.dlevel ?? 0;
      expect([3, 4]).toContain(dl);
      seen.add(dl);
      for (const d of state.dungeons)
        if (d.id !== 'nh:mines') expect(d.special.map((x) => x.id)).not.toContain('nh:minetown');
    }
    expect([...seen].sort()).toEqual([3, 4]);
  });
});

describe('Minetown variants', () => {
  // seeds grouped by the variant their Minetown got
  const bySeed = new Map<string, number[]>();
  for (let seed = 1; seed <= 90; seed++) {
    const { level } = minetown(seed);
    const list = bySeed.get(level.def ?? '') ?? [];
    list.push(seed);
    bySeed.set(level.def ?? '', list);
  }

  test('the variant roll covers all seven', () => {
    expect([...bySeed.keys()].sort()).toEqual(['nh:minetn-1', ...VARIANTS]);
  });

  test.each(VARIANTS)('%s builds a town at 80x21', (variant) => {
    for (const seed of (bySeed.get(variant) ?? []).slice(0, 6)) {
      const { state, level } = minetown(seed);
      expect(level.def).toBe(variant);
      isTown(state, level);
    }
  });
});

/** A built Minetown: stairs, invariants, one temple with an altar, typed shops, the Watch. */
function isTown(state: GameState, level: Level): void {
  expect(level.town).toBe(true);
  expect(level.up && level.down).toBeTruthy();
  expect(checkInvariants(state, defs)).toEqual([]);
  const altar = (r: (typeof level.rooms)[number]): boolean => {
    for (let y = r.ly; y <= r.hy; y++)
      for (let x = r.lx; x <= r.hx; x++)
        if (level.palette[level.cells[y * level.width + x] ?? -1]?.startsWith('nh:altar_'))
          return true;
    return false;
  };
  const temples = level.rooms.filter((r) => r.type === 'nh:temple');
  expect(temples).toHaveLength(1);
  expect(temples.every(altar)).toBe(true);
  // its altar is the level's one shrine (6b2), inside the temple
  expect(level.shrines).toHaveLength(1);
  const [shrine] = level.shrines ?? [];
  const t = temples[0];
  if (!shrine || !t) throw new Error('no shrine');
  expect(level.palette[level.cells[shrine.y * level.width + shrine.x] ?? -1]).toMatch(/^nh:altar_/);
  expect(inRooms(level, shrine.x, shrine.y)).toContain(level.rooms.indexOf(t));
  // its priest (6b2): one, peaceful, in the temple, of the altar's alignment, with his gear
  const priests = priestsOn(state, level.id);
  expect(priests).toHaveLength(1);
  const priest = state.entities[String(priests[0])];
  const pp = priest?.c.pos;
  if (!priest || !pp) throw new Error('no priest');
  expect(priest.c.monster?.peaceful).toBe(true);
  expect(inRooms(level, pp.x, pp.y)).toContain(level.rooms.indexOf(t));
  const altarId = level.palette[level.cells[shrine.y * level.width + shrine.x] ?? -1] ?? '';
  expect(epriOf({ state }, priest.id)).toMatchObject({
    shroom: level.rooms.indexOf(t),
    shralign: altarAlign(altarId as DefId),
    shrpos: shrine,
    shrlevel: level.id,
  });
  const gear = inventoryOf(state, priest.id).map((o) => o.def);
  for (const d of ['nh:mace', 'nh:small_shield', 'nh:gold_piece']) expect(gear).toContain(d);
  // a robe, or 1 time in 7 a cloak of protection or of magic resistance (m_initinv())
  expect(
    gear.some((d) =>
      ['nh:robe', 'nh:cloak_of_protection', 'nh:cloak_of_magic_resistance'].includes(d),
    ),
  ).toBe(true);
  // at least the candle shop is always there (no chance roll in any variant)
  expect(level.rooms.some((r) => r.type === 'nh:candle_shop')).toBe(true);
  for (const r of level.rooms) if (r.type) expect([...SHOPS, 'nh:temple']).toContain(r.type);
  const watch = sortedIds(state)
    .map((id) => state.entities[String(id)])
    .filter((e) => e?.c.pos?.level === level.id && e.def.startsWith('nh:watch'));
  expect(watch.length).toBeGreaterThanOrEqual(5);
  for (const w of watch) expect(w?.c.monster?.peaceful).toBe(true);
  // the Watch stands in town
  expect(watch.some((w) => w?.c.pos && inTown(level, w.c.pos.x, w.c.pos.y))).toBe(true);
}

/** The temple priests on a level. */
function priestsOn(state: GameState, levelId: string): number[] {
  return sortedIds(state).filter((id) => {
    const e = state.entities[String(id)];
    return e?.def === ALIGNED_CLERIC && e.c.pos?.level === levelId;
  });
}

describe('College Town', () => {
  test('has its two kobold shamans in every build (ref: dat/minetn-4.lua)', () => {
    let builds = 0;
    for (let seed = 1; seed <= 200 && builds < 6; seed++) {
      const { state, level } = minetown(seed);
      if (level.def !== 'nh:minetn-4') continue;
      builds++;
      const shamans = sortedIds(state).filter((id) => {
        const e = state.entities[String(id)];
        return e?.def === 'nh:kobold_shaman' && e.c.pos?.level === level.id;
      });
      expect(shamans, `seed ${seed}`).toHaveLength(2);
    }
    expect(builds).toBe(6);
  });
});

describe('Minetown variants on bigger maps', () => {
  // The maps are 76 or fewer columns wide (Grotto 75) and Bustling's stair regions count from
  // the right edge: every variant must still build, centred, with its stairs where they belong.
  for (const [w, h] of [
    [120, 40],
    [100, 30],
  ] as const) {
    test(`every variant builds a town at ${w}x${h}`, () => {
      const seen = new Map<string, number>();
      for (let seed = 1; seed <= 60; seed++) {
        const { state, level } = minetown(seed, w, h);
        const v = level.def ?? '';
        if ((seen.get(v) ?? 0) >= 4) continue;
        seen.set(v, (seen.get(v) ?? 0) + 1);
        expect(level.width).toBe(w);
        if (v === 'nh:minetn-1') continue; // Orcish Town: no town left (orctown.test.ts)
        isTown(state, level);
        if (v === 'nh:minetn-6') {
          // Bustling: up stairs left of the town block, down stairs right of it
          const block = mapBlock(defs.level(v as DefId), w, h);
          if (!block) throw new Error('Bustling has a map block');
          expect(level.up?.x).toBeLessThan(block.x + 1);
          expect(level.down?.x).toBeGreaterThan(block.x + block.w - 2);
        }
      }
      expect([...seen.keys()].sort()).toEqual(['nh:minetn-1', ...VARIANTS]);
    });
  }
});

describe('kicking a door in a real Minetown', () => {
  const keys = (r: StepResult): string[] =>
    r.events.flatMap((e) => (e.type === 'msg' && e.key ? [e.key] : []));
  const terrainAt = (level: Level, x: number, y: number): string =>
    level.palette[level.cells[y * level.width + x] ?? -1] ?? '';
  const DOORS = ['nh:door_closed', 'nh:door_locked'];

  /**
   * Sets up the kick: every monster pinned (speed 0, so nothing moves or fights), the hero weak
   * (the door rarely gives way) on free floor in town beside a closed town door, and a watchman
   * moved right behind her, where he sees her. Returns the door, the kick direction and the
   * Watch, or null when this town has no such door.
   */
  function atTownDoor(state: GameState, level: Level) {
    const taken = new Set<string>();
    const watch: number[] = [];
    for (const id of sortedIds(state)) {
      const e = state.entities[String(id)];
      if (e?.c.pos?.level !== level.id || id === state.playerId) continue;
      taken.add(`${e.c.pos.x},${e.c.pos.y}`);
      if (e.c.actor) e.c.actor.speed = 0;
      if (e.def.startsWith('nh:watch')) watch.push(id);
    }
    if (watch.length === 0) return null; // Orcish Town: no Watch
    const free = (x: number, y: number): boolean =>
      isPlainFloor(defs, level, x, y) && inTown(level, x, y) && !taken.has(`${x},${y}`);
    for (let i = 0; i < level.cells.length; i++) {
      const door = { x: i % level.width, y: Math.floor(i / level.width) };
      if (!DOORS.includes(terrainAt(level, door.x, door.y)) || !inTown(level, door.x, door.y))
        continue;
      for (const dir of ['n', 's', 'e', 'w'] as const) {
        // the hero stands on the far side of `dir`, the watchman one step behind her
        const d = DIRS[dir];
        const hero = { x: door.x - d.x, y: door.y - d.y };
        const behind = { x: door.x - 2 * d.x, y: door.y - 2 * d.y };
        if (!free(hero.x, hero.y) || !free(behind.x, behind.y)) continue;
        const w = state.entities[String(watch[0])];
        const hp = getPlayer(state).c.pos;
        if (!w?.c.pos || !hp) throw new Error('no watchman or hero');
        Object.assign(hp, hero);
        Object.assign(w.c.pos, behind);
        const h = getPlayer(state);
        if (h.c.attributes) Object.assign(h.c.attributes, { str: 3, dex: 3, con: 3 });
        return { door, dir, watch };
      }
    }
    return null;
  }
  const kick = (state: GameState, dir: string): StepResult => {
    engine.step(state, { type: 'mod', action: 'nh:kick' });
    const p = state.pendingPrompt?.prompt;
    if (!p) throw new Error('no kick prompt');
    return engine.stepAll(state, { type: 'answer', promptId: p.id, value: dir });
  };

  test('the first kick that leaves the door standing is warned about, the next angers the Watch', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const { state, level } = minetown(seed);
      const set = atTownDoor(state, level);
      if (!set) continue;
      const before = terrainAt(level, set.door.x, set.door.y);
      const peaceful = (): boolean[] =>
        set.watch.map((id) => state.entities[String(id)]?.c.monster?.peaceful === true);
      const k1 = keys(kick(state, set.dir));
      if (terrainAt(level, set.door.x, set.door.y) !== before) continue; // it gave way
      expect(k1).toContain('watch.stop_damaging_door');
      expect(peaceful().every(Boolean)).toBe(true);
      const k2 = keys(kick(state, set.dir));
      if (terrainAt(level, set.door.x, set.door.y) !== before) continue;
      expect(k2).toContain('watch.halt_vandal');
      expect(set.watch.length).toBeGreaterThanOrEqual(5);
      expect(peaceful().some(Boolean)).toBe(false); // the whole Watch
      expect(checkInvariants(state, defs)).toEqual([]);
      return;
    }
    throw new Error('no seed with a town door and two kicks that leave it standing');
  });
});

describe('the temple priest of a real Minetown', () => {
  /** The first seed (from `from`) whose Minetown is `variant`. */
  function townOf(variant: string, from = 1) {
    for (let seed = from; seed < from + 200; seed++) {
      const t = minetown(seed);
      if (t.level.def === variant) return t;
    }
    throw new Error(`no ${variant}`);
  }

  test.each(VARIANTS)('%s: he stays in his temple while the hero waits', (variant) => {
    const { state, level } = townOf(variant);
    const hero = getPlayer(state);
    if (hero.c.hp) hero.c.hp = { cur: 100000, max: 100000 };
    const [id] = priestsOn(state, level.id);
    const ti = level.rooms.findIndex((r) => r.type === 'nh:temple');
    // doors as the level was made: tunnelling dwarves may dig the walls beside one (as in C)
    const doorsChecked = new Set<string>();
    expect(checkInvariants(state, defs, { doorsChecked })).toEqual([]);
    for (let t = 0; t < 300 && !state.gameOver; t++) {
      engine.stepAll(state, { type: 'mod', action: 'nh:waitanyway' });
      // a monster reading an unknown scroll in her sight asks for a type name (m32 step 3;
      // the minetn-7 runs meet one since m32 step 5's trail and keeping distance)
      if (state.pendingPrompt?.prompt.id === 'call-type')
        engine.step(state, { type: 'answer', promptId: 'call-type', value: null });
      const p = state.entities[String(id)]?.c.pos;
      if (!p) throw new Error('the priest is gone');
      expect(inRooms(level, p.x, p.y)).toContain(ti);
    }
    expect(checkInvariants(state, defs, { doorsChecked })).toEqual([]);
  });

  test('soak invariant: a peaceful priest with his shrine stands in his temple', () => {
    // (seed 2: seed 3 made Orcish Town after m11 step 6's potions moved the stream, and seed 1
    // after m31 step 4's getbones() draw)
    const { state, level } = minetown(2);
    const [id] = priestsOn(state, level.id);
    const priest = state.entities[String(id)];
    const pp = priest?.c.pos;
    if (!priest?.c.monster || !pp) throw new Error('no priest');
    expect(checkInvariants(state, defs)).toEqual([]);
    // moved out onto the up stairs (not in any temple)
    const up = level.up;
    if (!up) throw new Error('no up stairs');
    const hp = getPlayer(state).c.pos;
    if (hp) Object.assign(hp, { x: pp.x, y: pp.y }); // (swap places with the hero)
    Object.assign(pp, { x: up.x, y: up.y });
    expect(checkInvariants(state, defs).join('\n')).toMatch(/priest .* outside his temple/);
    priest.c.monster.peaceful = false; // an angry one may roam
    expect(checkInvariants(state, defs)).toEqual([]);
    priest.c.monster.peaceful = true;
    delete level.shrines; // no shrine left
    expect(checkInvariants(state, defs)).toEqual([]);
  });

  /** The first seed (from `from`) whose Minetown has a temple priest (not Orcish Town). */
  function priestTown(from: number) {
    for (let seed = from; seed < from + 50; seed++) {
      const t = minetown(seed);
      if (priestsOn(t.state, t.level.id).length > 0) return t;
    }
    throw new Error('no Minetown with a priest');
  }

  test('angered, he casts clerical spells at the hero next to him (m7a)', () => {
    const CLERICAL = [
      'mcastu.wounds.itches',
      'mcastu.wounds.appear',
      'mcastu.wounds.severe',
      'mcastu.wounds.covered',
      'mcastu.confused',
      'mcastu.more_confused',
      'mcastu.frozen',
      'mcastu.scales',
      'mcastu.summons',
      'mcastu.need_help',
      'mcastu.lightning',
      'mcastu.fire_pillar',
      'mcastu.geyser',
    ];
    const { state, level } = priestTown(1);
    // doors as the level was made: tunnelling dwarves may dig the walls beside one, or a wall
    // corner into a doorway (as in C's mdig_tunnel(); seeds 1..4 once failed that way here)
    const doorsChecked = new Set<string>();
    expect(checkInvariants(state, defs, { doorsChecked })).toEqual([]);
    const [id] = priestsOn(state, level.id);
    const priest = state.entities[String(id)];
    const pp = priest?.c.pos;
    if (!priest?.c.monster || !pp) throw new Error('no priest');
    priest.c.monster.peaceful = false;
    // only the priest casts here: the town's other spellcasters (a gnomish wizard's psi bolt) go
    for (const k of sortedIds(state)) {
      const e = state.entities[String(k)];
      const caster = e?.c.monster && defs.monster(e.def).attacks.some((a) => a.at === 'magic');
      if (caster && k !== id && e.c.pos?.level === level.id) {
        for (const o of sortedIds(state))
          if (state.entities[String(o)]?.c.item?.carriedBy === k) delete state.entities[String(o)];
        delete state.entities[String(k)];
      }
    }
    const hero = getPlayer(state);
    if (hero.c.hp) hero.c.hp = { cur: 100000, max: 100000 };
    const taken = new Set(
      sortedIds(state).flatMap((k) => {
        const p = state.entities[String(k)]?.c.pos;
        return p && p.level === level.id && !state.entities[String(k)]?.c.item
          ? [`${p.x},${p.y}`]
          : [];
      }),
    );
    const spot = Object.values(DIRS)
      .map((d) => ({ x: pp.x + d.x, y: pp.y + d.y }))
      .find((p) => isPlainFloor(defs, level, p.x, p.y) && !taken.has(`${p.x},${p.y}`));
    if (!spot) throw new Error('no room next to the priest');
    if (hero.c.pos) Object.assign(hero.c.pos, spot);
    const heard = new Set<string>();
    // until his first clerical spell (a paralysis chain can run hundreds of turns in one wait)
    const cast = (): boolean => CLERICAL.some((k) => heard.has(k));
    for (let t = 0; t < 100 && !state.gameOver && !cast(); t++) {
      // (an unidentified object's effect may ask her to name its type: trycall(); skipped)
      if (state.pendingPrompt?.prompt.id === 'call-type')
        engine.step(state, { type: 'answer', promptId: 'call-type', value: null });
      for (const e of engine.stepAll(state, { type: 'mod', action: 'nh:waitanyway' }).events)
        if (e.type === 'msg' && e.key) heard.add(e.key);
    }
    // "casts a spell at you!", or "casts a spell!" for an undirected one (summon insects)
    expect(heard.has('mcastu.casts_at_you') || heard.has('mcastu.casts')).toBe(true);
    expect(cast()).toBe(true);
    // never a mage spell
    for (const k of ['mcastu.psi.slight', 'mcastu.reel', 'mcastu.weaker', 'mcastu.aware'])
      expect(heard).not.toContain(k);
    expect(checkInvariants(state, defs, { doorsChecked })).toEqual([]);
  });

  test('he does not follow the hero off the level, peaceful or angry', () => {
    for (const angry of [false, true]) {
      const { state, level } = priestTown(angry ? 2 : 1);
      const [id] = priestsOn(state, level.id);
      const priest = state.entities[String(id)];
      const pp = priest?.c.pos;
      if (!priest?.c.monster || !pp) throw new Error('no priest');
      priest.c.monster.peaceful = !angry;
      // the hero next to him, on a free square of the temple
      const taken = new Set(
        sortedIds(state).flatMap((k) => {
          const p = state.entities[String(k)]?.c.pos;
          return p && p.level === level.id && !state.entities[String(k)]?.c.item
            ? [`${p.x},${p.y}`]
            : [];
        }),
      );
      const spot = Object.values(DIRS)
        .map((d) => ({ x: pp.x + d.x, y: pp.y + d.y }))
        .find((p) => isPlainFloor(defs, level, p.x, p.y) && !taken.has(`${p.x},${p.y}`));
      if (!spot) throw new Error('no room next to the priest');
      const hp = getPlayer(state).c.pos;
      if (hp) Object.assign(hp, spot);
      const town = mines(state).special[0]?.dlevel ?? 0;
      run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:mines', dlevel: town + 1 }, 'up'));
      expect(getLevel(state).id).not.toBe(level.id);
      expect(state.entities[String(id)]?.c.pos).toMatchObject({
        level: level.id,
        x: pp.x,
        y: pp.y,
      });
      expect(priestsOn(state, getLevel(state).id)).toEqual([]);
    }
  });
});
