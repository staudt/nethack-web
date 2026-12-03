// The thrown boomerang's curving flight: ten squares around a loop that turns toward her weak
// side (counterclockwise for a right-handed hero, clockwise for a left-handed one) and comes back
// to her square, hitting the monsters on the way. ref: src/zap.c boomhit()
//
// dothrow.ts throwit() calls it (the levitating hurtle first, then the catch or the landing);
// the monster hits go back through its thitmonst() (`monHit`, as C's throwit_mon_hit()), so this
// module does not import dothrow.ts. The flight is shown as the port's other missiles are (one
// `projectile` event per stretch between hits; not the alternating S_boomleft/S_boomright
// symbols).
import {
  cellIndex,
  getLevel,
  getPlayer,
  inBounds,
  isVisible,
  shownId,
  type Ctx,
  type Entity,
  type EntityId,
  type Pos,
} from '@nh/core';
import { deaf } from './deafstate';
import { dmgval } from './dmgval';
import { uRighty } from './handed';
import { youmonstData } from './hurtle';
import { mRespond } from './mrespond';
import { thitu } from './mthrowu';
import { wakeNearto } from './noise';
import { P, hasProp, maybeHalfPhys } from './props';
import { T, terrainIdAt } from './terrain';
import { XDIR, YDIR, xytodir } from './trapstate';
import { mAt } from './wormstate';

export const BOOMERANG = 'nh:boomerang';

/** Where the flight ended. */
export interface BoomFlight {
  /** the monster it stopped at (its hits used up), 'you' when caught, else null */
  hit: EntityId | 'you' | null;
  /** C's bhitpos: where it lands (or the monster it stopped at) */
  x: number;
  y: number;
  /** used up or taken by a monster hit on the way (C's `!gt.thrownobj`) */
  gone: boolean;
}

/**
 * Flies the boomerang `obj` (already out of her pack) from her square in direction (dx, dy). Each
 * monster on the path responds (m_respond()); the first `max(1, spe + 1) + 1` are hit through
 * `monHit` (true when the boomerang is gone), the next one stops it (`hit`, for the caller's own
 * hit). A wall, stone or closed door stops it on the square before; a sink stops it ("Klonk!",
 * waking monsters within 20); back on her square she catches it ("You skillfully catch the
 * boomerang.") unless she fumbles or `rn2(20) >= Dex`: then it hits her (`thitu(10 + spe)` with
 * its dmgval(), halved by Half_physical_damage) and ends the volley (`endMultishot`).
 * ref: src/zap.c boomhit()
 */
export function boomhit(
  ctx: Ctx,
  obj: Entity,
  dx: number,
  dy: number,
  monHit: (mon: EntityId, at: Pos) => boolean,
  endMultishot: () => void,
): BoomFlight {
  const hero = getPlayer(ctx.state);
  const u = hero.c.pos;
  const level = getLevel(ctx.state);
  if (!u) return { hit: null, x: 0, y: 0, gone: false };
  const counterclockwise = uRighty(ctx.state); // ULEFTY => clockwise
  let nhits = Math.max(1, (obj.c.item?.spe ?? 0) + 1);
  let bx = u.x;
  let by = u.y;
  let i = xytodir(dx, dy);
  // the squares she sees it fly over, shown before each hit and at the end (tmp_at())
  let path: Pos[] = [];
  const flush = (): void => {
    if (path.length > 0) ctx.emit({ type: 'projectile', g: shownId(ctx.state, obj.def), path });
    path = [];
  };
  for (let ct = 0; ct < 10; ct++) {
    i = (i + 8) % 8; // DIR_CLAMP()
    dx = XDIR[i] ?? 0;
    dy = YDIR[i] ?? 0;
    bx += dx;
    by += dy;
    if (!inBounds(level, bx, by)) {
      bx -= dx;
      by -= dy;
      break;
    }
    const mon = mAt(ctx.state, level.id, bx, by);
    if (mon) {
      mRespond(ctx, mon);
      if (nhits-- < 0) {
        flush();
        return { hit: mon.id, x: bx, y: by, gone: false };
      }
      flush();
      if (monHit(mon.id, { x: bx, y: by })) return { hit: null, x: bx, y: by, gone: true };
      const o = ctx.state.entities[String(obj.id)];
      if (!o?.c.item || o.c.item.carriedBy !== null || o.c.item.containedIn !== undefined)
        return { hit: null, x: bx, y: by, gone: true };
      if (ctx.state.gameOver) return { hit: null, x: bx, y: by, gone: true };
    }
    // !ZAP_POS(typ) || closed_door()
    const t = ctx.defs.terrain(
      level.palette[level.cells[cellIndex(level, bx, by)] ?? 0] ?? T.stone,
    );
    if (!(t.passable || t.door !== undefined) || t.door === 'closed' || t.door === 'locked') {
      bx -= dx;
      by -= dy;
      break;
    }
    if (bx === u.x && by === u.y) {
      // ct == 9
      const dex = hero.c.attributes?.dex ?? 10;
      if (hasProp(hero, P.FUMBLING) || ctx.rng.rn2(20) >= dex) {
        // we hit ourselves
        flush();
        const dam = dmgval(ctx.rng, obj, ctx.defs.object(obj.def), youmonstData(ctx));
        thitu(ctx, 10 + (obj.c.item?.spe ?? 0), maybeHalfPhys(ctx.state, dam), obj, null);
        endMultishot();
        break;
      }
      // we catch it
      flush();
      ctx.emit({ type: 'msg', key: 'boomerang.catch' });
      return { hit: 'you', x: bx, y: by, gone: false };
    }
    if (isVisible(ctx.state, cellIndex(level, bx, by))) path.push({ x: bx, y: by });
    if (terrainIdAt(level, bx, by) === T.sink) {
      if (!deaf(ctx.state)) ctx.emit({ type: 'msg', key: 'boomerang.klonk' });
      wakeNearto(ctx, bx, by, 20);
      break; // boomerang falls on sink
    }
    // ct == 0, initial position, we want next delta to be same; ct == 5, opposite position,
    // repeat delta undoes first one
    if (ct % 5 !== 0) i = counterclockwise ? (i + 7) % 8 : (i + 1) % 8; // DIR_LEFT, DIR_RIGHT
  }
  flush();
  return { hit: null, x: bx, y: by, gone: false };
}
