// Pets' ranged attacks: a pet breathes, spits or shoots at the best monster lined up within 7
// squares, and the target may answer in kind.
// ref: src/dogmove.c find_targ(), find_friends(), score_targ(), best_target(), pet_ranged_attk()
import { cellRules, getPlayer, type Ctx, type Entity, type EntityId } from '@nh/core';
import { blockersOf } from './boulder';
import { clearPath } from './clearpath';
import { M_ATTK, mattackm } from './mhitm';
import { isMConfused, mcansee } from './mstate';
import { monInvisible, perceives } from './invis';
import { isUndetected } from './hidestate';
import { mAt } from './wormstate';
import { monSound } from './questmon';
import { emin, isMinion } from './emin';
import { epriOf } from './epri';
import { chamOf, isVampire, isVampshifter } from './chamstate';
import { isQstart } from './levelflags';
import { edogOf } from './dog';
import { haseyes } from './musestate';
import { heroForm } from './upoly';
import { mattacku } from './monmove';
import type { Aligntyp } from './aligntyp';
import { A_NONE } from './aligntyp';

let petNoise: (ctx: Ctx, id: EntityId) => void = () => {};
/** chat.ts hands down domonnoise() (it sits above dogmove.ts through dothrow.ts). */
export function setPetNoise(fn: (ctx: Ctx, id: EntityId) => void): void {
  petNoise = fn;
}

/** ref: src/dogmove.c DOG_HUNGRY */
const DOG_HUNGRY = 300;

const distmin = (ax: number, ay: number, bx: number, by: number): number =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** The hero, as find_targ()'s `&youmonst`. */
type Targ = Entity | 'you';

/** m_cansee(mtmp, x, y): a clear line from the monster's square to (x, y). */
function mCansee(ctx: Ctx, mon: Entity): (x: number, y: number) => boolean {
  const p = mon.c.pos;
  const level = p ? ctx.state.levels[p.level] : undefined;
  if (!p || !level) return () => false;
  const opaque = cellRules(level, ctx.defs).opaque;
  const blocked = blockersOf(ctx, level.id);
  return (x, y) =>
    x >= 0 &&
    y >= 0 &&
    x < level.width &&
    y < level.height &&
    clearPath(level, opaque, p.x, p.y, x, y, blocked);
}

/** Where the pet thinks she is (a pet always knows: set_apparxy()), on its level. */
function petMux(ctx: Ctx, mon: Entity): { x: number; y: number } | null {
  const hp = getPlayer(ctx.state).c.pos;
  return hp && hp.level === mon.c.pos?.level ? { x: hp.x, y: hp.y } : null;
}

const questFriend = (ctx: Ctx, mon: Entity): boolean => {
  const s = monSound(ctx, ctx.defs.monster(mon.def));
  return s === 'leader' || s === 'guardian';
};

/**
 * Walks outwards from the pet in direction (dx, dy), at most `maxdist` squares while the pet can
 * see: the hero (where the pet thinks she is), or the first monster the pet can see (not an
 * invisible one unless it sees invisible, not a hidden one, not a long worm's tail).
 * ref: src/dogmove.c find_targ()
 */
function findTarg(ctx: Ctx, mon: Entity, dx: number, dy: number, maxdist: number): Targ | null {
  const p = mon.c.pos;
  if (!p) return null;
  const sees = mCansee(ctx, mon);
  const mux = petMux(ctx, mon);
  const pdef = ctx.defs.monster(mon.def);
  let curx = p.x;
  let cury = p.y;
  for (let dist = 0; dist < maxdist; ++dist) {
    curx += dx;
    cury += dy;
    const level = ctx.state.levels[p.level];
    if (!level || curx < 0 || cury < 0 || curx >= level.width || cury >= level.height) break;
    // If we can't see up to here, forget it
    if (!sees(curx, cury)) break;
    if (mux && curx === mux.x && cury === mux.y) return 'you';
    const targ = mAt(ctx.state, p.level, curx, cury);
    if (targ?.c.monster) {
      const tp = targ.c.pos;
      // Is the monster visible to the pet? If a long worm, only accept the head as a target.
      if (
        (!monInvisible(ctx, targ) || perceives(pdef)) &&
        !isUndetected(ctx, targ.id) &&
        tp?.x === curx &&
        tp.y === cury
      )
        return targ;
      // If the pet can't see it, it assumes it ain't there
    }
  }
  return null;
}

/**
 * Whether her (where the pet thinks she is), another pet the pet can see, or a quest leader or
 * guardian stands behind the target, up to `maxdist` squares from the pet.
 * ref: src/dogmove.c find_friends()
 */
