// Putting a saddle on a monster and taking one off: applying a saddle (or "Saddle the horse" on a
// monster next to her) and "Remove the saddle" (#loot next to a saddled monster).
// ref: src/steed.c use_saddle(); src/pickup.c doloot_core() (the adjacent monster), loot_mon(),
// u_handsy()
//
// Above steed.ts (maybewakesteed()); apply.ts asks it for an applied saddle.
import {
  DIRS,
  DIR_LIST,
  NORMAL_SPEED,
  getLevel,
  getPlayer,
  inBounds,
  inventoryOf,
  type ActionDef,
  type Ctx,
  type DefId,
  type Dir,
  type Entity,
  type Json,
  type Msg,
  type Offer,
  type Pos,
} from '@nh/core';
import { canSaddle, putSaddleOnMon } from './saddle';
import { maybewakesteed, saddledMonsterAt } from './steed';
import { isSteed } from './steedstate';
import { removeFromInventory, wornSaddle } from './items';
import { canSpotMon, monNam } from './perception';
import { mAt } from './wormstate';
import { uswallow } from './engulfstate';
import { uinwater } from './uwater';
import { touchPetrifies } from './stonestate';
import { instapetrify } from './stonetouch';
import { AMOROUS_DEMON, genderedDef } from './gender';
import { exercise } from './exercise';
import { isMinion } from './emin';
import { eshkOf } from './eshk';
import { epriOf } from './epri';
import { isGuard } from './vaultstate';
import { isWiz } from './wizstate';
import { P, hasProp, wornIn } from './props';
import { roleIs } from './urole';
import { P_BASIC, P_EXPERT, P_SKILLED, skillLevel } from './skills';
import { objdescrIs } from './bottle';
import { heroForm } from './upoly';
import { nohands, nolimbs } from './mondata';
import { freehand } from './pray';
import { checkCapacity } from './magic';
import { holdAnotherObject } from './wish';
import { doname, xnameOf } from './objnam';
import { rawDir } from './stethoscope';
import { ZAP_DIRECTIONS } from './zap';

export const SADDLE: DefId = 'nh:saddle';
/** The "Saddle the horse" action (not 'nh:saddle': that is the object's id, one namespace). */
export const SADDLE_ID: DefId = 'nh:put_saddle';
export const UNSADDLE_ID: DefId = 'nh:unsaddle';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const hero = (ctx: Pick<Ctx, 'state'>): Entity => getPlayer(ctx.state);

/**
 * She has a hand to do it with: "You have no hands!" in a handless form, "You have no free
 * hand." with a welded two-hander. ref: src/pickup.c u_handsy()
 */
function uHandsy(ctx: Ctx): boolean {
  const form = heroForm(ctx);
  if (form && nohands(form)) {
    say(ctx, 'saddle.no_hands');
    return false;
  }
  if (!freehand(ctx)) {
    say(ctx, 'loot.no_free_hand');
    return false;
  }
  return true;
}

/** The data of the saddle's direction question. */
export const isSaddleData = (data: Json): data is { saddle: number } =>
  data !== null &&
  typeof data === 'object' &&
  !Array.isArray(data) &&
  typeof data['saddle'] === 'number';

/**
 * Applying a saddle: a hand to do it with, then "Never mind." when swallowed or under water, else
 * "In what direction?". ref: src/steed.c use_saddle()
 */
export function useSaddle(ctx: Ctx, obj: Entity, handler: DefId): number {
  if (!uHandsy(ctx)) return 0;
  // Select an animal
  if (uswallow(ctx) !== null || uinwater(ctx)) {
    say(ctx, 'saddle.never_mind');
    return 0;
  }
  ctx.ask(
    {
      id: 'saddle-direction',
      kind: 'direction',
      key: 'zap.direction',
      options: [...ZAP_DIRECTIONS],
    },
    handler,
    { saddle: obj.id },
  );
  return 0;
}

/** The applied saddle's direction (getdir()): no direction is "Never mind.". */
export function answerSaddle(ctx: Ctx, value: Json, data: Json): number {
  if (!isSaddleData(data)) return 0;
  const obj = ctx.state.entities[String(data.saddle)];
  if (!obj?.c.item || obj.c.item.carriedBy !== ctx.state.playerId) return 0;
  const dir = rawDir(value);
  if (dir === undefined) {
    say(ctx, 'saddle.never_mind');
    return 0;
  }
  return saddleToward(ctx, obj, dir);
}

