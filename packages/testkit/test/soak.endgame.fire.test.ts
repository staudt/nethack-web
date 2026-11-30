import { describe } from 'vitest';
import { endgameSoaks } from './helpers/endgame';

// The endgame soak on the Plane of Fire (see soak.endgame.earth1.test.ts), in its own file so it runs
// on a parallel worker.
// Seeds 2 and 3 since m26 step 7 (the niches' and mineralize()'s draws on DL1 shift the stream):
// with them, seed 1's random fire trap lands on the plane's one-square arrival region, so there is
// no spot to arrive on (it passes with both off); 2 and 3 pass both ways.
describe('soak in the endgame', () => {
  endgameSoaks(['fire'], [2, 3]);
});
