import { describe } from 'vitest';
import { endgameSoaks } from './helpers/endgame';

// The endgame soak on the Plane of Fire (see soak.endgame.earth1.test.ts), in its own file so it runs
// on a parallel worker.
describe('soak in the endgame', () => {
  endgameSoaks(['fire']);
});
