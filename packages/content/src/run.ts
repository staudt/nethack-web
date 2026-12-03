import { isSafemon } from './actions';
import { doorBump } from './door';
import {
  DIRS,
  DIR_LIST,
  cellRules,
  checkStep,
  getLevel,
  inBounds,
  type ActionDef,
  type Ctx,
  type Dir,
  type Json,
  type Msg,
  type PlayerAction,
  type PromptOption,
  type Pos,
  type TerrainDef,
  trapAt,
} from '@nh/core';
import { monsterIdAt } from './combat';
import { boulderStops } from './moverock';
import { isLava, isPool } from './liquid';
import { T } from './terrain';
import { flying, levitating } from './trapstate';
import { knownWwalking } from './uwater';
import { VIBRATING_SQUARE } from './invocation';
import { OPT, optBool } from './opt';
import { monNam } from './perception';
import {
  beginSession,
  disturbed,
  heroPos,
  sessionOf,
  visibleMonsterAt,
  type Session,
} from './travel';

/**
 * NetHack's run modes (ref: include/context.h `context.run`, src/cmd.c set_move_cmd(), do_rush(),
 * do_run()). The names are ours; the numbers are `context.run`:
 *  - shift (1): Shift+direction ("run" in cmd.c). Moves until something interesting; follows
 *    corridors; does not stop beside doors or objects.
 *  - rush (2): the `g` prefix ("rush"). Moves in a straight line; stops where a corridor widens
 *    or branches and beside doors and other features.
 *  - run (3): the `G` prefix and Ctrl+direction. Like shift but stops for more things.
 */
export const RUN_MODES = { shift: 1, rush: 2, run: 3 } as const;
export type RunMode = keyof typeof RUN_MODES;

interface RunArgs {
  dir: Dir;
  mode: RunMode;
}

function parseArgs(action: PlayerAction): RunArgs | null {
  if (action.type !== 'mod') return null;
  const a = action.args as { dir?: unknown; mode?: unknown } | undefined;
  const dir = DIR_LIST.find((d) => d === a?.dir);
  const mode = (Object.keys(RUN_MODES) as RunMode[]).find((m) => m === a?.mode);
  return dir && mode ? { dir, mode } : null;
}

const dist2 = (ax: number, ay: number, bx: number, by: number): number =>
  (ax - bx) ** 2 + (ay - by) ** 2;

function terrainAt(ctx: Ctx, x: number, y: number): TerrainDef {
  const level = getLevel(ctx.state);
  const id = level.palette[level.cells[y * level.width + x] ?? 0];
  if (id === undefined) throw new Error('Unknown terrain');
  return ctx.defs.terrain(id);
}

/** ref: include/rm.h IS_OBSTRUCTED(): rock, walls and hidden doors/corridors. */
const obstructed = (t: TerrainDef): boolean => !t.passable && t.door === undefined;

/**
 * Running stops in front of water or lava she could fall into (the same terrain as hers, or a
 * shift-run over water or while in the air, is safe when she knows she won't fall in; walls of
 * water and lava always stop her), when she remembers the square. ref: src/hack.c
 * avoid_moving_on_liquid() (no Known_lwalking; mention_walls' message is lookaround()'s)
 */
function avoidMovingOnLiquid(ctx: Ctx, run: number, x: number, y: number): boolean {
  const level = getLevel(ctx.state);
  const here = heroPos(ctx);
  const inAir = levitating(ctx) || flying(ctx);
  const there = terrainAt(ctx, x, y).id;
  const lava = isLava(ctx, level, x, y);
  const wall = there === T.water || there === T.lavawall;
  if (
    (there === terrainAt(ctx, here.x, here.y).id || (run < 2 && (!lava || inAir))) &&
    (inAir || (isPool(ctx, level, x, y) && knownWwalking(ctx))) &&
    !wall
  )
    return false; // liquid is safe to traverse
  return (ctx.state.memory[level.id]?.[y * level.width + x] ?? -1) >= 0;
}

/**
 * Stop running if we see something interesting next to us, and turn around a corner if that is the
 * only way to proceed (never turning more than twice the same way). Returns true to stop.
 * Ported: monsters, seen traps, closed doors, corridors, water and lava in front (m15),
 * other features. Not ported: Blind, grid bugs, mimics (none exist yet).
 * ref: src/hack.c lookaround()
 */
