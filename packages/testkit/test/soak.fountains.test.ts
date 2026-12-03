import { T, vanillaMod } from '@nh/content';
import { getLevel, getPlayer, type Mod } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { soak } from '../src/index';

/**
 * A game mod for this soak: on the first level the floor squares around the hero's start become
 * fountains, so the bot meets #quaff and #dip at fountains within a few moves.
 */
const fountainStartMod: Mod = {
  id: 'testkit-fountain-start',
  version: '1',
  dependsOn: ['nh'],
  register(api) {
    api.on(
      'levelChange',
      (ctx, change) => {
        if (change.from !== null) return;
        const level = getLevel(ctx.state);
        const p = getPlayer(ctx.state).c.pos;
        if (!p) return;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const x = p.x + dx;
            const y = p.y + dy;
            if (x < 0 || y < 0 || x >= level.width || y >= level.height) continue;
            const i = y * level.width + x;
            if (level.palette[level.cells[i] ?? -1] !== T.floor) continue;
            let pi = level.palette.indexOf(T.fountain);
            if (pi === -1) pi = level.palette.push(T.fountain) - 1;
            level.cells[i] = pi;
          }
      },
      { priority: -100 },
    );
  },
};

// Short runs (m7c step 4): the bot drinks from and dips into the fountains around its start,
// with the fountain-state invariant checked as it goes.
describe('soak at fountains', () => {
  // seeds whose bot uses a fountain within the 300 turns (re-picked in m7b step 2, m7f-a step 3,
  // m7f-b step 2, m11 steps 3, 4, 5, 6 and 8: new objects shifted the object pools and shuffles,
  // and step 5's "Sit" offer the bot's random picks; m16 step 1's "Look here" offer too: seed 3
  // died at turn 7 before a fountain, 1 and 2 use one with and without the offer; 3 before m16
  // step 1, 2 before m11 step 8, 3 before m11 step 6, 2 before m11 step 5, 4 before m11 step 4, 3
  // before m11 step 3, 4 before m7f-b step 2, 1 before)
  // m17 step 1 (Gehennom's layout draws): seed 1 died at turn 25 before a fountain; 2 and 4 use
  // one with and without the new draws, 1 and 2 before m17 step 1
  // m21 step 1 (the Rogue level's and Fort Ludios's layout draws): seed 2 used none in 300 turns;
  // 4 and 11 use one with and without the two entries, 2 and 4 before m21 step 1
  // m26 step 2 (dosounds()'s draws each turn): seed 11 died at turn 11 before a fountain; of 1..20
  // all but 7, 8, 10 and 11 use one with the draws, and 1..6 do without them too: 4 and 1
  // m26 step 3 (the "Kick the fountain" offers among the bot's random picks): seed 4 died at turn
  // 9 before a fountain; of 1..6, 9, 12, 13 all but 4 and 9 use one with the offers, and all do
  // without them: 2 and 1
  // m27 step 4 (the subroom and terrain shapes in the themed-room draw): seed 1 used none in 300
  // turns and uses one with the eight shapes gated out; of 1, 4, 6, 8 and 9, 4, 6, 8 and 9 use
  // one both ways: 2 and 4
  // m31 step 4 (getbones()'s rn2(3) on every level made): seed 4 used none in 300 turns and uses
  // one with the draw gated off; of 1..5 and 9, 1, 2, 3, 5 and 9 use one with the draw, and 2, 3
  // and 9 without it too: 2 and 3
  // m32 step 1 (the door rolls, travel stopping at doors, the #close offer among the bot's picks,
  // the stairs fall): seed 3 used none in 300 turns and uses one with them gated off; of 1..10,
  // 1, 2, 5, 7, 9 and 10 use one both ways: 2 and 1
  // m32 step 6 (the amulets of guarding and flying, the ice box and the bag of tricks: new object
  // rows and the amulet shuffle's draws): seed 1 died at turn 51 before a fountain and uses one
  // with the rows removed; of 3..10, 3, 4, 5, 6, 8, 9 and 10 use one with them, and 4, 5, 6, 9 and 10
  // without them too: 2 and 4
  // m35 step 1 (the six missing objects' rows, the scroll shuffle's extra draw, golem drops):
  // seed 4 used none in 300 turns and uses one with them gated off; of 1..10 all but 4 use one
  // with them, and 1, 3, 5 and 6 without them too: 2 and 3
  // m36 step 1 (breaktest()'s draw on every thrown object's landing): seed 2 used none in 300
  // turns and uses one with the old throw-site filter; of 1 and 4..12 all use one both ways: 3
  // and 4
  for (const seed of [3, 4]) {
    test(`seed ${seed}: 300 turns among fountains`, { timeout: 60000 }, () => {
      const r = soak([vanillaMod, fountainStartMod], { seed, turns: 300, checkEvery: 1 });
      console.log(
        `soak fountains seed=${seed}: outcome=${r.outcome} turns=${r.turns} fountain=${r.fountain}`,
      );
      expect(r.violations).toBeNull();
      expect(r.fountain).toBeGreaterThan(0);
    });
  }
});
