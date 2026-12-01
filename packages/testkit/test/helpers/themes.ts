// Shared by the soak.themes.*.test.ts files (m27 step 7): the theme soak forces each of
// themerms.lua's 31 rooms and 16 fills through the wizard's choice (content's
// `modData.nh.themerm`, C's THEMERM and THEMERMFILL) on new Dungeons of Doom levels and checks
// the soak invariants on them; the play file lets the bot walk such levels. Split in three files
// so vitest runs them on parallel workers.
import { THEMEROOM_FILLS, THEMEROOMS, vanillaMod, type ThemermChoice } from '@nh/content';
import {
  createEngine,
  getLevel,
  getPlayer,
  roomHas,
  type DefId,
  type GameState,
  type Level,
  type Mod,
  type Registry,
} from '@nh/core';
import { expect } from 'vitest';
import { checkInvariants } from '../../src/invariants';

/** Every themed room by itself (the 31 entries of themerooms[]). */
export const ROOM_CHOICES: readonly ThemermChoice[] = THEMEROOMS.map((e) => ({ room: e.name }));

/**
 * Every fill (the 16 entries of themeroom_fills[]) in a room that carries one: "Light source"
 * wants an unlit room, the others take "Default room with themed fill" (lit or not, at random:
 * the garden is made only in the lit ones).
 */
export const FILL_CHOICES: readonly ThemermChoice[] = THEMEROOM_FILLS.map((e) => ({
  room: e.eligible === 'unlit' ? 'Unlit room with themed fill' : 'Default room with themed fill',
  fill: e.name,
}));

const nhData = (state: GameState): Record<string, unknown> =>
  (state.modData['nh'] ??= {}) as Record<string, unknown>;

/** The choice the next new game starts with (read by `levelsMod`'s newGame hook). */
let nextChoice: ThemermChoice = {};
/** The fills recorded on the levels made since the last reset (`Level.themeFills`). */
const madeFills: DefId[] = [];
const GO = 'testkit-themes:go' as DefId;

/**
 * The generation half's game mod: the choice from the start (so DL1 has it too), the fills each
 * new level records (read before content makes them and drops the list), and an action that
 * sends the hero to a Dungeons of Doom level.
 */
const levelsMod: Mod = {
  id: 'testkit-themes',
  version: '1',
  dependsOn: ['nh'],
  register(api) {
    api.on('newGame', (ctx) => {
      nhData(ctx.state)['themerm'] = { ...nextChoice };
    });
    api.on(
      'newLevel',
      (_ctx, level) => {
        for (const f of level.themeFills ?? []) madeFills.push(f.fill);
      },
      { priority: 100 }, // before content's themefill.ts and mklev.ts hooks
    );
    api.defineAction({
      id: GO,
      labelKey: GO,
      handles: 'mod',
      offer: () => [],
      perform(ctx, action) {
        const dlevel = action.type === 'mod' && typeof action.args === 'number' ? action.args : 1;
        ctx.goToLevel({ dungeon: 'nh:main', dlevel }, 'random');
        return 0;
      },
    });
  },
};

/**
 * The joined top-level rooms (vaults aside) that no walk from the up stairs reaches over
 * passable squares, doors, secret doors and secret corridors. Subrooms are left out: C's
 * create_door() may put a nested room's door on a wall it shares with its own subroom (nesting
 * rooms), leaving it closed, as the port does.
 */
export function unreachedRooms(level: Level, registry: Registry): number[] {
  const start = level.up ?? level.down;
  if (!start) return [];
  const walk = level.palette.map((id) => {
    const t = registry.hasTerrain(id) ? registry.terrain(id) : null;
    return !!t && (t.passable || t.door !== undefined || t.looksLike !== undefined);
  });
  const seen: boolean[] = [];
  const queue = [start.y * level.width + start.x];
  seen[start.y * level.width + start.x] = true;
  for (let c = queue.shift(); c !== undefined; c = queue.shift()) {
    const x = c % level.width;
    const y = Math.floor(c / level.width);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= level.width || ny >= level.height) continue;
        const n = ny * level.width + nx;
        if (seen[n] || !walk[level.cells[n] ?? -1]) continue;
        seen[n] = true;
        queue.push(n);
      }
  }
  const out: number[] = [];
  level.rooms.forEach((r, i) => {
    if (r.parent !== undefined || r.joined === false || r.type === 'nh:vault') return;
    for (let y = r.ly; y <= r.hy; y++)
      for (let x = r.lx; x <= r.hx; x++)
        if (seen[y * level.width + x] && roomHas(level, i, x, y)) return;
    out.push(i);
  });
  return out;
}

/**
 * Room `i` is a themed shape: it has subrooms, or it is an odd-sized room with something other
 * than floor in its middle (the random dungeon feature's room, an ordinary room).
 */