function lookaround(ctx: Ctx, s: Session, run: number): boolean {
  const level = getLevel(ctx.state);
  // m33: mention_walls says why she stops
  const mention = optBool(ctx, OPT.mentionWalls);
  const say = (key: string, params?: Msg['params']): void => {
    if (mention) ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });
  };
  const { x: ux, y: uy } = heroPos(ctx);
  let x0 = 0;
  let y0 = 0;
  let m0 = 1;
  let i0 = 9;
  let corrct = 0;
  let noturn = 0;
  const onRoom = terrainAt(ctx, ux, uy).id === 'nh:floor';
  for (let x = ux - 1; x <= ux + 1; x++) {
    for (let y = uy - 1; y <= uy + 1; y++) {
      const infront = x === ux + s.dx && y === uy + s.dy;
      if (!inBounds(level, x, y) || (x === ux && y === uy)) continue;
      const mtmp = monsterIdAt(ctx, { x, y }, level.id);
      // ref: lookaround(): `(context.run != 1 && !is_safemon(mtmp)) || infront`: pets and other
      // safe monsters don't stop a run unless they are right in front
      const mon = mtmp === null ? undefined : ctx.state.entities[String(mtmp)];
      if (
        mon &&
        visibleMonsterAt(ctx, { x, y }) &&
        ((run !== 1 && !isSafemon(ctx, mon)) || infront)
      ) {
        say('run.blocks_path', { mon: monNam(ctx, mon) });
        return true;
      }

      const t = terrainAt(ctx, x, y);
      if (t.id === 'nh:stone') continue; // stone is never interesting
      if (x === ux - s.dx && y === uy - s.dy) continue; // the square we are moving away from
      let corridor: boolean;
      // ref: lookaround(): "stop for traps, sometimes" (avoid_moving_on_trap(): "the vibrating
      // square is implemented as a trap but treated as if it were a type of terrain")
      const trap = trapAt(level, x, y);
      const knownTrap = trap?.seen === true && trap.def !== VIBRATING_SQUARE;
      if (knownTrap && run !== 1 && infront) {
        say('run.stop_trap', { trap: `@${trap.def}` }); // avoid_moving_on_trap()
        return true;
      }
      if (knownTrap && run === 1) {
        corridor = true; // goto bcorr: "if you must"
      } else if (obstructed(t) || t.id === 'nh:floor') {
        continue; // more uninteresting terrain
      } else if (t.door === 'closed' || t.door === 'locked') {
        if (x !== ux && y !== uy) continue; // ignore if diagonal
        if (run !== 1) {
          say('run.stop_door');
          return true;
        }
        corridor = true; // orthogonal to a closed door, consider it a corridor
      } else if (t.id === 'nh:corr') {
        corridor = true;
      } else if (t.liquid !== undefined) {
        if (infront && avoidMovingOnLiquid(ctx, run, x, y)) {
          say(t.liquid === 'lava' ? 'run.stop_lava' : 'run.stop_water');
          return true;
        }
        continue;
      } else {
        // e.g. stairs, an open door or a doorway
        if (run === 1) corridor = true;
        else {
          if (mtmp !== null) continue;
          if ((x === ux - s.dx && y !== uy + s.dy) || (y === uy - s.dy && x !== ux + s.dx))
            continue;
          return true;
        }
      }
      if (corridor && !onRoom) {
        // running: x,y is a candidate for the way on
        if (run === 1 || run === 3) {
          // distance from x,y to the location we're moving to
          const i = dist2(x, y, ux + s.dx, uy + s.dy);
          if (i > 2) continue; // not on or directly adjacent to it
          // seen one corridor, and x,y is not directly orthogonally next to it: don't turn
          if (corrct === 1 && dist2(x, y, x0, y0) !== 1) noturn = 1;
          if (i < i0) {
            i0 = i;
            x0 = x;
            y0 = y;
            m0 = mtmp !== null ? 1 : 0;
          }
        }
        corrct++;
      }
    }
  }

  if (corrct > 1 && run === 2) {
    say('run.corridor_widens');
    return true;
  }
  if (
    (run === 1 || run === 3) &&
    !noturn &&
    !m0 &&
    i0 &&
    (corrct === 1 || (corrct === 2 && i0 === 1))
  ) {
    // make sure that we do not turn too far
    let i: number;
    if (i0 === 2) {
      i = s.dx === y0 - uy && s.dy === ux - x0 ? 2 : -2; // straight turn right : left
    } else if (s.dx && s.dy) {
      i = (s.dx === s.dy && y0 === uy) || (s.dx !== s.dy && y0 !== uy) ? -1 : 1; // half turn left : right
    } else {
      i = (x0 - ux === y0 - uy && !s.dy) || (x0 - ux !== y0 - uy && s.dy) ? 1 : -1;
    }
    i += s.lastTurn;
    if (i <= 2 && i >= -2) {
      s.lastTurn = i;
      s.dx = x0 - ux;
      s.dy = y0 - uy;
    }
  }
  return false;
}

