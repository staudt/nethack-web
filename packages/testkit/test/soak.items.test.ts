import { vanillaMod } from '@nh/content';
import {
  DIRS,
  DIR_LIST,
  buildSnapshot,
  createEngine,
  getPlayer,
  inventoryOf,
  type DefId,
  type GameState,
  type Json,
  type PlayerAction,
} from '@nh/core';
import fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { checkInvariants } from '../src/index';
import { itemSoaks } from './helpers/soak';

const engine = createEngine([vanillaMod]);

/** Offers from the hero's cell, her neighbours and every item she carries. */
function allOffers(state: GameState): PlayerAction[] {
  const q = engine.query(state);
  const pos = getPlayer(state).c.pos!;
  const out = q.actionsFor({ kind: 'self' }).map((o) => o.action);
  for (const d of DIR_LIST) {
    const v = DIRS[d];
    out.push(
      ...q
        .actionsFor({ kind: 'cell', pos: { x: pos.x + v.x, y: pos.y + v.y } })
        .map((o) => o.action),
    );
  }
  for (const it of inventoryOf(state, state.playerId)) {
    out.push(...q.actionsFor({ kind: 'item', id: it.id }).map((o) => o.action));
  }
  return out;
}

/** Plays `picks` (indices into the current offers, or the current prompt's options). */
function play(state: GameState, picks: readonly number[], onStep?: () => void): void {
  for (const pick of picks) {
    if (state.gameOver) return;
    const p = state.pendingPrompt?.prompt;
    let action: PlayerAction;
    if (p) {
      const opts = p.options ?? [];
      let value: Json;
      if (p.kind === 'yn') value = p.id === 'leave-dungeon' ? false : pick % 2 === 0;
      else if (p.kind === 'direction') value = DIR_LIST[pick % 8] as Json;
      else if (p.multi) value = opts.length ? [opts[pick % opts.length]!.value] : [];
      else value = opts.length ? opts[pick % opts.length]!.value : null;
      action = { type: 'answer', promptId: p.id, value };
    } else {
      const offers = allOffers(state);
      action = offers[pick % offers.length]!;
    }
    engine.step(state, action);
    onStep?.();
  }
}

describe('item soak', () => {
  // 107 replaced 101 in m26 step 5 (the seven food rows and kicked objects' breaktest() roll: 101
  // died at turn 200 and 108 at turn 1203, neither throwing, while both throw with them off; of
  // 104..117 but 108 and 110, 106, 107, 109, 111, 112 and 114..117 throw with them, and 107 and
  // 111 throw and play 2000 turns both ways);
  // 108 throws (m7f-c step 2: 107 no longer did; m7b step 5: 105; m7e step 1: 108); 110 replaced 104
  // in m19 step 3, whose djinni row shifts the random forms (104 then hit the Pw-peak bug lead;
  // it and 110 pass with the row filtered; the invariant was wrong: newman() raises uenmax past
  // uenpeak in C too, and it no longer compares them)
  itemSoaks([107, 110, 108]);
});

describe('item properties', () => {
  test('after any sequence of offered actions the invariants hold', { timeout: 60000 }, () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100000 }),
        fc.array(fc.nat(1000), { minLength: 1, maxLength: 80 }),
        (seed, picks) => {
          const { state } = engine.newGame({ seed });
          play(state, picks);
          expect(checkInvariants(state, engine.registry)).toEqual([]);
        },
      ),
      { numRuns: 40 },
    );
  });

  test('the view never shows a shuffled object by its true id', { timeout: 60000 }, () => {
    const check = (state: GameState): void => {
      const snap = buildSnapshot(engine.registry, state);
      const shown = JSON.stringify({
        cells: snap.cells,
        entities: snap.entities,
        inventory: snap.inventory.map((i) => i.g),
      });
      const names = JSON.stringify(snap.inventory.map((i) => i.name));
      const defs = Object.keys(state.appearances).sort() as DefId[];
      expect(defs.length).toBeGreaterThan(0);
      for (const def of defs) {
        expect(shown, `${def} leaked into the view`).not.toContain(def);
        // A discovered type is named by its true name; an undiscovered one must not be.
        if (!state.discovered.includes(def))
          expect(names, `${def} leaked into an item name`).not.toContain(def);
      }
    };
    for (const seed of [1, 2, 3, 4, 5]) {
      const { state } = engine.newGame({ seed });
      check(state);
      // a pseudo-random walk through offered actions, checking the view along the way
      const picks = Array.from({ length: 150 }, (_, i) => (i * 7919 + seed * 31) % 997);
      let n = 0;
      play(state, picks, () => {
        if (n++ % 10 === 0) check(state);
      });
      check(state);
    }
  });
});
