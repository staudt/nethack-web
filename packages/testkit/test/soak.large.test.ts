import { vanillaMod } from '@nh/content';
import { describe, expect, test } from 'vitest';
import { soak } from '../src/index';
import { seedSoaks } from './helpers/soak';

describe('soak', () => {
  seedSoaks([4, 5]);

  test('200x200, 500 turns', { timeout: 120000 }, () => {
    const r = soak([vanillaMod], { seed: 11, turns: 500, width: 200, height: 200, checkEvery: 25 });
    console.log(
      `soak 200x200: outcome=${r.outcome} actions=${r.actions} turns=${r.turns} ` +
        `deepest=${r.deepestLevel} kills=${r.kills} explored=${r.cellsExplored}`,
    );
    expect(r.violations).toBeNull();
  });

  // the cap withholds only `>`: a trap can still take the bot down (seed 3, here until m31 step 4,
  // whose getbones() rn2(3) on every level made shifts the stream, reaches DL2 at turn 3 and stays
  // on DL1 with the draw gated off; of 1..7, 1, 2, 4, 5 and 7 stay on DL1 both ways)
  test('maxDepth caps descent', { timeout: 120000 }, () => {
    const r = soak([vanillaMod], { seed: 1, turns: 500, maxDepth: 1 });
    expect(r.deepestLevel).toBe(1);
    expect(r.violations).toBeNull();
  });
});
