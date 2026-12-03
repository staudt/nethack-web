// Monsters with no room left on the level. Off the Planes one goes into limbo: it migrates to the
// hero's own level and comes back near its spot when she leaves and returns. On the Planes
// another monster is obliterated to make room (an elemental from another plane first, then one of
// this plane, then the weakest other non-tame monster, then a pet), or, with nothing to remove,
// the monster moves on to the next plane up (not from the Astral Plane).
// ref: src/mon.c deal_with_overcrowding(), m_into_limbo(), migrate_mon(), elemental_clog(),
// ok_to_obliterate()
//
// `modData.nh.besieged` is elemental_clog()'s static `msgmv`: the turn "You feel besieged." was
// last considered (a `game` key).
import {
  levelIdFor,
  reindex,
  sortedIds,
  type Ctx,
  type Entity,
  type Json,
  type Msg,
} from '@nh/core';
import { emin } from './emin';
import { unstuck } from './engulf';
import { ustuck } from './engulfstate';
import { epriOf } from './epri';
import { eshkOf } from './eshk';
import { inEndgame, isAstral, isHomeElemental } from './levelflags';
import { migrateToLevel } from './migrate';
import { isRider } from './mondata';
import { mdropSpecialObjs, mongone } from './mondeath';
import { isSteed } from './steedstate';
import { rlocTo } from './trap';
import { monHasAmulet } from './uhave';
import { isWiz } from './wizstate';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, params: params ?? {} });

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * The monster has nowhere to go: on the Planes elemental_clog(), elsewhere limbo.
 * ref: src/mon.c deal_with_overcrowding()
 */
export function dealWithOvercrowding(ctx: Ctx, mon: Entity): void {
  if (inEndgame(ctx.state)) elementalClog(ctx, mon);
  else mIntoLimbo(ctx, mon);
}

/**
 * The monster migrates to the hero's level, to arrive at or near the spot it leaves from when she
 * next comes to the level. ref: src/mon.c m_into_limbo() (MIGR_APPROX_XY), migrate_mon()
 */
export function mIntoLimbo(ctx: Ctx, mon: Entity): void {
  const p = mon.c.pos;
  // only a monster on the map lets go of her and drops its special objects
  if (p) {
    unstuck(ctx, mon);
    mdropSpecialObjs(ctx, mon.id, { level: p.level, x: p.x, y: p.y });
  }
  migrateToLevel(ctx, mon, ctx.state.currentLevel, 'approx');
}

/** ref: src/mon.c ok_to_obliterate() */
function okToObliterate(ctx: Ctx, m: Entity): boolean {
  return !(
    isWiz(ctx, m.id) ||
    isRider(m.def) ||
    emin(ctx.state, m.id) !== null ||
    epriOf(ctx, m.id) !== null ||
    eshkOf(ctx, m.id) !== null ||
    ustuck(ctx) === m.id ||
    isSteed(ctx.state, m.id)
  );
}

/**
 * On the Planes: another monster on the level is obliterated and `mon` takes its square; with
 * none to remove, `mon` migrates to the next plane (at random; from Astral nowhere: it stays as it
 * is). "You feel besieged." the first time, then at most every 200 turns (half the time).
 * Off the Planes nothing happens. ref: src/mon.c elemental_clog()
 */
export function elementalClog(ctx: Ctx, mon: Entity): void {
  if (!inEndgame(ctx.state)) return;
  const nh = ctx.state.modData['nh'];
  const msgmv = isObj(nh) && typeof nh['besieged'] === 'number' ? nh['besieged'] : 0;
  const moves = ctx.state.turn;
  if (!msgmv || moves - msgmv > 200) {
    if (!msgmv || ctx.rng.rn2(2)) say(ctx, 'mon.besieged');
    let root = ctx.state.modData['nh'];
    if (!isObj(root)) {
      root = {};
      ctx.state.modData['nh'] = root;
    }
    root['besieged'] = moves;
  }
  // m1 an elemental from another plane, m2 an elemental from this plane, m3 the least powerful
  // monster met so far, m4 some other non-tame monster, m5 a pet
  let m1: Entity | null = null;
  let m2: Entity | null = null;
  let m3: Entity | null = null;
  let m4: Entity | null = null;
  let m5: Entity | null = null;
  let mLev = 0;
  const here = ctx.state.currentLevel;
  for (const id of sortedIds(ctx.state)) {
    const m = ctx.state.entities[String(id)];
    if (!m?.c.monster || m.id === mon.id || id === ctx.state.playerId) continue;
    if (m.c.pos?.level !== here) continue; // off the map (or another level: not in fmon)
    if (monHasAmulet(ctx.state, m.id) || !okToObliterate(ctx, m)) continue;
    const def = ctx.defs.monster(m.def);
    if (def.glyph.ch === 'E') {
      // S_ELEMENTAL
      if (!isHomeElemental(ctx.state, m.def)) m1 ??= m;
      else m2 ??= m;
    } else if (!m.c.monster.tame) {
      if (!mLev || m.c.monster.level < mLev) {
        mLev = m.c.monster.level;
        m3 = m;
      } else m4 ??= m;
    } else {
      m5 ??= m;
      break;
    }
  }
  const victim = m1 ?? m2 ?? m3 ?? m4 ?? m5;
  if (victim?.c.pos) {
    const { x, y } = victim.c.pos;
    mongone(ctx, victim.id); // MON_OBLITERATE
    // rloc_to(mon, mx, my): note mon, not mtmp
    if (mon.c.pos) rlocTo(ctx, mon, x, y, false);
    else {
      mon.c.pos = { level: here, x, y };
      reindex(ctx.state, mon);
    }
    return;
  }
  // last resort - migrate mon to the next plane
  const level = ctx.state.levels[here];
  if (level && !isAstral(ctx.state)) {
    if (mon.c.pos) {
      unstuck(ctx, mon);
      mdropSpecialObjs(ctx, mon.id, { level: here, x: mon.c.pos.x, y: mon.c.pos.y });
    }
    migrateToLevel(
      ctx,
      mon,
      levelIdFor(ctx.state, { dungeon: level.dungeon, dlevel: level.dlevel - 1 }),
    );
  }
}
