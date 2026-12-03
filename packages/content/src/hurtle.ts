// The hero flying through the air (kicking or throwing while levitating or on the Plane of Air,
// slipping on ice, knocked back by a blow, jumping), and knockback: a big creature's blow that
// sends a much smaller one back a square or two. ref: src/dothrow.c walk_path(), hurtle(),
// hurtle_step(), will_hurtle(), endmultishot(); src/uhitm.c mhitm_knockback(), m_is_steadfast();
// src/hack.c test_move() (TEST_MOVE)
//
// Jumping (jump.ts) flies through hurtleStep() with `viaJumping` (C's hurtle_jump(): water
// walking for the flight). Punished she is held by a ball on the floor, and a flight drags the
// chain (drag.ts, late-bound). Not ported: regions (`in_out_region()`),
// switch_terrain() (no terrain here blocks levitation), the per-step display delay.
import {
  DIRS,
  DIR_LIST,
  cellRules,
  checkStep,
  getLevel,
  getPlayer,
  inBounds,
  reindex,
  trapAt,
  type AttackDef,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Level,
  type MonsterDef,
  type Msg,
  type Pos,
} from '@nh/core';
import { boulderAt, sokobanBoulder } from './boulder';
import { ballCarried, bcUnplaced, dragBallLate, moveBcLate, punished } from './ballstate';
import { M_ATTK } from './adtyping';
import { monsterIdAt, setKnockback } from './combat';
import { drown } from './drown';
import { unstuck } from './engulf';
import { setUstuck, ustuck } from './hackmove';
import { losehp } from './hp';
import { mapInvisible, markedUnseen } from './invis';
import { isWaterLevel } from './levelflags';
import { isLava, isMoat, isPool, isWaterwall } from './liquid';
import { mayPasswall } from './mdig';
import { mIsSteadfast, mhurtle, willHurtle } from './mhurtle';
import { isBig, msize, sticks } from './mondata';
import { monWep, whichArmor } from './mongear';
import { setMStunned } from './mstate';
import { wakeNearto } from './noise';
import { nomul } from './nomul';
import { setmangry } from './peaceful';
import { canSpotMon, monNam, someMonNam, yMonnam } from './perception';
import { P, hasProp, makeStunned, maybeHalfPhys, wornIn } from './props';
import { checkSpecialRoom } from './rooms';
import { isSokoban } from './sokoban';
import { setApparxy } from './apparxy';
import { dismountSteed, monPos, uSteed } from './steedstate';
import { minstapetrify } from './stoning';
import { instapetrify } from './stonetouch';
import { touchPetrifies } from './stonestate';
import { T, isObstructedId, surfaceKey, terrainIdAt } from './terrain';
import { TRAP, canseemon, dotrap } from './trap';
import { flying, isHole, isPit, levitating, utrap } from './trapstate';
import { invWeight, weightCap } from './stats';
import { heroForm, uPassesWalls } from './upoly';
import { uinwater, wwalking } from './uwater';
import { noitMhim } from './pronoun';
import { urole } from './urole';
import { roleMonId } from './roletab';
import { wornSaddle } from './items';
import { isArt } from './artistate';
import { isFlimsy } from './material';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const hero = (ctx: Pick<Ctx, 'state'>): Entity => getPlayer(ctx.state);

function heroPos(ctx: Pick<Ctx, 'state'>): { level: string; x: number; y: number } {
  const p = hero(ctx).c.pos;
  if (!p) throw new Error('Player has no position');
  return p;
}

/** youmonst.data: her form, or her role's monster (urole.mnum) in her own form. */
export function youmonstData(ctx: Pick<Ctx, 'state' | 'defs'>): MonsterDef {
  return heroForm(ctx) ?? ctx.defs.monster(roleMonId(urole(ctx.state)));
}

/** ref: include/weight.h WT_TOOMUCH_DIAGONAL */
const WT_TOOMUCH_DIAGONAL = 600;

const isOpenDoor = (id: DefId | undefined): boolean => id === T.door_open_v || id === T.door_open_h;
const isClosedDoor = (id: DefId | undefined): boolean =>
  id === T.door_closed || id === T.door_locked;

