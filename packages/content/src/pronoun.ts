// Monster pronouns as message params: "The gnome lady swings her crossbow.", "it" for a monster
// she can't spot, "it" for a neuter or a lower animal, and while she hallucinates any of the four
// (a draw from the game RNG at each pronoun, as C: plan m30 Q12). The texts take `{he}`, `{him}`
// and `{his}` params ('@pronoun.he' ...; `{he|C}` capitalizes) where C calls mhe(), mhim() and
// mhis(). ref: src/mondata.c pronoun_gender(); include/you.h mhe(), mhim(), mhis(), noit_mhe(),
// noit_mhim(), noit_mhis(); src/role.c genders[]
import type { Ctx, Entity } from '@nh/core';
import { monFemale } from './gender';
import { canSpotMon } from './perception';
import { P, heroHas } from './props';

/** 0 he, 1 she, 2 it, 3 they (hallucination). */
export type PronounGender = 0 | 1 | 2 | 3;

/** genders[].he, .him, .his ("they"/"them"/"their": the group row, for hallucination). */
export const HE = ['@pronoun.he', '@pronoun.she', '@pronoun.it', '@pronoun.they'] as const;
export const HIM = ['@pronoun.him', '@pronoun.her', '@pronoun.it', '@pronoun.them'] as const;
export const HIS = ['@pronoun.his', '@pronoun.her', '@pronoun.its', '@pronoun.their'] as const;
/** mon_nam_too()'s same-monster names, by pronoun gender. ref: src/do_name.c mon_nam_too() */
export const SELF = [
  '@pronoun.himself',
  '@pronoun.herself',
  '@pronoun.itself',
  '@pronoun.themselves',
] as const;

type PCtx = Pick<Ctx, 'state' | 'defs' | 'rng'>;

/**
 * The pronoun a message uses for `mon`: `hallu` (PRONOUN_HALLU) draws `rn2(4)` while she
 * hallucinates; unless `noIt` (PRONOUN_NO_IT), a monster she can't spot is "it"; a neuter kind is
 * "it"; a humanoid, unique or personally named kind is "he" or "she" by its gender; any other
 * "it". The neuter test comes before the gender table (which can say female for a neuter kind).
 * ref: src/mondata.c pronoun_gender()
 */
export function pronounGender(
  ctx: PCtx,
  mon: Entity,
  o: { noIt?: boolean; hallu?: boolean } = {},
): PronounGender {
  if (o.hallu && heroHas(ctx.state, P.HALLUC)) return ctx.rng.rn2(4) as PronounGender;
  if (!o.noIt && !canSpotMon(ctx, mon)) return 2;
  const def = ctx.defs.monster(mon.def);
  if (def.flags.includes('neuter')) return 2;
  return def.flags.includes('humanoid') ||
    def.genFlags.includes('uniq') ||
    def.flags.includes('pname')
    ? monFemale(ctx, mon)
      ? 1
      : 0
    : 2;
}

const HALLU = { hallu: true } as const;
const NOIT = { noIt: true, hallu: true } as const;

/** ref: include/you.h mhe(): "he", "she", "it" ("it" when she can't spot it), or "they" */
export const mhe = (ctx: PCtx, mon: Entity): string => HE[pronounGender(ctx, mon, HALLU)];
/** ref: include/you.h mhim() */
export const mhim = (ctx: PCtx, mon: Entity): string => HIM[pronounGender(ctx, mon, HALLU)];
/** ref: include/you.h mhis() */
export const mhis = (ctx: PCtx, mon: Entity): string => HIS[pronounGender(ctx, mon, HALLU)];
/** ref: include/you.h noit_mhe(): "it" only for a neuter or lower kind, seen or not */
export const noitMhe = (ctx: PCtx, mon: Entity): string => HE[pronounGender(ctx, mon, NOIT)];
/** ref: include/you.h noit_mhim() */
export const noitMhim = (ctx: PCtx, mon: Entity): string => HIM[pronounGender(ctx, mon, NOIT)];
/** ref: include/you.h noit_mhis() */
export const noitMhis = (ctx: PCtx, mon: Entity): string => HIS[pronounGender(ctx, mon, NOIT)];
