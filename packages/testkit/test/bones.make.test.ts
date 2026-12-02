// m31 step 3: making bones. A dead hero's level becomes a bones file in `StepResult.bones.made`
// (the throwaway copy's savebones()): her ghost asleep on her grave over her corpse, or the undead
// she rises as carrying her things, or her statue holding them; her items mostly cursed and
// unknown; the unique and quest monsters gone, the Oracle kept; the Amulet a fake; pets wild; no
// file where C makes none. ref: src/bones.c can_make_bones(), savebones(); src/end.c
// done_in_by(), really_done()
import {
  bonesKey,
  canMakeBones,
  deathMsg,
  done,
  makemon,
  mdamageu,
  mksobj,
  vanillaMod,
  wizardMod,
  type BonesData,
  type How,
} from '@nh/content';
import {
  createEngine,
  getLevel,
  getPlayer,
  inventoryOf,
  type BonesIO,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Json,
  type LevelRef,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'bm',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'bm:run',
      labelKey: 'bm',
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
const wizEngine = createEngine([vanillaMod, wizardMod, probeMod]);
type Eng = typeof engine;

const run = (eng: Eng, state: GameState, fn: (ctx: Ctx) => void) => {
  probe.fn = fn;
  return eng.step(state, { type: 'mod', action: 'bm:run' as DefId });
};

const CHARACTER = {
  role: 'nh:role_valkyrie' as DefId,
  race: 'nh:race_human' as DefId,
  gender: 'female' as const,
  name: 'Brunhilde',
};

/** Ten things to carry (the Amulet too with `amulet`). */
const KIT: readonly DefId[] = [
  'nh:dagger',
  'nh:arrow',
  'nh:apple',
  'nh:scroll_of_identify',
  'nh:potion_of_water',
  'nh:ring_of_adornment',
  'nh:wand_of_striking',
  'nh:brass_lantern',
  'nh:sack',
  'nh:tin_whistle',
];

interface DeathOpts {
  seed?: number;
  wizard?: boolean;
  /** Where she dies (default the main dungeon's level 5). */
  at?: LevelRef;
  /** The monster that kills her (default a jackal), or how she dies without one. */
  killer?: DefId;
  how?: How;
  amulet?: boolean;
  /** More setup on her level before she dies. */
  prep?: (ctx: Ctx) => void;
}

interface Death {
  state: GameState;
  made: BonesIO['made'];
  events: GameEvent[];
  data: BonesData | null;
  heroPos: { x: number; y: number };
  maxHp: number;
  carried: number;
  /** Her KIT items' ids (the file keeps them; merged stacks may take another's). */
  kitIds: EntityId[];
}

function die(o: DeathOpts = {}): Death {
  const eng = o.wizard ? wizEngine : engine;
  const { state } = eng.newGame({ seed: o.seed ?? 1, character: CHARACTER });
  const at = o.at ?? { dungeon: 'nh:main' as DefId, dlevel: 5 };
  run(eng, state, (ctx) => ctx.goToLevel(at, 'random'));
  let heroPos = { x: 0, y: 0 };
  let maxHp = 0;
  let carried = 0;
  const kitIds: EntityId[] = [];
  let r = run(eng, state, (ctx) => {
    const hero = getPlayer(ctx.state);
    for (const def of KIT) {
      const id = mksobj(ctx, ctx.defs.object(def), { carriedBy: hero.id, init: false });
      kitIds.push(id);
      const it = ctx.state.entities[String(id)]?.c.item;
      if (it) it.known = { buc: true, spe: true }; // she knew them all
    }
    if (o.amulet)
      mksobj(ctx, ctx.defs.object('nh:amulet_of_yendor'), { carriedBy: hero.id, init: false });
    o.prep?.(ctx);
    const p = hero.c.pos;
    if (!p) throw new Error('no hero');
    heroPos = { x: p.x, y: p.y };
    maxHp = hero.c.hp?.max ?? 0;
    carried = inventoryOf(ctx.state, hero.id).length;
    if (o.how) {
      done(ctx, '@nh:cockatrice', o.how);
      return;
    }
    const def = ctx.defs.monster(o.killer ?? 'nh:jackal');
    const kid = makemon(ctx, def, p, { adjacentOk: true, asleep: true, nogroup: true });
    const killer = kid === null ? undefined : ctx.state.entities[String(kid)];
    if (!killer) throw new Error('no killer');
    mdamageu(ctx, 10000, `@${def.id}`, killer);
  });
  const events = [...r.events];
  if (o.wizard) {
    expect(state.pendingPrompt?.prompt.id).toBe('die');
    r = eng.step(state, { type: 'answer', promptId: 'die', value: true });
    events.push(...r.events);
  }
  expect(state.gameOver).not.toBeNull();
  const made = r.bones?.made ?? [];
  const data = (made[0]?.file.data ?? null) as unknown as BonesData | null;
  return { state, made, events, data, heroPos, maxHp, carried, kitIds };
}

type Nh = Record<string, Json>;
const tables = (d: BonesData): Nh => d.tables as Nh;
const table = (d: BonesData, k: string): Nh => (tables(d)[k] ?? {}) as Nh;
const at = (d: BonesData, x: number, y: number): Entity[] =>
  d.entities.filter((e) => e.c.pos?.level === d.level.id && e.c.pos.x === x && e.c.pos.y === y);
const held = (d: BonesData, id: EntityId): Entity[] =>
  d.entities.filter((e) => e.c.item?.carriedBy === id || e.c.item?.containedIn === id);
const monstersOf = (d: BonesData, def: DefId): Entity[] =>
  d.entities.filter((e) => e.c.monster && e.def === def);
const terrainAt = (d: BonesData, x: number, y: number): DefId | undefined =>
  d.level.palette[d.level.cells[y * d.level.width + x] ?? -1];

describe('m31 making bones', () => {
  test('killed by a jackal on DL5: her ghost asleep on her grave over her corpse', () => {
    let pet: EntityId | null = null;
    const r = die({
      wizard: true,
      prep(ctx) {
        // a tame little dog next to her
        const p = getPlayer(ctx.state).c.pos;
        if (!p) return;
        pet = makemon(ctx, ctx.defs.monster('nh:little_dog'), p, { adjacentOk: true });
        const m = pet === null ? undefined : ctx.state.entities[String(pet)]?.c.monster;
        if (m) {
          m.tame = 10;
          m.peaceful = true;
        }
      },
    });
    expect(r.made).toHaveLength(1);
    const file = r.made[0]?.file;
    expect(file?.key).toBe('D0.5');
    expect(r.made[0]?.replace).toBe(false);
    const d = r.data as BonesData;
    const { x, y } = r.heroPos;
    // no hero in the payload
    expect(d.entities.some((e) => e.id === r.state.playerId || e.c.player)).toBe(false);
    // her ghost: named after her, asleep, her level and maximum hit points, EBONES
    const ghosts = monstersOf(d, 'nh:ghost').filter((g) => g.c.pos?.x === x && g.c.pos.y === y);
    expect(ghosts).toHaveLength(1);
    const ghost = ghosts[0] as Entity;
    expect(ghost.c.monster?.asleep).toBe(true);
    expect(ghost.c.hp).toEqual({ cur: r.maxHp, max: r.maxHp });
    expect(ghost.c.monster?.level).toBe(getPlayer(r.state).c.experience?.level);
    expect(table(d, 'mname')[String(ghost.id)]).toBe('Brunhilde');
    expect(table(d, 'ebones')[String(ghost.id)]).toMatchObject({
      role: 'valkyrie',
      race: 'human',
      female: true,
    });
    // the grave with her epitaph (a message), empty (her corpse lies on it)
    expect(terrainAt(d, x, y)).toBe('nh:grave');
    const cell = String(y * d.level.width + x);
    // (a level table travels as the level's entry)
    const engr = table(d, 'engr')[cell] as Nh;
    expect(engr['type']).toBe('headstone');
    expect(engr['msg']).toBe(true);
    expect(JSON.parse(engr['text'] as string)).toEqual({
      key: 'bones.grave',
      params: { name: '=Brunhilde', killer: JSON.stringify(deathMsg('@nh:jackal', 'died')) },
    });
    expect(tables(d)['emptyGraves']).toContain(Number(cell));
    // her corpse (named after her, a name resetobjs() strips as a player's note)
    const corpse = at(d, x, y).find((e) => e.def === 'nh:corpse');
    expect(corpse?.c.item?.corpseOf).toBe('nh:human');
    expect(corpse?.c.item?.name).toBeUndefined();
    // her things: on her square or taken by a monster next to it, mostly cursed, none known
    // (hers: the level may have its own daggers and arrows since m31 step 4's draw)
    const kit = d.entities.filter((e) => r.kitIds.includes(e.id));
    expect(kit.length).toBe(KIT.length);
    expect(kit.filter((e) => e.c.item?.buc === 'cursed').length).toBeGreaterThanOrEqual(5);
    for (const e of kit) {
      expect(e.c.item?.known.buc).toBe(false);
      // obj->known is forgotten for the kinds that use it (oc_uses_known)
      const usesKnown = ['nh:dagger', 'nh:arrow', 'nh:wand_of_striking'].includes(e.def);
      if (usesKnown) expect(e.c.item?.known.spe).toBe(false);
      if (e.def === 'nh:apple') expect(e.c.item?.known.spe).toBe(true);
      expect(e.c.item?.letter).toBeNull();
      expect(e.c.item?.equipped).toBeNull();
    }
    // her pet is wild
    const dog = d.entities.find((e) => e.id === pet);
    expect(dog?.c.monster?.tame).toBeUndefined();
    expect(dog?.c.monster?.peaceful).toBe(false);
    // the cemetery record
    expect(tables(d)['cemetery']).toEqual([
      { who: 'Brunhilde-Val-Hum-Fem-Neu', killer: '@nh:jackal', how: 'died', x, y, turn: d.turn },
    ]);
    // the dying game itself is untouched: her things are hers, no ghost or grave there
    const live = getLevel(r.state);
    expect(inventoryOf(r.state, r.state.playerId).length).toBe(r.carried);
    expect(
      Object.values(r.state.entities).some(
        (e) => e.def === 'nh:ghost' && e.c.pos?.level === live.id,
      ),
    ).toBe(false);
    expect(live.palette[live.cells[y * live.width + x] ?? -1]).not.toBe('nh:grave');
    expect((r.state.modData['nh'] as Nh)['cemetery']).toBeUndefined();
    // no "rises" message for a ghost
    expect(r.events.some((e) => e.type === 'msg' && e.key === 'bones.body_rises')).toBe(false);
  });

  test('outside wizard mode on DL5 one death in two leaves bones (rn2(1 + depth / 4))', () => {
    const outcomes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((seed) => die({ seed }).made.length);
    expect(outcomes).toContain(1);
    expect(outcomes).toContain(0);
    const one = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find((_, i) => outcomes[i] === 1) as number;
    const r = die({ seed: one });
    expect(r.made[0]?.file.key).toBe('D0.5');
    expect(monstersOf(r.data as BonesData, 'nh:ghost').length).toBeGreaterThanOrEqual(1);
  });

  test('none on DL1-3 outside wizard mode; wizard mode makes them there', () => {
    for (const seed of [1, 2, 3, 4])
      expect(die({ seed, at: { dungeon: 'nh:main', dlevel: 3 } }).made).toHaveLength(0);
    expect(die({ wizard: true, at: { dungeon: 'nh:main', dlevel: 3 } }).made).toHaveLength(1);
  });

  test('killed by a wraith she rises as a wraith carrying her things', () => {
    const r = die({ wizard: true, killer: 'nh:wraith' });
    expect(r.events).toContainEqual(
      expect.objectContaining({ key: 'bones.body_rises', params: { mon: '@nh:wraith' } }),
    );
    const d = r.data as BonesData;
    const { x, y } = r.heroPos;
    expect(
      monstersOf(d, 'nh:ghost').filter((g) => table(d, 'mname')[String(g.id)] === 'Brunhilde'),
    ).toHaveLength(0);
    const risen = monstersOf(d, 'nh:wraith').find((w) => w.c.pos?.x === x && w.c.pos.y === y);
    expect(risen).toBeDefined();
    const w = risen as Entity;
    expect(table(d, 'mname')[String(w.id)]).toBe('Brunhilde');
    expect(w.c.monster?.asleep).toBe(true);
    expect(w.c.hp?.max).toBe(r.maxHp);
    expect(table(d, 'ebones')[String(w.id)]).toBeDefined();
    // all her things, carried by it (stacks may merge into its own)
    for (const def of KIT) expect(held(d, w.id).some((e) => e.def === def)).toBe(true);
    // no corpse and no grave
    expect(at(d, x, y).some((e) => e.def === 'nh:corpse')).toBe(false);
    expect(terrainAt(d, x, y)).not.toBe('nh:grave');
  });

  test('killed by a mummy a human rises as a human mummy with a wrapping', () => {
    const r = die({ wizard: true, killer: 'nh:kobold_mummy' });
    const d = r.data as BonesData;
    const mummy = monstersOf(d, 'nh:human_mummy').find(
      (m) => table(d, 'mname')[String(m.id)] === 'Brunhilde',
    );
    expect(mummy).toBeDefined();
    expect(held(d, (mummy as Entity).id).some((e) => e.def === 'nh:mummy_wrapping')).toBe(true);
    expect(r.events).toContainEqual(
      expect.objectContaining({ key: 'bones.body_rises', params: { mon: '@nh:human_mummy' } }),
    );
  });

  test('stoned: her statue holds her things, and no ghost', () => {
    const r = die({ wizard: true, how: 'stoning' });
    const d = r.data as BonesData;
    const { x, y } = r.heroPos;
    const statue = at(d, x, y).find((e) => e.def === 'nh:statue');
    expect(statue?.c.item?.corpseOf).toBe('nh:valkyrie');
    expect(statue?.c.item?.name).toBe('Brunhilde');
    const inside = held(d, (statue as Entity).id);
    for (const def of KIT) expect(inside.some((e) => e.def === def)).toBe(true);
    expect(
      monstersOf(d, 'nh:ghost').filter((g) => table(d, 'mname')[String(g.id)] === 'Brunhilde'),
    ).toHaveLength(0);
  });

  test('burned: her ghost, no corpse and no grave', () => {
    const r = die({ wizard: true, how: 'burning' });
    const d = r.data as BonesData;
    const { x, y } = r.heroPos;
    expect(at(d, x, y).some((e) => e.def === 'nh:ghost')).toBe(true);
    expect(at(d, x, y).some((e) => e.def === 'nh:corpse')).toBe(false);
    expect(terrainAt(d, x, y)).not.toBe('nh:grave');
  });

  test('the Amulet comes back a cursed cheap plastic imitation', () => {
    const d = die({ wizard: true, amulet: true }).data as BonesData;
    expect(d.entities.some((e) => e.def === 'nh:amulet_of_yendor')).toBe(false);
    const fake = d.entities.filter((e) => e.def === 'nh:fake_amulet_of_yendor');
    expect(fake).toHaveLength(1);
    expect(fake[0]?.c.item?.buc).toBe('cursed');
  });

  test('her quest leader is sent away', () => {
    let leader: EntityId | null = null;
    const r = die({
      wizard: true,
      prep(ctx) {
        const p = getPlayer(ctx.state).c.pos;
        if (p) leader = makemon(ctx, ctx.defs.monster('nh:norn'), p, { adjacentOk: true });
      },
    });
    expect(leader).not.toBeNull();
    expect((r.data as BonesData).entities.some((e) => e.def === 'nh:norn')).toBe(false);
  });

  test('the Oracle stays on her level, peaceful', () => {
    const { state } = wizEngine.newGame({ seed: 1, character: CHARACTER });
    const dl = state.dungeons[0]?.special.find((s) => s.id === 'nh:oracle')?.dlevel as number;
    const r = die({
      wizard: true,
      at: { dungeon: 'nh:main', dlevel: dl },
      prep(ctx) {
        for (const e of Object.values(ctx.state.entities))
          if (e.def === 'nh:oracle' && e.c.monster) e.c.monster.peaceful = false;
      },
    });
    expect(r.made[0]?.file.key).toBe('D0.O');
    const oracle = monstersOf(r.data as BonesData, 'nh:oracle');
    expect(oracle).toHaveLength(1);
    expect(oracle[0]?.c.monster?.peaceful).toBe(true);
  });

  test('keys and the levels without bones', () => {
    const { state } = engine.newGame({ seed: 1, character: CHARACTER });
    const main = state.dungeons.find((d) => d.id === 'nh:main');
    const special = (dungeon: DefId, id: DefId): LevelRef => {
      const s = state.dungeons.find((d) => d.id === dungeon)?.special.find((p) => p.id === id);
      if (!s) throw new Error(id);
      return { dungeon, dlevel: s.dlevel };
    };
    expect(bonesKey(state, special('nh:main', 'nh:oracle'))).toBe('D0.O');
    expect(bonesKey(state, special('nh:mines', 'nh:minetown'))).toBe('M0.T');
    expect(bonesKey(state, special('nh:quest', 'nh:qlocate'))).toBe('QVal.L');
    expect(bonesKey(state, special('nh:quest', 'nh:qstart'))).toBeNull();
    expect(bonesKey(state, special('nh:main', 'nh:medusa'))).toBeNull();
    expect(bonesKey(state, { dungeon: 'nh:main', dlevel: main?.levels as number })).toBeNull(); // the Castle
    expect(bonesKey(state, { dungeon: 'nh:sokoban', dlevel: 2 })).toBeNull();
    // the level the Mines leave from (a branch level)
    const mines = main?.branches.find((b) => b.to === 'nh:mines')?.dlevel as number;
    expect(bonesKey(state, { dungeon: 'nh:main', dlevel: mines })).toBeNull();
    // Gehennom's vibrating square level
    const geh = state.dungeons.find((d) => d.id === 'nh:gehennom');
    expect(
      bonesKey(state, { dungeon: 'nh:gehennom', dlevel: (geh?.levels as number) - 1 }),
    ).toBeNull();
    // an ordinary level
    const plain = [2, 3, 4].find((n) => n !== mines && !main?.special.some((s) => s.dlevel === n));
    expect(bonesKey(state, { dungeon: 'nh:main', dlevel: plain as number })).toBe(`D0.${plain}`);
  });

  test('no bones while swallowed', () => {
    const { state } = wizEngine.newGame({ seed: 1, character: CHARACTER });
    run(wizEngine, state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel: 5 }, 'up'));
    let free = false;
    let swallowed = true;
    run(wizEngine, state, (ctx) => {
      free = canMakeBones(ctx);
      // a fog cloud that has her: on her square, holding her
      const p = getPlayer(ctx.state).c.pos;
      const id = p ? makemon(ctx, ctx.defs.monster('nh:fog_cloud'), p, { adjacentOk: true }) : null;
      const cloud = id === null ? undefined : ctx.state.entities[String(id)];
      if (!p || !cloud) throw new Error('no fog cloud');
      cloud.c.pos = { ...p };
      const nh = ctx.state.modData['nh'] as Nh;
      nh['uswallow'] = { mon: cloud.id, tim: 5 };
      nh['ustuck'] = cloud.id;
      swallowed = canMakeBones(ctx);
    });
    expect(free).toBe(true);
    expect(swallowed).toBe(false);
  });
});
