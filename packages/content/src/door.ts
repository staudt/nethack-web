// Doors the hero opens and closes: the #open roll ("The door resists!"), walking into a closed
// door (autoopen, or the bump), a locked door's autounlock, and #close with its refusals.
// actions.ts calls doopenIndir() and closedDoorMove(); run.ts calls doorBump().
// ref: src/lock.c doopen_indir(), obstructed(), doclose(), stumble_on_door_mimic(); src/hack.c
// test_move() (the closed door)
//
// Not ported (see DEVIATIONS.md "Doors"): autounlock's untrap choice, the newsym()/feel_location()
// "learned something" turn, a broken door (the port makes it a doorway), oozing under a door.
import {
  DIRS,
  DIR_LIST,
  NORMAL_SPEED,
  getLevel,
  getPlayer,
  inBounds,
  isContainer,
  itemsAt,
  rnl,
  type ActionDef,
  type Ctx,
  type Dir,
  type Json,
  type Level,
  type Msg,
  type Offer,
  type Pos,
  type PromptOption,
} from '@nh/core';
import { autokey, autounlockDoor } from './lock';
import { OPT, autounlockHas, optBool } from './opt';
import { doorTrapped } from './btrapstate';
import { bTrapped, blowDoor } from './btrapped';
import { SHOP_DOOR_COST } from './shopdamage';
import { T, setTerrain, terrainIdAt } from './terrain';
import { stumbleOnDoorMimic } from './mimic';
import { mApType } from './mimicstate';
import { mAt } from './wormstate';
import { canSpotMon, someMonNam, yMonnam } from './perception';
import { mapInvisible } from './invis';
import { P, hasProp } from './props';
import { acurrstr } from './stats';
import { exercise } from './exercise';
import { luckOf } from './luck';
import { heroForm, uPassesWalls } from './upoly';
import { nohands, verysmall } from './mondata';
import { uInPit } from './trapstate';
import { riding, uSteed } from './steedstate';
import { isSwallowed } from './engulfstate';
import { isDbWall, isDrawbridgeWall, isLoweredSpan, isRaisedSpan } from './dbstate';

export const CLOSE_ID = 'nh:close';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

function heroAt(ctx: Pick<Ctx, 'state'>): Pos {
  const p = getPlayer(ctx.state).c.pos;
  if (!p) throw new Error('door: the hero has no position');
  return { x: p.x, y: p.y };
}

const blind = (ctx: Ctx): boolean => hasProp(getPlayer(ctx.state), P.BLINDED);

/** C's `Confusion || Stunned`: choosing a direction is impaired. */
const impaired = (ctx: Ctx): boolean => {
  const h = getPlayer(ctx.state);
  return hasProp(h, P.CONFUSION) || hasProp(h, P.STUNNED);
};

/** `(ACURRSTR + ACURR(A_DEX) + ACURR(A_CON)) / 3`, the door rolls' target. */
function doorStat(ctx: Ctx): number {
  const a = getPlayer(ctx.state).c.attributes;
  if (!a) return 0;
  return Math.trunc((acurrstr(a.str) + a.dex + a.con) / 3);
}

/** `context.run > 0`: she is running or travelling. */
const running = (ctx: Pick<Ctx, 'state'>): boolean => {
  const occ = ctx.state.occupation?.action;
  return occ?.type === 'mod' && (occ.action === 'nh:run' || occ.action === 'nh:travel');
};

/** The door kind at (x, y), undefined for any other terrain (or off the map). */
function doorAt(ctx: Ctx, level: Level, x: number, y: number): string | undefined {
  if (!inBounds(level, x, y)) return undefined;
  const id = terrainIdAt(level, x, y);
  return id === undefined ? undefined : ctx.defs.terrain(id).door;
}

/**
 * Turns the closed door at `at` into the open door matching its wall orientation: a door in a
 * vertical wall has rock/wall to its north and south.
 * ref: src/lock.c doopen_indir(), src/monmove.c postmov() (D_ISOPEN)
 */
export function openDoorAt(ctx: Pick<Ctx, 'defs'>, level: Level, at: Pos): void {
  const passableAt = (x: number, y: number): boolean => {
    if (!inBounds(level, x, y)) return false;
    const id = terrainIdAt(level, x, y);
    return id !== undefined && ctx.defs.terrain(id).passable;
  };
  const vertical = !passableAt(at.x, at.y - 1) && !passableAt(at.x, at.y + 1);
  setTerrain(level, at.x, at.y, vertical ? T.door_open_v : T.door_open_h);
}