/** P_SKILL(P_RIDING)'s term: -20 restricted or unskilled, 0 basic, +15 skilled, +30 expert. */
function ridingTerm(ctx: Ctx): number {
  const lv = skillLevel(ctx, 'riding');
  return lv === P_BASIC ? 0 : lv === P_SKILLED ? 15 : lv >= P_EXPERT ? 30 : -20;
}

/**
 * Her chance in 100 of saddling the monster: Dex + Cha / 2 + 2 x tameness, plus her level x 20
 * for a tame one (x 5, and 10 x its level less, for any other), +20 for a Knight, the riding
 * skill's term, -20 when confused, fumbling or slippery-fingered (else +10 for gloves that look
 * like riding gloves, or boots that look like riding boots), -50 for a cursed saddle.
 * ref: src/steed.c use_saddle() "Calculate your chance"
 */
export function saddleChance(ctx: Ctx, mon: Entity, saddle: Entity): number {
  const h = hero(ctx);
  const m = mon.c.monster;
  const tame = m?.tame ?? 0;
  const a = h.c.attributes;
  let chance = (a?.dex ?? 10) + Math.trunc((a?.cha ?? 10) / 2) + 2 * tame;
  chance += (h.c.experience?.level ?? 1) * (tame ? 20 : 5);
  if (!tame) chance -= 10 * (m?.level ?? 0);
  if (roleIs(ctx.state, 'knight')) chance += 20;
  chance += ridingTerm(ctx);
  const uarmg = wornIn(ctx.state, h.id, 'gloves');
  const uarmf = wornIn(ctx.state, h.id, 'boots');
  if (hasProp(h, P.CONFUSION) || hasProp(h, P.FUMBLING) || hasProp(h, P.GLIB)) chance -= 20;
  // Bonus for wearing "riding" (but not fumbling) gloves ... or for "riding boots"
  else if (uarmg && objdescrIs(ctx.state, uarmg.def, 'nh:riding_gloves')) chance += 10;
  else if (uarmf && objdescrIs(ctx.state, uarmf.def, 'nh:riding_boots')) chance += 10;
  if (saddle.c.item?.buc === 'cursed') chance -= 50;
  return chance;
}

/**
 * The saddle applied toward `dir`: herself, up or down "Saddle yourself?  Very funny..." (no
 * time); nobody she can spot there "I see nobody there."; a saddled monster "The saddled pony
 * doesn't need another one."; touching a cockatrice bare-handed ("attempting to saddle a
 * cockatrice"); an amorous demon "Shame on you!" (Wis abused); a minion, shopkeeper, priest,
 * guard or the Wizard "I think the Angel would mind."; "You can't saddle such a creature."; else
 * the steed wakes (maybewakesteed()) and rn2(100) < saddleChance() puts it on ("You put the
 * saddle on the pony."), or "The pony resists!". Everything but the joke takes a turn.
 * ref: src/steed.c use_saddle()
 */
