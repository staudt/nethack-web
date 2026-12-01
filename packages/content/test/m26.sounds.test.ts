// m26 step 2: the level's sounds. Each source is put on a hand-built level (its typed room and the
// monster it needs) and dosounds() is run a few thousand times inside one probe step: the lines
// heard are exactly the source's (all of them over that many turns, as C's rn2() picks), and the
// ones it must never give are absent. Then the fountain and sink counts after each terrain change.
// ref: src/sounds.c dosounds() and its helpers; src/vault.c gd_sound(); src/shk.c tended_shop(),
// noisy_shop(); src/mklev.c count_level_features(); src/mkmaze.c set_levltyp()
import {
  cellRules,
  computeVisible,
  createEngine,
  getPlayer,
  type Ctx,
  type DefId,
  type GameState,
  type Level,
  type Mod,
  type Room,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { altarOf } from '../src/aligntyp';
import { setEpri, TEMPLE, type Epri } from '../src/epri';
import { setEshk, type Eshk } from '../src/eshk';
import { FTN_WARNED, breaksink, dryup, setFountainBits } from '../src/fountain';
import { heroFemale } from '../src/gender';
import { vanillaMod } from '../src/index';
import { countLevelFeatures, levelFeat, setFeatureTerrain } from '../src/levelfeat';
import { ORACLE_LEVEL } from '../src/oracle';
import { P, setIntrinsic } from '../src/props';
import { polymorphSink } from '../src/sink';
import { dosounds } from '../src/sounds';
import { T, setTerrain } from '../src/terrain';
import { setURooms } from '../src/urooms';
import { VAULT, setEgd, type Egd } from '../src/vaultstate';
import { wizTerrainWish } from '../src/wizard/terrainwish';
import { BARRACKS, BEEHIVE, COURT, MORGUE, SWAMP, ZOO } from '../src/zoo';
import { addMon } from './helpers';
import { defs, heardKey, levelSetup, plainKit } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'sound-probe',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'sound-probe:run',
      labelKey: 'sound-probe',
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

function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  const r = engine.step(state, { type: 'mod', action: 'sound-probe:run' });
  return r.events.flatMap((e) => (e.type === 'msg' ? [heardKey(e)] : []));
}

/** The distinct lines of `n` turns' dosounds(), sorted. */
function heard(state: GameState, n = 6000): string[] {
  const keys = run(state, (ctx) => {
    for (let i = 0; i < n; i++) dosounds(ctx);
  });
  return [...new Set(keys)].sort();
}

const lvl = (st: GameState): Level => st.levels['dlvl1']!;
const room = (lx: number, ly: number, hx: number, hy: number, type?: DefId): Room => ({
  lx,
  ly,
  hx,
  hy,
  lit: true,
  ...(type ? { type } : {}),
});

// A wide level: the typed room on the left (floor 1..5 x 1..3), a stone column at x=7 out of
// which nothing is seen, the hero on the right at 12,2.
const WIDE = [
  '.......  ........',
  '.......  ........',
  '.......  ...@....',
  '.......  ........',
  '.......  ........',
];

function setup(type?: DefId, seed = 1) {
  const s = levelSetup(WIDE, seed);
  plainKit(s.state);
  if (type) lvl(s.state).rooms.push(room(1, 1, 5, 3, type));
  return s;
}

const hallucinate = (st: GameState): void => setIntrinsic(getPlayer(st), P.HALLUC, true);

describe('dosounds(): fountains and sinks', () => {
  test('a plain level is silent and draws nothing', () => {
    const s = setup();
    let draws = 0;
    const keys = run(s.state, (ctx) => {
      const rn2 = ctx.rng.rn2.bind(ctx.rng);
      ctx.rng.rn2 = (k: number): number => {
        draws++;
        return rn2(k);
      };
      for (let i = 0; i < 3000; i++) dosounds(ctx);
      ctx.rng.rn2 = rn2;
    });
    expect(keys.filter((k) => k.startsWith('sound.'))).toEqual([]);
    expect(draws).toBe(0);
  });

  test('a fountain bubbles; hallucinating, a soda fountain', () => {
    const s = setup();
    setTerrain(lvl(s.state), 14, 1, T.fountain);
    expect(heard(s.state)).toEqual(['sound.fountain.0', 'sound.fountain.1', 'sound.fountain.2']);
    hallucinate(s.state);
    expect(heard(s.state)).toEqual(['sound.fountain.1', 'sound.fountain.2', 'sound.fountain.3']);
  });

  test('a sink drips and gurgles; hallucinating, dishes are washed', () => {
    const s = setup();
    setTerrain(lvl(s.state), 14, 1, T.sink);
    expect(heard(s.state)).toEqual(['sound.sink.0', 'sound.sink.1']);
    hallucinate(s.state);
    expect(heard(s.state)).toEqual(['sound.sink.1', 'sound.sink.2']);
  });

  test('underwater, she hears nothing', () => {
    const s = setup();
    setTerrain(lvl(s.state), 14, 1, T.fountain);
    (s.state.modData['nh'] as Record<string, unknown>)['uinwater'] = true;
    expect(heard(s.state)).toEqual([]);
  });
});

