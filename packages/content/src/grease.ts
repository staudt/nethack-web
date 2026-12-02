// Applying a can of grease: a thick layer of grease on one of her objects, or on her fingers
// (slippery fingers, Glib). The grease itself (an object's flag) is greasestate.ts'.
// ref: src/apply.c use_grease(), grease_ok()
//
// The can asks "What do you want to grease?" with a menu of her fingers ('-', getobj()'s
// hands_obj) and her objects but coins and armor covered by other armor; apply.ts offers the can
// and passes the answer here.
import {
  NORMAL_SPEED,
  getPlayer,
  inventoryOf,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Json,
  type Msg,
  type PromptOption,
} from '@nh/core';
import { coveringOf, inaccessible } from './dip';
import { fingersOrGloves, glibTimeout, isGlib, makeGlib } from './glib';
import { CAN_OF_GREASE, setGreased } from './greasestate';
import { dropx, invOption } from './itemactions';
import { nohands } from './mondata';
import { consumeObjCharge } from './music';
import { xnameOf } from './objnam';
import { P, hasProp } from './props';
import { yname } from './twoweapon';
import { heroForm } from './upoly';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/** The can's menu in progress (the prompt's data). */
interface GreaseData {
  grease: EntityId;
}

/** Whether the prompt data is the can's. */
export const isGreaseData = (data: Json): boolean =>
  typeof data === 'object' &&
  data !== null &&
  typeof (data as { grease?: unknown }).grease === 'number';

const heroItem = (ctx: Pick<Ctx, 'state'>, id: unknown): Entity | null => {
  if (typeof id !== 'number') return null;
  const e = ctx.state.entities[String(id)];
  return e?.c.item?.carriedBy === ctx.state.playerId ? e : null;
};

/** "The can of grease slips from your fingers." and it is dropped. */
function slips(ctx: Ctx, can: Entity): void {
  say(ctx, 'glib.marker_slips', {
    item: xnameOf(ctx.state, ctx.defs, can),
    fingers: fingersOrGloves(ctx, false),
  });
  dropx(ctx, can);
}

/**
 * Whether the can's menu lists `obj`: not coins, not armor she would have to take something
 * off to reach. ref: grease_ok() (GETOBJ_EXCLUDE, GETOBJ_EXCLUDE_INACCESS)
 */
const greaseOk = (ctx: Ctx, obj: Entity): boolean =>
  ctx.defs.object(obj.def).class !== 'coin' && coveringOf(ctx, obj).length === 0;

/**
 * Applying a can of grease. With slippery fingers it slips from them; empty, "The can of grease
 * is empty." ("seems to be empty" while its charges are unknown); cursed or while fumbling, half
 * the time a charge is lost as it slips from her fingers. Otherwise it asks what to grease
 * (returning 0: the answer takes the move). ref: src/apply.c use_grease()
 */
export function useGrease(ctx: Ctx, can: Entity, handler: DefId): number {
  const it = can.c.item;
  if (!it) return 0;
  if (isGlib(ctx.state)) {
    slips(ctx, can);
    return NORMAL_SPEED;
  }
  if (it.spe <= 0) {
    say(ctx, it.known.spe ? 'grease.empty' : 'grease.seems_empty', {
      item: xnameOf(ctx.state, ctx.defs, can),
    });
    return NORMAL_SPEED;
  }
  if ((it.buc === 'cursed' || hasProp(getPlayer(ctx.state), P.FUMBLING)) && !ctx.rng.rn2(2)) {
    consumeObjCharge(ctx, can);
    slips(ctx, can);
    return NORMAL_SPEED;
  }
  const options: PromptOption[] = [
    { value: 'fingers', key: 'grease.menu_fingers', letter: '-' },
    ...inventoryOf(ctx.state, ctx.state.playerId)
      .filter((e) => greaseOk(ctx, e))
      .map((e) => invOption(ctx, e)),
  ];
  ctx.ask(
    { id: 'grease-what', kind: 'menu', key: 'grease.what', cancellable: true, options },
    handler,
    { grease: can.id } satisfies GreaseData as unknown as Json,
  );
  return 0;
}

/**
 * The answer to the can's menu: "You cover your cloak with a thick layer of grease." (a cursed
 * can gets some on her fingers too: Glib for 10..15 more turns), or "You coat your fingers with
 * grease." (5..15 more turns). A charge is used either way; a cancel takes no time.
 * ref: src/apply.c use_grease()
 */
export function answerGrease(ctx: Ctx, value: Json, data: Json): number {
  if (!isGreaseData(data)) return 0;
  const can = heroItem(ctx, (data as unknown as GreaseData).grease);
  if (!can?.c.item || can.def !== CAN_OF_GREASE || can.c.item.spe <= 0) return 0;
  const otmp = value === 'fingers' ? null : heroItem(ctx, value);
  if (value !== 'fingers' && !otmp) return 0;
  if (otmp && inaccessible(ctx, otmp, 'grease')) return 0;
  consumeObjCharge(ctx, can);
  const oldglib = glibTimeout(ctx.state);
  if (otmp) {
    say(ctx, 'grease.cover', { item: yname(ctx, otmp) });
    setGreased(ctx, otmp.id, true);
    const form = heroForm(ctx);
    if (can.c.item.buc === 'cursed' && !(form && nohands(form))) {
      makeGlib(ctx, oldglib + ctx.rng.rn2(6) + 10); // + 10..15
      say(ctx, 'grease.gets_on', { fingers: fingersOrGloves(ctx, true) });
    }
  } else {
    makeGlib(ctx, oldglib + ctx.rng.rn2(11) + 5); // + 5..15
    say(ctx, 'grease.coat', { fingers: fingersOrGloves(ctx, true) });
  }
  return NORMAL_SPEED;
}