/** Rock or wall she cannot pass; boulders only in Sokoban. ref: src/hack.c bad_rock() */
function badRock(ctx: Ctx, level: Level, x: number, y: number): boolean {
  if (!inBounds(level, x, y)) return true;
  if (sokobanBoulder(ctx, level, x, y)) return true;
  const id = terrainIdAt(level, x, y);
  if (id === undefined) return true;
  const t = ctx.defs.terrain(id);
  return !t.passable && t.door === undefined;
}

/**
 * Bresenham's line from `src` to `dest`, calling `check` on each cell after the first; stops at
 * the first false. Returns where the walk ended: `dest`, or the cell before the refusing one.
 * ref: src/dothrow.c walk_path()
 */
export function walkPath(
  src: Pos,
  dest: Pos,
  check: (x: number, y: number) => boolean,
): { ok: boolean; at: Pos } {
  let dx = dest.x - src.x;
  let dy = dest.y - src.y;
  let x = src.x;
  let y = src.y;
  let prevX: number;
  let prevY: number;
  const xChange = dx < 0 ? -1 : 1;
  const yChange = dy < 0 ? -1 : 1;
  dx = Math.abs(dx);
  dy = Math.abs(dy);
  let err = 0;
  let i = 0;
  if (dx < dy) {
    while (i++ < dy) {
      prevX = x;
      prevY = y;
      y += yChange;
      err += dx << 1;
      if (err > dy) {
        x += xChange;
        err -= dy << 1;
      }
      if (!check(x, y)) return { ok: false, at: { x: prevX, y: prevY } };
    }
  } else {
    while (i++ < dx) {
      prevX = x;
      prevY = y;
      x += xChange;
      err += dy << 1;
      if (err > dx) {
        y += yChange;
        err -= dx << 1;
      }
      if (!check(x, y)) return { ok: false, at: { x: prevX, y: prevY } };
    }
  }
  return { ok: true, at: { x: dest.x, y: dest.y } };
}

/** The flight's state: squares left (C's `*range`) and the Norep() of its last message. */
export interface HurtleRange {
  n: number;
  norep?: string;
}

/**
 * One cell of the hero's flight. Off the map "You feel the spirits holding you back."; walls,
 * trees, closed doors, an open door entered diagonally, iron bars, a boulder, a wall she cannot
 * pass through ("You smack into something!") and a diagonal squeeze too narrow for a big form or
 * her load stop her and hurt (rnd(2 + range), "Ouch!"); a monster in the way is bumped ("You
 * bump into the jackal.", woken and angered; touching a cockatrice without body armor, cloak or
 * shirt petrifies her, and her cockatrice form petrifies it); Sokoban's diagonal squeeze halts
 * her. She moves cell by cell (shops and rooms notice); water she cannot float or walk over
 * drowns her (she may crawl out), else "You move over a pool." / "... some lava." once; a magic
 * portal takes her (and ends the flight), a vibrating square shakes ("The ground vibrates as you
 * pass it."), a fire trap goes off, Sokoban's pits and holes pull her in, other seen traps are
 * passed over. Returns false when the flight stops before (x, y).
 * `viaJumping`: C's hurtle_jump() (water walking for the flight; the last step is jump()'s).
 * ref: src/dothrow.c hurtle_step(), hurtle_jump()
 */
