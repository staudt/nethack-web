// Wizard mode: the wizard mod, wiz:map, wiz:where, wiz:levelport, wiz:wish, wiz:identify,
// wiz:genesis, "Die?", wiz:levelchange and wiz:cast.
import {
  applyUpdate,
  buildSnapshot,
  createEngine,
  diffSnapshot,
  getLevel,
  getPlayer,
  inventoryOf,
  isPlainFloor,
  itemsAt,
  stateHash,
  trapAt,
  type Ctx,
  type DefId,
  type GameEvent,
  type GameState,
  type Json,
  type PlayerAction,
  type Prompt,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import {
  OPEN_DUNGEON_LEVELS,
  T,
  WIZ_LEVELPORT,
  WIZ_MAP,
  WIZ_DIE,
  WIZ_GENESIS,
  WIZ_IDENTIFY,
  WIZ_WHERE,
  WIZ_WISH,
  WIZ_CAST,
  WIZ_MKROOM,
  WIZ_BORN,
  WIZ_THEMERM,
  WIZ_BURY,
  WIZ_BONES,
  WIZ_LEVELCHANGE,
  WIZ_POLYSELF,
  WIZ_TELEPORT,
  CAST_BOOKS,
  MAXULEV,
  newuexp,
  pwOf,
  uspellOf,
  addToInventory,
  makemon,
  messagesEn,
  mksobj,
  vanillaMod,
  wizardMod,
} from '../src/index';
import { P, setItimeout, timeoutLeft } from '../src/props';
import { pendingVaultTele } from '../src/vaultstate';
import { ctxFor, itemOf, render } from './itemHelpers';

const normal = createEngine([vanillaMod]);
const wizard = createEngine([vanillaMod, wizardMod]);
const SELF = { kind: 'self' } as const;

const wizOffers = (e: typeof normal, state: GameState): string[] =>
  e
    .query(state)
    .actionsFor(SELF)
    .map((o) => (o.action.type === 'mod' ? o.action.action : o.action.type))
    .filter((id) => id.startsWith('wiz:'));

const msgs = (events: GameEvent[]): Extract<GameEvent, { type: 'msg' }>[] =>
  events.flatMap((e) => (e.type === 'msg' ? [e] : []));

describe('the wizard mod', () => {
  test('a normal game offers no wiz: actions; a wizard game offers its commands', () => {
    expect(wizOffers(normal, normal.newGame({ seed: 1 }).state)).toEqual([]);
    expect(wizOffers(wizard, wizard.newGame({ seed: 1 }).state)).toEqual([
      WIZ_MAP,
      WIZ_WHERE,
      WIZ_LEVELPORT,
      WIZ_TELEPORT,
      WIZ_WISH,
      WIZ_IDENTIFY,
      WIZ_GENESIS,
      WIZ_LEVELCHANGE,
      WIZ_POLYSELF,
      WIZ_CAST,
      WIZ_MKROOM,
      WIZ_BORN,
      WIZ_THEMERM,
      WIZ_BURY,
      WIZ_BONES,
    ]);
  });

  test('loading it draws nothing: the same seed builds the same game', () => {
    const a = normal.newGame({ seed: 7 }).state;
    const b = wizard.newGame({ seed: 7 }).state;
    expect(b.mods.map((m) => m.id)).toEqual(['nh', 'wiz']);
    expect(stateHash({ ...b, mods: a.mods })).toBe(stateHash(a));
  });

  test('a wizard save refuses to load without the wizard mod, and loads with it', () => {
    const { state } = wizard.newGame({ seed: 3 });
    const character = getPlayer(state).c.player!;
    const replay = { seed: 3, width: 80, height: 21, mods: state.mods, character, actions: [] };
    const text = wizard.save(state, replay);
    expect(() => normal.load(text)).toThrow(/wiz@0\.1\.0/);
    expect(stateHash(wizard.load(text).state)).toBe(stateHash(state));
    const plain = normal.newGame({ seed: 3 }).state;
    expect(() => wizard.load(normal.save(plain, { ...replay, mods: plain.mods }))).toThrow(
      /mods \[nh@/,
    );
  });

  test('every message key it uses has English text', () => {
    for (const k of [
      'action.wiz:map',
      'action.wiz:where',
      'action.wiz:levelport',
      'wiz.where.levels',
      'wiz.where.branch',
      'wiz.levelport.pickDungeon',
      'wiz.levelport.pickLevel',
      'wiz.levelport.level',
      'wiz.levelport.here',
      'wiz.levelport.arrive',
      'action.wiz:teleport',
      'tele.where_to',
      'tele.sorry',
      'tele.unconscious_control',
      'action.wiz:wish',
      'action.wiz:identify',
      'wish.prompt',
      'wish.nothing_fitting',
      'wish.enough_tries',
      'wish.oops',
      'wish.oops.plural',
      'action.wiz:genesis',
      'action.wiz:die',
      'wiz.genesis.prompt',
      'wiz.genesis.prompt_help',
      'wiz.genesis.never_heard',
      'wiz.genesis.try_again',
      'wiz.genesis.appears',
      'wiz.die.prompt',
      'wiz.die.ok',
      'wiz.die.ok_choke',
      'action.wiz:levelchange',
      'action.wiz:cast',
      'wiz.cast.prompt',
      'wiz.levelchange.prompt',
      'wiz.levelchange.never_mind',
      'wiz.levelchange.already',
      'wiz.levelchange.min',
      'wiz.levelchange.max',
    ])
      expect(messagesEn[k]).toBeDefined();
  });
});

describe('wiz:map', () => {
  test('remembers every cell, finds secret corridors, shows every trap, takes no time', () => {
    // Hide one corridor cell as a secret corridor and add an unseen trap on the floor, out of sight.
    // The first seed whose DL1 has no vault teleporter waiting in its niche: that trap is only
    // made, unseen, after the action that finds its corridor (DEVIATIONS "Vaults").
    const state = Array.from({ length: 20 }, (_, i) => wizard.newGame({ seed: i + 1 }).state).find(
      (s) => pendingVaultTele(s, s.currentLevel) === null,
    )!;
    {
      const l = getLevel(state);
      const out = (id: DefId): number =>
        l.cells.findIndex((c, j) => l.palette[c] === id && !state.visible.includes(j));
      const c = out(T.corr);
      expect(c).toBeGreaterThan(-1);
      let pi = l.palette.indexOf(T.scorr);
      if (pi === -1) pi = l.palette.push(T.scorr) - 1;
      l.cells[c] = pi;
      const f = out(T.floor);
      expect(f).toBeGreaterThan(-1);
      const def = wizard.registry.traps[0]?.id as DefId;
      l.traps.push({ def, x: f % l.width, y: Math.floor(f / l.width), seen: false });
    }

    const level = getLevel(state);
    const before = buildSnapshot(wizard.registry, state);
    expect(before.cells.some((c) => c.g === null)).toBe(true);
    const turn = state.turn;
    const { events } = wizard.step(state, { type: 'mod', action: WIZ_MAP as DefId });
    expect(events.filter((e) => e.type === 'msg')).toEqual([]);
    expect(state.turn).toBe(turn);

    const memory = state.memory[level.id] ?? [];
    expect(memory).toEqual(level.cells);
    expect(level.cells.some((c) => level.palette[c] === T.scorr)).toBe(false);
    expect(level.traps.every((t) => t.seen)).toBe(true);

    // The delta carries the newly remembered cells, so a client mirror shows the whole map.
    const next = buildSnapshot(wizard.registry, state);
    const delta = diffSnapshot(before, next);
    const mirror = applyUpdate(before, delta);
    expect(mirror).toEqual(next);
    for (let i = 0; i < level.cells.length; i++) {
      const id = level.palette[level.cells[i] ?? 0];
      expect(mirror.cells[i]?.g).toBe(wizard.registry.terrain(id as DefId).looksLike ?? id);
    }
    for (const t of level.traps) expect(mirror.cells[t.y * level.width + t.x]?.t).toBe(t.def);
  });
});

describe('wiz:where', () => {
  test('one line per dungeon, then its branch stairs, from the layout; no time passes', () => {
    const { state } = wizard.newGame({ seed: 5 });
    const turn = state.turn;
    const { events } = wizard.step(state, { type: 'mod', action: WIZ_WHERE as DefId });
    expect(state.turn).toBe(turn);
    const expected: { key: string; params: Record<string, string | number> }[] = [];
    for (const d of state.dungeons) {
      const dungeon = '@' + wizard.registry.dungeon(d.id).nameKey;
      const start = d.depthStart;
      if (d.levels === null) expected.push({ key: 'wiz.where.open', params: { dungeon, start } });
      else
        expected.push({
          key: d.levels > 1 ? 'wiz.where.levels' : 'wiz.where.level',
          params: d.levels > 1 ? { dungeon, start, end: start + d.levels - 1 } : { dungeon, start },
        });
      // branch stairs and special levels by level, a branch first on a shared level; Fort
      // Ludios's floating entrance is not listed (m21), but its portal's state is
      const lines = [
        ...d.branches.filter((b) => b.to !== 'nh:ludios').map((b) => ({ dl: b.dlevel, n: 0, b })),
        ...d.special.map((sp) => ({ dl: sp.dlevel, n: 1, sp })),
      ].sort((a, b) => a.dl - b.dl || a.n - b.n);
      for (const l of lines)
        if ('b' in l)
          expected.push({
            key:
              l.b.stairs === 'portal'
                ? 'wiz.where.portal'
                : l.b.stairs === 'child'
                  ? l.b.dir === 'up'
                    ? 'wiz.where.one_way'
                    : 'wiz.where.connection'
                  : l.b.dir === 'up'
                    ? 'wiz.where.branch_up'
                    : 'wiz.where.branch',
            params: {
              dungeon: '@' + wizard.registry.dungeon(l.b.to).nameKey,
              depth: start + l.dl - 1,
            },
          });
        else
          expected.push({
            key: 'wiz.where.special',
            params: {
              name:
                '@' +
                (wizard.registry.dungeon(d.id).special?.find((x) => x.id === l.sp.id)?.nameKey ??
                  '?'),
              depth: start + l.dl - 1,
            },
          }); // no vault has Fort Ludios's portal yet (m21 step 5)
      if (d.branches.some((b) => b.to === 'nh:ludios'))
        expected.push({
          key: 'wiz.where.portal_unplaced',
          params: { dungeon: '@' + wizard.registry.dungeon('nh:ludios').nameKey },
        });
    }
    const got = msgs(events).map((m) => ({ key: m.key, params: m.params }));
    expect(got).toEqual(expected);

    // The vanilla layout: the Dungeons of Doom (25-29 levels) with the Mines branch, the Oracle
    // on DL5-9 and the Sokoban branch up from the level below it, then (the big room and) Medusa,
    // and on the last level Gehennom's connection (no stairs there) and the Castle; then Gehennom
    // and the Mines.
    const [main, hell, mines] = state.dungeons;
    const n = main?.levels ?? 0;
    expect(n).toBeGreaterThanOrEqual(25);
    const branch = main?.branches.find((b) => b.to === 'nh:mines');
    const oracle = main?.special.find((sp) => sp.id === 'nh:oracle');
    expect([5, 6, 7, 8, 9]).toContain(oracle?.dlevel);
    // m21: the Rogue level on DL15-18; Fort Ludios last, one level, its branch not listed but
    // its portal "not placed" at the end of the main dungeon's list
    const rogue = main?.special.find((sp) => sp.id === 'nh:rogue');
    expect([15, 16, 17, 18]).toContain(rogue?.dlevel);
    expect(got).toContainEqual({
      key: 'wiz.where.special',
      params: { name: '@level.rogue', depth: rogue?.dlevel ?? -1 },
    });
    expect(got.filter((m) => m.params?.['dungeon'] === '@nh:ludios').map((m) => m.key)).toEqual([
      'wiz.where.portal_unplaced',
      'wiz.where.level',
    ]);
    const ludios = state.dungeons.find((d) => d.id === 'nh:ludios');
    const lu = got.findIndex((m) => m.key === 'wiz.where.level');
    expect(got.slice(lu, lu + 2)).toEqual([
      {
        key: 'wiz.where.level',
        params: { dungeon: '@nh:ludios', start: ludios?.depthStart ?? -1 },
      },
      {
        key: 'wiz.where.special',
        params: { name: '@level.knox', depth: ludios?.depthStart ?? -1 },
      },
    ]);
    expect(got[0]).toEqual({
      key: 'wiz.where.levels',
      params: { dungeon: '@nh:main', start: 1, end: n },
    });
    // m23: C's "One way stair" up to the Elemental Planes on DL1 (BR_NO_END2)
    expect(got[1]).toEqual({
      key: 'wiz.where.one_way',
      params: { dungeon: '@nh:planes', depth: 1 },
    });
    expect(got[2]).toEqual({
      key: 'wiz.where.branch',
      params: { dungeon: '@nh:mines', depth: branch?.dlevel ?? -1 },
    });
    expect(got[3]).toEqual({
      key: 'wiz.where.special',
      params: { name: '@nh:oracle', depth: oracle?.dlevel ?? -1 },
    });
    expect(got[4]).toEqual({
      key: 'wiz.where.branch_up',
      params: { dungeon: '@nh:sokoban', depth: (oracle?.dlevel ?? -1) + 1 },
    });
    const g = got.findIndex(
      (m) => m.params?.['dungeon'] === '@nh:gehennom' && m.key !== 'wiz.where.connection',
    );
    expect(got.slice(g - 3, g + 1)).toEqual([
      { key: 'wiz.where.connection', params: { dungeon: '@nh:gehennom', depth: n } },
      { key: 'wiz.where.special', params: { name: '@nh:castle', depth: n } },
      { key: 'wiz.where.portal_unplaced', params: { dungeon: '@nh:ludios' } },
      {
        key: 'wiz.where.levels',
        params: { dungeon: '@nh:gehennom', start: n + 1, end: n + (hell?.levels ?? 0) },
      },
    ]);
    // Gehennom's eleven special levels by level (m17: placed, built as filler for now): the
    // Valley on its first level and the Sanctum on its last
    const hellSpecials = [...(hell?.special ?? [])].sort((a, b) => a.dlevel - b.dlevel);
    expect(hellSpecials).toHaveLength(11);
    expect(hellSpecials[0]).toEqual({ id: 'nh:valley', dlevel: 1 });
    expect(hellSpecials[10]).toEqual({ id: 'nh:sanctum', dlevel: hell?.levels ?? -1 });
    // Gehennom's lines: its special levels and (m23) the stairs up to Vlad's Tower on 9-13
    const hellLines = got.slice(g + 1, g + 13);
    const vlad = hell?.branches.find((b) => b.to === 'nh:vlad');
    expect([9, 10, 11, 12, 13]).toContain(vlad?.dlevel);
    expect(hellLines).toContainEqual({
      key: 'wiz.where.branch_up',
      params: { dungeon: '@nh:vlad', depth: n + (vlad?.dlevel ?? 0) },
    });
    expect(hellLines.filter((m) => m.key === 'wiz.where.special')).toEqual(
      hellSpecials.map((sp) => ({
        key: 'wiz.where.special',
        params: {
          name: '@' + `level.${sp.id.slice(3)}`,
          depth: n + sp.dlevel,
        },
      })),
    );
    expect(got[g + 1]).toEqual({
      key: 'wiz.where.special',
      params: { name: '@level.valley', depth: n + 1 },
    });
    const rest = got.slice(g + 13); // the Mines' lines
    expect(rest[0]).toEqual({
      key: 'wiz.where.levels',
      params: {
        dungeon: '@nh:mines',
        start: (branch?.dlevel ?? 0) + 1,
        end: (mines?.depthStart ?? 0) + (mines?.levels ?? 0) - 1,
      },
    });
    expect(mines?.depthStart).toBe((branch?.dlevel ?? 0) + 1);
    // Minetown on Mines level 3 or 4
    const town = mines?.special[0];
    expect([3, 4]).toContain(town?.dlevel);
    expect(rest[1]).toEqual({
      key: 'wiz.where.special',
      params: { name: '@nh:minetown', depth: (mines?.depthStart ?? 0) + (town?.dlevel ?? 0) - 1 },
    });
    expect(wizard.registry.dungeon('nh:mines' as DefId).special?.[0]?.nameKey).toBe('nh:minetown');
    // Mines' End on the last Mines level
    const end = mines?.special[1];
    expect(end?.dlevel).toBe(mines?.levels);
    expect(rest[2]).toEqual({
      key: 'wiz.where.special',
      params: { name: '@nh:minesend', depth: (mines?.depthStart ?? 0) + (end?.dlevel ?? 0) - 1 },
    });
  });
});

describe('wiz:levelport', () => {
  const LEVELPORT: PlayerAction = { type: 'mod', action: WIZ_LEVELPORT as DefId };
  const prompt = (state: GameState): Prompt => {
    const p = state.pendingPrompt?.prompt;
    if (!p) throw new Error('no prompt');
    return p;
  };
  const answer = (state: GameState, value: Json): GameEvent[] =>
    wizard.step(state, { type: 'answer', promptId: prompt(state).id, value }).events;
  /** Levelports to `dlevel` of `dungeon` through both menus. */
  function levelport(state: GameState, dungeon: DefId, dlevel: number): GameEvent[] {
    wizard.step(state, LEVELPORT);
    answer(state, dungeon);
    return answer(state, dlevel);
  }
  const onPassable = (state: GameState): boolean => {
    const p = getPlayer(state).c.pos;
    return !!p && isPlainFloor(wizard.registry, getLevel(state), p.x, p.y);
  };

  test('the menus list every dungeon in the layout, then each level with its depth', () => {
    const { state } = wizard.newGame({ seed: 2 });
    wizard.step(state, LEVELPORT);
    const first = prompt(state);
    expect(first.kind).toBe('menu');
    expect(first.cancellable).toBe(true);
    expect(first.options?.map((o) => o.value)).toEqual(state.dungeons.map((d) => d.id));
    expect(first.options?.map((o) => o.key)).toEqual(
      state.dungeons.map((d) => wizard.registry.dungeon(d.id).nameKey),
    );

    const mines = state.dungeons.find((d) => d.id === 'nh:mines');
    expect(mines?.levels).toBeGreaterThan(1);
    answer(state, 'nh:mines');
    const second = prompt(state);
    expect(second.cancellable).toBe(true);
    const n = mines?.levels ?? 0;
    expect(second.options?.map((o) => o.value)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
    expect(second.options?.map((o) => o.params)).toEqual(
      Array.from({ length: n }, (_, i) => ({
        dlevel: i + 1,
        depth: (mines?.depthStart ?? 0) + i,
      })),
    );
    expect(second.options?.every((o) => o.key === 'wiz.levelport.level')).toBe(true);
  });

  test('the bottomless main dungeon lists 30 levels, or one past the deepest visited', () => {
    // a game saved before m15: its main dungeon has no bottom
    const { state } = wizard.newGame({ seed: 2 });
    const main = state.dungeons.find((d) => d.id === 'nh:main');
    main!.levels = null;
    main!.special = main!.special.filter((sp) => sp.id === 'nh:oracle');
    wizard.step(state, LEVELPORT);
    answer(state, 'nh:main');
    const opts = prompt(state).options ?? [];
    expect(opts.length).toBe(OPEN_DUNGEON_LEVELS);
    // the hero is on DL1: it is marked
    expect(opts[0]?.key).toBe('wiz.levelport.here');
    expect(opts.slice(1).every((o) => o.key === 'wiz.levelport.level')).toBe(true);

    answer(state, OPEN_DUNGEON_LEVELS);
    expect(getLevel(state).dlevel).toBe(OPEN_DUNGEON_LEVELS);
    wizard.step(state, LEVELPORT);
    answer(state, 'nh:main');
    const more = prompt(state).options ?? [];
    expect(more.length).toBe(OPEN_DUNGEON_LEVELS + 1);
    expect(more[OPEN_DUNGEON_LEVELS - 1]?.key).toBe('wiz.levelport.here');
    // a value outside the menu does nothing
    answer(state, OPEN_DUNGEON_LEVELS + 5);
    expect(getLevel(state).dlevel).toBe(OPEN_DUNGEON_LEVELS);
  });

  test('into the Mines bottom and back to DL1, on a floor cell each time, taking no time', () => {
    const { state } = wizard.newGame({ seed: 4 });
    const mines = state.dungeons.find((d) => d.id === 'nh:mines');
    const bottom = mines?.levels ?? 0;
    const turn = state.turn;

    const events = levelport(state, 'nh:mines', bottom);
    const here = getLevel(state);
    expect([here.dungeon, here.dlevel, here.depth]).toEqual([
      'nh:mines',
      bottom,
      (mines?.depthStart ?? 0) + bottom - 1,
    ]);
    expect(onPassable(state)).toBe(true);
    expect(msgs(events).map((m) => m.key)).toContain('wiz.levelport.arrive');

    levelport(state, 'nh:main', 1);
    const back = getLevel(state);
    expect([back.dungeon, back.dlevel]).toEqual(['nh:main', 1]);
    expect(onPassable(state)).toBe(true);
    expect(state.turn).toBe(turn);
    expect(state.pendingPrompt).toBeNull();
  });

  test('levelport to Minetown: a town, and wiz:where marks it as the current level', () => {
    const { state } = wizard.newGame({ seed: 4 });
    const town = state.dungeons.find((d) => d.id === 'nh:mines')?.special[0];
    levelport(state, 'nh:mines', town?.dlevel ?? 0);
    const here = getLevel(state);
    expect(here.town).toBe(true);
    expect(here.def).toMatch(/^nh:minetn-/);
    const { events } = wizard.step(state, { type: 'mod', action: WIZ_WHERE as DefId });
    expect(msgs(events).filter((m) => m.key === 'wiz.where.special_here')).toEqual([
      {
        type: 'msg',
        key: 'wiz.where.special_here',
        params: { name: '@nh:minetown', depth: here.depth },
      },
    ]);
  });

  test('cancelling either menu, or choosing the current level, changes nothing', () => {
    const { state } = wizard.newGame({ seed: 6 });
    // a first step fills in some lazily initialized vanilla state; hash after it
    wizard.step(state, { type: 'mod', action: WIZ_WHERE as DefId });
    const hash = stateHash(state);
    wizard.step(state, LEVELPORT);
    expect(msgs(answer(state, null))).toEqual([]);
    expect(stateHash(state)).toBe(hash);

    wizard.step(state, LEVELPORT);
    answer(state, 'nh:mines');
    expect(msgs(answer(state, null))).toEqual([]);
    expect(stateHash(state)).toBe(hash);

    expect(msgs(levelport(state, 'nh:main', 1))).toEqual([]);
    expect(stateHash(state)).toBe(hash);
  });
});

describe('wiz:teleport', () => {
  const TELEPORT: PlayerAction = { type: 'mod', action: WIZ_TELEPORT as DefId };
  const heroAt = (state: GameState) => {
    const p = getPlayer(state).c.pos;
    if (!p) throw new Error('no hero');
    return p;
  };
  const nutrition = (state: GameState): number => getPlayer(state).c.hunger?.nutrition ?? NaN;
  /** The farthest plain floor cell with nothing on it and no trap (a clean landing spot). */
  function farFloor(state: GameState): { x: number; y: number } {
    const level = getLevel(state);
    const h = heroAt(state);
    const taken = new Set(
      Object.values(state.entities).flatMap((e) =>
        e.c.pos && e.c.pos.level === level.id ? [e.c.pos.y * level.width + e.c.pos.x] : [],
      ),
    );
    let best: { x: number; y: number } | null = null;
    let bestD = -1;
    for (let y = 0; y < level.height; y++)
      for (let x = 0; x < level.width; x++) {
        if (!isPlainFloor(wizard.registry, level, x, y) || trapAt(level, x, y)) continue;
        if (taken.has(y * level.width + x)) continue;
        const d = Math.max(Math.abs(x - h.x), Math.abs(y - h.y));
        if (d > bestD) [best, bestD] = [{ x, y }, d];
      }
    if (!best) throw new Error('no floor');
    return best;
  }
  /** A wall cell of the level. */
  function wallCell(state: GameState): { x: number; y: number } {
    const level = getLevel(state);
    const i = level.cells.findIndex((c) => level.palette[c] === 'nh:vwall');
    if (i < 0) throw new Error('no wall');
    return { x: i % level.width, y: Math.floor(i / level.width) };
  }
  const answer = (state: GameState, value: Json): GameEvent[] => {
    const id = state.pendingPrompt?.prompt.id;
    if (!id) throw new Error('no prompt');
    return wizard.step(state, { type: 'answer', promptId: id, value }).events;
  };

  test('asks for a position with the cursor on the hero, taking no time yet', () => {
    const { state } = wizard.newGame({ seed: 4 });
    const turn = state.turn;
    const r = wizard.step(state, TELEPORT);
    expect(r.prompt).toMatchObject({ kind: 'position', key: 'tele.where_to' });
    expect(r.prompt?.start).toBeUndefined(); // the UI starts on the hero
    expect(state.turn).toBe(turn);
  });

  test('lands on the picked spot; 100 nutrition and the move', () => {
    const { state } = wizard.newGame({ seed: 4 });
    const to = farFloor(state);
    const food = nutrition(state);
    const turn = state.turn;
    wizard.step(state, TELEPORT);
    const events = answer(state, to);
    expect(heroAt(state)).toMatchObject(to);
    expect(msgs(events).map((m) => m.key)).toContain('tele.materialize_different');
    expect(nutrition(state)).toBeLessThanOrEqual(food - 100);
    expect(state.turn).toBeGreaterThan(turn);
  });

  test('ignores a no-teleport level, as wizard mode does', () => {
    const { state } = wizard.newGame({ seed: 4 });
    const level = getLevel(state);
    const nh = state.modData['nh'] as Record<string, unknown>;
    nh['stasis'] = { [level.id]: state.turn + 100 }; // stasis makes the level no-teleport
    const to = farFloor(state);
    wizard.step(state, TELEPORT);
    answer(state, to);
    expect(heroAt(state)).toMatchObject(to);
  });

  test('a wall is "Sorry..." and a random teleport to a safe spot', () => {
    const { state } = wizard.newGame({ seed: 4 });
    const wall = wallCell(state);
    wizard.step(state, TELEPORT);
    const events = answer(state, wall);
    expect(msgs(events).map((m) => m.key)).toEqual(
      expect.arrayContaining(['tele.sorry', expect.stringMatching(/^tele\.materialize_/)]),
    );
    const p = heroAt(state);
    expect(p.x === wall.x && p.y === wall.y).toBe(false);
  });

  test('cancelling stays put but still costs the nutrition and the move', () => {
    const { state } = wizard.newGame({ seed: 4 });
    const from = { ...heroAt(state) };
    const food = nutrition(state);
    const turn = state.turn;
    wizard.step(state, TELEPORT);
    const events = answer(state, null);
    expect(heroAt(state)).toEqual(from);
    expect(msgs(events).filter((m) => m.key.startsWith('tele.'))).toEqual([]);
    expect(nutrition(state)).toBeLessThanOrEqual(food - 100);
    expect(state.turn).toBeGreaterThan(turn);
  });
});

describe('wiz:wish and wiz:identify', () => {
  const WISH: PlayerAction = { type: 'mod', action: WIZ_WISH as DefId };
  const IDENTIFY: PlayerAction = { type: 'mod', action: WIZ_IDENTIFY as DefId };
  /** A wizard game after one step (a first step lazily adds some vanilla state). */
  const game = (seed: number): GameState => {
    const { state } = wizard.newGame({ seed });
    const nh = (state.modData['nh'] ??= {}) as Record<string, unknown>;
    nh['debugMongen'] = true;
    wizard.step(state, { type: 'mod', action: WIZ_WHERE as DefId });
    return state;
  };
  const answer = (state: GameState, value: Json): GameEvent[] =>
    wizard.step(state, {
      type: 'answer',
      promptId: state.pendingPrompt?.prompt.id ?? '',
      value,
    }).events;
  const wish = (state: GameState, text: Json): GameEvent[] => {
    wizard.step(state, WISH);
    return answer(state, text);
  };
  const inv = (state: GameState) => inventoryOf(state, state.playerId);
  const items = (state: GameState) =>
    Object.values(state.entities).filter((e) => e.c.item !== undefined).length;
  const named = (state: GameState, id: number): string =>
    render(wizard.registry.itemName(state, state.entities[String(id)]!));
  const keys = (events: GameEvent[]): string[] => msgs(events).map((m) => m.key);

  test('a text prompt; the wished-for item is in the inventory as asked, unidentified', () => {
    const state = game(11);
    const turn = state.turn;
    wizard.step(state, WISH);
    const p = state.pendingPrompt?.prompt;
    expect(p?.kind).toBe('text');
    expect(p?.key).toBe('wish.prompt');
    expect(p?.maxLength).toBe(255);
    const before = new Set(inv(state).map((e) => e.id));
    const events = answer(state, '2 blessed +3 daggers');
    const got = inv(state).filter((e) => !before.has(e.id));
    expect(got).toHaveLength(1);
    const it = got[0]?.c.item;
    expect([got[0]?.def, it?.quantity, it?.buc, it?.spe]).toEqual(['nh:dagger', 2, 'blessed', 3]);
    expect(it?.known).toEqual({ buc: false, spe: false });
    expect(keys(events)).toContain('inv.item');
    expect(state.turn).toBe(turn);
    expect(state.pendingPrompt).toBeNull();

    // wizard mode lifts the normal limits: any count, enchantment and BUC
    wish(state, '40 cursed -7 elven arrows');
    const arrows = inv(state).find((e) => e.def === 'nh:elven_arrow');
    expect(arrows?.c.item).toMatchObject({ quantity: 40, buc: 'cursed', spe: -7 });
    wish(state, 'rustproof +5 long sword');
    const sword = inv(state).find((e) => e.def === 'nh:long_sword' && e.c.item?.spe === 5);
    expect(sword?.c.item?.erodeproof).toBe(true);
    wish(state, '9000 gold pieces');
    expect(
      inv(state).find((e) => e.def === 'nh:gold_piece')?.c.item?.quantity,
    ).toBeGreaterThanOrEqual(9000);
  });

  test('a trap name makes that trap at her feet, unseen and not set off (wizterrainwish())', () => {
    const state = game(13);
    const text = (events: GameEvent[]) => msgs(events).map((m) => render(m));
    const level = getLevel(state);
    const hp = getPlayer(state).c.pos!;
    // move her onto plain floor (she starts on the up stairs)
    const spot = (() => {
      for (let y = 0; y < level.height; y++)
        for (let x = 0; x < level.width; x++)
          if (isPlainFloor(wizard.registry, level, x, y) && !trapAt(level, x, y)) return { x, y };
      throw new Error('no floor');
    })();
    const onStairs = { x: hp.x, y: hp.y };
    const items0 = items(state);
    for (const [wished, def, said] of [
      ['teleportation trap', 'nh:teleportation_trap', 'A teleportation trap.'],
      ['a level teleporter', 'nh:level_teleporter', 'A level teleporter.'],
      // "bear trap" alone is the object (readobjnam() Part I); "trapped" or a suffix: the trap
      ['bear trap trap', 'nh:bear_trap', 'A bear trap.'],
      ['trapped land mine', 'nh:landmine', 'A land mine.'],
      ['hole', 'nh:hole', 'A hole.'],
      ['magic trap', 'nh:magic_trap', 'A magic trap.'],
      ['anti-magic field', 'nh:anti_magic_field', 'An anti-magic field.'],
      // (m29 step 7) a wished-for portal has no destination
      ['magic portal', 'nh:magic_portal', 'A magic portal to nowhere.'],
    ] as const) {
      Object.assign(hp, spot);
      const before = { ...hp };
      expect(text(wish(state, wished))).toEqual([said]);
      const t = trapAt(getLevel(state), spot.x, spot.y);
      expect(t?.def).toBe(def);
      expect(t?.seen).toBe(def === 'nh:hole'); // only holes are always seen
      expect({ ...getPlayer(state).c.pos }).toEqual(before);
    }
    expect(items(state)).toBe(items0); // no object made
    // not on the stairs
    Object.assign(hp, onStairs);
    expect(text(wish(state, 'pit'))).toEqual(['Creation of a pit failed.']);
    expect(trapAt(getLevel(state), onStairs.x, onStairs.y)).toBeUndefined();
    // an object name is still an object
    wish(state, 'skeleton key');
    expect(inv(state).some((e) => e.def === 'nh:skeleton_key')).toBe(true);
  });

  test('wiz:identify fully identifies the inventory; the names show BUC and enchantment', () => {
    const state = game(12);
    wish(state, '2 blessed +3 daggers');
    wish(state, 'cursed wand of striking (1:6)');
    const daggers = inv(state).find((e) => e.def === 'nh:dagger' && e.c.item?.spe === 3);
    const wand = inv(state).find((e) => e.def === 'nh:wand_of_striking');
    expect(daggers && wand).toBeTruthy();
    // pin: mksobj()'s 1-in-100 erodeproof roll is not part of the wish
    if (daggers?.c.item) delete daggers.c.item.erodeproof;
    expect(named(state, wand?.id ?? 0)).not.toContain('striking');
    const turn = state.turn;
    const events = wizard.step(state, IDENTIFY).events;
    expect(state.turn).toBe(turn);
    expect(named(state, daggers?.id ?? 0)).toBe('2 blessed +3 daggers');
    expect(named(state, wand?.id ?? 0)).toBe('cursed wand of striking (1:6)');
    expect(state.discovered).toContain('nh:wand_of_striking');
    for (const e of inv(state)) {
      const it = e.c.item;
      if (e.def === 'nh:gold_piece') continue;
      expect(it?.known.buc).toBe(true);
    }
    expect(keys(events).filter((k) => k === 'inv.item').length).toBeGreaterThanOrEqual(2);
    // nothing left to identify
    expect(keys(wizard.step(state, IDENTIFY).events)).toEqual(['identify.already_all']);
  });

  test('too heavy to carry: it drops at her feet with "Oops!"', () => {
    const state = game(13);
    const pos = getPlayer(state).c.pos!;
    const events = wish(state, '300 rocks');
    expect(inv(state).some((e) => e.def === 'nh:rock')).toBe(false);
    const floor = itemsAt(wizard.registry, state, pos.level, pos.x, pos.y);
    expect(floor.find((e) => e.def === 'nh:rock')?.c.item?.quantity).toBe(300);
    const oops = msgs(events).find((m) => m.key === 'wish.oops.plural');
    expect(oops && render(oops)).toBe('Oops!  The 300 rocks drop to the floor!');
  });

  test('a full knapsack: it drops at her feet', () => {
    const state = game(14);
    // fill the 52 letters with darts that do not stack (each its own enchantment)
    const ctx = ctxFor(state);
    for (let spe = -30; inv(state).filter((e) => e.c.item?.letter !== '$').length < 52; spe++) {
      const id = mksobj(ctx, wizard.registry.object('nh:dart'), { init: false });
      itemOf(state, id).spe = spe;
      addToInventory(ctx, state.playerId, id);
    }
    const pos = getPlayer(state).c.pos!;
    const events = wish(state, 'ring of free action');
    expect(inv(state).some((e) => e.def === 'nh:ring_of_free_action')).toBe(false);
    expect(
      itemsAt(wizard.registry, state, pos.level, pos.x, pos.y).some(
        (e) => e.def === 'nh:ring_of_free_action',
      ),
    ).toBe(true);
    expect(keys(events)).toContain('wish.oops');
  });

  test('an unknown name asks again; after 5 tries a random object', () => {
    const state = game(15);
    wizard.step(state, WISH);
    // the random object may merge into a stack: count quantities, not entities
    const quan = (st: GameState): number =>
      Object.values(st.entities).reduce((n, e) => n + (e.c.item?.quantity ?? 0), 0);
    const n = quan(state);
    for (let i = 1; i < 5; i++) {
      expect(keys(answer(state, 'xyzzy'))).toEqual(['wish.nothing_fitting']);
      expect(state.pendingPrompt?.prompt.key).toBe('wish.prompt');
    }
    const last = keys(answer(state, 'xyzzy'));
    expect(last.slice(0, 2)).toEqual(['wish.nothing_fitting', 'wish.enough_tries']);
    expect(state.pendingPrompt).toBeNull();
    expect(quan(state)).toBeGreaterThan(n);
  });

  test('"nothing" changes nothing; Escape is a random object, as in NetHack', () => {
    const state = game(19);
    const hash = stateHash(state);
    expect(msgs(wish(state, 'nothing'))).toEqual([]);
    expect(stateHash(state)).toBe(hash);
    // one new object (a box's contents are inside it), or more of a stack she carries when it
    // merges into one
    const loose = (st: GameState): number =>
      Object.values(st.entities).filter((e) => e.c.item && e.c.item.containedIn === undefined)
        .length;
    const qty = (st: GameState): number =>
      Object.values(st.entities)
        .filter((e) => e.c.item && e.c.item.containedIn === undefined)
        .reduce((a, e) => a + (e.c.item!.quantity ?? 1), 0);
    const n = loose(state);
    const q = qty(state);
    wish(state, null);
    expect([n, n + 1]).toContain(loose(state));
    expect(qty(state)).toBeGreaterThan(q);
    expect(state.pendingPrompt).toBeNull();
  });
});

/** A wizard game after one step (a first step lazily adds some vanilla state), no random spawns. */
const warmGame = (seed: number): GameState => {
  const { state } = wizard.newGame({ seed });
  const nh = (state.modData['nh'] ??= {}) as Record<string, unknown>;
  nh['debugMongen'] = true;
  wizard.step(state, { type: 'mod', action: WIZ_WHERE as DefId });
  return state;
};
const answerPrompt = (state: GameState, value: Json): GameEvent[] =>
  wizard.step(state, { type: 'answer', promptId: state.pendingPrompt?.prompt.id ?? '', value })
    .events;
const monsters = (state: GameState) =>
  Object.values(state.entities)
    .filter((e) => e.c.monster !== undefined && e.c.pos?.level === state.currentLevel)
    .sort((a, b) => a.id - b.id);

describe('wiz:genesis', () => {
  const GENESIS: PlayerAction = { type: 'mod', action: WIZ_GENESIS as DefId };
  const genesis = (state: GameState, text: Json): GameEvent[] => {
    wizard.step(state, GENESIS);
    return answerPrompt(state, text);
  };
  const created = (state: GameState, before: Set<number>) =>
    monsters(state).filter((e) => !before.has(e.id));
  const ids = (state: GameState) => new Set(monsters(state).map((e) => e.id));
  const adjacent = (state: GameState, id: number): boolean => {
    const h = getPlayer(state).c.pos!;
    const p = state.entities[String(id)]?.c.pos;
    return !!p && Math.max(Math.abs(p.x - h.x), Math.abs(p.y - h.y)) === 1;
  };

  test('a text prompt; the named monster appears next to the hero, taking no time', () => {
    const state = warmGame(21);
    const turn = state.turn;
    wizard.step(state, GENESIS);
    const p = state.pendingPrompt?.prompt;
    expect([p?.kind, p?.key, p?.maxLength]).toEqual(['text', 'wiz.genesis.prompt', 255]);
    const before = ids(state);
    const events = answerPrompt(state, 'newt');
    const got = created(state, before);
    expect(got.map((e) => e.def)).toEqual(['nh:newt']);
    expect(adjacent(state, got[0]!.id)).toBe(true);
    const appears = msgs(events).find((m) => m.key === 'wiz.genesis.appears');
    expect(appears && render(appears)).toBe('A newt appears.');
    expect(state.turn).toBe(turn);
    expect(state.pendingPrompt).toBeNull();
  });

  test('a count, a disposition and "sleeping"', () => {
    const state = warmGame(22);
    let before = ids(state);
    genesis(state, '3 tame jackals');
    let got = created(state, before);
    expect(got.map((e) => e.def)).toEqual(['nh:jackal', 'nh:jackal', 'nh:jackal']);
    expect(got.every((e) => (e.c.monster?.tame ?? 0) > 0 && e.c.monster?.peaceful)).toBe(true);

    before = ids(state);
    genesis(state, 'sleeping peaceful newt');
    got = created(state, before);
    expect(got.map((e) => [e.def, e.c.monster?.peaceful, e.c.monster?.asleep])).toEqual([
      ['nh:newt', true, true],
    ]);

    before = ids(state);
    genesis(state, 'hostile jackal');
    got = created(state, before);
    expect(got.map((e) => [e.def, e.c.monster?.peaceful, e.c.monster?.tame])).toEqual([
      ['nh:jackal', false, undefined],
    ]);
  });

  test('a class symbol makes a monster of that class; * a random one', () => {
    const state = warmGame(23);
    let before = ids(state);
    genesis(state, 'd');
    let got = created(state, before);
    expect(got).toHaveLength(1);
    expect(wizard.registry.monster(got[0]!.def).glyph.ch).toBe('d');
    expect(adjacent(state, got[0]!.id)).toBe(true);
    before = ids(state);
    genesis(state, '*');
    got = created(state, before);
    expect(got).toHaveLength(1);
  });

  test('unknown names ask again (an empty first answer gets a hint); 5 tries, then nothing', () => {
    const state = warmGame(24);
    const before = ids(state);
    wizard.step(state, GENESIS);
    const keys = (ev: GameEvent[]): string[] => msgs(ev).map((m) => m.key);
    expect(keys(answerPrompt(state, ''))).toEqual(['wiz.genesis.try_again']);
    expect(state.pendingPrompt?.prompt.key).toBe('wiz.genesis.prompt_help');
    expect(keys(answerPrompt(state, ''))).toEqual(['wiz.genesis.never_heard']);
    for (let i = 0; i < 2; i++)
      expect(keys(answerPrompt(state, 'xyzzy'))).toEqual(['wiz.genesis.never_heard']);
    expect(keys(answerPrompt(state, 'xyzzy'))).toEqual([
      'wiz.genesis.never_heard',
      'wish.enough_tries',
    ]);
    expect(state.pendingPrompt).toBeNull();
    expect(created(state, before)).toEqual([]);
  });

  test('Escape creates nothing and changes nothing', () => {
    const state = warmGame(25);
    const hash = stateHash(state);
    expect(msgs(genesis(state, null))).toEqual([]);
    expect(state.pendingPrompt).toBeNull();
    expect(stateHash(state)).toBe(hash);
  });
});

describe('"Die?"', () => {
  /**
   * A 1 HP hero next to a hostile jackal: waits until she dies and "Die?" is asked, in the first
   * game from seed `from` on where the jackal gets through within 200 turns (she regenerates).
   */
  const dying = (from: number): { state: GameState; events: GameEvent[]; jackal: number } => {
    let state = warmGame(from);
    let jackal = monsters(state)[0];
    const events: GameEvent[] = [];
    for (let seed = from; seed < from + 30; seed++) {
      state = warmGame(seed);
      getPlayer(state).c.hp!.cur = 1;
      // the jackal goes next to her via makemon's enexto(), like genesis
      wizard.step(state, { type: 'mod', action: WIZ_GENESIS as DefId });
      answerPrompt(state, 'hostile jackal');
      jackal = monsters(state).find((e) => e.def === 'nh:jackal')!;
      expect(jackal).toBeDefined();
      // nothing else moves
      for (const m of monsters(state))
        if (m !== jackal && m.c.actor && m.id !== state.playerId) m.c.actor.speed = 0;
      events.length = 0;
      for (let i = 0; i < 200 && !state.pendingPrompt; i++)
        events.push(...wizard.step(state, { type: 'mod', action: 'nh:waitanyway' }).events);
      if (state.pendingPrompt) break;
    }
    if (!jackal) throw new Error('no jackal');
    expect(state.pendingPrompt?.prompt).toMatchObject({
      id: 'die',
      kind: 'yn',
      key: 'wiz.die.prompt',
    });
    expect(state.pendingPrompt?.handler).toBe(WIZ_DIE);
    // pin the jackal so nothing else happens to her
    jackal.c.actor!.speed = 0;
    jackal.c.actor!.energy = 0;
    jackal.c.monster!.asleep = true;
    return { state, events, jackal: jackal.id };
  };

  test('dying asks "Die?"; no: "OK, so you don\'t die." and she lives on with full HP', () => {
    const { state, events } = dying(31);
    expect(msgs(events).map((m) => m.key)).toContain('combat.you_die');
    expect(state.gameOver).toBeNull();
    const after = answerPrompt(state, false);
    expect(msgs(after).map((m) => m.key)).toContain('wiz.die.ok');
    expect(state.gameOver).toBeNull();
    // the end-of-game hook never ran (it always sends the attributes list)
    expect([...events, ...after].filter((e) => e.type === 'list')).toEqual([]);
    expect(state.pendingPrompt).toBeNull();
    const hp = getPlayer(state).c.hp!;
    expect(hp.cur).toBe(hp.max);
    // and the game goes on
    wizard.step(state, { type: 'mod', action: 'nh:waitanyway' });
    expect(state.gameOver).toBeNull();
  });

  test('yes: the game ends with that death', () => {
    const { state, events } = dying(32);
    expect(events.filter((e) => e.type === 'list')).toEqual([]);
    const after = answerPrompt(state, true);
    expect(state.gameOver).toMatchObject({ kind: 'died', killer: '@nh:jackal' });
    // then the end-of-game hook: the disclosure lists
    expect(after.flatMap((e) => (e.type === 'list' ? [e.ask] : []))).toEqual([
      'end.ask.inventory',
      'end.ask.attributes',
      'end.ask.conduct',
      'end.ask.overview',
    ]);
  });

  test('a normal game just ends', () => {
    // a seed whose angry jackal gets through within 200 turns (the hero at 1 HP regenerates)
    for (let seed = 35; seed < 65; seed++) {
      const { state } = normal.newGame({ seed });
      (state.modData['nh'] ??= {}) as Record<string, unknown>;
      (state.modData['nh'] as Record<string, unknown>)['debugMongen'] = true; // only the jackal
      // and none of the level's own monsters (a newt got there first after m13 step 7)
      for (const k of Object.keys(state.entities))
        if (state.entities[k]?.c.monster && Number(k) !== state.playerId) delete state.entities[k];
      normal.step(state, { type: 'mod', action: 'nh:waitanyway' });
      getPlayer(state).c.hp!.cur = 1;
      const at = getPlayer(state).c.pos!;
      const jackal = makemon(
        ctxFor(state) as unknown as Ctx,
        normal.registry.monster('nh:jackal'),
        at,
        {
          adjacentOk: true,
          angry: true,
        },
      );
      expect(jackal).not.toBeNull();
      for (let i = 0; i < 200 && !state.gameOver; i++) {
        normal.step(state, { type: 'mod', action: 'nh:waitanyway' });
        expect(state.pendingPrompt).toBeNull();
      }
      if (!state.gameOver) continue;
      expect(state.gameOver).toMatchObject({ kind: 'died', killer: '@nh:jackal' });
      return;
    }
    throw new Error('no seed where the jackal kills the hero');
  });
});

describe('wiz:levelchange', () => {
  const CHANGE: PlayerAction = { type: 'mod', action: WIZ_LEVELCHANGE as DefId };
  const change = (state: GameState, text: Json): string[] => {
    wizard.step(state, CHANGE);
    return msgs(answerPrompt(state, text)).map((m) => render(m));
  };
  const level = (state: GameState): number => getPlayer(state).c.experience!.level;

  test('a numeric prompt; raising gains each level with HP and Pw, taking no time', () => {
    const state = warmGame(41);
    const turn = state.turn;
    const hp = getPlayer(state).c.hp!.max;
    const pw = pwOf(state);
    expect(pw).toEqual({ uen: 2, uenmax: 2, uenpeak: 2 });
    wizard.step(state, CHANGE);
    const p = state.pendingPrompt?.prompt;
    expect([p?.kind, p?.key, p?.numeric]).toEqual(['text', 'wiz.levelchange.prompt', true]);
    const text = msgs(answerPrompt(state, ' 8 ')).map((m) => render(m));
    // the Valkyrie's intrinsics come at levels 3 and 7 (adjabil())
    expect(text).toEqual(
      [2, 3, 4, 5, 6, 7, 8].flatMap((l) => [
        'You feel more experienced.',
        `Welcome to experience level ${l}.`,
        ...(l === 3 ? ['You feel stealthy!'] : l === 7 ? ['You feel quick!'] : []),
      ]),
    );
    expect(level(state)).toBe(8);
    expect(getPlayer(state).c.experience!.points).toBe(newuexp(7));
    expect(getPlayer(state).c.hp!.max).toBeGreaterThan(hp);
    const after = pwOf(state);
    // newpw() gives a Valkyrie at least 1 per level
    expect(after.uenmax).toBeGreaterThanOrEqual(2 + 7);
    expect(after.uen).toBe(after.uenmax);
    expect(after.uenpeak).toBe(after.uenmax);
    expect(state.turn).toBe(turn);
    expect(state.pendingPrompt).toBeNull();
  });

  test('the same level, lowering, the bounds and anything but a number', () => {
    const state = warmGame(42);
    expect(change(state, '1')).toEqual(['You are already that experienced.']);
    expect(change(state, '0')).toEqual(['You are already as inexperienced as you can get.']);
    expect(change(state, 'eight')).toEqual(['Never mind.']);
    expect(change(state, '8x')).toEqual(['Never mind.']);
    expect(change(state, null)).toEqual(['Never mind.']);
    expect(level(state)).toBe(1);
    change(state, '5');
    const hp5 = getPlayer(state).c.hp!.max;
    // lowering drains one level at a time (losexp("#levelchange")), stealth goes at level 2
    expect(change(state, '2')).toEqual([
      'Farvel level 5.',
      'Farvel level 4.',
      'Farvel level 3.',
      'You feel less stealthy!',
    ]);
    expect(level(state)).toBe(2);
    expect(getPlayer(state).c.hp!.max).toBeLessThan(hp5);
    expect(getPlayer(state).c.experience!.points).toBe(newuexp(2) - 1);
    // and nothing restores them: u.ulevelmax is the new level ("Welcome", not "Welcome back")
    expect(change(state, '3')).toEqual([
      'You feel more experienced.',
      'Welcome to experience level 3.',
      'You feel stealthy!',
    ]);
    change(state, '5');
    expect(level(state)).toBe(5);
    change(state, '99');
    expect(level(state)).toBe(MAXULEV);
    expect(change(state, '31')).toEqual(['You are already as experienced as you can get.']);
  });
});

describe('wiz:cast', () => {
  const CAST: PlayerAction = { type: 'mod', action: WIZ_CAST as DefId };
  const wizcast = (state: GameState, book: string): GameEvent[] => {
    wizard.step(state, CAST);
    return answerPrompt(state, book);
  };
  const known = (state: GameState): unknown =>
    (state.modData['nh'] as Record<string, unknown>)['spells'];

  test('a menu of the forty-one castable books; dismissing it does nothing', () => {
    const state = warmGame(51);
    const turn = state.turn;
    wizard.step(state, CAST);
    const p = state.pendingPrompt?.prompt;
    expect([p?.kind, p?.key]).toEqual(['menu', 'wiz.cast.prompt']);
    expect(p?.options?.map((o) => render({ key: o.key! }))).toEqual([
      'dig',
      'magic missile',
      'fireball',
      'cone of cold',
      'sleep',
      'finger of death',
      'light',
      'detect monsters',
      'healing',
      'knock',
      'force bolt',
      'confuse monster',
      'cure blindness',
      'drain life',
      'slow monster',
      'wizard lock',
      'create monster',
      'detect food',
      'cause fear',
      'clairvoyance',
      'cure sickness',
      'charm monster',
      'haste self',
      'detect unseen',
      'levitation',
      'extra healing',
      'restore ability',
      'invisibility',
      'detect treasure',
      'remove curse',
      'magic mapping',
      'identify',
      'turn undead',
      'polymorph',
      'teleport away',
      'create familiar',
      'cancellation',
      'protection',
      'jumping',
      'stone to flesh',
      'chain lightning',
    ]);
    expect(p?.options?.map((o) => o.value)).toEqual([...CAST_BOOKS]);
    expect(msgs(answerPrompt(state, null))).toEqual([]);
    expect(state.turn).toBe(turn);
    expect(state.pendingPrompt).toBeNull();
  });

  test('a spell she does not know, with no energy: no checks, no cost, no skill', () => {
    const state = warmGame(52);
    const skills = JSON.stringify((state.modData['nh'] as Record<string, unknown>)['skills']);
    expect(known(state)).toBeUndefined();
    const text = msgs(wizcast(state, 'nh:spellbook_of_protection')).map((m) => render(m));
    expect(text[0]).toMatch(/begins to shimmer with a golden haze\.$/);
    expect(uspellOf(state).uspellprot).toBeGreaterThan(0);
    expect(pwOf(state)).toEqual({ uen: 2, uenmax: 2, uenpeak: 2 });
    expect(known(state)).toBeUndefined();
    expect(JSON.stringify((state.modData['nh'] as Record<string, unknown>)['skills'])).toBe(skills);
  });

  test('a directional spell asks its direction: healing at herself', () => {
    const state = warmGame(53);
    const hp = getPlayer(state).c.hp!;
    hp.cur = 1;
    wizcast(state, 'nh:spellbook_of_healing');
    expect(state.pendingPrompt?.prompt.kind).toBe('direction');
    const text = msgs(answerPrompt(state, 'self')).map((m) => render(m));
    expect(text).toContain('You feel better.');
    expect(getPlayer(state).c.hp!.cur).toBeGreaterThan(1);
    expect(pwOf(state).uen).toBe(2);
    expect(state.pendingPrompt).toBeNull();
  });

  test('confuse monster while confused (only a forced cast gets there): a purple glow, more confusion', () => {
    const state = warmGame(54);
    const h = getPlayer(state);
    setItimeout(state, h, P.CONFUSION, 10);
    const text = msgs(wizcast(state, 'nh:spellbook_of_confuse_monster')).map((m) => render(m));
    expect(text).toEqual(['Your hands begin to glow purple.']);
    // the cast took a turn: rnd(100) more turns, less the one spent
    expect(timeoutLeft(state, getPlayer(state), P.CONFUSION)).toBeGreaterThanOrEqual(10);
    expect(uspellOf(state).umconf).toBe(0);
  });
});
