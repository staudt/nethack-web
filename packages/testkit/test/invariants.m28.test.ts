// m28 step 1: the steed invariants. While she rides, her steed (content's modData.nh.steed, C's
// u.usteed) is a monster off the map: no position, not migrating, tame, and wearing a saddle it
// carries; any other monster without a position is migrating. Shown on a mounted Knight and on
// broken states.
import { vanillaMod } from '@nh/content';
import { createEngine, getPlayer, type DefId, type Json } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { checkInvariants } from '../src/index';

const engine = createEngine([vanillaMod]);
const character = {
  role: 'nh:role_knight' as DefId,
  race: 'nh:race_human' as DefId,
  gender: 'female' as const,
  align: 1 as const,
};
const DIRS: Record<string, [number, number]> = {
  n: [0, -1],
  s: [0, 1],
  e: [1, 0],
  w: [-1, 0],
  ne: [1, -1],
  nw: [-1, -1],
  se: [1, 1],
  sw: [-1, 1],
};

/** A new Knight game in which she has mounted her pony (seeds searched for a mount). */
function mountedKnight() {
  for (let seed = 1; seed < 40; seed++) {
    const { state } = engine.newGame({ seed, character });
    const h = getPlayer(state);
    h.c.experience!.level = 20; // she never slips
    const pony = Object.values(state.entities).find((e) => e?.def === 'nh:pony');
    const hp = h.c.pos!;
    const p = pony?.c.pos;
    if (!pony || !p) continue;
    const dir = Object.keys(DIRS).find(
      (k) => hp.x + DIRS[k]![0] === p.x && hp.y + DIRS[k]![1] === p.y,
    );
    if (!dir) continue;
    engine.stepAll(state, { type: 'mod', action: 'nh:ride' as DefId, args: { dir } });
    const steed = (state.modData['nh'] as { steed?: { id: number } }).steed;
    if (steed?.id === pony.id) return { state, pony };
  }
  throw new Error('no seed mounts');
}

describe('m28 invariants', () => {
  test('a mounted Knight breaks none', () => {
    const { state, pony } = mountedKnight();
    expect(pony.c.pos).toBeUndefined();
    expect(checkInvariants(state, engine.registry)).toEqual([]);
  });

  test('a steed on the map, untamed or without its saddle is reported', () => {
    const a = mountedKnight();
    a.pony.c.pos = { ...getPlayer(a.state).c.pos! };
    expect(checkInvariants(a.state, engine.registry).join('\n')).toMatch(
      /steed \d+ has a position/,
    );
    const b = mountedKnight();
    delete b.pony.c.monster!.tame;
    expect(checkInvariants(b.state, engine.registry).join('\n')).toMatch(/steed \d+ is not tame/);
    const c = mountedKnight();
    delete (c.state.modData['nh'] as Record<string, Json>)['saddled'];
    expect(checkInvariants(c.state, engine.registry).join('\n')).toMatch(
      /steed \d+ wears no saddle it carries/,
    );
  });

  test('a monster off the map that is neither migrating nor the steed is reported', () => {
    const { state, pony } = mountedKnight();
    delete (state.modData['nh'] as Record<string, Json>)['steed'];
    const errs = checkInvariants(state, engine.registry).join('\n');
    expect(errs).toMatch(
      new RegExp(`monster ${pony.id}: no position, neither migrating nor the steed`),
    );
    expect(errs).toMatch(/carrier \d+ is not on a level/);
  });
});
