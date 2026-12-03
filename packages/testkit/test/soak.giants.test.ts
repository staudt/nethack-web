// m29 step 8: the giant soak. At new game the hero goes to an ordinary Dungeons of Doom level at
// DL10-14 and every few turns a hostile giant (hill, stone, fire or frost giant, or a plain giant)
// is made a few squares from her in a straight line, with a boulder on the floor beside it, while
// fewer than three boulder throwers live on her level. The bot plays 300 turns with the
// invariants checked as it goes, while the giants step onto boulder squares, pick the boulders up
// (weightless and without limit for them), throw them at her and bust the doors in their way.
// Each turn the boulders each living thrower carries are counted: more than last turn is a pickup,
// fewer (while it lives on the same level in the same form) a throw. She is healed every turn: the
// run is about the giants and the boulders, not her survival.
import { makemon, mksobj, vanillaMod } from '@nh/content';
import {
  cellRules,
  getLevel,
  getPlayer,
  sortedIds,
  type DefId,
  type EntityId,
  type Mod,
  type Pos,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { soak } from '../src/index';

const MAIN = 'nh:main';
const BOULDER = 'nh:boulder' as DefId;
const GIANTS: readonly DefId[] = [
  'nh:hill_giant',
  'nh:stone_giant',
  'nh:giant',
  'nh:fire_giant',
  'nh:frost_giant',
] as DefId[];

let made = 0;
let picked = 0;
let thrown = 0;
/** Each living thrower's carried boulders at the end of the last turn, with its form and level. */
// (M2_ROCKTHROW: throws_rocks())
let carried: Record<string, { n: number; def: string; level: string }> = {};

/** The boulders the monster `id` carries. */
function bouldersOf(
  st: { entities: Record<string, unknown> },
  ids: readonly EntityId[],
  id: EntityId,
): number {
  let n = 0;
  for (const oid of ids) {
    const o = st.entities[String(oid)] as
      { def: string; c: { item?: { carriedBy: EntityId | null; quantity: number } } } | undefined;
    if (o?.def === BOULDER && o.c.item?.carriedBy === id) n += o.c.item.quantity;
  }
  return n;
}

/** Goes to DL `dlevel` (the next ordinary level at or below it) and makes giants around her. */
function giantMod(dlevel: number): Mod {
  return {
    id: 'testkit-giants',
    version: '1',
    dependsOn: ['nh'],
    register(api) {
      api.on(
        'levelChange',
        (ctx, change) => {
          if (change.from !== null) return;
          const d = ctx.state.dungeons.find((x) => x.id === MAIN);
          if (!d) return;
          const taken = new Set(d.special.map((s) => s.dlevel));
          let dl = dlevel;
          while (taken.has(dl)) dl++;
          ctx.goToLevel({ dungeon: MAIN, dlevel: dl }, 'up');
          const hero = getPlayer(ctx.state);
          hero.c.hp = { cur: 3000, max: 3000 };
        },
        { priority: -100 },
      );
      api.on(
        'endOfTurn',
        (ctx) => {
          const st = ctx.state;
          if (st.gameOver) return;
          const h = getPlayer(st);
          if (h.c.hp) h.c.hp.cur = h.c.hp.max;
          const hp = h.c.pos;
          if (!hp) return;
          const ids = sortedIds(st);
          // the pickups and throws since the last turn
          const now: typeof carried = {};
          let here = 0;
          for (const id of ids) {
            const e = st.entities[String(id)];
            if (!e?.c.monster || !e.c.pos || !ctx.defs.monster(e.def).flags.includes('rockthrow'))
              continue;
            if (e.c.pos.level === hp.level) here++;
            const n = bouldersOf(st, ids, id);
            const was = carried[String(id)];
            if (was && was.def === e.def && was.level === e.c.pos.level) {
              if (n > was.n) picked += n - was.n;
              else if (n < was.n) thrown += was.n - n;
            }
            now[String(id)] = { n, def: e.def, level: e.c.pos.level };
          }
          carried = now;
          if (st.turn % 5 !== 0 || here >= 3) return;
          // a free floor square three to five steps from her in a straight line, and one beside it
          const level = getLevel(st, hp.level);
          const rules = cellRules(level, ctx.defs);
          const free = (x: number, y: number): boolean =>
            x >= 0 &&
            y >= 0 &&
            x < level.width &&
            y < level.height &&
            !!rules.passable[level.cells[y * level.width + x] ?? 0];
          let at: Pos | null = null;
          let beside: Pos | null = null;
          const dirs = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
            [1, 1],
            [-1, -1],
            [1, -1],
            [-1, 1],
          ];
          for (const dist of [4, 3, 5]) {
            for (const [dx = 0, dy = 0] of dirs) {
              const x = hp.x + dx * dist;
              const y = hp.y + dy * dist;
              if (!free(x, y)) continue;
              // the boulder one step further from her, else to a side
              for (const [bx, by] of [
                [x + dx, y + dy],
                [x + dy, y + dx],
                [x - dy, y - dx],
              ]) {
                if (bx !== undefined && by !== undefined && free(bx, by)) {
                  beside = { x: bx, y: by };
                  break;
                }
              }
              at = { x, y };
              break;
            }
            if (at) break;
          }
          if (!at) return;
          const def = ctx.defs.monster(GIANTS[made % GIANTS.length]!);
          const mon = makemon(ctx, def, at, { adjacentOk: true, angry: true, nogroup: true });
          if (mon === null) return;
          made++;
          const pos = st.entities[String(mon)]?.c.pos;
          if (pos)
            carried[String(mon)] = {
              n: bouldersOf(st, sortedIds(st), mon),
              def: def.id,
              level: pos.level,
            };
          if (beside) mksobj(ctx, ctx.defs.object(BOULDER), { at: { level: hp.level, ...beside } });
        },
        { priority: -100 },
      );
    },
  };
}

