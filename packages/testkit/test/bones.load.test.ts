// m31 step 4: finding bones. Game A dies on DL5 and leaves a file; game B, handed that file,
// makes its DL5 from it (getbones(): one time in three, always in wizard mode): her ghost on her
// grave, her cursed things, fresh ids, the monsters' peacefulness worked out for B's hero, a kind
// B has genocided gone, an artifact B already has made ordinary; B's replay reproduces from the
// file it carries; without the file, or with a stale one, the level is made as usual.
// ref: src/bones.c getbones(), resetobjs() (restoring), sanitize_name(); src/restore.c getlev()
// (ghostly)
import {
  artiExists,
  artiInfo,
  artifactOrigin,
  makemon,
  mdamageu,
  mksobj,
  numBones,
  onameItem,
  sanitizeName,
  setGenocided,
  vanillaMod,
  wizardMod,
  type BonesData,
} from '@nh/content';
import {
  createEngine,
  getLevel,
  getPlayer,
  type BonesFile,
  type BonesIO,
  type Character,
  type Ctx,
  type DefId,
  type Entity,
  type GameState,
  type Json,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { bonesSource, checkInvariants, recordGame, runReplay } from '../src/index';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'bl',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'bl:run',
      labelKey: 'bl',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};

const MODS = [vanillaMod, probeMod];
const WIZ_MODS = [vanillaMod, wizardMod, probeMod];
const engine = createEngine(MODS);
const wizEngine = createEngine(WIZ_MODS);
type Eng = typeof engine;

const run = (eng: Eng, state: GameState, fn: (ctx: Ctx) => void) => {
  probe.fn = fn;
  return eng.step(state, { type: 'mod', action: 'bl:run' as DefId });
};

const A_HERO: Partial<Character> = {
  role: 'nh:role_valkyrie',
  race: 'nh:race_human',
  gender: 'female',
  name: 'Brunhilde',
};
const B_HERO: Partial<Character> = {
  role: 'nh:role_valkyrie',
  race: 'nh:race_human',
  gender: 'female',
  name: 'Sigrid',
};

const KIT: readonly DefId[] = [
  'nh:dagger',
  'nh:apple',
  'nh:scroll_of_identify',
  'nh:potion_of_water',
  'nh:ring_of_adornment',
  'nh:wand_of_striking',
  'nh:sack',
];

const DL5 = { dungeon: 'nh:main' as DefId, dlevel: 5 };

/** Game A: she dies on DL5, killed by a pinned jackal; the file her death made (or none). */
function deathFile(o: { seed?: number; wizard?: boolean; prep?: (ctx: Ctx) => void } = {}): {
  file: BonesFile | null;
  heroPos: { x: number; y: number };
} {
  const eng = o.wizard ? wizEngine : engine;
  const { state } = eng.newGame({ seed: o.seed ?? 1, character: A_HERO });
  run(eng, state, (ctx) => ctx.goToLevel(DL5, 'random'));
  let heroPos = { x: 0, y: 0 };
  let r = run(eng, state, (ctx) => {
    const hero = getPlayer(ctx.state);
    for (const def of KIT) {
      const id = mksobj(ctx, ctx.defs.object(def), { carriedBy: hero.id, init: false });
      const it = ctx.state.entities[String(id)]?.c.item;
      if (it) it.known = { buc: true, spe: true };
    }
    o.prep?.(ctx);
    const p = hero.c.pos;
    if (!p) throw new Error('no hero');
    heroPos = { x: p.x, y: p.y };
    const def = ctx.defs.monster('nh:jackal');
    const kid = makemon(ctx, def, p, { adjacentOk: true, asleep: true, nogroup: true });
    const killer = kid === null ? undefined : ctx.state.entities[String(kid)];
    if (!killer) throw new Error('no killer');
    if (killer.c.actor) killer.c.actor.speed = 0;
    mdamageu(ctx, 10000, '@nh:jackal', killer);
  });
  if (o.wizard) r = eng.step(state, { type: 'answer', promptId: 'die', value: true });
  expect(state.gameOver).not.toBeNull();
  return { file: r.bones?.made[0]?.file ?? null, heroPos };
}

interface Arrival {
  state: GameState;
  read: BonesIO['read'];
  /** B's next entity id before the level was made. */
  firstId: number;
}