const DIRECTION_OPTIONS: PromptOption[] = DIR_LIST.map((d) => ({ value: d, key: `dir.${d}` }));

interface StepResult {
  cost: number;
  interrupted: boolean;
}

/** One move of a run: the shared body of `perform` and of the first move after the direction prompt. */
function runStep(ctx: Ctx, args: RunArgs): StepResult {
  const run = RUN_MODES[args.mode];
  const none: StepResult = { cost: 0, interrupted: false };
  const s = beginSession(ctx, { dx: DIRS[args.dir].x, dy: DIRS[args.dir].y });
  // The first step is taken straight away; later ones look around first.
  if (s.moved && lookaround(ctx, s, run)) return none;
  const level = getLevel(ctx.state);
  const here = heroPos(ctx);
  const to: Pos = { x: here.x + s.dx, y: here.y + s.dy };
  const dir = DIR_LIST.find((d) => DIRS[d].x === s.dx && DIRS[d].y === s.dy);
  if (!dir) return none;
  // ref: src/hack.c domove_core(): a running hero does not attack a monster she can see (she
  // may still swap places with a pet)
  const there = monsterIdAt(ctx, to, level.id);
  const thereMon = there === null ? undefined : ctx.state.entities[String(there)];
  if (visibleMonsterAt(ctx, to) && !(thereMon && isSafemon(ctx, thereMon))) return none;
  const attacking = there !== null && !(thereMon && isSafemon(ctx, thereMon));
  const check = checkStep(level, cellRules(level, ctx.defs), here, dir);
  if (!attacking && check.ok && boulderStops(ctx, run, to)) return none;
  if (!attacking && !check.ok) {
    // ref: src/hack.c test_move(): no auto-open while running; orthogonally she bumps into the
    // door (blind, stunned, fumbling or clumsy: a move) or is told "That door is closed."
    const door = check.reason === 'bounds' ? undefined : terrainAt(ctx, to.x, to.y).door;
    if (door === 'closed' || door === 'locked') {
      const cost = doorBump(ctx, here, to);
      return { cost, interrupted: cost > 0 };
    }
    return none;
  }
  const move = ctx.defs.actions.find((a) => a.handles === 'move');
  if (!move) return none;
  const cost = move.perform(ctx, { type: 'move', dir });
  s.moved = true;
  let interrupted = false;
  if (attacking) interrupted = true;
  else if (run < 8) {
    // ref: src/hack.c domove_core(): running stops on a door or furniture (stairs)
    const now = heroPos(ctx);
    const t = terrainAt(ctx, now.x, now.y);
    if (t.door !== undefined || t.stairs !== undefined) interrupted = true;
  }
  if (interrupted) ctx.interrupt();
  return { cost, interrupted };
}

// ref: src/cmd.c do_rush(), do_run(), set_move_cmd(); src/hack.c domove_core(), lookaround()
const run: ActionDef = {
  id: 'nh:run',
  labelKey: 'action.run',
  handles: 'mod',
  offer(_ctx, target) {
    // Keyboard runs carry a direction; from touch the Actions menu asks for one.
    if (target.kind !== 'self') return [];
    return [{ action: { type: 'mod', action: 'nh:run' }, labelKey: 'action.run' }];
  },
  perform(ctx, action) {
    const args = parseArgs(action);
    if (!args) {
      const a = action.type === 'mod' ? (action.args as { dir?: unknown } | undefined) : undefined;
      // Only a missing direction asks; any other bad argument does nothing.
      if (a?.dir === undefined) {
        ctx.ask(
          {
            id: 'run-direction',
            kind: 'direction',
            key: 'run.direction',
            options: DIRECTION_OPTIONS,
          },
          'nh:run',
          null,
        );
      }
      return 0;
    }
    return runStep(ctx, args).cost;
  },
  // The engine clears the occupation before answer() and does not call `continues`, so a run
  // started from the prompt sets the occupation up and decides itself whether it goes on.
  answer(ctx, value: Json) {
    const dir = DIR_LIST.find((d) => d === value);
    if (!dir) return 0;
    const action: PlayerAction = { type: 'mod', action: 'nh:run', args: { dir, mode: 'rush' } };
    ctx.state.occupation = { action, data: null };
    const { cost, interrupted } = runStep(ctx, { dir, mode: 'rush' });
    if (cost <= 0 || interrupted || !run.continues?.(ctx, action)) ctx.state.occupation = null;
    return cost;
  },
  continues(ctx) {
    const s = sessionOf(ctx);
    if (!s) return false;
    return !disturbed(ctx, s);
  },
};

export const RUN_ACTIONS: readonly ActionDef[] = [run];
