// Applying a grappling hook at a spot in reach (#apply): it snags an object there, pulls in a
// small monster or hits one, yanks her toward the spot, or hooks herself.
// ref: src/apply.c grapple_range(), can_grapple_location(), display_grapple_positions(),
// use_grapple()
//
// Like a polearm (pole.ts): an unwielded hook is wielded first ("cast") and applied on the next
// move; the spot is the port's position prompt; a Skilled or better hero picks the target from
// C's "Aim for what?" menu. The monster hit is dothrow.ts thitmonst()'s HMON_APPLIED path; the
// object is snagged through itemactions.ts snagObject() (pickup_object(), with the shop's
// remote_burglary()). Not ported: the trap target (C's own FIXME: nothing happens).
import {
  NORMAL_SPEED,
  cellIndex,
  getLevel,
  getPlayer,
  inBounds,
  inventoryOf,
  isVisible,
  itemsAt,
  type ActionDef,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Json,
  type Level,
  type Msg,
  type Pos,
} from '@nh/core';
import { spoteffects } from './actions';
import { couldseeAt } from './apparxy';
import { checkCaitiff } from './combat';
import { thitmonst } from './dothrow';
import { isSwallowed } from './engulfstate';
import { uWipeEngr } from './engr';
import { mnextoPos } from './generation';
import { askPosition, positionAnswer } from './getpos';
import { setUndetected } from './hidestate';
import { losehp } from './hp';
import { hurtle } from './hurtle';
import { snagObject, wieldTool } from './itemactions';
import { isPool } from './liquid';
import { isBig, strongmonst, verysmall } from './mondata';
import { attackChecksUnseen } from './peaceful';
import { monNam } from './perception';
import { maybeHalfPhys } from './props';
import { P_BASIC, P_SKILLED, skillLevel } from './skills';
import { T, surfaceKey, terrainIdAt } from './terrain';
import { rlocTo } from './trap';
import { uTwoweap } from './wield';
import { mAt } from './wormstate';

export const GRAPPLE_ID: DefId = 'nh:grapple';
export const GRAPPLING_HOOK: DefId = 'nh:grappling_hook';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

function heroPos(ctx: Pick<Ctx, 'state'>): { level: string; x: number; y: number } {
  const p = getPlayer(ctx.state).c.pos;
  if (!p) throw new Error('Player has no position');
  return p;
}

const uwep = (ctx: Pick<Ctx, 'state'>): Entity | null =>
  inventoryOf(ctx.state, ctx.state.playerId).find((o) => o.c.item?.equipped === 'weapon') ?? null;

/** P_SKILL(uwep_skill_type()): two-weapon combat with two, else the wielded hook's flail skill. */
function grappleSkill(ctx: Ctx): number {
  if (uTwoweap(ctx.state)) return skillLevel(ctx, 'two_weapon');
  const w = uwep(ctx);
  const skill = w ? ctx.defs.object(w.def).weapon?.skill : undefined;
  return skill ? skillLevel(ctx, skill) : 0;
}

/** 4 up to Basic, 5 at Skilled, 8 at Expert (squared distance). ref: src/apply.c grapple_range() */
function grappleRange(ctx: Ctx): number {
  const lev = grappleSkill(ctx);
  return lev <= P_BASIC ? 4 : lev === P_SKILLED ? 5 : 8;
}

const distu = (ctx: Pick<Ctx, 'state'>, x: number, y: number): number => {
  const u = heroPos(ctx);
  return (x - u.x) ** 2 + (y - u.y) ** 2;
};

const canseeAt = (ctx: Pick<Ctx, 'state'>, level: Level, x: number, y: number): boolean =>
  inBounds(level, x, y) && isVisible(ctx.state, cellIndex(level, x, y));

/** ref: src/apply.c can_grapple_location() */
const canGrappleLocation = (ctx: Ctx, level: Level, x: number, y: number): boolean =>
  canseeAt(ctx, level, x, y) && distu(ctx, x, y) <= grappleRange(ctx);

/** The cells the cursor highlights. ref: src/apply.c display_grapple_positions() */
export function validGrapplePositions(ctx: Ctx): Pos[] {
  const level = getLevel(ctx.state);
  const u = heroPos(ctx);
  const out: Pos[] = [];
  for (let dx = -3; dx <= 3; dx++)
    for (let dy = -3; dy <= 3; dy++) {
      const x = u.x + dx;
      const y = u.y + dy;
      if ((dx || dy) && canGrappleLocation(ctx, level, x, y)) out.push({ x, y });
    }
  return out;
}

