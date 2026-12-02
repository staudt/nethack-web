// The small parts of bones that low modules read: wizard mode's four bones questions (kept as
// toggles in content state, set by the `wiz` mod's `wiz:bones`), the level's cemetery records
// (the overview's resting places), EBONES (who a ghost or risen monster was), the killer names
// done_in_by() gives such monsters ("the ghost of Brunhilde", "a human zombie of Brunhilde") and
// the "This place seems familiar..." arrival on a level that holds her own bones. A leaf (core,
// mname, props) so that mhitu.ts, call.ts, gehennom.ts and mapseen.ts can import it.
// ref: src/bones.c savebones(), getbones(), bones_include_name(); src/do_name.c do_mgivenname()
// ref: src/end.c done_in_by(), really_done(); src/do.c goto_level(), familiar_level_msg()
import { getPlayer, type Ctx, type DefId, type Entity, type EntityId } from '@nh/core';
import type { GameState, Json, LevelChange, LevelId } from '@nh/core';
import type { EndHow } from './endstate';
import { mgivenname, msgParam } from './mname';
import { P, hasProp } from './props';

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

function nhTable(ctx: Pick<Ctx, 'state'>, key: string): Table {
  let nh = ctx.state.modData['nh'];
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  let t = nh[key];
  if (!isObj(t)) {
    t = {};
    nh[key] = t;
  }
  return t;
}

// ---------------------------------------------------------------------------------------------
// wizard mode's bones questions

/**
 * Wizard mode's answers to C's bones questions, asked ahead (C's prompts come mid-generation and
 * after the end): "Save bones?" at death, "Bones file already exists.  Replace it?", "Get
 * bones?" when a level is made, "Unlink bones?" once a file is loaded. Read only in wizard mode.
 */
export interface WizBones {
  save: boolean;
  replace: boolean;
  get: boolean;
  unlink: boolean;
}

export type WizBonesKey = keyof WizBones;
export const WIZ_BONES_KEYS: readonly WizBonesKey[] = ['save', 'replace', 'get', 'unlink'];
/** The defaults: yes, no, yes, yes (C's usual answers). */
export const WIZ_BONES_DEFAULT: Readonly<WizBones> = {
  save: true,
  replace: false,
  get: true,
  unlink: true,
};

/** The toggles (`modData.nh.wizBones`: only the changed ones are stored). */
export function wizBones(state: Readonly<GameState>): WizBones {
  const nh = state.modData['nh'];
  const t = isObj(nh) ? nh['wizBones'] : undefined;
  const out = { ...WIZ_BONES_DEFAULT };
  if (isObj(t))
    for (const k of WIZ_BONES_KEYS) if (typeof t[k] === 'boolean') out[k] = t[k] as boolean;
  return out;
}

/** Sets one toggle (the `wiz` mod's setter: content never reads `modData.wiz`). */
export function setWizBones(ctx: Pick<Ctx, 'state'>, key: WizBonesKey, on: boolean): void {
  const t = nhTable(ctx, 'wizBones');
  if (on === WIZ_BONES_DEFAULT[key]) delete t[key];
  else t[key] = on;
}

// ---------------------------------------------------------------------------------------------
// EBONES

/** Who the ghost or risen monster was (C's struct ebones; `modData.nh.ebones[id]`). */
export interface Ebones {
  role: string;
  race: string;
  /** u.ualign: type and record */
  oldalign: { type: number; record: number };
  deathlevel: number;
  luck: number;
  /** Role_switch: her role's monster */
  mnum: DefId;
  female: boolean;
  demigod: boolean;
  crowned: boolean;
}

/** The monster's EBONES, or null. ref: include/mextra.h EBONES(), has_ebones() */
export function ebonesOf(state: Readonly<GameState>, id: EntityId): Ebones | null {
  const nh = state.modData['nh'];
  const t = isObj(nh) ? nh['ebones'] : undefined;
  const v = isObj(t) ? t[String(id)] : undefined;
  return isObj(v) ? (v as unknown as Ebones) : null;
}

/** Gives the monster its EBONES (savebones()). */
export function setEbones(ctx: Pick<Ctx, 'state'>, id: EntityId, e: Ebones): void {
  nhTable(ctx, 'ebones')[String(id)] = e as unknown as Json;
}

// ---------------------------------------------------------------------------------------------
// the cemetery