export function saddleToward(ctx: Ctx, obj: Entity, dir: Dir | 'self' | 'up' | 'down'): number {
  if (dir === 'self' || dir === 'up' || dir === 'down') {
    say(ctx, 'saddle.yourself');
    return 0;
  }
  const hp = hero(ctx).c.pos;
  if (!hp) return 0;
  const level = getLevel(ctx.state, hp.level);
  const x = hp.x + DIRS[dir].x;
  const y = hp.y + DIRS[dir].y;
  const mtmp = inBounds(level, x, y) ? mAt(ctx.state, level.id, x, y) : null;
  if (!mtmp || !canSpotMon(ctx, mtmp)) {
    say(ctx, 'steed.nobody_there');
    return NORMAL_SPEED;
  }
  // Is this a valid monster?
  if (wornSaddle(ctx.state, mtmp.id)) {
    say(ctx, 'saddle.another', { mon: monNam(ctx, mtmp) });
    return NORMAL_SPEED;
  }
  const ptr = ctx.defs.monster(mtmp.def);
  const h = hero(ctx);
  if (touchPetrifies(ptr) && !wornIn(ctx.state, h.id, 'gloves') && !hasProp(h, P.STONE_RES)) {
    say(ctx, 'steed.touch', { mon: monNam(ctx, mtmp) });
    // (instapetrify() turns a golem form into a stone golem: poly_when_stoned())
    instapetrify(ctx, `@killer.ston.saddling.${genderedDef(ctx, mtmp)}`);
    if (ctx.state.gameOver) return NORMAL_SPEED;
  }
  if (mtmp.def === AMOROUS_DEMON) {
    say(ctx, 'saddle.shame');
    exercise(ctx, 'wis', false);
    return NORMAL_SPEED;
  }
  if (
    isMinion(ctx.state, mtmp.id) ||
    eshkOf(ctx, mtmp.id) !== null ||
    epriOf(ctx, mtmp.id) !== null ||
    isGuard(ctx.state, mtmp.id) ||
    isWiz(ctx, mtmp.id)
  ) {
    say(ctx, 'steed.would_mind', { mon: monNam(ctx, mtmp) });
    return NORMAL_SPEED;
  }
  if (!canSaddle(ptr)) {
    say(ctx, 'saddle.cant');
    return NORMAL_SPEED;
  }
  const chance = saddleChance(ctx, mtmp, obj);
  // [intended] steed becomes alert if possible
  maybewakesteed(ctx, mtmp);
  // Make the attempt
  if (ctx.rng.rn2(100) < chance) {
    say(ctx, 'saddle.put_on', { mon: monNam(ctx, mtmp) });
    removeFromInventory(ctx, obj.id); // (remove_worn_item(): a saddle is never worn by her)
    putSaddleOnMon(ctx, obj.id, mtmp.id);
  } else say(ctx, 'steed.resists', { mon: monNam(ctx, mtmp) });
  return NORMAL_SPEED;
}

/** The direction from her to an adjacent cell, or null. */
function adjacentDir(ctx: Ctx, pos: Pos): Dir | null {
  const hp = hero(ctx).c.pos;
  if (!hp) return null;
  return DIR_LIST.find((d) => DIRS[d].x === pos.x - hp.x && DIRS[d].y === pos.y - hp.y) ?? null;
}

/** Her first saddle (in id order), or null. */
const carriedSaddle = (ctx: Pick<Ctx, 'state'>): Entity | null =>
  inventoryOf(ctx.state, ctx.state.playerId).find((o) => o.def === SADDLE) ?? null;

const dirArg = (raw: unknown): Dir | null => DIR_LIST.find((d) => d === raw) ?? null;

/**
 * "Saddle the horse" on a monster she sees next to her that wears no saddle, while she carries a
 * saddle (m28 Q4): the saddle applied in that direction. Applying the saddle itself asks for the
 * direction (apply.ts).
 */
const saddleAction: ActionDef = {
  id: SADDLE_ID,
  labelKey: 'action.nh:put_saddle',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    if (target.kind !== 'cell') return [];
    const saddle = carriedSaddle(ctx);
    const dir = saddle ? adjacentDir(ctx, target.pos) : null;
    if (!saddle || !dir) return [];
    const seen = ctx.query.describe(target.pos).entities.find((e) => ctx.defs.isMonster(e.def));
    if (!seen || wornSaddle(ctx.state, seen.id)) return [];
    return [
      {
        action: { type: 'mod', action: SADDLE_ID, args: { dir, item: saddle.id } },
        labelKey: 'action.nh:saddle_mon',
        params: { target: `@${seen.def}` },
      },
    ];
  },
  perform(ctx, action) {
    if (action.type !== 'mod') return 0;
    const args = action.args as { dir?: unknown; item?: unknown } | undefined;
    const id = args?.item;
    const obj = typeof id === 'number' ? ctx.state.entities[String(id)] : undefined;
    const dir = dirArg(args?.dir);
    if (!obj?.c.item || obj.c.item.carriedBy !== ctx.state.playerId || obj.def !== SADDLE || !dir)
      return 0;
    if (!uHandsy(ctx)) return 0;
    if (uswallow(ctx) !== null || uinwater(ctx)) {
      say(ctx, 'saddle.never_mind');
      return 0;
    }
    return saddleToward(ctx, obj, dir);
  },
};

