import { vanillaMod } from '@nh/content';
import { describe, expect, test } from 'vitest';
import { soak } from '../src/index';

// Short runs (m16 step 6) with the engraving invariant checked after every step: every
// engraving lies on an existing level, on an ACCESSIBLE() square (never a wall, stone, a tree,
// iron bars, water or lava), with a known type and a text that is not empty. The bot writes
// ("Elbereth" 1 time in 2) and so stands on its own Elbereth now and then, while level creation
// adds graffiti, the vault niche's and the locked shop door's dust, and the monsters and her
// moves wear them.
describe('soak with engravings', () => {
  // seeds whose bot writes and stands on an Elbereth within its run (seed 3 dies at turn 78;
  // seed 2 stopped standing on one when the bot began eating tins in m19 step 5: 7 does both
  // with and without tins; 8 replaced 6 in m25 step 7, whose chain lightning row shifts the
  // stream: 6 no longer stands on an Elbereth and does with the row withheld; 8, 9, 10 and 13 pass
  // both ways; 9 replaced 7 in m27 step 1, whose themed-room draw reshapes every Dungeons of Doom
  // level: 7 died at turn 31 before writing and passes with the step's level changes off; of
  // 1..20 all but 7 and 13 pass with them, and all of those without them; 10 replaced 4 in m30
  // step 4, whose gender draws (every monster made, statues, figurines) shift the stream: 4
  // stood on no Elbereth and does with the draws off; of 1..16 all but 4 pass with them, and all
  // but 2 and 12 without them)
  for (const seed of [1, 9, 3, 10, 5, 8]) {
    test(`seed ${seed}: 300 turns`, { timeout: 60000 }, () => {
      const r = soak([vanillaMod], { seed, turns: 300, checkEvery: 1 });
      console.log(
        `soak engrave seed=${seed}: outcome=${r.outcome} turns=${r.turns} engraved=${r.engraved} onElbereth=${r.onElbereth}`,
      );
      expect(r.violations).toBeNull();
      expect(r.engraved).toBeGreaterThan(0);
      expect(r.onElbereth).toBeGreaterThan(0);
    });
  }
});