export function hurtleStep(
  ctx: Ctx,
  level: Level,
  range: HurtleRange,
  x: number,
  y: number,
  viaJumping: boolean,
): boolean {
  if (ctx.state.gameOver) return false;
  if (!inBounds(level, x, y)) {
    say(ctx, 'hurtle.spirits');
    return false;
  }
  if (range.n === 0) return false; // previous step wants to stop now
  const stoppingShort = viaJumping && range.n < 2;
  const u = heroPos(ctx);
  const typ = terrainIdAt(level, x, y);
  const passWalls = uPassesWalls(ctx);
  const mayPass = !passWalls || mayPasswall(ctx, level, x, y);
  if (!passWalls || !mayPass) {
    const diagonal = u.x - x !== 0 && u.y - y !== 0;
    const odoorDiag = isOpenDoor(typ) && diagonal;
    let why: string | null = null;
    if (isObstructedId(typ) || isClosedDoor(typ) || odoorDiag) {
      why =
        typ === T.tree
          ? 'killer.jump.tree'
          : isObstructedId(typ)
            ? 'killer.jump.wall'
            : odoorDiag
              ? 'killer.jump.door_frame'
              : 'killer.jump.closed_door';
      if (odoorDiag) say(ctx, 'jump.door_frame');
      say(ctx, 'jump.ouch');
    } else if (typ === T.iron_bars) {
      why = 'killer.jump.iron_bars';
      say(ctx, 'jump.iron_bars');
    } else if (boulderAt(ctx, level.id, x, y)) {
      why = 'killer.jump.boulder';
      say(ctx, 'jump.bump_boulder');
    } else if (!mayPass) {
      // did we hit a no-dig non-wall position?
      why = 'killer.jump.edge';
      say(ctx, 'hurtle.smack');
    } else if (diagonal && badRock(ctx, level, u.x, y) && badRock(ctx, level, x, u.y)) {
      const h = hero(ctx);
      const tooMuch =
        invWeight(ctx.state, ctx.defs, h.id) + weightCap(ctx.state, ctx.defs, h.id) >
        WT_TOOMUCH_DIAGONAL;
      if (isBig(youmonstData(ctx)) || tooMuch) {
        why = 'killer.jump.crevice';
        say(ctx, tooMuch ? 'jump.wedged' : 'jump.wedged_big');
      }
    }
    if (why) {
      losehp(ctx, maybeHalfPhys(ctx.state, ctx.rng.rnd(2 + range.n)), `@${why}`);
      wakeNearto(ctx, x, y, 10);
      return false;
    }
  }

  const monId = monsterIdAt(ctx, { x, y }, level.id);
  const mon = monId !== null ? ctx.state.entities[String(monId)] : undefined;
  if (mon?.c.monster) {
    // `!glyph_is_monster(glyph) && !glyph_is_invisible(glyph)`: she finds it
    const spotted = canSpotMon(ctx, mon);
    const known = spotted || markedUnseen(ctx, x, y);
    const name = someMonNam(ctx, mon);
    if (known) say(ctx, 'jump.bump_mon', { mon: name });
    else say(ctx, 'jump.find_mon', { mon: name, him: noitMhim(ctx, mon) });
    mon.c.monster.asleep = false; // wakeup(mon, FALSE)
    if (!spotted) mapInvisible(ctx, x, y);
    setmangry(ctx, mon.id, false); // setmangry(mon, FALSE): a bump, not an attack
    // a bodily collision: body armor, a cloak or a shirt protects her
    const pid = ctx.state.playerId;
    if (
      touchPetrifies(ctx.defs.monster(mon.def)) &&
      !whichArmor(ctx, pid, 'shirt') &&
      !whichArmor(ctx, pid, 'body') &&
      !whichArmor(ctx, pid, 'cloak')
    )
      instapetrify(ctx, `@killer.ston.bumping.${mon.def}`);
    const form = heroForm(ctx);
    if (
      !ctx.state.gameOver &&
      form &&
      touchPetrifies(form) &&
      ctx.state.entities[String(mon.id)]?.c.monster &&
      !whichArmor(ctx, mon.id, 'shirt') &&
      !whichArmor(ctx, mon.id, 'body') &&
      !whichArmor(ctx, mon.id, 'cloak')
    )
      minstapetrify(ctx, mon, true);
    if (!ctx.state.gameOver) wakeNearto(ctx, x, y, 10);
    return false;
  }

  if (
    u.x - x !== 0 &&
    u.y - y !== 0 &&
    badRock(ctx, level, u.x, y) &&
    badRock(ctx, level, x, u.y) &&
    isSokoban(level)
  ) {
    // move at a diagonal
    say(ctx, 'jump.abrupt_halt');
    return false;
  }

  // caller has already determined that dragging the ball is allowed; if ball is carried we
  // might still need to drag the chain
  if (punished(ctx.state) && !bcUnplaced(ctx.state)) {
    const d = dragBallLate(ctx, x, y, true);
    if (d) moveBcLate(ctx, false, d);
  }

  // u_on_newpos(): she (and her steed) is over (x, y)
  const h = hero(ctx);
  const from = { x: u.x, y: u.y };
  h.c.pos = { level: u.level, x, y };
  reindex(ctx.state, h);
  ctx.emit({ type: 'moved', id: h.id, from, to: { x, y } });
  // might be entering a special room or leaving a shop with unpaid goods
  checkSpecialRoom(ctx, false, from);

  const norep = (key: string): void => {
    if (range.norep !== key) say(ctx, key);
    range.norep = key;
  };
  if (isPool(ctx, level, x, y) && !uinwater(ctx)) {
    const walks = viaJumping || wwalking(ctx);
    if (isWaterwall(ctx, level, x, y) || !(levitating(ctx) || flying(ctx) || walks)) {
      // couldn't move while hurtling; allow movement now so that drown() will give a chance to
      // crawl out of the pool and survive
      unhurtleHelpless(ctx);
      drown(ctx, from);
      return false;
    } else if (!isWaterLevel(ctx.state) && !stoppingShort) {
      norep(isMoat(ctx, level, x, y) ? 'hurtle.over_moat' : 'hurtle.over_pool');
    }
  } else if (isLava(ctx, level, x, y) && !stoppingShort) {
    norep('hurtle.over_lava');
  }

  const t = trapAt(level, x, y);
  if (t && !stoppingShort) {
    if (t.def === TRAP.portal) {
      dotrap(ctx, t);
      return false;
    } else if (t.def === TRAP.vibrating) {
      say(ctx, 'hurtle.vibrates');
      dotrap(ctx, t); // doesn't print messages
    } else if (t.def === TRAP.fire) {
      dotrap(ctx, t);
    } else if ((isPit(t.def) || isHole(t.def)) && isSokoban(level)) {
      // air currents overcome the recoil in Sokoban; when jumping, the caller performs the last
      // step and enters the trap
      if (!viaJumping) dotrap(ctx, t);
      range.n = 0;
      return true;
    } else if (t.seen) say(ctx, 'jump.pass_over', { trap: `@${t.def}` });
    if (ctx.state.gameOver) return false;
  }
  range.n = Math.max(range.n - 1, 0); // make sure our range never goes negative
  return true;
}

