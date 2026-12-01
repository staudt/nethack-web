import { vanillaMod } from '@nh/content';
import { setEntityIndexCheck } from '@nh/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { soak } from '../src/index';
import { endgameStartMod } from './helpers/endgame';
import { ludiosStartMod } from './helpers/ludios';

// Core's entity index (entindex.ts) is kept up to date by reindex() calls wherever an entity's
// place, carrier or container changes in place. Here every lookup of the index is checked against
// a scan of the entities while the bot plays (a crowded Plane of Water, Fort Ludios, ordinary
// levels), so a change of place that misses its reindex() fails (the lookup throws).
describe('the entity index matches a scan of the entities', () => {
  beforeAll(() => setEntityIndexCheck(true));
  afterAll(() => setEntityIndexCheck(false));

  test('ordinary levels: seeds 1 and 4, 400 turns', { timeout: 120000 }, () => {
    for (const seed of [1, 4]) {
      const r = soak([vanillaMod], { seed, turns: 400, checkEvery: 20 });
      expect(r.violations).toBeNull();
    }
  });

  test('the Plane of Water, seed 1, 120 turns', { timeout: 120000 }, () => {
    const r = soak([vanillaMod, endgameStartMod('water')], { seed: 1, turns: 120, checkEvery: 20 });
    expect(r.violations).toBeNull();
  });

  test('Fort Ludios, seed 9', { timeout: 120000 }, () => {
    const r = soak([vanillaMod, ludiosStartMod], { seed: 9, turns: 200, checkEvery: 20 });
    expect(r.violations).toBeNull();
  });
});
