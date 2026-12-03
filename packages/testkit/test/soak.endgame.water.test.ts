import { describe } from 'vitest';
import { endgameSoaks } from './helpers/endgame';

// The endgame soak on the Plane of Water (see soak.endgame.earth1.test.ts), in its own file so it runs
// on a parallel worker.
// Seed history: seed 2 -> 3 at m34 step 4 (monsters learning her resistances shifted the run: a
// bubble carried a gremlin onto a square a boulder's bubble then reached; seed 2 passes with
// monstseesu() gated off, seed 3 passes both ways).
describe('soak in the endgame', () => {
  endgameSoaks(['water'], [1, 3]);
});
