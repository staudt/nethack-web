import { describe } from 'vitest';
import { shapeshiftSoaks } from './helpers/shapeshift';

// The soak bot among shapeshifters: every few turns a vampire, vampire lord, chameleon or
// doppelganger is made near the hero while fewer than four shapeshifters live on her level, so the
// invariants are checked while they change form on their own, shift back when hurt, rise again
// when killed in another form, slip under doors as fog and follow her between levels. Every turn
// each `cham` entry (a shapeshifter's true kind) must name a living monster and a shapeshifter
// kind.
// Each seed runs to 700 turns or her death, with the invariants checked every turn; the seeds
// together must make at least 15 shapeshifters and see at least 40 form changes (helpers/
// shapeshift.ts). Her survival is not asserted, so a change that moves the RNG stream needs no
// seed search: at m36 step 2, of seeds 1..24 the lowest run saw 9 shifts and any three of them
// together at least 47 (here 26 + 84 + 90; soak.shapeshift2's 4..6 89 + 18 + 35).
describe('shapeshifter soak', () => {
  shapeshiftSoaks([1, 2, 3]);
});