/** The hurtle's helplessness, kept so a fall into water can undo it (C's `multi = 0`). */
let hurtleExtra = 0;

/** `gm.multi = 0`: the flight's helplessness ends now (its energy given back). */
function unhurtleHelpless(ctx: Ctx): void {
  const h = hero(ctx);
  if (h.c.helpless?.reasonKey !== 'helpless.hurtling') return;
  delete h.c.helpless;
  if (h.c.actor) h.c.actor.energy += hurtleExtra;
  hurtleExtra = 0;
}

/**
 * The hero moves through the air for `range` squares toward (dx, dy) (signs taken): punished
 * with the ball on the floor she feels "a tug from the iron ball." and stays; held in a
 * trap she is "anchored by the web" (or lava, the floor, the trap) instead; held by a monster or
 * with no direction nothing happens. Otherwise she is helpless for `range` moves ("moving through
 * the air", no message when it ends), `verbose` says "You hurtle in the opposite direction."
 * ("float" for one square), a volley in progress stops (`endMultishot`), and she flies the path
 * square by square (hurtleStep()). ref: src/dothrow.c hurtle()
 */
export function hurtle(
  ctx: Ctx,
  dx: number,
  dy: number,
  range: number,
  verbose: boolean,
  endMultishot?: () => void,
): void {
  // The chain is stretched vertically, so you shouldn't be able to move very far diagonally;
  // rather than bother with the slack, assume that there is none
  if (punished(ctx.state) && !ballCarried(ctx.state)) {
    say(ctx, 'ball.tug');
    ctx.interrupt(); // nomul(0)
    return;
  }
  const ut = utrap(ctx);
  if (ut) {
    const u = heroPos(ctx);
    const what: Msg | string =
      ut.type === 'web'
        ? { key: 'hurtle.anchor.web' }
        : ut.type === 'lava'
          ? { key: 'hurtle.anchor.lava' }
          : ut.type === 'infloor'
            ? surfaceKey(ctx, getLevel(ctx.state, u.level), u.x, u.y)
            : ut.type === 'buriedball'
              ? { key: 'hurtle.anchor.buried_ball' }
              : { key: 'hurtle.anchor.trap' };
    say(ctx, 'hurtle.anchored', { what });
    ctx.interrupt(); // nomul(0)
    return;
  }
  // make sure dx and dy are [-1,0,1]
  dx = Math.sign(dx);
  dy = Math.sign(dy);
  if (!range || (!dx && !dy) || ustuck(ctx) !== null) return; // paranoia
  const h = hero(ctx);
  hurtleExtra = nomul(ctx, range, 'helpless.hurtling', null); // nomovemsg "": it just happens
  if (h.c.actor) h.c.actor.energy -= hurtleExtra;
  if (verbose) say(ctx, range > 1 ? 'hurtle.hurtle' : 'hurtle.float');
  // if we're in the midst of shooting multiple projectiles, stop
  endMultishot?.();
  const u = heroPos(ctx);
  const level = getLevel(ctx.state, u.level);
  const r: HurtleRange = { n: range };
  walkPath(u, { x: u.x + dx * range, y: u.y + dy * range }, (x, y) =>
    hurtleStep(ctx, level, r, x, y, false),
  );
}

