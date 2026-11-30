// m26 step 8: the last level-generation leftovers. stairs_description() as dfeature_at() says it
// ("There is a staircase down to level 2 here.", "branch staircase down to the Gnomish Mines",
// DL1's "staircase up out of the dungeon"), the stairs she has taken (C's u_traversed: the stairs
// she leaves by and the ones she arrives on); minefill's either/or monster as one fix-up draw.
// ref: src/stairs.c stairs_description(); src/dungeon.c next_level(), prev_level(); src/do.c
// goto_level(); src/mklev.c makelevel(); dat/minefill.lua
import {
  createEngine,
  getLevel,
  getPlayer,
  sortedIds,
  type Ctx,
  type DefId,
  type GameState,
  type Level,
  type LevelRef,
  type Mod,
  type Pos,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { MINEFILL, MINEFILL_FIXUP } from '../src/dungeon';
import { dfeatureAt } from '../src/itemactions';
import { mksobj } from '../src/items';
import { markStairsTraversed, stairsDescription, stairsTraversed } from '../src/stairs';
import { T, setTerrain } from '../src/terrain';
import { AMULET_OF_YENDOR } from '../src/uhave';
import { render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'st',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'st:run',
      labelKey: 'st',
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
const run = (state: GameState, fn: (ctx: Ctx) => void): void => {
  probe.fn = fn;
  engine.step(state, { type: 'mod', action: 'st:run' as DefId });
};
const DOWN = { type: 'mod', action: 'nh:down' } as const;
const UP = { type: 'mod', action: 'nh:up' } as const;

function goTo(state: GameState, to: LevelRef, at: 'up' | 'down' | 'branch' = 'up'): Level {
  run(state, (ctx) => ctx.goToLevel(to, at));
  return getLevel(state);
}
function put(state: GameState, p: Pos): void {
  const hp = getPlayer(state).c.pos;
  if (!hp) throw new Error('no pos');
  hp.x = p.x;
  hp.y = p.y;
}
/** "There is a ... here." for the hero's square, as look_here() says it. */
function lookLine(state: GameState): string {
  let line = '';
  run(state, (ctx) => {
    const p = getPlayer(state).c.pos as Pos;
    const f = dfeatureAt(ctx, p.x, p.y);
    line = f === null ? '' : render({ key: 'look.feature', params: { feature: f } });
  });
  return line;
}
const here = (state: GameState): Pos => {
  const p = getPlayer(state).c.pos as Pos;
  return { x: p.x, y: p.y };
};

describe('stairs_description()', () => {
  test('DL1: up out of the dungeon (to the Planes with the Amulet); down to level 2 once taken', () => {
    const { state } = engine.newGame({ seed: 1 });
    const dl1 = getLevel(state);
    expect(here(state)).toEqual(dl1.up);
    expect(lookLine(state)).toBe('There is a staircase up out of the dungeon here.');
    let planes = '';
    run(state, (ctx) => {
      const a = mksobj(ctx, ctx.defs.object(AMULET_OF_YENDOR), {
        init: true,
        carriedBy: state.playerId,
      });
      const f = dfeatureAt(ctx, dl1.up?.x ?? 0, dl1.up?.y ?? 0);
      planes = f === null ? '' : render(f);
      ctx.remove(a);
    });
    expect(planes).toBe('branch staircase up to the Elemental Planes');

    const down = dl1.down as Pos;
    put(state, down);
    expect(lookLine(state)).toBe('There is a staircase down here.');
    engine.step(state, DOWN);
    const dl2 = getLevel(state);
    expect(dl2.dlevel).toBe(2);
    // goto_level(): the arrival stairs lead back, so they are taken too
    expect(here(state)).toEqual(dl2.up);
    expect(lookLine(state)).toBe('There is a staircase up to level 1 here.');
    // the stairs she has not used say nothing of where they lead
    put(state, dl2.down as Pos);
    expect(lookLine(state)).toBe('There is a staircase down here.');
    put(state, dl2.up as Pos);
    engine.step(state, UP);
    expect(getLevel(state).id).toBe(dl1.id);
    expect(here(state)).toEqual(down);
    expect(lookLine(state)).toBe('There is a staircase down to level 2 here.');
    // only the cells she has taken are stored, sorted
    const used = (state.modData['nh'] as { stairsUsed?: Record<string, number[]> }).stairsUsed;
    expect(Object.keys(used ?? {}).sort()).toEqual([dl1.id, dl2.id].sort());
    expect(used?.[dl1.id]).toHaveLength(1); // DL1's up stairs need no entry
  });

  test('branch stairs: "branch staircase down to the Gnomish Mines" once taken, and back up', () => {
    const { state } = engine.newGame({ seed: 1 });
    const main = state.dungeons.find((d) => d.id === 'nh:main');
    const br = main?.branches.find((b) => b.to === 'nh:mines');
    if (!br) throw new Error('no Mines branch');
    const level = goTo(state, { dungeon: 'nh:main', dlevel: br.dlevel });
    const pos = level.branch?.pos as Pos;
    put(state, pos);
    expect(lookLine(state)).toBe('There is a staircase down here.');
    engine.step(state, DOWN);
    const top = getLevel(state);
    expect(top.id).toBe('nh:mines/1');
    expect(lookLine(state)).toBe('There is a branch staircase up to the Dungeons of Doom here.');
    engine.step(state, UP);
    expect(getLevel(state).id).toBe(level.id);
    expect(lookLine(state)).toBe('There is a branch staircase down to the Gnomish Mines here.');
  });

  test('the Quest counts by its own level number; ladders; stairs without stcase', () => {
    const { state } = engine.newGame({ seed: 1 });
    const home = goTo(state, { dungeon: 'nh:quest', dlevel: 1 }, 'down');
    const down = home.down as Pos;
    let desc = '';
    run(state, (ctx) => {
      expect(stairsTraversed(state, home, down.x, down.y)).toBe(false);
      markStairsTraversed(ctx, home, down.x, down.y);
      expect(stairsTraversed(state, home, down.x, down.y)).toBe(true);
      desc = render(stairsDescription(ctx, home, down.x, down.y, false) ?? '');
    });
    // dunlev(&tolev), not depth(): the Quest's second level
    expect(desc).toBe('stairs down to level 2');

    setTerrain(home, down.x, down.y, T.ladder_down);
    run(state, (ctx) => {
      desc = render(stairsDescription(ctx, home, down.x, down.y, true) ?? '');
    });
    expect(desc).toBe('ladder down to level 2');
    // no stairway: nothing
    run(state, (ctx) => {
      expect(stairsDescription(ctx, home, 0, 0, true)).toBeNull();
    });
  });

  test('a level teleport off the stairs takes nothing', () => {
    const { state } = engine.newGame({ seed: 1 });
    const dl1 = getLevel(state);
    put(state, dl1.down as Pos);
    goTo(state, { dungeon: 'nh:main', dlevel: 2 });
    expect(
      (state.modData['nh'] as { stairsUsed?: unknown } | undefined)?.stairsUsed,
    ).toBeUndefined();
  });
});

describe("minefill's either/or monster", () => {
  test('one percent(50) draw, then one h or one G', () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const { state } = engine.newGame({ seed });
      const level = goTo(state, { dungeon: 'nh:mines', dlevel: 1 }, 'branch');
      const before = new Set(sortedIds(state));
      run(state, (ctx) => {
        // only the fix-up's own draw: no other contents
        MINEFILL_FIXUP.contents?.(ctx, level, { ...MINEFILL, contents: [] });
      });
      const made = sortedIds(state)
        .filter((id) => !before.has(id))
        .map((id) => state.entities[String(id)])
        .filter((e) => e?.c.monster && e.c.pos?.level === level.id);
      expect(made.length).toBeLessThanOrEqual(1);
      for (const e of made) {
        const g = defs.monster(e?.def ?? 'nh:none').glyph.ch;
        expect(['h', 'G']).toContain(g);
        kinds.add(g);
      }
    }
    expect([...kinds].sort()).toEqual(['G', 'h']);
  });

  test('MINEFILL has no percent entries left: the draw comes before its traps', () => {
    expect(MINEFILL.contents?.some((c) => c.percent === 50)).toBe(false);
    const kinds = MINEFILL.contents?.map((c) => c.kind) ?? [];
    expect(kinds.at(-1)).toBe('trap');
  });
});
