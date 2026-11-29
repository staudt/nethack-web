// Monster cloning: a brown pudding hit with iron divides, a gremlin in water multiplies.
// ref: src/makemon.c clone_mon(); src/potion.c split_mon()
import { getLevel, getPlayer, type Ctx, type EntityId, type Pos } from '@nh/core';
import { mAt } from './wormstate';
import { mnextoPos } from './generation';
import { isExtinct } from './vanquished';
import { edogOf, tamedog } from './dog';
import { fleeTime, isFleeing, monflee } from './monflee';
import { copyMState } from './mstate';
import { luckOf, uState } from './luck';
import { emin, setEmin } from './emin';
import { christenMonst, mgivenname } from './mname';
import { canSpotMon, monNam } from './perception';
import { setSplitMon } from './trap';

const heroAt = (ctx: Ctx, level: string, p: Pos): boolean => {
  const hp = getPlayer(ctx.state).c.pos;
  return hp?.level === level && hp.x === p.x && hp.y === p.y;
};

/**
 * A copy of the monster next to it (or on `where`, when that is free) ("copy condition of old monster"): same type, level, maximum
 * HP and conditions, current HP halved (the original keeps the odd point), no inventory, not
 * trapped. A clone of a peaceful or tame monster made by the hero stays so only
 * `rn2(max(2 + Luck, 2))` of the time; a tame one is tamed afresh with the original's pet record.
 * Returns null when the monster has 1 HP or less, its kind is extinct (population control), or
 * there is no room. A minion's clone serves its god, renegade by its own peacefulness.
 * ref: src/makemon.c clone_mon() (x == 0: next to the monster; its given name; no light sources
 * or mon_track: none apply here; a shopkeeper's clone is not christened with his name)
 */
export function cloneMon(ctx: Ctx, id: EntityId, monMoving: boolean, where?: Pos): EntityId | null {
  const mon = ctx.state.entities[String(id)];
  const m = mon?.c.monster;
  const hp = mon?.c.hp;
  const pos = mon?.c.pos;
  // may be too weak or have been extinguished for population control
  if (!mon || !m || !hp || !pos || hp.cur <= 1 || isExtinct(ctx.state, mon.def)) return null;
  const level = getLevel(ctx.state, pos.level);
  // `where` is the clone's preferred square (a cut worm's new head); `MON_AT(mm.x, mm.y)` is
  // always true for the default (next to the monster): enexto() for a free square
  const want = where ?? pos;
  const at =
    where && !mAt(ctx.state, pos.level, where.x, where.y) && !heroAt(ctx, pos.level, where)
      ? where
      : mnextoPos(ctx, level, id, want);
  if (!at) return null;

  const half = Math.trunc(hp.cur / 2);
  const m2 = ctx.spawn({
    def: mon.def,
    c: {
      pos: { level: pos.level, x: at.x, y: at.y },
      actor: { energy: mon.c.actor?.energy ?? 0, speed: mon.c.actor?.speed ?? 0 },
      hp: { cur: half, max: hp.max },
      monster: {
        level: m.level,
        peaceful: m.peaceful,
        asleep: m.asleep,
        lastHero: m.lastHero ? { ...m.lastHero } : null,
        ...(m.tame ? { tame: m.tame } : {}),
      },
    },
  });
  hp.cur -= half;
  copyMState(ctx, id, m2);
  // the clone keeps the name (a shopkeeper's clone, which no shop knows, is not named for him)
  const given = mgivenname(ctx.state, id);
  if (given !== null) christenMonst(ctx, m2, given);
  if (isFleeing(ctx, id)) monflee(ctx, m2, fleeTime(ctx, id), false, false);

  const c2 = ctx.state.entities[String(m2)]?.c.monster;
  if (!c2) return m2;
  // "not all clones caused by player are tame or peaceful"
  if (!monMoving && m.peaceful) {
    const n = Math.max(2 + luckOf(ctx.state), 2);
    if (m.tame) {
      if (!ctx.rng.rn2(n)) delete c2.tame;
    } else c2.peaceful = ctx.rng.rn2(n) !== 0;
  }
  // if guardian angel could be cloned (maybe after polymorph?), m2 could be both isminion and
  // mtame; isminion takes precedence: renegade when same alignment as hero but not peaceful or
  // when peaceful while being different alignment from hero
  const e1 = emin(ctx.state, id);
  if (e1) {
    const renegade = (e1.minAlign !== uState(ctx.state).alignType) !== !c2.peaceful;
    setEmin(ctx, m2, { minAlign: e1.minAlign, renegade }); // (set_malign() follows)
  } else if (c2.tame) {
    // "m2 must be made non-tame to get initialized properly"
    delete c2.tame;
    if (tamedog(ctx, m2, null, false, () => {})) {
      const from = edogOf(ctx, id);
      const to = edogOf(ctx, m2);
      if (from && to) Object.assign(to, JSON.parse(JSON.stringify(from)));
    }
  }
  return m2;
}

/**
 * A gremlin splits in water: a clone (see `cloneMon`) takes half the maximum HP too, and "The
 * gremlin multiplies!" when the hero can spot it. Returns the new monster, or null.
 * ref: src/potion.c split_mon() (monsters only: no polymorphed hero; no attacker's heat)
 */
export function splitMon(ctx: Ctx, id: EntityId, monMoving: boolean): EntityId | null {
  const mon = ctx.state.entities[String(id)];
  const hp = mon?.c.hp;
  if (!mon || !hp) return null;
  if (hp.cur > hp.max) hp.cur = hp.max; // sanity precaution
  const m2 = hp.cur > 1 ? cloneMon(ctx, id, monMoving) : null;
  const hp2 = m2 === null ? undefined : ctx.state.entities[String(m2)]?.c.hp;
  if (m2 !== null && hp2) {
    hp2.max = Math.trunc(hp.max / 2);
    hp.max -= hp2.max;
    if (canSpotMon(ctx, mon))
      ctx.emit({ type: 'msg', key: 'clone.multiplies', params: { mon: monNam(ctx, mon) } });
  }
  return m2;
}

setSplitMon(splitMon);