// ---------------------------------------------------------------------------------------------
// knockback

/**
 * Whether she could step from (x0, y0) along (dx, dy): the terrain (walls, closed doors,
 * diagonals through doorways; Passes_walls through what she may pass), a tight diagonal squeeze
 * (a big form, too much to carry, Sokoban). ref: src/hack.c test_move(TEST_MOVE),
 * cant_squeeze_thru(&gy.youmonst)
 */
export function testMove(
  ctx: Ctx,
  level: Level,
  x0: number,
  y0: number,
  dx: number,
  dy: number,
): boolean {
  const x = x0 + dx;
  const y = y0 + dy;
  if (!inBounds(level, x, y)) return false;
  const passWalls = uPassesWalls(ctx);
  if (passWalls && mayPasswall(ctx, level, x, y)) return true;
  const dir = DIR_LIST.find((d) => DIRS[d].x === dx && DIRS[d].y === dy);
  if (!dir) return false;
  if (!checkStep(level, cellRules(level, ctx.defs), { x: x0, y: y0 }, dir).ok) return false;
  if (dx && dy && !passWalls && badRock(ctx, level, x0, y) && badRock(ctx, level, x, y0)) {
    const h = hero(ctx);
    const you = youmonstData(ctx);
    if (
      isBig(you) &&
      !['amorphous', 'whirly', 'noncorporeal', 'slithy'].some((f) => you.flags.includes(f as never))
    )
      return false;
    if (
      invWeight(ctx.state, ctx.defs, h.id) + weightCap(ctx.state, ctx.defs, h.id) >
      WT_TOOMUCH_DIAGONAL
    )
      return false;
    if (isSokoban(level)) return false;
  }
  return true;
}

/** ref: include/obj.h is_blunt_weapon(): a weapon or weapon-tool that whacks */
function isBluntWeapon(ctx: Ctx, obj: Entity): boolean {
  const def = ctx.defs.object(obj.def);
  if (!def.weapon || (def.class !== 'weapon' && def.class !== 'tool')) return false;
  // the lucern hammer and the bec de corbin are B|P polearms (the defs keep one kind)
  return (
    def.weapon.kind === 'whack' || obj.def === 'nh:lucern_hammer' || obj.def === 'nh:bec_de_corbin'
  );
}

/** ref: include/obj.h is_flimsy(): leather or softer, or a rubber hose */
const isFlimsyObj = (ctx: Ctx, obj: Entity): boolean =>
  isFlimsy(ctx.defs.object(obj.def)) || obj.def === 'nh:rubber_hose';

/** ref: include/mondata.h attacktype() */
const hasAttack = (def: MonsterDef, at: AttackDef['at']): boolean =>
  def.attacks.some((a) => a.at === at);