function hasCentre(level: Level, i: number): boolean {
  const r = level.rooms[i];
  if (!r || r.type !== undefined) return false;
  if (level.rooms.some((s) => s.parent === i)) return true;
  const w = r.hx - r.lx + 1;
  const h = r.hy - r.ly + 1;
  if (w % 2 === 0 || h % 2 === 0) return false;
  const c = (r.ly + (h - 1) / 2) * level.width + r.lx + (w - 1) / 2;
  return level.palette[level.cells[c] ?? -1] !== 'nh:floor';
}

/** What `themeLevels` saw for one choice. */
export interface ThemeTally {
  /** Random (not special) levels made. */
  levels: number;
  /** Of them, levels with a themed room, a shaped room, a subroom or a middle feature. */
  themedLevels: number;
  /** Fills recorded, by id. */
  fills: Record<string, number>;
}

/**
 * New games `seeds` with `choice` from the start, each going down the Dungeons of Doom levels 1
 * to 12 (special levels are made as usual and skipped): every random level's joined rooms are
 * reached from its stairs, and the soak invariants hold over the whole game (stairs reachable,
 * every thing on a square it may be on, shaped rooms' cells, shopkeepers and priests at home...).
 */
export function themeLevels(choice: ThemermChoice, seeds: readonly number[]): ThemeTally {
  const engine = createEngine([vanillaMod, levelsMod]);
  const tally: ThemeTally = { levels: 0, themedLevels: 0, fills: {} };
  madeFills.length = 0;
  for (const seed of seeds) {
    nextChoice = choice;
    const { state } = engine.newGame({ seed });
    for (let dlevel = 1; dlevel <= 12; dlevel++) {
      if (dlevel > 1) engine.step(state, { type: 'mod', action: GO, args: dlevel });
      const level = getLevel(state);
      if (level.dlevel !== dlevel) throw new Error(`not on DL${dlevel}`);
      if (level.def !== undefined) continue;
      tally.levels++;
      if (level.rooms.some((r, i) => r.themed || r.cells || hasCentre(level, i)))
        tally.themedLevels++;
      const where = `${JSON.stringify(choice)} seed ${seed} DL${dlevel}`;
      expect(unreachedRooms(level, engine.registry), `unreached rooms: ${where}`).toEqual([]);
    }
    const errs = checkInvariants(state, engine.registry);
    expect(errs, `invariants: ${JSON.stringify(choice)} seed ${seed}`).toEqual([]);
  }
  for (const f of madeFills) tally.fills[f] = (tally.fills[f] ?? 0) + 1;
  return tally;
}

/**
 * The play half's game mod: each new level the hero comes to takes the next choice of
 * `choices` (DL1 the first), round and round, and every `every` turns her next action is replaced
 * by a trip to a random spot of the next Dungeons of Doom level (up to DL12), so the bot walks
 * among forced themes (it seldom takes the stairs by itself); her hit points are restored each
 * turn. Its place in the list and the next trip's turn are in `modData['testkit-themes']`.
 */
export function themePlayMod(choices: readonly ThemermChoice[], every: number): Mod {
  const data = (state: GameState): { next: number; down: number } =>
    (state.modData['testkit-themes'] ??= { next: 0, down: every }) as {
      next: number;
      down: number;
    };
  const next = (state: GameState): void => {
    const t = data(state);
    nhData(state)['themerm'] = { ...choices[t.next % choices.length] };
    t.next++;
  };
  return {
    id: 'testkit-themes',
    version: '1',
    dependsOn: ['nh'],
    register(api) {
      api.on('newGame', (ctx) => next(ctx.state));
      api.on('levelChange', (ctx) => next(ctx.state), { priority: -100 });
      api.on('endOfTurn', (ctx) => {
        // her wounds close each turn: sent down every few dozen turns at experience level 1,
        // she would die on the first levels
        const hp = getPlayer(ctx.state).c.hp;
        if (hp && hp.cur > 0) hp.cur = hp.max;
      });
      // before an action (not a prompt's answer), so the soak's pet check sees where her pets
      // were: only those next to her come along
      api.on('beforeAction', (ctx, a) => {
        const { state } = ctx;
        const t = data(state);
        const level = getLevel(state);
        if (state.turn < t.down || a.type === 'answer' || state.pendingPrompt !== null)
          return 'continue';
        if (state.gameOver !== null || level.dungeon !== 'nh:main' || level.dlevel >= 12)
          return 'continue';
        t.down = state.turn + every;
        ctx.goToLevel({ dungeon: 'nh:main', dlevel: level.dlevel + 1 }, 'random');
        return 'cancel';
      });
    },
  };
}