interface GrappleData {
  item: EntityId;
  /** the "Aim for what?" menu's spot */
  aim?: { x: number; y: number };
}

/**
 * Applies the grappling hook `obj`: refused while swallowed; an unwielded one is wielded first
 * ("cast": the move is spent, the spot is asked on the next); then "Where do you want to hit?"
 * with the cells in reach highlighted. Returns the energy used (0 while the prompt is up).
 * ref: src/apply.c use_grapple() up to getpos()
 */
export function useGrapple(ctx: Ctx, obj: Entity): number {
  if (isSwallowed(ctx)) {
    say(ctx, 'pole.no_room');
    return 0;
  }
  if (uwep(ctx)?.id !== obj.id) {
    // "cast": grappling hook evolved from slash'em's fishing pole
    if (!wieldTool(ctx, obj, 'cast')) return 0;
    ctx.state.occupation = {
      action: { type: 'mod', action: GRAPPLE_ID, args: { item: obj.id } },
      data: null,
    };
    return NORMAL_SPEED;
  }
  const u = heroPos(ctx);
  const data: GrappleData = { item: obj.id };
  askPosition(ctx, 'pole.where', GRAPPLE_ID, data as unknown as Json, {
    id: 'grapple-spot',
    start: { x: u.x, y: u.y },
    valid: validGrapplePositions(ctx),
  });
  return 0;
}

/**
 * The cast at `cc`: "Too far!", an unseen spot ("You won't hit anything if you can't see that
 * spot.") or one she could not see ("You can't reach that spot from here.") cost nothing. Then
 * the target: `rn2(5)` (0 a trap, 1 an object, 2 a monster, 3 the surface, 4 herself), or for a
 * Skilled hero the "Aim for what?" menu (her pick holds unless `rn2(2)` fails, `rn2(20)` at
 * Expert; else `rn2(4)`). ref: src/apply.c use_grapple() after getpos()
 */
function grappleAt(ctx: Ctx, obj: Entity, cc: Pos): number {
  const level = getLevel(ctx.state);
  if (distu(ctx, cc.x, cc.y) > grappleRange(ctx)) {
    say(ctx, 'pole.too_far');
    return 0;
  } else if (!canseeAt(ctx, level, cc.x, cc.y)) {
    say(ctx, 'pole.cant_see');
    return 0;
  } else if (!couldseeAt(ctx, cc.x, cc.y)) {
    // Eyes of the Overworld
    say(ctx, 'pole.cant_reach');
    return 0;
  }
  // What do you want to hit?
  const tohit = ctx.rng.rn2(5);
  if (grappleSkill(ctx) >= P_SKILLED) {
    const surface = surfaceKey(ctx, level, cc.x, cc.y);
    const data: GrappleData = { item: obj.id, aim: { x: cc.x, y: cc.y } };
    ctx.ask(
      {
        id: 'grapple-aim',
        kind: 'menu',
        key: 'grapple.aim',
        cancellable: true,
        options: [
          { value: 1, key: 'grapple.aim.object', params: { surface } },
          { value: 2, key: 'grapple.aim.monster' },
          { value: 3, key: 'grapple.aim.surface', params: { surface } },
        ],
      },
      GRAPPLE_ID,
      data as unknown as Json,
    );
    return 0;
  }
  return grappleHit(ctx, obj, cc, tohit);
}

/**
 * What the hook hits: an object there is snagged ("You snag an object from the floor!"); a very
 * small monster is pulled in next to her 1 time in 4 ("You pull in the newt!"), a monster that is
 * neither big nor strong (or 3 times in 4 one that is) is hit (thitmonst(), applied), else she is
 * yanked as at the surface; the surface yanks her a square toward it ("You are yanked toward the
 * floor!": hurtle(), spoteffects()) unless it is air or water ("The hook slices through the
 * water."); an Unskilled or Basic hero aiming at herself "hook[s] yourself!" for
 * `rn1(10, 10)`. Anything else: "Nothing happens.". It takes the move; an engraving at her feet
 * may be scuffed first. ref: src/apply.c use_grapple()
 */
