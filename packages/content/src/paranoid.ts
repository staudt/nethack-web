// m33: paranoid_query(): a y/n question that a paranoid_confirmation bit turns into a typed
// "yes" (and, with the Confirm bit, a "no" too: anything else asks again, at most six times).
// The typed form is answered here and handed on to the question's own handler as true or false,
// so every caller keeps its yes/no answer(). ref: src/cmd.c paranoid_ynq(), paranoid_query()
import type { ActionDef, Ctx, DefId, Json, ModApi, Params } from '@nh/core';
import { paranoid } from './opt';

export const PARANOID_ID: DefId = 'nh:paranoid';

/** A y/n question: its prompt id, message key and params (as `Prompt`'s). */
export interface YnQuestion {
  id: string;
  key: string;
  params?: Params;
}

type Answer = NonNullable<ActionDef['answer']>;

/**
 * The answer() of every action registered through `withParanoidAnswers()`, by id: a typed answer
 * is handed on to it. Registration data only (the same functions on every load).
 */
const answers = new Map<DefId, Answer>();

/**
 * `api` whose defineAction() also records the action's answer() for the typed questions. A mod
 * whose handlers take paranoid questions registers its actions through it.
 */
export function withParanoidAnswers(api: ModApi): ModApi {
  return {
    ...api,
    defineAction(d) {
      if (d.answer) answers.set(d.id, d.answer);
      api.defineAction(d);
    },
  };
}

/** What the typed question carries: the handler, its data, the question and the tries so far. */
interface TypedData {
  h: DefId;
  d: Json;
  q: YnQuestion;
  n: number;
}

/** C's six tries: one normal, five more with the "Yes" or "No": prefix. */
const TRIES = 6;

function askTyped(ctx: Ctx, q: YnQuestion, handler: DefId, data: Json, n: number): void {
  const confirm = paranoid(ctx, 'Confirm');
  const msg = { key: q.key, ...(q.params ? { params: q.params } : {}) };
  ctx.ask(
    {
      id: q.id,
      kind: 'text',
      key: n > 0 ? 'paranoid.again' : confirm ? 'paranoid.ask_confirm' : 'paranoid.ask',
      params: { q: msg },
      maxLength: 16,
    },
    PARANOID_ID,
    { h: handler, d: data, q, n } as unknown as Json,
  );
}

/**
 * paranoid_query(be_paranoid, prompt): with `be` a text question that only a typed "yes" accepts,
 * else the plain y/n (cancellable: dismissing it is "no"). The answer reaches `handler`'s answer()
 * with `data`: true for yes; false (typed) or false/null (y/n) for no.
 */
export function paranoidQuery(
  ctx: Ctx,
  be: boolean,
  q: YnQuestion,
  handler: DefId,
  data: Json,
): void {
  if (be) askTyped(ctx, q, handler, data, 0);
  else ctx.ask({ ...q, kind: 'yn', cancellable: true }, handler, data);
}

/** The typed answers. ref: src/cmd.c paranoid_ynq() (mungspaces(), strcmpi()) */
const paranoidAction: ActionDef = {
  id: PARANOID_ID,
  labelKey: 'action.nh:paranoid',
  handles: 'mod',
  offer: () => [],
  perform: () => 0,
  answer(ctx, value, raw) {
    const t = raw as unknown as TypedData;
    const ans = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').toLowerCase() : null;
    let yes = false;
    if (ans === 'yes') yes = true;
    else if (ans !== null && ans !== 'quit' && ans !== 'no' && paranoid(ctx, 'Confirm')) {
      // ParanoidConfirm: only "no" (or ESC) rejects; anything else asks again
      if (t.n + 1 < TRIES) {
        askTyped(ctx, t.q, t.h, t.d, t.n + 1);
        return 0;
      }
    }
    const fn = answers.get(t.h);
    if (!fn) throw new Error(`No answer() recorded for '${t.h}'`);
    return fn(ctx, yes, t.d);
  },
};

export function registerParanoid(api: ModApi): void {
  api.defineAction(paranoidAction);
}
