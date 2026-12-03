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
  // seed 5 replaced 1 (the first twelve choices) in m32 step 6, whose new object rows move the
  // stream: 1 died before it was sent down and is sent down with the rows removed; 5, 6, 7 and 8
  // are with the rows, and 5 without them too; seed 6 replaced 2 (the second twelve) in m35 step
  // 1, whose new object rows move the stream: 2 was never sent down and is with the rows gated
  // off; 6, 7, 8 and 9 are with them, and 6 and 8 without them too
  for (const [i, seed] of [5, 6, 3, 4].entries()) {
    test(`seed ${seed}: 300 turns among forced themes`, { timeout: 480000 }, () => {
      const from = i * 12;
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
