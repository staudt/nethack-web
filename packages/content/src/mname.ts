// Monsters' given names (C's MGIVENNAME): `modData.nh.mname[id]`, a name the player typed (a
// string) or a message (a player monster's "Mike the Champion", a ghost named after a nameless
// hero), forgotten with the monster (mongear.ts forgetMonster()). A leaf (core only), so that
// monster naming, makemon, cloning and #name share it without a cycle.
// ref: include/mextra.h MGIVENNAME; src/do_name.c christen_monst()
import type { Ctx, EntityId, GameState, Json, Msg } from '@nh/core';

/** A given name: the player's text, or a message. */
export type GivenName = string | Msg;

/** ref: include/global.h PL_PSIZ (a monster's or object's name holds 62 characters) */
const PL_PSIZ = 63;

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

function table(state: Readonly<GameState>, create: boolean): Table | null {
  const md = state.modData as Table;
  let nh = md['nh'];
  if (!isObj(nh)) {
    if (!create) return null;
    nh = {};
    md['nh'] = nh;
  }
  let t = nh['mname'];
  if (!isObj(t)) {
    if (!create) return null;
    t = {};
    nh['mname'] = t;
  }
  return t;
}

/**
 * A message as a string message param: `'{"key":...}'`, or `'={...}'` for a proper name (no
 * article). The ui's translate() reads both (ARCHITECTURE "Messages").
 */
export function msgParam(msg: Msg, proper: boolean): string {
  return (proper ? '=' : '') + JSON.stringify(msg);
}

/** The monster's given name, or null. ref: has_mgivenname(), MGIVENNAME() */
export function mgivenname(state: Readonly<GameState>, id: EntityId): GivenName | null {
  const n = table(state, false)?.[String(id)];
  if (typeof n === 'string') return n;
  if (isObj(n) && typeof n['key'] === 'string') return n as unknown as Msg;
  return null;
}

/**
 * Names a monster (null or '' removes its name); a typed name is cut to PL_PSIZ - 1
 * characters. ref: src/do_name.c christen_monst()
 */
export function christenMonst(ctx: Pick<Ctx, 'state'>, id: EntityId, name: GivenName | null): void {
  if (name === null || name === '') {
    const t = table(ctx.state, false);
    if (t) delete t[String(id)];
    return;
  }
  const t = table(ctx.state, true);
  if (!t) return;
  t[String(id)] =
    typeof name === 'string' ? name.slice(0, PL_PSIZ - 1) : (structuredJson(name) as Json);
}

/** A plain copy of a message (no shared references inside the state). */
const structuredJson = (m: Msg): unknown => JSON.parse(JSON.stringify(m)) as unknown;

/** A given name as a proper-name message param: '=Fido', or '={...}' for a message. */
export function givenNameParam(name: GivenName): string {
  return typeof name === 'string' ? `=${name}` : msgParam(name, true);
}
