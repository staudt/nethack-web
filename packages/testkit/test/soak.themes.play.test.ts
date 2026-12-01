import { vanillaMod } from '@nh/content';
import { describe, expect, test } from 'vitest';
import { soak } from '../src/index';
import { FILL_CHOICES, ROOM_CHOICES, themePlayMod } from './helpers/themes';

// m27 step 7, the theme soak (play): the bot plays 300 turns from DL1, sent one level down every
// 50 turns, while every new level it comes to takes the next forced room or fill
// (helpers/themes.ts themePlayMod()), each seed from another place in the list, with the
// invariants checked every step.
const CHOICES = [...ROOM_CHOICES.slice(1), ...FILL_CHOICES]; // "default" left out
describe('the theme soak: play', () => {
  for (const seed of [1, 2, 3, 4]) {
    test(`seed ${seed}: 300 turns among forced themes`, { timeout: 480000 }, () => {
      const from = (seed - 1) * 12;
      const choices = [...CHOICES.slice(from), ...CHOICES.slice(0, from)];
      const r = soak([vanillaMod, themePlayMod(choices, 50)], { seed, turns: 300, checkEvery: 1 });
      console.log(
        `soak themes seed=${seed}: outcome=${r.outcome} turns=${r.turns} deepest=${r.deepestLevel}`,
      );
      expect(r.violations).toBeNull();
      expect(r.deepestLevel).toBeGreaterThan(1); // sent down at least once
    });
  }
});