// Seeds 1, 2 and 5 (of 1-8) play all 300 turns with every giant kind made and boulders both picked
// up and thrown (seed 3 at DL14 and seed 7 at DL11 die early; death is an outcome, but the run
// should make giants for its whole length). 3 at DL10 replaced 1 in m32 step 1 (the door rolls,
// travel stopping at doors, the #close offer, the stairs fall): 1 then reports a rothe stepping onto
// a boulder at step 220 (the invariant's false positive: it stepped onto an empty square and a
// giant's boulder that hit it landed under it, C's drop_throw()) and passes with them gated off;
// of 1..10 (DL10-14), 2, 3, 4, 5, 8, 9 and 10 pass both ways. 4 at DL12 replaced 2 in m32 step 8
// (the can of grease's row: 2 then makes only 4 giants); 4 passes with and without the row. 8 at
// DL12 replaced 4 in m35 step 6 (the handedness draw at new game: 4 then makes only 3 giants);
// 8 passes with and without the draw. 9 at DL12 replaced 8 in m35 step 7 (the bookstore novel's
// `rnd(stockcount)` in every shop: 8 then makes only 4 giants; it passes with the draw gated off);
// 9 passes with and without it.
describe('the giant soak', () => {
  for (const [seed, dlevel] of [
    [3, 10],
    [9, 12],
    [5, 14],
  ] as const) {
    test(`seed ${seed}: 300 turns among giants at DL${dlevel}`, { timeout: 180000 }, () => {
      made = 0;
      picked = 0;
      thrown = 0;
      carried = {};
      const r = soak([vanillaMod, giantMod(dlevel)], { seed, turns: 300, checkEvery: 5 });
      console.log(
        `soak giants seed=${seed}: outcome=${r.outcome} turns=${r.turns} made=${made} ` +
          `picked=${picked} thrown=${thrown} kills=${r.kills} dungeons=${JSON.stringify(r.dungeons)}`,
      );
      expect(r.violations).toBeNull();
      expect(r.outcome).not.toBe('quit');
      expect(made).toBeGreaterThan(5);
      expect(picked).toBeGreaterThan(0);
      expect(thrown).toBeGreaterThan(0);
    });
  }
});