function grappleHit(ctx: Ctx, obj: Entity, cc: Pos, tohit: number): number {
  const level = getLevel(ctx.state);
  // possibly scuff engraving at your feet; any engraving at the target location is unaffected
  if (tohit === 2 || !ctx.rng.rn2(2)) uWipeEngr(ctx, ctx.rng.rnd(2));
  let surfaceHit = tohit === 3;
  if (tohit === 1) {
    const otmp = itemsAt(ctx.defs, ctx.state, level.id, cc.x, cc.y)[0];
    if (otmp) {
      say(ctx, 'grapple.snag', { surface: surfaceKey(ctx, level, cc.x, cc.y) });
      snagObject(ctx, otmp); // if pickup fails, leave it alone
      return NORMAL_SPEED;
    }
  } else if (tohit === 2) {
    const mon = mAt(ctx.state, level.id, cc.x, cc.y);
    if (mon?.c.monster) {
      const mdef = ctx.defs.monster(mon.def);
      const u = heroPos(ctx);
      const to = verysmall(mdef) && !ctx.rng.rn2(4) ? mnextoPos(ctx, level, null, u) : null;
      if (to) {
        attackChecksUnseen(ctx, mon, cc.x, cc.y); // attack_checks() without flags.confirm
        checkCaitiff(ctx, mon); // despite fact there's no damage
        say(ctx, 'grapple.pull_in', { mon: monNam(ctx, mon) });
        setUndetected(ctx, mon.id, false);
        rlocTo(ctx, mon, to.x, to.y, false);
        return NORMAL_SPEED;
      } else if ((!isBig(mdef) && !strongmonst(mdef)) || ctx.rng.rn2(4)) {
        attackChecksUnseen(ctx, mon, cc.x, cc.y);
        thitmonst(ctx, mon.id, obj.id, { i: 1, n: 1 }, true, cc);
        return NORMAL_SPEED;
      }
      surfaceHit = true; // FALLTHROUGH
    }
  }
  if (surfaceHit) {
    const surface = surfaceKey(ctx, level, cc.x, cc.y);
    const t = terrainIdAt(level, cc.x, cc.y);
    if (t === T.air || t === T.cloud || isPool(ctx, level, cc.x, cc.y)) {
      say(ctx, 'grapple.slices', { surface });
    } else {
      say(ctx, 'grapple.yanked', { surface });
      const from = heroPos(ctx);
      const was = { x: from.x, y: from.y };
      hurtle(ctx, Math.sign(cc.x - from.x), Math.sign(cc.y - from.y), 1, false);
      if (!ctx.state.gameOver) spoteffects(ctx, was);
    }
    return NORMAL_SPEED;
  }
  if (tohit === 4 && grappleSkill(ctx) <= P_BASIC) {
    // yourself (oops!)
    say(ctx, 'grapple.hook_yourself');
    losehp(ctx, maybeHalfPhys(ctx.state, ctx.rng.rn2(10) + 10), '@killer.grappling_hook');
    return NORMAL_SPEED;
  }
  say(ctx, 'grapple.nothing');
  return NORMAL_SPEED;
}

/** The hero's item `id` if it is a grappling hook she carries. */
function heroHook(ctx: Ctx, id: unknown): Entity | null {
  if (typeof id !== 'number') return null;
  const e = ctx.state.entities[String(id)];
  return e?.c.item?.carriedBy === ctx.state.playerId && e.def === GRAPPLING_HOOK ? e : null;
}

/**
 * `nh:grapple`: the second move of applying an unwielded hook, the spot prompt's answer and the
 * "Aim for what?" menu's. Offered through Apply, never on its own.
 */
export const grappleAction: ActionDef = {
  id: GRAPPLE_ID,
  labelKey: 'action.nh:apply',
  handles: 'mod',
  offer: () => [],
  perform(ctx, action) {
    if (action.type !== 'mod') return 0;
    const obj = heroHook(ctx, (action.args as { item?: unknown } | undefined)?.item);
    return obj ? useGrapple(ctx, obj) : 0;
  },
  answer(ctx, value, raw) {
    const data = raw as unknown as GrappleData;
    const obj = heroHook(ctx, data.item);
    if (!obj || uwep(ctx)?.id !== obj.id) return 0;
    if (data.aim) {
      // `tohit = rn2(4)`, then her pick holds unless the skill roll fails
      let tohit = ctx.rng.rn2(4);
      const pick = typeof value === 'number' && value >= 1 && value <= 3 ? value : null;
      if (pick !== null && ctx.rng.rn2(grappleSkill(ctx) > P_SKILLED ? 20 : 2)) tohit = pick;
      return grappleHit(ctx, obj, data.aim, tohit);
    }
    const cc = positionAnswer(value);
    if (!cc) return 0; // ESC
    return grappleAt(ctx, obj, cc);
  },
};