/**
 * Taking the saddle off the monster (not her steed): no limbs "You can't do that without
 * limbs." (no time); a cursed saddle "You can't.  The saddle seems to be stuck to the pony." (a
 * turn); else "You take the saddle off of the pony." and she holds it ("You drop the saddle!"
 * when she cannot), rnd(3) time. Returns the time passed (0 when nothing was done).
 * C's question ("Do you want to remove the saddle from the pony?") is the offer here.
 * ref: src/pickup.c loot_mon()
 */
export function lootMon(ctx: Ctx, mtmp: Entity): number {
  if (isSteed(ctx.state, mtmp.id)) return 0;
  const otmp = wornSaddle(ctx.state, mtmp.id);
  if (!otmp?.c.item) return 0;
  const form = heroForm(ctx);
  if (form && nolimbs(form)) {
    say(ctx, 'saddle.no_limbs'); // not body_part(HAND)
    return 0;
  }
  const name = monNam(ctx, mtmp, { suppressSaddle: true });
  if (otmp.c.item.buc === 'cursed') {
    say(ctx, 'saddle.stuck', { mon: name });
    return 1; // the attempt costs you time
  }
  removeFromInventory(ctx, otmp.id); // extract_from_minvent()
  say(ctx, 'saddle.take_off', {
    item: xnameOf(ctx.state, ctx.defs, otmp), // thesimpleoname()
    mon: monNam(ctx, mtmp),
  });
  holdAnotherObject(ctx, otmp.id, {
    key: 'saddle.drop',
    params: { item: doname(ctx.state, ctx.defs, otmp) },
  });
  return ctx.rng.rnd(3);
}

/**
 * "Remove the saddle" on a saddled monster she sees next to her, not her steed (m28 Q4): #loot
 * toward it. Carrying too much stops her first ("You can't do that while carrying so much
 * stuff."), a handless form ("You have no hands!"), and confusion half the time ("Being
 * confused, you find nothing to loot.", a turn). Confused or stunned, choosing the direction
 * always costs a turn. When nothing came of it: "You don't find anything (else) there to loot.".
 * ref: src/pickup.c doloot_core() (lootmon), loot_mon()
 */
const unsaddleAction: ActionDef = {
  id: UNSADDLE_ID,
  labelKey: 'action.nh:unsaddle',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    if (target.kind !== 'cell') return [];
    const dir = adjacentDir(ctx, target.pos);
    const seen = dir ? saddledMonsterAt(ctx, target.pos) : null;
    if (!dir || !seen || isSteed(ctx.state, seen.id)) return [];
    return [
      {
        action: { type: 'mod', action: UNSADDLE_ID, args: { dir } },
        labelKey: 'action.nh:unsaddle',
        params: { target: `@${seen.shown}` },
      },
    ];
  },
  perform(ctx, action) {
    if (action.type !== 'mod') return 0;
    const dir = dirArg((action.args as { dir?: unknown } | undefined)?.dir);
    if (!dir) return 0;
    if (checkCapacity(ctx)) return 0;
    const form = heroForm(ctx);
    if (form && nohands(form)) {
      say(ctx, 'saddle.no_hands');
      return 0;
    }
    const h = hero(ctx);
    if (hasProp(h, P.CONFUSION)) {
      ctx.rng.rn2(6); // rn2(6) && reverse_loot(): not ported, it never applies
      if (ctx.rng.rn2(2)) {
        say(ctx, 'loot.confused');
        return NORMAL_SPEED; // costs a turn
      }
    }
    const hp = h.c.pos;
    if (!hp) return 0;
    const level = getLevel(ctx.state, hp.level);
    const x = hp.x + DIRS[dir].x;
    const y = hp.y + DIRS[dir].y;
    const mtmp = inBounds(level, x, y) ? mAt(ctx.state, level.id, x, y) : null;
    const inquiry =
      mtmp !== null && !isSteed(ctx.state, mtmp.id) && !!wornSaddle(ctx.state, mtmp.id);
    let timepassed = mtmp ? lootMon(ctx, mtmp) : 0;
    const looted = timepassed > 0;
    // always use a turn when choosing a direction is impaired
    if (hasProp(h, P.CONFUSION) || hasProp(h, P.STUNNED)) timepassed = 1;
    if (!looted) say(ctx, inquiry ? 'loot.nothing_else_there' : 'loot.nothing_there');
    return timepassed ? NORMAL_SPEED : 0;
  },
};

export const SADDLE_ACTIONS: readonly ActionDef[] = [saddleAction, unsaddleAction];