function findFriends(ctx: Ctx, mon: Entity, mtarg: Entity, maxdist: number): boolean {
  const p = mon.c.pos;
  const t = mtarg.c.pos;
  const level = p ? ctx.state.levels[p.level] : undefined;
  if (!p || !t || !level) return false;
  const dx = Math.sign(t.x - p.x);
  const dy = Math.sign(t.y - p.y);
  let curx = t.x;
  let cury = t.y;
  const sees = mCansee(ctx, mon);
  const mux = petMux(ctx, mon);
  const pdef = ctx.defs.monster(mon.def);
  for (let dist = distmin(t.x, t.y, p.x, p.y); dist <= maxdist; ++dist) {
    curx += dx;
    cury += dy;
    if (curx < 0 || cury < 0 || curx >= level.width || cury >= level.height) return false;
    // If the pet can't see beyond this point, don't check any farther
    if (!sees(curx, cury)) return false;
    // Does pet think you're here?
    if (mux && mux.x === curx && mux.y === cury) return true;
    const pal = mAt(ctx.state, p.level, curx, cury);
    if (pal?.c.monster) {
      if ((pal.c.monster.tame ?? 0) > 0) {
        // Pet won't notice invisible pets
        if (!monInvisible(ctx, pal) || perceives(pdef)) return true;
      } else if (questFriend(ctx, pal)) {
        // Quest leaders and guardians are always seen
        return true;
      }
    }
  }
  return false;
}

/** A minion's or priest's alignment, else null (C's faith flag false). */
function faithOf(ctx: Ctx, mon: Entity): Aligntyp | null {
  if (isMinion(ctx.state, mon.id)) return emin(ctx.state, mon.id)?.minAlign ?? A_NONE;
  const p = epriOf(ctx, mon.id);
  return p ? p.shralign : null;
}

/**
 * How attractive `mtarg` is as the pet's ranged target. Never quest friendlies, a coaligned
 * peaceful priest of a minion or priest, a monster next to it, another pet or her, nor one with
 * her or a pet behind it; hostiles before peacefuls, not passive monsters, not very low-level
 * ones for a strong pet, not much stronger ones (a vampshifter in weak form counts as its vampire
 * self), then the beefiest; plus rnd(5). A confused pet skips the rules 2 times in 3 (not on the
 * Quest's home level) and gives up its ranged attack 1 time in 3.
 * ref: src/dogmove.c score_targ()
 */
export function scoreTarg(ctx: Ctx, mon: Entity, mtarg: Targ): number {
  let score = 0;
  const conf = isMConfused(ctx, mon.id);
  // Give 1 in 3 chance of safe breathing even if pet is confused or if you're on the quest
  // start level
  if (!conf || !ctx.rng.rn2(3) || isQstart(ctx.state)) {
    const p = mon.c.pos;
    const m = mon.c.monster;
    if (!p || !m) return -3000;
    // Never target quest friendlies (her own form's sound for `&youmonst`)
    if (mtarg === 'you') {
      const form = heroForm(ctx);
      const s = form ? monSound(ctx, form) : null;
      if (s === 'leader' || s === 'guardian') return -5000;
      // (youmonst.mx/my are 0: never adjacent) Pets will never be targeted
      return score - 3000;
    }
    if (questFriend(ctx, mtarg)) return -5000;
    const t = mtarg.c.pos;
    const tm = mtarg.c.monster;
    if (!t || !tm) return -3000;
    // D: Fixed angelic beings using gaze attacks on coaligned priests
    const align1 = faithOf(ctx, mon);
    const align2 = faithOf(ctx, mtarg);
    if (align1 !== null && align2 !== null && align1 === align2 && tm.peaceful) return score - 5000;
    // Is monster adjacent?
    if (distmin(p.x, p.y, t.x, t.y) <= 1) return score - 3000;
    // Is the monster peaceful or tame? Pets will never be targeted
    if ((tm.tame ?? 0) > 0) return score - 3000;
    // Is master/pet behind monster? Check up to 15 squares beyond pet.
    if (findFriends(ctx, mon, mtarg, 15)) return score - 3000;
    // Target hostile monsters in preference to peaceful ones
    if (!tm.peaceful) score += 10;
    // Is the monster passive? Don't waste energy on it, if so (AT_NONE: an empty mattk[0] too)
    const a0 = ctx.defs.monster(mtarg.def).attacks[0];
    if (!a0 || a0.at === 'passive') score -= 1000;
    // Even weak pets with breath attacks shouldn't take on very low-level monsters. Wasting
    // breath on lichens is ridiculous.
    const ulevel = getPlayer(ctx.state).c.experience?.level ?? 1;
    if (
      (tm.level < 2 && m.level > 5) ||
      (m.level > 12 && tm.level < m.level - 9 && ulevel > 8 && tm.level < ulevel - 7)
    )
      score -= 25;
    // for strength purposes, a vampshifter in weak form (vampire bat, fog cloud, maybe wolf)
    // will attack as if in vampire form
    let mtmpLev = m.level;
    const cham = chamOf(ctx, mon.id);
    if (isVampshifter(ctx, mon) && !isVampire(ctx.defs.monster(mon.def)) && cham !== null) {
      mtmpLev = ctx.defs.monster(cham).level;
      // actual vampire level would range from 1.0*mlvl to 1.5*mlvl
      mtmpLev += ctx.rng.rn2(Math.trunc(mtmpLev / 2) + 1);
      if (m.level > mtmpLev) mtmpLev = m.level;
    }
    // And pets will hesitate to attack vastly stronger foes.
    if (tm.level > mtmpLev + 4) score -= (tm.level - mtmpLev) * 20;
    // All things being the same, go for the beefiest monster.
    score += tm.level * 2 + Math.trunc((mtarg.c.hp?.cur ?? 0) / 3);
  }
  // Fuzz factor to make things less predictable when very similar targets are abundant.
  score += ctx.rng.rnd(5);
  // Pet may decide not to use ranged attack when confused
  if (conf && !ctx.rng.rn2(3)) score -= 1000;
  return score;
}

