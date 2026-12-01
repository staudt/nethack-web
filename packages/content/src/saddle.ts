// Which monsters can wear a saddle. ref: src/steed.c steeds[], can_saddle()
//
// Data and rules only, low in the module graph (steed.ts, and with m28 step 3 breakarm.ts and
// the wizard's genesis use it). Applying a saddle comes with m28 step 3.
import type { MonsterDef } from '@nh/core';
import { amorphous, humanoid, isWhirlyDef, noncorporeal } from './mondata';

/**
 * The monster classes that might be ridden: quadrupeds, unicorns, angels, centaurs, dragons and
 * jabberwocks. ref: src/steed.c steeds[] (S_QUADRUPED, S_UNICORN, S_ANGEL, S_CENTAUR, S_DRAGON,
 * S_JABBERWOCK)
 */
export const STEED_CLASSES: readonly string[] = ['q', 'u', 'A', 'C', 'D', 'J'];

const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gigantic'];

/**
 * Whether a monster of this kind can wear a saddle: of a steed class, medium or bigger, not
 * humanoid (centaurs excepted), and solid. ref: src/steed.c can_saddle()
 */
export function canSaddle(def: MonsterDef): boolean {
  const ch = def.glyph.ch;
  return (
    STEED_CLASSES.includes(ch) &&
    SIZES.indexOf(def.size) >= SIZES.indexOf('medium') &&
    (!humanoid(def) || ch === 'C') &&
    !amorphous(def) &&
    !noncorporeal(def) &&
    !isWhirlyDef(def) &&
    !def.flags.includes('unsolid')
  );
}