/**
 * A hit hard enough to knock the defender back? `magr` and `mdef` may be her id (not both).
 * `rn2(3)` picks 1 or 2 squares and 1 time in 6 (1 in 2 with Ogresmasher) a physical claw, kick,
 * butt or weapon blow that hit, from an attacker at least two sizes bigger that neither engulfs
 * nor holds and is not unsolid, with no flimsy or non-blunt weapon, sends the defender back:
 * "The hill giant knocks you back with a forceful blow!" ("backward" when it will really move,
 * "out of your saddle" for a rider; "You feel the jackal be knocked back!" for an unseen one she
 * hits). Not into or out of a doorway diagonally; a steadfast defender (on the ground with
 * Giantslayer wielded or a loadstone) "doesn't budge". Riding, a cursed saddle sends the steed
 * (and her) back, else she is knocked out of the saddle (DISMOUNT_KNOCKED). Knocked back, she
 * hurtles (hurtle()) and the attacker looks for her again; 1 time in 4 she is stunned for 2 or 3
 * turns (a monster: stunned). `hitflags.v` gains M_ATTK flags as C's. Returns true when the
 * knockback happened. ref: src/uhitm.c mhitm_knockback()
 */
export function mhitmKnockback(
  ctx: Ctx,
  magrId: EntityId,
  mdefId: EntityId,
  atk: AttackDef,
  hitflags: { v: number },
  weaponUsed: boolean,
): boolean {
  const pid = ctx.state.playerId;
  const knockdistance = ctx.rng.rn2(3) ? 1 : 2; // 67%: 1 step, 33%: 2 steps
  let chance = 6; // 1/6 chance of attack knocking back a monster
  const uAgr = magrId === pid;
  let uDef = mdefId === pid;
  let wasU = false;
  let dismount = false;
  const wep = weaponUsed ? (uAgr ? wornIn(ctx.state, pid, 'weapon') : monWep(ctx, magrId)) : null;
  if (wep && isArt(wep, 'nh:ogresmasher')) chance = 2;
  if (ctx.rng.rn2(chance)) return false;

  // only certain attacks qualify for knockback
  if (!(
    atk.ad === 'phys' &&
    (atk.at === 'claw' || atk.at === 'kick' || atk.at === 'butt' || atk.at === 'weapon')
  ))
    return false;
  const magr = ctx.state.entities[String(magrId)];
  let mdef = ctx.state.entities[String(mdefId)];
  if (!magr || !mdef) return false;
  const pa = uAgr ? youmonstData(ctx) : ctx.defs.monster(magr.def);
  // don't knockback if attacker also wants to grab or engulf
  if (hasAttack(pa, 'engulf') || hasAttack(pa, 'hug') || sticks(pa)) return false;

  // decide where the first step will place the target
  const steed = uSteed(ctx.state);
  const dp = uDef ? hero(ctx).c.pos : monPos(ctx.state, mdef);
  const ap = uAgr ? hero(ctx).c.pos : monPos(ctx.state, magr);
  if (!dp || !ap) return false; // a dead monster has no square
  const defx = dp.x;
  const defy = dp.y;
  const dx = Math.sign(defx - ap.x);
  const dy = Math.sign(defy - ap.y);
  const level = getLevel(ctx.state, dp.level);

  // can't move most targets into or out of a doorway diagonally
  if (uDef) {
    if (!testMove(ctx, level, defx, defy, dx, dy)) return false;
  } else {
    // subset of test_move()
    if (!inBounds(level, defx + dx, defy + dy)) return false;
    const here = terrainIdAt(level, defx, defy);
    const door = here !== undefined ? ctx.defs.terrain(here).door : undefined;
    // IS_DOOR() && !doorless_door(): a door is there (a doorway has none or a broken one)
    if (door !== undefined && door !== 'doorway' && defx - ap.x && defy - ap.y) return false;
  }

  // if hero is stuck to a cursed saddle, knock the steed back
  if (uDef && steed) {
    if (wornSaddle(ctx.state, steed.id)?.c.item?.buc === 'cursed') {
      mdef = steed;
      wasU = true;
      uDef = false;
    } else dismount = true; // saddle is not cursed; knock hero out of it
  }

  // monsters must be alive
  if (!uAgr && !magr.c.monster) return false;
  if (!uDef && !mdef.c.monster) return false;

  // attacker must be much larger than defender
  const pd = uDef ? youmonstData(ctx) : ctx.defs.monster(mdef.def);
  if (!(msize(pa) > msize(pd) + 1)) return false;

  // no knockback with a flimsy or non-blunt weapon
  if (wep && (isFlimsyObj(ctx, wep) || !isBluntWeapon(ctx, wep))) return false;

  // needs a solid physical hit
  if (pa.flags.includes('unsolid')) return false;

  // the attack must have hit (mon-vs-mon code path doesn't set up hitflags)
  if ((uAgr || uDef) && !(hitflags.v & M_ATTK.HIT)) return false;

  // steadfast defender cannot be pushed around
  if (mIsSteadfast(ctx, uDef ? hero(ctx) : mdef)) {
    if (uDef || (steed && mdef.id === steed.id)) {
      if (steed) say(ctx, 'knock.dont_budge_steed', { steed: yMonnam(ctx, steed) });
      else say(ctx, 'knock.dont_budge');
    } else if (canseemon(ctx, mdef)) say(ctx, 'zap.doesnt_budge', { mon: monNam(ctx, mdef) });
    return false;
  }

  // subtly vary the message text if monster won't actually move
  const how = dismount
    ? 'saddle'
    : willHurtle(ctx, uDef ? hero(ctx) : mdef, defx + dx, defy + dy)
      ? 'backward'
      : 'back';

  // give the message
  if (uDef || canseemon(ctx, mdef)) {
    const params: Msg['params'] = {
      how: { key: `knock.how.${how}` },
      adj: { key: ctx.rng.rn2(2) ? 'knock.forceful' : 'knock.powerful' },
      noun: { key: ctx.rng.rn2(2) ? 'knock.blow' : 'knock.strike' },
    };
    if (!uAgr) params['magr'] = monNam(ctx, magr);
    if (!uDef && !wasU) params['mdef'] = yMonnam(ctx, mdef);
    if (wasU && steed) params['steed'] = yMonnam(ctx, steed);
    // uhitm: You knock the gnome back with a powerful blow!
    // mhitu: The red dragon knocks you back with a forceful blow!
    // mhitm: The fire giant knocks the gnome back with a forceful strike!
    say(
      ctx,
      uAgr
        ? 'knock.you_knock'
        : uDef
          ? 'knock.knocks_you'
          : wasU
            ? 'knock.knocks_you_steed'
            : 'knock.knocks',
      params,
    );
  } else if (uAgr) {
    // hero knocks unseen foe back; noticed by touch
    say(ctx, 'knock.feel', { mon: someMonNam(ctx, mdef), how: { key: `knock.how.${how}` } });
  }

  const stuck = ustuck(ctx);
  if (stuck !== null && (uDef || uAgr)) {
    const sm = ctx.state.entities[String(stuck)];
    if (sm?.c.monster) unstuck(ctx, sm);
    else setUstuck(ctx, null);
  }

  // do the actual knockback effect
  if (uDef) {
    if (dismount) {
      // u.dx, u.dy pass the preferred direction for dismount_steed() (DISMOUNT_KNOCKED only)
      dismountSteed(ctx, 'knocked', { x: dx, y: dy });
    } else {
      hurtle(ctx, dx, dy, knockdistance, false);
      hitflags.v |= M_ATTK.HIT;
    }
    if (ctx.state.gameOver) return true;
    if (magr.c.monster) setApparxy(ctx, magr); // update magr's idea of where you are
    if (!hasProp(hero(ctx), P.STUNNED) && !ctx.rng.rn2(4))
      makeStunned(ctx, knockdistance + 1, true); // 2 or 3
  } else {
    mhurtle(ctx, mdef, dx, dy, knockdistance, uAgr);
    if (!uAgr) hitflags.v |= M_ATTK.HIT;
    if (!ctx.state.entities[String(mdef.id)]?.c.monster) {
      if (!wasU) hitflags.v |= M_ATTK.DEF_DIED;
    } else if (!ctx.rng.rn2(4)) {
      setMStunned(ctx, mdef.id, true);
      // if steed and hero were knocked back, update attacker's idea of where hero is
      if (steed && mdef.id === steed.id && !uAgr && magr.c.monster) setApparxy(ctx, magr);
    }
  }
  if (!uAgr && !ctx.state.entities[String(magrId)]?.c.monster) hitflags.v |= M_ATTK.AGR_DIED;
  return true;
}

setKnockback(mhitmKnockback);
