// Shared by the soak.shapeshift*.test.ts files: one seed set per file, so vitest runs them on
// parallel workers.
// The soak bot among shapeshifters: every few turns a vampire, vampire lord, chameleon or
// doppelganger is made near the hero while fewer than four shapeshifters live on her level, so the
// invariants are checked while they change form on their own, shift back when hurt, rise again
// when killed in another form, slip under doors as fog and follow her between levels. Every turn
// each `cham` entry (a shapeshifter's true kind) must name a living monster and a shapeshifter
// kind.
import { chamOf, makemon, vanillaMod } from '@nh/content';
import { cellRules, getLevel, getPlayer, sortedIds, type Mod, type Pos } from '@nh/core';
import { expect, test } from 'vitest';
import { noteWallwalkers, soak, wallwalkRecord } from '../../src/index';

/** Each run's turn cap (a run also ends at her death). */
const TURNS = 700;

const KINDS = ['nh:vampire', 'nh:chameleon', 'nh:vampire_lord', 'nh:chameleon', 'nh:doppelganger'];

let made = 0;
let shifts = 0;
let chamErrors: string[] = [];
let lastForm: Record<string, string> = {};
// the wall-walker record, observed every turn: a step can span many turns while the hero is
// helpless (fainting), and a xorn-form chameleon that enters a wall or a fog cloud that flows
// under a door may change form there before the next check
let wallwalk = wallwalkRecord();
const shapeshiftMod: Mod = {
  id: 'testkit-shapeshift',
  version: '1',
  dependsOn: ['nh'],
  register(api) {
    // a sturdy hero, so the run outlives the shapeshifters
    api.on(
      'newGame',
      (ctx) => {
        const h = getPlayer(ctx.state);
        if (h.c.hp) h.c.hp = { cur: 3000, max: 3000 };
        // resistant to the instant deaths of the shapes they take (drain below level 1, stoning,
        // sliming, poison, disintegration)
        for (const prop of ['drain_res', 'stone_res', 'unchanging', 'poison_res', 'disint_res'])
          (h.c.props ??= {})[prop] = { intrinsic: true, timeout: 0 };
      },
      { priority: -100 },
    );
    // after the vanilla end of turn (its mstate cleanup drops the dead monsters' entries)
    api.on(
      'endOfTurn',
      (ctx) => {
        if (ctx.state.gameOver) return;
        const nh = ctx.state.modData['nh'] as Record<string, unknown> | undefined;
        const table = (nh?.['cham'] ?? {}) as Record<string, unknown>;
        for (const key of Object.keys(table).sort()) {
          const mon = ctx.state.entities[key];
          const kind = table[key];
          if (!mon?.c.monster)
            chamErrors.push(`turn ${ctx.state.turn}: cham ${key} names no monster`);
          else if (
            typeof kind !== 'string' ||
            !ctx.defs.isMonster(kind as never) ||
            !ctx.defs.monster(kind as never).flags.includes('shapeshifter')
          )
            chamErrors.push(`turn ${ctx.state.turn}: cham ${key} is ${String(kind)}`);
        }
        // she is healed every turn: the run is about the shapeshifters, not her survival
        const h = getPlayer(ctx.state);
        if (h.c.hp) h.c.hp.cur = h.c.hp.max;
        const hp = h.c.pos;
        if (!hp) return;
        let here = 0;
        for (const id of sortedIds(ctx.state)) {
          const e = ctx.state.entities[String(id)];
          if (!e?.c.monster || chamOf(ctx, id) === null) continue;
          if (lastForm[String(id)] !== undefined && lastForm[String(id)] !== e.def) shifts++;
          lastForm[String(id)] = e.def;
          if (e.c.pos?.level === hp.level) here++;
        }
        if (ctx.state.turn % 6 !== 0 || here >= 4) return;
        // a free floor square two or three steps from her
        const level = getLevel(ctx.state, hp.level);
        const rules = cellRules(level, ctx.defs);
        let near: Pos | null = null;
        for (const [dx, dy] of [
          [2, 0],
          [-2, 0],
          [0, 2],
          [0, -2],
          [3, 1],
          [-3, -1],
          [1, 3],
          [-1, -3],
        ]) {
          const x = hp.x + (dx ?? 0);
          const y = hp.y + (dy ?? 0);
          if (x < 0 || y < 0 || x >= level.width || y >= level.height) continue;
          if (!rules.passable[level.cells[y * level.width + x] ?? 0]) continue;
          near = { x, y };
          break;
        }
        if (!near) return;
        const kind = KINDS[made % KINDS.length] ?? 'nh:chameleon';
        if (makemon(ctx, ctx.defs.monster(kind as never), near, { adjacentOk: true }) !== null)
          made++;
      },
      { priority: -100 },
    );
    api.on(
      'endOfTurn',
      (ctx) => {
        noteWallwalkers(ctx.state, ctx.defs, wallwalk);
      },
      { priority: -1000 },
    );
  },
};

export interface ShapeshiftRun {
  seed: number;
  made: number;
  shifts: number;
  turns: number;
  outcome: string;
  violations: unknown;
  chamErrors: string[];
}

/** One soak among shapeshifters (shapeshiftMod), to `turns` turns or her death. */
export function shapeshiftRun(seed: number, turns = TURNS): ShapeshiftRun {
  made = 0;
  shifts = 0;
  chamErrors = [];
  lastForm = {};
  wallwalk = wallwalkRecord();
  const r = soak([vanillaMod, shapeshiftMod], { seed, turns, checkEvery: 1, wallwalk });
  console.log(
    `shapeshift soak seed=${seed}: made=${made} shifts=${shifts} kills=${r.kills} turns=${r.turns} outcome=${r.outcome}`,
  );
  return {
    seed,
    made,
    shifts,
    turns: r.turns,
    outcome: r.outcome,
    violations: r.violations,
    chamErrors,
  };
}

/**
 * Soaks among shapeshifters, one run per seed, each to TURNS turns or her death: the invariants
 * (the soak's own, the `cham` table's) must hold every turn of every run, and the runs together
 * must make and see enough shapeshifters change form. Her survival is not asserted: the stream
 * moves with most changes, and a seed whose hero dies early still counts what it saw.
 */
export function shapeshiftSoaks(
  seeds: readonly number[],
  min: { made: number; shifts: number } = { made: 15, shifts: 40 },
): void {
  test(
    `seeds ${seeds.join(', ')}: up to ${TURNS} turns among vampires, chameleons and doppelgangers`,
    { timeout: 480000 },
    () => {
      let totalMade = 0;
      let totalShifts = 0;
      for (const seed of seeds) {
        const r = shapeshiftRun(seed, TURNS);
        expect(r.violations, `seed ${seed}`).toBeNull();
        expect(r.chamErrors, `seed ${seed}`).toEqual([]);
        totalMade += r.made;
        totalShifts += r.shifts;
      }
      expect(totalMade).toBeGreaterThanOrEqual(min.made);
      expect(totalShifts).toBeGreaterThanOrEqual(min.shifts);
    },
  );
}