/**
 * The closed door at `at` opens: "The door opens.", and a trapped one blows up ("KABOOM!!  The
 * door was booby-trapped!") leaving an empty doorway. ref: src/lock.c doopen_indir()
 */
function openDoor(ctx: Ctx, level: Level, at: Pos): void {
  const trapped = doorTrapped(ctx, level.id, at.x, at.y);
  openDoorAt(ctx, level, at);
  ctx.emit({ type: 'doorOpened', pos: at });
  say(ctx, 'door.opens');
  if (trapped) {
    blowDoor(ctx, level, at.x, at.y, SHOP_DOOR_COST);
    bTrapped(ctx, 'door', true); // FINGER
  }
}

/** A closed container lies at (x, y). ref: src/pickup.c container_at(x, y, TRUE) */
const containerAt = (ctx: Ctx, level: Level, x: number, y: number): boolean =>
  itemsAt(ctx.defs, ctx.state, level.id, x, y).some((e) => isContainer(ctx.defs, e));

/**
 * The hero tries to open the door at `at` (next to her): no hands, a pit, a door mimic, the
 * drawbridge and not-a-door lines, a door that is not closed (a locked one offers the unlocking
 * tool she carries: "Unlock it with your skeleton key?"), too small, then `rnl(20) < (Str + Dex +
 * Con) / 3` "The door opens." or "The door resists!" (Str exercise), a turn either way. Returns
 * the time taken. ref: src/lock.c doopen_indir()
 */
export function doopenIndir(ctx: Ctx, at: Pos): number {
  const form = heroForm(ctx);
  if (form && nohands(form)) {
    say(ctx, 'door.nohands');
    return 0;
  }
  if (uInPit(ctx)) {
    say(ctx, 'trap.pit.cant_reach');
    return 0;
  }
  const level = getLevel(ctx.state);
  const here = heroAt(ctx);
  if (!inBounds(level, at.x, at.y)) {
    say(ctx, blind(ctx) ? 'door.none_feel' : 'door.none');
    return 0;
  }
  if (stumbleOnDoorMimic(ctx, mAt(ctx.state, level.id, at.x, at.y))) return NORMAL_SPEED;
  // when choosing a direction is impaired, use a turn regardless of whether a door is targeted
  const res = impaired(ctx) ? NORMAL_SPEED : 0;
  const door = doorAt(ctx, level, at.x, at.y);
  const portcullis = isDrawbridgeWall(ctx, level, at.x, at.y) !== null;
  if (portcullis || door === undefined) {
    // closed portcullis or spot that opened bridge would span
    if (isDbWall(level, at.x, at.y) || isRaisedSpan(level, at.x, at.y)) say(ctx, 'door.db_no_open');
    else if (portcullis || isLoweredSpan(level, at.x, at.y)) say(ctx, 'door.db_open');
    else if (containerAt(ctx, level, at.x, at.y))
      say(ctx, blind(ctx) ? 'door.lootable_feel' : 'door.lootable');
    else say(ctx, blind(ctx) ? 'door.none_feel' : 'door.none');
    return res;
  }
  if (door !== 'closed') {
    say(
      ctx,
      door === 'doorway' ? 'door.no_door' : door === 'open' ? 'door.already_open' : 'door.locked',
    );
    // ref: doopen_indir(): `if (locked && flags.autounlock)`: apply-key first, else kick
    const dir = DIR_LIST.find((d) => DIRS[d].x === at.x - here.x && DIRS[d].y === at.y - here.y);
    if (door === 'locked' && dir) {
      const tool = autounlockHas(ctx, 'apply-key') ? autokey(ctx, true) : null;
      if (tool) return autounlockDoor(ctx, tool, dir) || res;
      // "Kick it?": yes kicks the door now (C queues the #kick and its direction; kicking is
      // different when mounted)
      if (autounlockHas(ctx, 'kick') && !uSteed(ctx.state))
        ctx.ask(
          { id: 'door-kick', kind: 'yn', key: 'door.kick_it', cancellable: true },
          'nh:kick',
          { step: 'auto', dir },
        );
    }
    return res;
  }
  if (form && verysmall(form)) {
    say(ctx, 'door.too_small_open');
    return res;
  }
  // door is known to be CLOSED
  if (rnl(ctx.rng, 20, luckOf(ctx.state)) < doorStat(ctx)) {
    openDoor(ctx, level, at);
  } else {
    exercise(ctx, 'str', true);
    say(ctx, 'door.resists');
  }
  return NORMAL_SPEED;
}