/**
 * A dead hero's record on her level (C's `struct cemetery`, svl.level.bonesinfo): who she was
 * ("Brunhilde-Val-Hum-Fem-Neu"; the codes alone in a game without a name), the game over's killer
 * param and how she died (worded by bones.ts deathMsg()), where her final resting place is and
 * the turn (no wall-clock date: m31 Q8). The level's records are never `known`: the overview's
 * copy in her mapseen (mapseen.ts) is.
 */
export interface Cemetery {
  who: string;
  killer: string;
  how: EndHow;
  x: number;
  y: number;
  turn: number;
  /** bonesknown: the hero has seen the spot (only in the overview's copy). */
  known?: true;
}

/** The level's cemetery records, newest first (`modData.nh.cemetery[levelId]`). */
export function cemeteryOf(state: Readonly<GameState>, level: LevelId): readonly Cemetery[] {
  const nh = state.modData['nh'];
  const t = isObj(nh) ? nh['cemetery'] : undefined;
  const v = isObj(t) ? t[level] : undefined;
  return Array.isArray(v) ? (v as unknown as Cemetery[]) : [];
}

/**
 * Whether the level's cemetery holds a hero named `name` (`who` is "Name-Rol-Rac-Gen-Ali": the
 * terminal hyphen avoids partial matches). ref: src/bones.c bones_include_name()
 */
export function bonesIncludeName(
  state: Readonly<GameState>,
  level: LevelId,
  name: string,
): boolean {
  return cemeteryOf(state, level).some((bp) => bp.who.startsWith(`${name}-`));
}

// ---------------------------------------------------------------------------------------------
// the killer's name

/**
 * done_in_by()'s killer name for the monster `mon` (its kind `def`): a ghost with a name is "the
 * ghost of Brunhilde" (KILLED_BY), a monster with EBONES and a name "a human zombie of
 * Brunhilde" (KILLED_BY_AN), any other named monster "a newt called Fred" (m32); otherwise
 * `@def`.
 * ref: src/end.c done_in_by()
 */
export function doneInByKiller(
  state: Readonly<GameState>,
  mon: Pick<Entity, 'id'>,
  def: DefId,
): string {
  const given = mgivenname(state, mon.id);
  if (given === null || given === '') return `@${def}`;
  const name = typeof given === 'string' ? `=${given}` : msgParam(given, true);
  // _the_ ghost of Dudley
  if (def === 'nh:ghost') return `@killer.ghost_of|${name}`;
  // m32: "a newt called Fred" (" %s %s", has_ebones() ? "of" : "called")
  if (ebonesOf(state, mon.id) === null)
    return `@killer.called|${msgParam({ key: 'bones.mon_called', params: { mon: `@${def}`, name } }, false)}`;
  return `@killer.ebones_of|${msgParam({ key: 'bones.mon_of', params: { mon: `@${def}`, name } }, false)}`;
}

// ---------------------------------------------------------------------------------------------
// "This place seems familiar..."

/** Marks the level just loaded from bones as holding her own (goto_level()'s `familiar`). */
export function setFamiliar(ctx: Pick<Ctx, 'state'>, level: LevelId): void {
  const nh = ctx.state.modData['nh'];
  if (isObj(nh)) nh['familiar'] = level;
  else ctx.state.modData['nh'] = { familiar: level };
}

const FAM_MSGS = ['bones.familiar.deja_vu', 'bones.familiar.been_here', 'bones.familiar.place'];
const HALU_FAM_MSGS = [
  'bones.familiar.halu_different',
  'bones.familiar.halu_twisty',
  'bones.familiar.halu_conan',
];

/**
 * The `levelChange` part of goto_level(): on arriving at a level just made from bones that hold
 * her name, one of three lines (or none: `rn2(4)`), worded otherwise while hallucinating; none at
 * new game (C's newgame() makes the first level outside goto_level()).
 * ref: src/do.c goto_level() `familiar = bones_include_name(svp.plname)`, familiar_level_msg()
 */
export function familiarArrival(ctx: Ctx, change: LevelChange): void {
  const nh = ctx.state.modData['nh'];
  if (!isObj(nh) || nh['familiar'] === undefined) return;
  const familiar = nh['familiar'] === change.to;
  delete nh['familiar'];
  if (!familiar || change.from === null) return;
  const hero = getPlayer(ctx.state);
  const which = ctx.rng.rn2(4);
  const key = (hasProp(hero, P.HALLUC) ? HALU_FAM_MSGS : FAM_MSGS)[which];
  if (key === undefined) return; // no message
  ctx.emit({
    type: 'msg',
    key,
    params: { looks: hasProp(hero, P.BLINDED) ? '@bones.familiar.seems' : '@bones.familiar.looks' },
  });
}
