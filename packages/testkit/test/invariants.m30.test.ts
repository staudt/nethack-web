// m30 step 1: buried objects (content's modData.nh.buried, C's level.buriedobjlist). A buried
// item has no position, carrier or container; its entry in the table is its place, so "exactly
// one place" counts it. An item buried and placed elsewhere too, a placeless item with no entry
// and an entry on a level that does not exist are reported.
import { vanillaMod, wizardMod } from '@nh/content';
import {
  createEngine,
  getPlayer,
  setEntityIndexCheck,
  type DefId,
  type Entity,
  type GameState,
  type Json,
} from '@nh/core';
import { afterEach, describe, expect, test } from 'vitest';
import { checkInvariants } from '../src/index';

const engine = createEngine([vanillaMod, wizardMod]);

/** A new game with a few of her things dropped on her square and buried by #wizbury. */
function buriedGame(): { state: GameState; items: Entity[] } {
  const { state } = engine.newGame({ seed: 3 });
  const hp = getPlayer(state).c.pos!;
  const items = Object.values(state.entities)
    .filter((e) => e.c.item?.carriedBy === state.playerId && e.c.item.equipped === null)
    .slice(0, 2);
  for (const e of items) {
    e.c.item!.carriedBy = null;
    e.c.item!.letter = null;
    e.c.pos = { ...hp };
  }
  setEntityIndexCheck(true);
  engine.stepAll(state, { type: 'mod', action: 'wiz:bury' as DefId });
  return { state, items };
}
const table = (s: GameState) =>
  (s.modData['nh'] as { buried?: Record<string, { id: number; x: number; y: number }[]> }).buried;

afterEach(() => setEntityIndexCheck(false));

describe('m30 invariants: buried objects', () => {
  test('buried items break none (the entity index never returns them)', () => {
    const { state, items } = buriedGame();
    expect(items.length).toBe(2);
    for (const e of items) expect(e.c.pos).toBeUndefined();
    // (with whatever else lay on her square or next to it)
    const ids = table(state)?.[state.currentLevel]?.map((b) => b.id) ?? [];
    for (const e of items) expect(ids).toContain(e.id);
    expect(checkInvariants(state, engine.registry)).toEqual([]);
    // turns pass over them with the index checked against the scans
    for (let i = 0; i < 20; i++) engine.stepAll(state, { type: 'search' });
    expect(checkInvariants(state, engine.registry)).toEqual([]);
  });

  test('a buried item with a position, one without an entry, one on no level are reported', () => {
    const a = buriedGame();
    a.items[0]!.c.pos = { ...getPlayer(a.state).c.pos! };
    expect(checkInvariants(a.state, engine.registry).join('\n')).toMatch(
      new RegExp(`item ${a.items[0]!.id}: must be in exactly one place`),
    );
    const b = buriedGame();
    delete (b.state.modData['nh'] as Record<string, Json>)['buried'];
    expect(checkInvariants(b.state, engine.registry).join('\n')).toMatch(
      new RegExp(`item ${b.items[0]!.id}: must be in exactly one place`),
    );
    const c = buriedGame();
    const t = table(c.state)!;
    t['nowhere'] = t[c.state.currentLevel]!;
    delete t[c.state.currentLevel];
    expect(checkInvariants(c.state, engine.registry).join('\n')).toMatch(
      /buried: item \d+ on unknown level 'nowhere'/,
    );
  });
});