describe('dosounds(): rooms and their monsters', () => {
  test('a court is heard while a sleeping non-animal or a lord is in it', () => {
    const s = setup(COURT);
    addMon(s.state, 'nh:jackal', 2, 2, { asleep: true }); // an animal: never
    expect(heard(s.state)).toEqual([]);
    const lord = addMon(s.state, 'nh:dwarf_lord', 3, 2);
    expect(heard(s.state)).toEqual(['sound.court.0', 'sound.court.1', 'sound.court.2']);
    hallucinate(s.state);
    expect(heard(s.state)).toEqual(['sound.court.1', 'sound.court.2', 'sound.court.3']);
    // a lord outside the court is not heard
    s.state.entities[String(lord)]!.c.pos = { level: 'dlvl1', x: 14, y: 3 };
    expect(heard(s.state)).toEqual([]);
  });

  test('"Off with his head!" for a male hero', () => {
    const s = setup(COURT);
    addMon(s.state, 'nh:dwarf_lord', 3, 2);
    const keys = heard(s.state);
    expect(keys).toContain(heroFemale(s.state) ? 'sound.court.2' : 'sound.court.2.m');
  });

  test('a swamp: mosquitoes and marsh gas; hallucinating, Donald Duck', () => {
    const s = setup(SWAMP);
    expect(heard(s.state)).toEqual(['sound.swamp.0', 'sound.swamp.1']);
    hallucinate(s.state);
    expect(heard(s.state)).toEqual(['sound.swamp.1', 'sound.swamp.2']);
  });

  test('a beehive with a killer bee in it; hallucinating, the bonnet', () => {
    const s = setup(BEEHIVE);
    addMon(s.state, 'nh:killer_bee', 2, 2);
    expect(heard(s.state)).toEqual(['sound.beehive.0', 'sound.beehive.1']);
    hallucinate(s.state);
    expect(heard(s.state)).toEqual(['sound.beehive.1', 'sound.beehive.2']);
  });

  test('a morgue with an undead monster in it', () => {
    const s = setup(MORGUE);
    addMon(s.state, 'nh:jackal', 2, 2, { asleep: true });
    expect(heard(s.state)).toEqual([]);
    addMon(s.state, 'nh:kobold_zombie', 3, 2);
    expect(heard(s.state)).toEqual(['sound.morgue.0', 'sound.morgue.1']);
    hallucinate(s.state);
    expect(heard(s.state)).toEqual(['sound.morgue.1', 'sound.morgue.2']);
  });

  test('a barracks: a sleeping soldier, or a sixth awake one', () => {
    const s = setup(BARRACKS);
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) ids.push(addMon(s.state, 'nh:soldier', 1 + i, 1));
    expect(heard(s.state)).toEqual([]);
    addMon(s.state, 'nh:soldier', 1, 3);
    const six = ['sound.barracks.0', 'sound.barracks.1', 'sound.barracks.2'];
    expect(heard(s.state)).toEqual(six);
    const s2 = setup(BARRACKS);
    addMon(s2.state, 'nh:soldier', 2, 2, { asleep: true });
    expect(heard(s2.state)).toEqual(six);
    hallucinate(s2.state);
    expect(heard(s2.state)).toEqual(['sound.barracks.1', 'sound.barracks.2', 'sound.barracks.3']);
  });

  test('a zoo with a sleeping monster or an animal in it', () => {
    const s = setup(ZOO);
    addMon(s.state, 'nh:soldier', 2, 2); // awake, not an animal
    expect(heard(s.state)).toEqual([]);
    addMon(s.state, 'nh:jackal', 3, 2);
    expect(heard(s.state)).toEqual(['sound.zoo.0', 'sound.zoo.1']);
    hallucinate(s.state);
    expect(heard(s.state)).toEqual(['sound.zoo.1', 'sound.zoo.2']);
  });

  test('an untyped or unfilled room is silent', () => {
    const s = setup();
    lvl(s.state).rooms.push({ ...room(1, 1, 5, 3, ZOO), filled: false });
    addMon(s.state, 'nh:jackal', 3, 2);
    expect(heard(s.state)).toEqual([]);
  });
});