/**
 * test_move()'s closed door when she does not open it (running, confused, stunned or fumbling):
 * orthogonally, "Ouch!  You bump into a door." (Dex abuse; "You can't lead your pony through
 * that closed door." riding) when blind, stunned, fumbling or with Dex below 10, which uses the
 * move and stops her, else "That door is closed." (no time); diagonally nothing. Returns the time
 * taken. ref: src/hack.c test_move()
 */
export function doorBump(ctx: Ctx, from: Pos, to: Pos): number {
  if (from.x !== to.x && from.y !== to.y) return 0;
  const h = getPlayer(ctx.state);
  if (
    hasProp(h, P.BLINDED) ||
    hasProp(h, P.STUNNED) ||
    (h.c.attributes?.dex ?? 10) < 10 ||
    hasProp(h, P.FUMBLING)
  ) {
    const steed = uSteed(ctx.state);
    if (steed) say(ctx, 'door.cant_lead', { steed: yMonnam(ctx, steed) });
    else {
      say(ctx, 'door.bump');
      exercise(ctx, 'dex', false);
    }
    ctx.interrupt(); // nomul(0)
    return NORMAL_SPEED;
  }
  say(ctx, 'door.closed');
  return 0;
}

/**
 * Walking into a closed (or locked) door: autoopen (on by default) opens it unless she is running or
 * travelling, confused, stunned or fumbling; then the bump. Opening takes the turn either way
 * (DEVIATIONS "Doors": 5.0's test_move() gives it back). ref: src/hack.c test_move()
 */
export function closedDoorMove(ctx: Ctx, from: Pos, to: Pos): number {
  const h = getPlayer(ctx.state);
  if (
    optBool(ctx, OPT.autoopen) &&
    !running(ctx) &&
    !hasProp(h, P.CONFUSION) &&
    !hasProp(h, P.STUNNED) &&
    !hasProp(h, P.FUMBLING)
  )
    return doopenIndir(ctx, to);
  return doorBump(ctx, from, to);
}

/**
 * Something in the doorway keeps the door from closing: a monster ("The gnome blocks the way!",
 * "The long worm's tail ..."; one she cannot spot is remembered as an `I`) unless it poses as
 * furniture, or an object (or a mimic posing as one): "Something's in the way."
 * ref: src/lock.c obstructed()
 */
function obstructed(ctx: Ctx, level: Level, x: number, y: number): boolean {
  const mon = mAt(ctx.state, level.id, x, y);
  const ap = mon ? mApType(ctx, mon.id) : null;
  if (mon && ap !== 'furniture' && ap !== 'object') {
    const p = mon.c.pos;
    const tail = p !== undefined && (p.x !== x || p.y !== y) && canSpotMon(ctx, mon);
    say(ctx, tail ? 'door.tail_blocks' : 'door.blocks', { mon: someMonNam(ctx, mon) });
    if (!canSpotMon(ctx, mon)) mapInvisible(ctx, x, y);
    return true;
  }
  if (ap === 'object' || itemsAt(ctx.defs, ctx.state, level.id, x, y).length > 0) {
    say(ctx, 'door.something_in_way');
    return true;
  }
  return false;
}

/**
 * #close toward `dir` (null: at herself): "You are in the way!", a door mimic, the drawbridge
 * lines, "You see no door there.", "This doorway has no door.", obstructed(), "This door is
 * already closed.", too small, then a rider always, else `rn2(25) < (Str + Dex + Con) / 3`: "The
 * door closes." or "The door resists!" (Str exercise). Returns the time taken.
 * ref: src/lock.c doclose() after getdir()
 */
