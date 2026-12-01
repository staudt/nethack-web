// Her steed's body parts for the steed messages: mbodypart(u.usteed, FOOT) and
// mbodypart(u.usteed, LEG) for the kinds a steed can be (and a few more). It imports mondata.ts
// only.
// ref: src/polyself.c mbodypart() (horse_parts[], animal_parts[], bird_parts[], snake_parts[],
// humanoid_parts[]; the classes no steed can be, lights, eels, worms, spiders, eyes, jellies,
// vortices and fungi, fall to the animal or humanoid parts here)
import { type MonsterDef } from '@nh/core';
import { humanoid, slithy } from './mondata';

type Part = 'foot' | 'leg';

/** Which of C's tables mbodypart() reads for a FOOT or LEG of this kind. */
function partTable(def: MonsterDef): 'paw' | 'humanoid' | 'bird' | 'horse' | 'snake' | 'animal' {
  const ch = def.glyph.ch;
  // S_DOG, S_FELINE, S_RODENT and the owlbear: "rear paw", and horse_parts[]' "rear leg"
  if ('dfr'.includes(ch) || def.id === 'nh:owlbear') return 'paw';
  if (ch === 'Y') return 'humanoid'; // S_YETI: opposable thumbs
  if (ch === 'c' || def.id === 'nh:raven') return 'bird'; // S_COCKATRICE, the raven
  if ('Cu'.includes(ch) || def.id === 'nh:ki_rin' || def.id === 'nh:rothe') return 'horse';
  if (slithy(def)) return 'snake';
  return humanoid(def) ? 'humanoid' : 'animal';
}

const KEYS: Readonly<Record<ReturnType<typeof partTable>, Readonly<Record<Part, string>>>> = {
  paw: { foot: 'trap.part.rear_paw', leg: 'steed.part.rear_leg' },
  humanoid: { foot: 'trap.part.foot', leg: 'steed.part.leg' },
  bird: { foot: 'trap.part.foot', leg: 'steed.part.leg' },
  horse: { foot: 'trap.part.rear_hoof', leg: 'steed.part.rear_leg' },
  snake: { foot: 'trap.part.rear_region', leg: 'steed.part.rear_region' },
  animal: { foot: 'trap.part.rear_claw', leg: 'steed.part.rear_limb' },
};

/**
 * `mbodypart(mon, FOOT)`: a rear hoof for horses, unicorns, centaurs, the ki-rin and the rothe, a
 * rear paw for dogs, cats, rodents and the owlbear, a foot for yetis, cockatrices, the raven and
 * humanoids, a rear region for a slithy one, a rear claw for other animals.
 * ref: src/polyself.c mbodypart()
 */
export function steedFootKey(def: MonsterDef): string {
  return KEYS[partTable(def)].foot;
}

/**
 * `mbodypart(mon, LEG)` (`makeplural()` when `plural`): a rear leg for horses, unicorns,
 * centaurs, the ki-rin, the rothe, dogs, cats, rodents and the owlbear, a leg for yetis,
 * cockatrices, the raven and humanoids, a rear region for a slithy one, a rear limb for other
 * animals. ref: src/polyself.c mbodypart()
 */
export function steedLegKey(def: MonsterDef, plural: boolean): string {
  const key = KEYS[partTable(def)].leg;
  return plural ? `${key}s` : key;
}