describe('dosounds(): the vault', () => {
  test('footsteps, and someone searching an empty vault or counting its gold', () => {
    const s = setup(VAULT);
    expect(heard(s.state)).toEqual(['sound.vault.footsteps', 'sound.vault.searching']);
    s.give('nh:gold_piece', { quantity: 50, at: { level: 'dlvl1', x: 2, y: 2 } });
    expect(heard(s.state)).toEqual(['sound.vault.counting', 'sound.vault.footsteps']);
    hallucinate(s.state);
    expect(heard(s.state)).toEqual(['sound.vault.quarterback', 'sound.vault.scrooge']);
  });

  test('silent while its guard is on the level or she is in it', () => {
    const s = setup(VAULT);
    const gd = addMon(s.state, 'nh:guard', 16, 4, { peaceful: true });
    setEgd(s.ctx, gd, {
      fcbeg: 0,
      vroom: 0,
      gdx: 16,
      gdy: 4,
      ogx: 16,
      ogy: 4,
      gdlevel: 'dlvl1',
      warncnt: 0,
      gddone: false,
      dropgoldcnt: 0,
      fakecorr: [],
    } satisfies Egd);
    expect(heard(s.state)).toEqual([]);
    const s2 = setup(VAULT);
    setURooms(s2.ctx, [0], []);
    expect(heard(s2.state)).toEqual([]);
  });
});

describe('dosounds(): the shop and the temple', () => {
  function shop() {
    const s = setup('nh:tool_shop');
    const shk = addMon(s.state, 'nh:shopkeeper', 5, 2, { peaceful: true });
    setEshk(s.ctx, shk, {
      shoproom: 0,
      shoplevel: 'dlvl1',
      shoptype: 'nh:tool_shop',
      shk: { x: 5, y: 2 },
      shd: { x: 6, y: 2 },
      robbed: 0,
      credit: 0,
      debit: 0,
      following: false,
      surcharge: false,
      bill: [],
      visitct: 0,
      customer: false,
      shknam: '+Izchak',
    } satisfies Eshk);
    return { s, shk };
  }

  test('a tended shop is heard from outside, and wakes those near its keeper', () => {
    const { s } = shop();
    const sleeper = addMon(s.state, 'nh:jackal', 2, 2, { asleep: true });
    const far = addMon(s.state, 'nh:jackal', 16, 0, { asleep: true }); // dist2 125: too far
    expect(heard(s.state)).toEqual(['sound.shop.0', 'sound.shop.1']);
    expect(s.state.entities[String(sleeper)]?.c.monster?.asleep).toBe(false);
    expect(s.state.entities[String(far)]?.c.monster?.asleep).toBe(true);
    hallucinate(s.state);
    expect(heard(s.state)).toEqual(['sound.shop.1', 'sound.shop.2']);
  });

  test('silent while she is in it or its keeper is out of it', () => {
    const { s } = shop();
    setURooms(s.ctx, [0], [0]);
    expect(heard(s.state)).toEqual([]);
    const { s: s2, shk } = shop();
    s2.state.entities[String(shk)]!.c.pos = { level: 'dlvl1', x: 14, y: 1 };
    expect(heard(s2.state)).toEqual([]);
  });

  function temple() {
    const s = setup(TEMPLE);
    const level = lvl(s.state);
    setTerrain(level, 3, 1, altarOf(1));
    level.shrines = [{ x: 3, y: 1 }];
    const priest = addMon(s.state, 'nh:aligned_cleric', 3, 2, { peaceful: true });
    setEpri(s.ctx, priest, {
      shroom: 0,
      shralign: 1,
      shrpos: { x: 3, y: 1 },
      shrlevel: 'dlvl1',
      intoneTime: 0,
      enterTime: 0,
      peacefulTime: 0,
      hostileTime: 0,
      cheapskate: 0,
    } satisfies Epri);
    return { s, priest };
  }

  test('a priest out of sight: praise, pleas and a sacrifice', () => {
    const { s } = temple();
    const keys = run(s.state, (ctx) => {
      for (let i = 0; i < 6000; i++) dosounds(ctx);
    });
    expect([...new Set(keys)].sort()).toEqual([
      'sound.temple.0',
      'sound.temple.1',
      'sound.temple.2',
    ]);
    hallucinate(s.state);
    expect(heard(s.state)).toEqual([
      'sound.temple.0',
      'sound.temple.1',
      'sound.temple.2',
      'sound.temple.3',
    ]);
  });

  test('the god is named; in sight, no sacrifice is heard; asleep, nothing', () => {
    const { s, priest } = temple();
    probe.fn = (ctx) => {
      for (let i = 0; i < 6000; i++) dosounds(ctx);
    };
    const r = engine.step(s.state, { type: 'mod', action: 'sound-probe:run' });
    const praise = r.events.find((e) => e.type === 'msg' && heardKey(e) === 'sound.temple.0');
    const line = praise?.type === 'msg' ? praise.params?.['line'] : undefined;
    expect(typeof line === 'object' && typeof line.params?.['god']).toBe('string');
    // she stands by the temple: the priest and the altar are in sight
    const level = lvl(s.state);
    level.cells = level.cells.map((c, i) => (c === 0 && i % level.width < 9 ? 1 : c)); // no column
    s.state.visible = computeVisible(level, cellRules(level, defs), { x: 12, y: 2 });
    expect(heard(s.state)).toEqual(['sound.temple.0', 'sound.temple.1']);
    s.state.entities[String(priest)]!.c.monster!.asleep = true;
    expect(heard(s.state)).toEqual([]);
  });
});