function doclose(ctx: Ctx, dir: Dir | null): number {
  const here = heroAt(ctx);
  if (dir === null && !uPassesWalls(ctx)) {
    say(ctx, 'door.in_the_way');
    return NORMAL_SPEED;
  }
  const x = here.x + (dir ? DIRS[dir].x : 0);
  const y = here.y + (dir ? DIRS[dir].y : 0);
  const level = getLevel(ctx.state);
  if (!inBounds(level, x, y)) {
    say(ctx, blind(ctx) ? 'door.none_feel' : 'door.none');
    return 0;
  }
  if (stumbleOnDoorMimic(ctx, mAt(ctx.state, level.id, x, y))) return NORMAL_SPEED;
  const res = impaired(ctx) ? NORMAL_SPEED : 0;
  const door = doorAt(ctx, level, x, y);
  const portcullis = isDrawbridgeWall(ctx, level, x, y) !== null;
  if (portcullis || door === undefined) {
    if (isDbWall(level, x, y) || isRaisedSpan(level, x, y)) say(ctx, 'door.db_closed');
    else if (portcullis || isLoweredSpan(level, x, y)) say(ctx, 'door.db_no_close');
    else say(ctx, blind(ctx) ? 'door.none_feel' : 'door.none');
    return res;
  }
  // (a broken door is a doorway here)
  if (door === 'doorway') {
    say(ctx, 'door.no_door');
    return res;
  }
  if (obstructed(ctx, level, x, y)) return res;
  if (door === 'closed' || door === 'locked') {
    say(ctx, 'door.already_closed');
    return res;
  }
  const form = heroForm(ctx);
  if (form && verysmall(form) && !riding(ctx.state)) {
    say(ctx, 'door.too_small_close');
    return res;
  }
  if (riding(ctx.state) || ctx.rng.rn2(25) < doorStat(ctx)) {
    say(ctx, 'door.closes');
    setTerrain(level, x, y, T.door_closed);
  } else {
    exercise(ctx, 'str', true);
    say(ctx, 'door.resists');
  }
  return NORMAL_SPEED;
}

const CLOSE_DIRECTIONS: PromptOption[] = [
  ...DIR_LIST.map((d) => ({ value: d, key: `dir.${d}` })),
  { value: 'self', key: 'door.dir.self' },
];

/** A door she knows as open, or a doorway (a broken door's too), is next to her. */
function knownOpenDoorNear(ctx: Ctx): boolean {
  const here = heroAt(ctx);
  return DIR_LIST.some((d) => {
    const t = ctx.query.describe({ x: here.x + DIRS[d].x, y: here.y + DIRS[d].y }).terrain;
    if (!t || !ctx.defs.hasTerrain(t)) return false;
    const door = ctx.defs.terrain(t).door;
    return door === 'open' || door === 'doorway';
  });
}

/**
 * #close: offered on herself while a door she knows as open (or a doorway) is next to her; it
 * asks the direction as C's getdir() (a tap on the open door itself still walks through it).
 * No hands or a pit refuse before the question. ref: src/lock.c doclose()
 */
const close: ActionDef = {
  id: CLOSE_ID,
  labelKey: `action.${CLOSE_ID}`,
  handles: 'mod',
  offer(ctx, target): Offer[] {
    if (target.kind !== 'self' || isSwallowed(ctx) || !knownOpenDoorNear(ctx)) return [];
    return [{ action: { type: 'mod', action: CLOSE_ID }, labelKey: `action.${CLOSE_ID}` }];
  },
  perform(ctx, action) {
    const form = heroForm(ctx);
    if (form && nohands(form)) {
      say(ctx, 'door.close_nohands');
      return 0;
    }
    if (uInPit(ctx)) {
      say(ctx, 'trap.pit.cant_reach');
      return 0;
    }
    const raw = action.type === 'mod' ? (action.args as { dir?: unknown } | undefined)?.dir : null;
    if (raw === 'self') return doclose(ctx, null);
    const dir = DIR_LIST.find((d) => d === raw);
    if (dir) return doclose(ctx, dir);
    ctx.ask(
      {
        id: 'close-direction',
        kind: 'direction',
        key: 'door.close_direction',
        options: CLOSE_DIRECTIONS,
      },
      CLOSE_ID,
      null,
    );
    return 0;
  },
  answer(ctx, value: Json) {
    if (value === 'self') return doclose(ctx, null);
    const dir = DIR_LIST.find((d) => d === value);
    return dir ? doclose(ctx, dir) : 0; // cancelled: ECMD_CANCEL
  },
};

export const DOOR_ACTIONS: readonly ActionDef[] = [close];