/** Game B: a new game handed `files` goes to DL5 (and `prep` runs first). */
function arrive(
  files: readonly BonesFile[],
  o: { seed?: number; wizard?: boolean; hero?: Partial<Character>; prep?: (ctx: Ctx) => void } = {},
): Arrival {
  const eng = createEngine(o.wizard ? WIZ_MODS : MODS, { bones: bonesSource(files) });
  const { state } = eng.newGame({ seed: o.seed ?? 7, character: o.hero ?? B_HERO });
  let firstId = 0;
  const r = run(eng as Eng, state, (ctx) => {
    o.prep?.(ctx);
    firstId = ctx.state.nextEntityId;
    ctx.goToLevel(DL5, 'random');
  });
  return { state, read: r.bones?.read ?? [], firstId };
}

const onLevel = (state: GameState): Entity[] => {
  const id = getLevel(state).id;
  return Object.values(state.entities).filter((e) => e.c.pos?.level === id);
};
const nh = (state: GameState, k: string): Record<string, Json> =>
  ((state.modData['nh'] as Record<string, Json>)[k] ?? {}) as Record<string, Json>;

const wizFile = deathFile({ wizard: true });

describe('m31 finding bones', () => {
  test('A dies on DL5; B, levelported there, finds her ghost, her grave and her things', () => {
    const { file, heroPos } = wizFile;
    expect(file?.key).toBe('D0.5');
    const b = arrive([file as BonesFile], { wizard: true });
    const { state } = b;
    expect(b.read).toHaveLength(1);
    expect(b.read[0]?.keep).toBe(false); // unlinked once used
    expect(numBones(state)).toBe(1);
    const level = getLevel(state);
    expect(level.id).toBe('dlvl5');
    const { x, y } = heroPos;
    // the grave with her epitaph over her corpse, her ghost asleep on it
    expect(level.palette[level.cells[y * level.width + x] ?? -1]).toBe('nh:grave');
    const here = onLevel(state);
    const ghost = here.find(
      (e) =>
        e.def === 'nh:ghost' &&
        e.c.pos?.x === x &&
        e.c.pos.y === y &&
        nh(state, 'mname')[String(e.id)] === 'Brunhilde',
    );
    expect(ghost?.c.monster?.asleep).toBe(true);
    expect(ghost?.c.monster?.peaceful).toBe(false);
    expect(here.some((e) => e.def === 'nh:corpse' && e.c.pos?.x === x && e.c.pos.y === y)).toBe(
      true,
    );
    // her things (on the floor or carried by a monster), most cursed, none known
    const ids = new Set(here.filter((e) => e.id !== state.playerId).map((e) => e.id));
    const kit = Object.values(state.entities).filter(
      (e) =>
        KIT.includes(e.def) &&
        (ids.has(e.id) ||
          ids.has(e.c.item?.carriedBy ?? -1) ||
          ids.has(e.c.item?.containedIn ?? -1)),
    );
    // (the file's own objects of those kinds, hers among them)
    const d = file?.data as unknown as BonesData;
    expect(kit).toHaveLength(d.entities.filter((e) => KIT.includes(e.def)).length);
    for (const def of KIT) expect(kit.some((e) => e.def === def)).toBe(true);
    expect(kit.filter((e) => e.c.item?.buc === 'cursed').length).toBeGreaterThanOrEqual(3);
    for (const e of kit) expect(e.c.item?.known.buc).toBe(false);
    // fresh ids, from B's own counter (but B's hero and her pet, which came along)
    const came = here.filter((e) => e.id !== state.playerId && !((e.c.monster?.tame ?? 0) > 0));
    expect(came.length).toBeGreaterThan(KIT.length);
    for (const e of [...came, ...kit]) expect(e.id).toBeGreaterThanOrEqual(b.firstId);
    // the level is whole
    expect(checkInvariants(state, wizEngine.registry)).toEqual([]);
  });

  test('without the file, or with a stale one, DL5 is made as usual', () => {
    const none = arrive([], { wizard: true });
    expect(none.read).toEqual([]);
    expect(numBones(none.state)).toBe(0);
    expect(
      onLevel(none.state).some((e) => nh(none.state, 'mname')[String(e.id)] === 'Brunhilde'),
    ).toBe(false);
    const stale = { ...(wizFile.file as BonesFile), version: 11 };
    const old = arrive([stale], { wizard: true });
    expect(old.read).toEqual([]);
    expect(numBones(old.state)).toBe(0);
    // a file of a game with other mods is not used either (wizard-mode bones stay in wizard games)
    const other = arrive([wizFile.file as BonesFile]);
    expect(other.read).toEqual([]);
  });

  test("B's replay carries the file and reproduces its hash", () => {
    const actions = [
      { type: 'mod', action: 'wiz:levelport' as DefId },
      { type: 'answer', promptId: 'wiz-levelport-dungeon', value: 'nh:main' },
      { type: 'answer', promptId: 'wiz-levelport-level', value: 5 },
    ] as const;
    const rec = recordGame(
      WIZ_MODS,
      {
        seed: 7,
        width: 80,
        height: 21,
        character: B_HERO,
        bones: bonesSource([wizFile.file as BonesFile]),
      },
      actions,
    );
    expect(rec.bones).toHaveLength(1);
    expect(rec.bones?.[0]?.key).toBe('D0.5');
    expect(runReplay(WIZ_MODS, rec).hash).toBe(rec.hash);
    // the same game without the file is another game
    const plain = recordGame(
      WIZ_MODS,
      { seed: 7, width: 80, height: 21, character: B_HERO },
      actions,
    );
    expect(plain.hash).not.toBe(rec.hash);
  });

  test('outside wizard mode a level finds its file one time in three', () => {
    // a death outside wizard mode that left a file (rn2(1 + depth / 4) on DL5: about one in two)
    let file: BonesFile | null = null;
    for (let seed = 1; seed <= 20 && !file; seed++) file = deathFile({ seed }).file;
    expect(file).not.toBeNull();
    const seeds = Array.from({ length: 30 }, (_, i) => i + 1);
    const found = seeds.filter((seed) => arrive([file as BonesFile], { seed }).read.length > 0);
    // 30 games, 10 expected
    expect(found.length).toBeGreaterThanOrEqual(4);
    expect(found.length).toBeLessThanOrEqual(18);
    // in wizard mode every one does (the draw is made all the same)
    expect(arrive([wizFile.file as BonesFile], { seed: 1, wizard: true }).read).toHaveLength(1);
  });

  test('a kind B has genocided is gone from the loaded level', () => {
    const d = wizFile.file?.data as unknown as BonesData;
    expect(d.entities.some((e) => e.def === 'nh:jackal' && e.c.monster)).toBe(true);
    const b = arrive([wizFile.file as BonesFile], {
      wizard: true,
      prep: (ctx) => setGenocided(ctx, 'nh:jackal'),
    });
    expect(b.read).toHaveLength(1);
    expect(onLevel(b.state).some((e) => e.def === 'nh:jackal')).toBe(false);
    expect(checkInvariants(b.state, wizEngine.registry)).toEqual([]);
  });

  test('monsters are peaceful or not as the new hero sees them: a gnome to a dwarf and to an elf', () => {
    const { file } = deathFile({
      wizard: true,
      prep(ctx) {
        const p = getPlayer(ctx.state).c.pos;
        if (!p) return;
        const g = makemon(ctx, ctx.defs.monster('nh:gnome'), p, { adjacentOk: true, asleep: true });
        const e = g === null ? undefined : ctx.state.entities[String(g)];
        if (e?.c.monster) e.c.monster.peaceful = true;
        if (e?.c.actor) e.c.actor.speed = 0;
      },
    });
    const gnomes = (s: GameState) => onLevel(s).filter((e) => e.def === 'nh:gnome');
    const dwarf = arrive([file as BonesFile], {
      wizard: true,
      hero: { role: 'nh:role_valkyrie', race: 'nh:race_dwarf', gender: 'female', name: 'Dis' },
    });
    expect(gnomes(dwarf.state).length).toBeGreaterThanOrEqual(1);
    for (const g of gnomes(dwarf.state)) expect(g.c.monster?.peaceful).toBe(true);
    const elf = arrive([file as BonesFile], {
      wizard: true,
      hero: { role: 'nh:role_wizard', race: 'nh:race_elf', gender: 'male', name: 'Elrond' },
    });
    expect(gnomes(elf.state).length).toBeGreaterThanOrEqual(1);
    for (const g of gnomes(elf.state)) expect(g.c.monster?.peaceful).toBe(false);
  });

  test('an artifact B already has comes back ordinary; another now exists, from bones', () => {
    const { file } = deathFile({
      wizard: true,
      prep(ctx) {
        const hero = getPlayer(ctx.state);
        const named = (base: DefId, name: string) => {
          const id = mksobj(ctx, ctx.defs.object(base), { carriedBy: hero.id, init: false });
          const it = ctx.state.entities[String(id)]?.c.item;
          if (it) onameItem(ctx, base, it, name);
        };
        named('nh:long_sword', 'Excalibur');
        named('nh:crystal_ball', 'The Orb of Fate');
      },
    });
    const swords = (s: GameState) =>
      Object.values(s.entities).filter(
        (e) =>
          e.def === 'nh:long_sword' && e.id !== s.playerId && e.c.item?.carriedBy !== s.playerId,
      );
    const balls = (s: GameState) =>
      Object.values(s.entities).filter((e) => e.def === 'nh:crystal_ball');
    // B has no Excalibur: it comes back as Excalibur, now existing from bones
    const fresh = arrive([file as BonesFile], { wizard: true });
    expect(swords(fresh.state).map((e) => e.c.item?.artifact)).toEqual(['nh:excalibur']);
    expect(artiInfo(fresh.state, 'nh:excalibur')?.origin).toBe('bones');
    // a Valkyrie's own quest artifact never comes back as one
    expect(balls(fresh.state).map((e) => e.c.item?.artifact)).toEqual([undefined]);
    expect(balls(fresh.state)[0]?.c.item?.name).toBeUndefined();
    expect(artiExists(fresh.state, 'nh:orb_of_fate')).toBe(false);
    // B already has Excalibur: the long sword is an ordinary one, nameless
    const had = arrive([file as BonesFile], {
      wizard: true,
      prep: (ctx) => artifactOrigin(ctx, 'nh:excalibur', 'wish'),
    });
    const s = swords(had.state);
    expect(s).toHaveLength(1);
    expect(s[0]?.c.item?.artifact).toBeUndefined();
    expect(s[0]?.c.item?.name).toBeUndefined();
    expect(artiInfo(had.state, 'nh:excalibur')?.origin).toBe('wish');
  });

  test("her things come back ghostly; B's overview lists her once B has seen the spot", () => {
    const { file, heroPos } = wizFile;
    // A's file marks every object at the top of a chain (C's set_ghostly_objlist()): her
    // things among them, wherever they went
    const d = file?.data as unknown as BonesData;
    const marked = new Set(Object.keys((d.tables['ghostly'] ?? {}) as Record<string, Json>));
    const top = d.entities.filter((e) => e.c.item && e.c.item.containedIn === undefined);
    expect(top.length).toBeGreaterThan(KIT.length);
    for (const e of top) expect(marked.has(String(e.id))).toBe(true);
    for (const e of d.entities.filter((x) => x.c.item?.containedIn !== undefined))
      expect(marked.has(String(e.id))).toBe(false);
    // B: the marks moved to the new ids
    const { state } = arrive([file as BonesFile], { wizard: true });
    const ghostly = nh(state, 'ghostly');
    const sack = Object.values(state.entities).find((e) => e.def === 'nh:sack');
    expect(sack && ghostly[String(sack.id)]).toBe(1);
    // the overview: her resting place, listed always in wizard mode and known (C's bonesknown)
    // once B's map memory covers the spot
    const listed = (): Json[] => {
      const r = wizEngine.step(state, { type: 'mod', action: 'nh:overview' as DefId });
      const list = r.events.find((e) => e.type === 'list');
      return list?.type === 'list' ? (list.items as unknown as Json[]) : [];
    };
    const level = getLevel(state);
    const known = (): unknown =>
      (nh(state, 'mapseen')[level.id] as { bones?: { known?: true }[] } | undefined)?.bones?.[0]
        ?.known;
    const i = heroPos.y * level.width + heroPos.x;
    (state.memory[level.id] ??= [])[i] = -1;
    const lines = listed().filter((m) => JSON.stringify(m).includes('overview.resting'));
    expect(lines).toEqual([
      { key: 'overview.resting' },
      {
        key: 'overview.resting.who_last',
        params: {
          who: '=Brunhilde-Val-Hum-Fem-Neu',
          how: { key: 'end.killer.died', params: expect.anything() as Json },
        },
      },
    ]);
    expect(known()).toBeUndefined();
    state.memory[level.id]![i] = level.cells[i]!;
    listed();
    expect(known()).toBe(true);
  });

  test('names from another game are sanitized', () => {
    expect(sanitizeName('Fido')).toBe('Fido');
    expect(sanitizeName('a\u0007b\u007fc\u0085d')).toBe('a.b.c.d');
    expect(sanitizeName('@nh:jackal')).toBe('.nh:jackal');
    expect(sanitizeName('{"key":"x"}')).toBe('."key":"x"}');
    expect(sanitizeName('=Brunhilde')).toBe('.Brunhilde');
  });
});