describe('dosounds(): the Oracle', () => {
  test('heard on her level unless she is in plain sight; hallucinating, always', () => {
    const s = setup();
    lvl(s.state).def = ORACLE_LEVEL.id;
    addMon(s.state, 'nh:oracle', 2, 2, { peaceful: true }); // behind the stone column
    expect(heard(s.state)).toEqual(['sound.oracle.0', 'sound.oracle.1', 'sound.oracle.2']);
    hallucinate(s.state);
    expect(heard(s.state)).toEqual(['sound.oracle.2', 'sound.oracle.3', 'sound.oracle.4']);
    const s2 = setup();
    lvl(s2.state).def = ORACLE_LEVEL.id;
    addMon(s2.state, 'nh:oracle', 14, 2, { peaceful: true }); // beside her
    expect(heard(s2.state)).toEqual([]);
  });
});

describe('the fountain and sink counts', () => {
  const agrees = (s: { state: GameState; ctx: Pick<Ctx, 'state'> }): void =>
    expect(levelFeat(s.ctx, lvl(s.state))).toEqual(countLevelFeatures(lvl(s.state)));

  test('scanned on first read, then kept through each terrain change', () => {
    const s = setup();
    const level = lvl(s.state);
    setTerrain(level, 14, 1, T.fountain);
    setTerrain(level, 15, 1, T.fountain);
    setTerrain(level, 14, 3, T.sink);
    expect(levelFeat(s.ctx, level)).toEqual({ f: 2, s: 1 });
    expect((s.state.modData['nh'] as { levelFeat?: unknown }).levelFeat).toEqual({
      dlvl1: { f: 2, s: 1 },
    });
    // dryup(): a warned fountain always dries
    setFountainBits(s.ctx, 'dlvl1', 14, 1, FTN_WARNED);
    run(s.state, (ctx) => dryup(ctx, 14, 1, true));
    expect(levelFeat(s.ctx, level)).toEqual({ f: 1, s: 1 });
    agrees(s);
    // breaksink(): the sink becomes a fountain
    run(s.state, (ctx) => breaksink(ctx, 14, 3));
    expect(levelFeat(s.ctx, level)).toEqual({ f: 2, s: 0 });
    agrees(s);
    setFeatureTerrain(s.ctx, level, 16, 1, T.sink);
    expect(levelFeat(s.ctx, level)).toEqual({ f: 2, s: 1 });
    agrees(s);
  });

  test('a polymorphed sink and the wizard terrain wish', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = setup(undefined, seed);
      const level = lvl(s.state);
      setTerrain(level, 12, 2, T.sink); // under her
      expect(levelFeat(s.ctx, level)).toEqual({ f: 0, s: 1 });
      run(s.state, (ctx) => polymorphSink(ctx));
      expect(levelFeat(s.ctx, level).s).toBe(0);
      agrees(s);
    }
    const s = setup();
    const level = lvl(s.state);
    expect(levelFeat(s.ctx, level)).toEqual({ f: 0, s: 0 });
    run(s.state, (ctx) => wizTerrainWish(ctx, 'fountain'));
    expect(levelFeat(s.ctx, level)).toEqual({ f: 1, s: 0 });
    run(s.state, (ctx) => wizTerrainWish(ctx, 'sink'));
    expect(levelFeat(s.ctx, level)).toEqual({ f: 0, s: 1 });
    run(s.state, (ctx) => wizTerrainWish(ctx, 'tree'));
    expect(levelFeat(s.ctx, level)).toEqual({ f: 0, s: 0 });
    agrees(s);
  });
});
