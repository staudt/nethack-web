// m28 step 2: the riding soak. A Knight starts mounted on her pony (forced, as wizard mode's
// wiz:ride) and the bot plays 300 turns with the invariants (the steed's among them: off the map,
// not migrating, tame, saddled) checked as it goes: she moves at the pony's speed, the pony eats,
// gets hungry and may throw her off or be ridden into water. The bot may dismount and ride again
// (the offers stay in its pool). Death is an outcome.
import { mountSteed, riding, vanillaMod } from '@nh/content';
import { getPlayer, sortedEntities, type DefId, type Mod } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { soak } from '../src/index';

const character = {
  role: 'nh:role_knight' as DefId,
  race: 'nh:race_human' as DefId,
  gender: 'female' as const,
  align: 1 as const,
};

/** Turns she spent in the saddle, counted by ridingStartMod. */
const ridden = { turns: 0 };

/** At new game she mounts her pony next to her (after makedog()); counts her turns mounted. */
const ridingStartMod: Mod = {
  id: 'testkit-riding-start',
  version: '1',
  dependsOn: ['nh'],
  register(api) {
    api.on(
      'levelChange',
      (ctx, change) => {
        if (change.from !== null) return;
        const hp = getPlayer(ctx.state).c.pos;
        const pony = sortedEntities(ctx.state).find(
          (e) =>
            e.def === 'nh:pony' &&
            (e.c.monster?.tame ?? 0) > 0 &&
            !!e.c.pos &&
            !!hp &&
            Math.max(Math.abs(e.c.pos.x - hp.x), Math.abs(e.c.pos.y - hp.y)) === 1,
        );
        if (!pony || !mountSteed(ctx, pony, true)) throw new Error('no pony to mount');
      },
      { priority: -100 },
    );
    api.on('endOfTurn', (ctx) => {
      if (riding(ctx.state)) ridden.turns++;
    });
  },
};

// Seeds 4 and 8 (of 1-8) play all 300 turns and ride about half of them; the bot dismounts and
// mounts again at random (seeds 1, 3 and 7 die early of slips while mounting and kicks).
describe('the riding soak', () => {
  for (const seed of [4, 8]) {
    test(`seed ${seed}: a mounted Knight, 300 turns`, { timeout: 120000 }, () => {
      ridden.turns = 0;
      const r = soak([vanillaMod, ridingStartMod], { seed, character, turns: 300, checkEvery: 5 });
      console.log(
        `soak riding seed=${seed}: outcome=${r.outcome} turns=${r.turns} ridden=${ridden.turns} ` +
          `deepest=${r.deepestLevel} kills=${r.kills}`,
      );
      expect(r.violations).toBeNull();
      expect(r.outcome).not.toBe('quit');
      expect(ridden.turns).toBeGreaterThan(0);
      if (r.outcome === 'playing') expect(r.turns).toBeGreaterThanOrEqual(300);
    });
  }
});
