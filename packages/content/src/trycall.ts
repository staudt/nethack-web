// Naming an object type after using it: "Call a bubbly potion:" when a use showed nothing that
// identified the type. ref: src/do.c trycall(); src/do_name.c docall(), docall_xname()
//
// The prompt asks for the type, not the object (the potion is usually used up before the
// answer): its data is the def id and its text the one-item name frozen when it was asked.
// call.ts's `nh:call` answer stores the name (C's oc_uname) as #call does. This module does not
// import call.ts (call.ts imports perception, the shops and the priests; potion.ts, read.ts and
// muse.ts call in here), it names the handler by id.
//
// Unlike C, a trycall() while another prompt is pending (or after the game ended) asks nothing:
// the port keeps one pending prompt (DEVIATIONS "Naming a type after use").
import type { Ctx, Entity, GameState, Msg } from '@nh/core';
import { PL_PSIZ } from './artistate';
import { isKnown } from './o_init';
import { xnameOf } from './objnam';

/** The prompt id (the soak bot answers it like any text prompt). */
export const CALL_TYPE_PROMPT = 'call-type';

/** The type's called name (oc_uname), or undefined. Read-only. */
function calledOf(state: Readonly<GameState>, def: string): string | undefined {
  const nh = state.modData['nh'] as { called?: Record<string, string> } | undefined;
  return nh?.called?.[def];
}

/**
 * The name as for one plain object of the type: one item, no BUC, not diluted, not poisoned.
 * ref: src/do_name.c docall_xname() (the other fixups concern types that are never callable here)
 */
function docallXname(ctx: Ctx, obj: Entity): Msg {
  const it = obj.c.item;
  if (!it) return xnameOf(ctx.state, ctx.defs, obj);
  const { erosion: _diluted, ...rest } = it;
  const potion = ctx.defs.object(obj.def).class === 'potion';
  const one = { ...(potion ? rest : it), quantity: 1, buc: 'uncursed' as const };
  return xnameOf(ctx.state, ctx.defs, { ...obj, c: { ...obj.c, item: one } }, { noPoison: true });
}

/**
 * Asks "Call a <one-item name>:" for the object's type (C's docall(), reached only through
 * trycall() here). `fromSink`: drinksink()'s potion, "Call a stream of bubbly fluid:".
 * ref: src/do_name.c docall()
 */
function docall(ctx: Ctx, obj: Entity, fromSink: boolean): void {
  // the port keeps one prompt at a time
  if (ctx.state.pendingPrompt !== null || ctx.state.gameOver) return;
  const app = ctx.state.appearances[obj.def];
  const sink = fromSink && ctx.defs.object(obj.def).class === 'potion' && app !== undefined;
  ctx.ask(
    {
      id: CALL_TYPE_PROMPT,
      kind: 'text',
      key: sink ? 'call.prompt.sink' : 'call.prompt',
      params: sink ? { descr: { key: `dip.descr.${app}` } } : { item: docallXname(ctx, obj) },
      maxLength: PL_PSIZ,
    },
    'nh:call',
    { type: obj.def },
  );
}

/**
 * Asks her to call the object's type unless it is identified or already called (every object is
 * `dknown` in the port; a caller that knows otherwise does not call this).
 * ref: src/do.c trycall()
 */
export function trycall(ctx: Ctx, obj: Entity, fromSink = false): void {
  if (!isKnown(ctx.state, ctx.defs, obj.def) && calledOf(ctx.state, obj.def) === undefined)
    docall(ctx, obj, fromSink);
}