/**
 * The best target lined up with the pet within 7 squares (the eight directions in C's order),
 * or null; a blind pet sees none. Unless `forced`, only a target it likes (a score of 0 or more).
 * ref: src/dogmove.c best_target()
 */
export function bestTarget(ctx: Ctx, mon: Entity, forced: boolean): Targ | null {
  // If the pet is blind, it's not going to see any target
  if (!mcansee(ctx, mon.id)) return null;
  let bestscore = -40000;
  let best: Targ | null = null;
  for (let dy = -1; dy < 2; ++dy) {
    for (let dx = -1; dx < 2; ++dx) {
      if (!dx && !dy) continue;
      // Traverse the line to find the first monster within 7 squares.
      const temp = findTarg(ctx, mon, dx, dy, 7);
      if (!temp) continue;
      // Decide how attractive the target is
      const currscore = scoreTarg(ctx, mon, temp);
      if (currscore > bestscore) {
        bestscore = currscore;
        best = temp;
      }
    }
  }
  // Filter out targets the pet doesn't like
  if (!forced && bestscore < 0) best = null;
  return best;
}

/**
 * The pet considers and maybe makes a ranged attack at its best target (a hungry one only 1 time
 * in 5): mattackm()'s breath, spit, gaze or missiles (nothing at point blank); 3 times in 4 a
 * target with eyes that can see answers with its own (mattackm() back). At her (only when
 * `forced`) it is mattacku(). 'done' when it attacked (it loses the rest of its move), 'died'
 * when it died; else 'nothing' (a `forced` pet with no target makes its noise).
 * ref: src/dogmove.c pet_ranged_attk()
 */
export function petRangedAttk(
  ctx: Ctx,
  id: EntityId,
  forced: boolean,
): 'nothing' | 'done' | 'died' {
  const mon = ctx.state.entities[String(id)];
  if (!mon?.c.monster || !mon.c.pos) return 'nothing';
  // How hungry is the pet?
  const dog = isMinion(ctx.state, id) ? null : edogOf(ctx, id);
  const hungry = dog !== null && ctx.state.turn > dog.hungrytime + DOG_HUNGRY;
  // Identify the best target in a straight line from the pet
  const mtarg = bestTarget(ctx, mon, forced);
  // Hungry pets are unlikely to use breath/spit attacks
  if (mtarg && (!hungry || !ctx.rng.rn2(5))) {
    let mstatus: number;
    if (mtarg === 'you') {
      const hp = getPlayer(ctx.state).c.pos;
      const p = mon.c.pos;
      if (hp) {
        const range2 = Math.abs(hp.x - p.x) > 1 || Math.abs(hp.y - p.y) > 1;
        mattacku(ctx, id, { x: hp.x, y: hp.y }, null, range2);
      }
      if (!ctx.state.entities[String(id)]?.c.monster) return 'died';
      // Treat this as the pet having initiated an attack even if it didn't
      mstatus = M_ATTK.HIT;
    } else {
      mstatus = mattackm(ctx, id, mtarg.id);
      // Shouldn't happen, really
      if (mstatus & M_ATTK.AGR_DIED) return 'died';
      // Allow the targeted nasty to strike back - if the targeted beast doesn't have a ranged
      // attack, nothing will happen.
      if (mstatus & M_ATTK.HIT && !(mstatus & M_ATTK.DEF_DIED) && ctx.rng.rn2(4)) {
        // Can monster see? If it can, it can retaliate even if the pet is invisible, since it'll
        // see the direction from which the ranged attack came
        const t = ctx.state.entities[String(mtarg.id)];
        if (t?.c.monster && mcansee(ctx, t.id) && haseyes(ctx, t)) {
          const mresp = mattackm(ctx, t.id, id);
          if (mresp & M_ATTK.DEF_DIED) return 'died';
        }
      }
    }
    // Only return 3 if the pet actually made a ranged attack, and thus should lose the rest of
    // its move.
    if (mstatus !== M_ATTK.MISS) return 'done';
  } else if (forced) petNoise(ctx, id); // domonnoise()
  return 'nothing';
}
