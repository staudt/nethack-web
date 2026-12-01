// The temple priest's memory of his shrine (EPRI) and the questions asked about it. A priest is
// an ordinary monster with an entry in `modData.nh.epri` (keyed by entity id): `ispriest` is
// "has an entry", and forgetMonster() drops it when he dies.
// ref: include/mextra.h struct epri; src/priest.c histemple_at(), inhistemple(), has_shrine(),
// temple_occupied(), findpriest(), p_coaligned(), mon_aligntyp(), priestname(),
// forget_temple_entry(), in_your_sanctuary()
import {
  cellIndex,
  inRooms,
  sortedIds,
  type Ctx,
  type Entity,
  type EntityId,
  type GameState,
  type Json,
  type Level,
  type LevelId,
  type Pos,
  type DefId,
  type Msg,
} from '@nh/core';
import { A_NONE, ALGN_SINNED, altarAlign, type Aligntyp } from './aligntyp';
import { emin } from './emin';
import { isRider } from './mondata';
import { uState } from './luck';
import { godSuffix, haluGname } from './gods';
import { msgParam } from './mname';
import { uRooms } from './urooms';
import { pmNameKey } from './gender';

/** The temple priest's monster. ref: include/monsters.h PM_ALIGNED_CLERIC */
export const ALIGNED_CLERIC = 'nh:aligned_cleric';

/** The room type of a temple. ref: include/mkroom.h TEMPLE */
export const TEMPLE = 'nh:temple';

/** ref: include/mextra.h struct epri (times are `state.turn` values) */
export interface Epri {
  /** The temple's index in `Level.rooms`. */
  shroom: number;
  shralign: Aligntyp;
  shrpos: Pos;
  shrlevel: LevelId;
  intoneTime: number;
  enterTime: number;
  peacefulTime: number;
  hostileTime: number;
  cheapskate: number;
}

type Table = { [k: string]: Json };
const isObj = (v: Json | undefined): v is Table =>
  v !== null && v !== undefined && typeof v === 'object' && !Array.isArray(v);

function table(ctx: Pick<Ctx, 'state'>, create: boolean): Table | null {
  const md = ctx.state.modData;
  let nh = md['nh'];
  if (!isObj(nh)) {
    if (!create) return null;
    nh = {};
    md['nh'] = nh;
  }
  let t = nh['epri'];
  if (!isObj(t)) {
    if (!create) return null;
    t = {};
    nh['epri'] = t;
  }
  return t;
}

/** The priest's shrine memory, or null for any other monster (ref: mtmp->ispriest). */
export function epriOf(ctx: Pick<Ctx, 'state'>, id: EntityId): Epri | null {
  const e = table(ctx, false)?.[String(id)];
  return isObj(e) ? (e as unknown as Epri) : null;
}

/** Makes monster `id` a temple priest. ref: src/priest.c newepri() */
export function setEpri(ctx: Pick<Ctx, 'state'>, id: EntityId, epri: Epri): void {
  const t = table(ctx, true);
  if (t) t[String(id)] = epri as unknown as Json;
}

/** He is a temple priest no more: his shrine's memory is gone. ref: src/priest.c free_epri() */
export function dropEpri(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = table(ctx, false);
  if (t) delete t[String(id)];
}

/** The first temple among `rooms` (an inRooms() list), or null. ref: priest.c temple_occupied() */
export function templeOccupied(level: Level, rooms: readonly number[]): number | null {
  for (const r of rooms) if (level.rooms[r]?.type === TEMPLE) return r;
  return null;
}

/**
 * x,y on the hero's level is in the priest's own temple. ref: src/priest.c histemple_at()
 * (`EPRI->shroom == *in_rooms(x, y, TEMPLE)` on his shrine level)
 */
export function histempleAt(ctx: Pick<Ctx, 'state'>, epri: Epri, x: number, y: number): boolean {
  if (epri.shrlevel !== ctx.state.currentLevel) return false;
  const level = ctx.state.levels[epri.shrlevel];
  return level !== undefined && templeOccupied(level, inRooms(level, x, y)) === epri.shroom;
}

/**
 * The priest's altar is still a shrine of his alignment. ref: src/priest.c has_shrine()
 * (on his shrine level, which is where it is asked)
 */
export function hasShrine(ctx: Pick<Ctx, 'state'>, epri: Epri): boolean {
  const level = ctx.state.levels[epri.shrlevel];
  if (!level) return false;
  const { x, y } = epri.shrpos;
  const id = level.palette[level.cells[cellIndex(level, x, y)] ?? -1];
  if (id === undefined || altarAlign(id) !== epri.shralign) return false;
  return level.shrines?.some((p) => p.x === x && p.y === y) === true;
}

/** The monster is a priest in his own temple, which still has his shrine. ref: inhistemple() */
export function inhistemple(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  const epri = epriOf(ctx, id);
  const p = ctx.state.entities[String(id)]?.c.pos;
  if (!epri || !p || p.level !== ctx.state.currentLevel) return false;
  return histempleAt(ctx, epri, p.x, p.y) && hasShrine(ctx, epri);
}

/** The living priest of temple `room` on the hero's level, inside it. ref: findpriest() */
export function findpriest(ctx: Pick<Ctx, 'state'>, room: number): EntityId | null {
  for (const id of sortedIds(ctx.state)) {
    const mon = ctx.state.entities[String(id)];
    const p = mon?.c.pos;
    const epri = epriOf(ctx, id);
    if (!mon?.c.monster || !p || !epri || p.level !== ctx.state.currentLevel) continue;
    if (epri.shroom === room && histempleAt(ctx, epri, p.x, p.y)) return id;
  }
  return null;
}

/** The priest's alignment as an aligntyp. ref: src/priest.c mon_aligntyp() for ispriest */
export function monAligntyp(epri: Epri): Aligntyp {
  const a = epri.shralign;
  if (a === A_NONE) return A_NONE;
  return a > 0 ? 1 : a < 0 ? -1 : 0;
}

/**
 * Any monster's alignment as an aligntyp: a priest's shrine's, a minion's god's, else its kind's
 * sign (A_NONE kept). ref: src/priest.c mon_aligntyp()
 */
export function monAligntypOf(ctx: Pick<Ctx, 'state' | 'defs'>, id: EntityId): Aligntyp {
  const epri = epriOf(ctx, id);
  if (epri) return monAligntyp(epri);
  const mon = ctx.state.entities[String(id)];
  const a = emin(ctx.state, id)?.minAlign ?? (mon ? ctx.defs.monster(mon.def).alignment : 0);
  if (a === A_NONE) return A_NONE; // negative but differs from chaotic
  return a > 0 ? 1 : a < 0 ? -1 : 0;
}

/** The hero shares the priest's alignment. ref: src/priest.c p_coaligned() */
export function pCoaligned(ctx: Pick<Ctx, 'state'>, epri: Epri): boolean {
  return uState(ctx.state).alignType === monAligntyp(epri);
}

/**
 * "priest of Odin" as a message param (for `{mon|the}`), the god from the hero's pantheon; a
 * high priest (`mon`) is "high priest of Odin", and on the Astral Plane only "high priest" unless
 * she is next to him (or the game is over): the endgame altars' owners are hidden from afar.
 * ref: src/priest.c priestname() (the plain names only: priestname() below has the rest)
 */
export function priestName(state: Readonly<GameState>, epri: Epri, mon?: Readonly<Entity>): string {
  const god = godSuffix(state, monAligntyp(epri));
  if (mon?.def !== 'nh:high_priest') return `@priest.of.${god}`;
  const mp = mon.c.pos;
  const hp = state.entities[String(state.playerId)]?.c.pos;
  const next2u =
    mp !== undefined &&
    hp !== undefined &&
    mp.level === hp.level &&
    Math.max(Math.abs(mp.x - hp.x), Math.abs(mp.y - hp.y)) <= 1;
  const astral = state.levels[mp?.level ?? state.currentLevel]?.def === 'nh:plane-astral';
  if (astral && !next2u && state.gameOver === null) return '@nh:high_priest';
  return `@priest.high_of.${god}`;
}

/** The adjectives priestname() puts before the name, in C's order (mname.en.ts has each set). */
export type PriestAdj = 'invisible' | 'renegade' | 'high' | 'grand' | 'guardian';

/**
 * A priest's or minion's name as a message param, as priestname() builds it: "priest of Odin",
 * "priestess of Odin", "high priest of Odin" (on the Astral Plane only "high priest" unless she
 * is next to him, `reveal` or the game is over), "invisible priest of Odin", "Angel of Mitra",
 * "renegade Angel of Set", "guardian Angel of Tyr" (a tame Angel), "couatl of Mitra"; while
 * hallucinating the monster is `hallu` (a random kind) or a "poohbah" ("grand poohbah"), and the
 * god a random one. A plain priest keeps the '@priest.of.<god>' key; any other form is a message
 * in JSON (`'{"key":"priest.name",...}'`), which the ui reads with articles as a key's text.
 * ref: src/priest.c priestname() (the article is the caller's template's: no "the" forced
 * on a high priest asked with "a")
 */
export function priestname(
  ctx: Pick<Ctx, 'state' | 'defs' | 'cosmetic'>,
  mon: Readonly<Entity>,
  o: { hallu: DefId | null; invis: boolean; female: boolean; reveal?: boolean },
): string {
  const { state } = ctx;
  const epri = epriOf(ctx, mon.id);
  const em = emin(state, mon.id);
  const aligned = mon.def === ALIGNED_CLERIC;
  const high = mon.def === 'nh:high_priest';
  const halluc = o.hallu !== null;
  const priestly = epri !== null || aligned || high;
  // what = Hallucination ? rndmonnam() : mon_pmname(mon)
  let what = `@${o.hallu ?? pmNameKey(mon.def, o.female ? 1 : 0)}`;
  if (priestly)
    what = halluc ? '@priest.what.poohbah' : `@priest.what.${o.female ? 'priestess' : 'priest'}`;
  const adjs: PriestAdj[] = [];
  if (o.invis) adjs.push('invisible');
  if (em?.renegade) adjs.push('renegade');
  if (priestly) {
    if (high) adjs.push(halluc ? 'grand' : 'high');
  } else if (mon.c.monster?.tame && (o.hallu ?? mon.def) === 'nh:angel') adjs.push('guardian');
  // same as distant_monnam(), more or less...
  let showGod = true;
  if (!halluc && high && !o.reveal && state.gameOver === null) {
    const mp = mon.c.pos;
    const hp = state.entities[String(state.playerId)]?.c.pos;
    const next2u =
      mp !== undefined &&
      hp !== undefined &&
      mp.level === hp.level &&
      Math.max(Math.abs(mp.x - hp.x), Math.abs(mp.y - hp.y)) <= 1;
    const astral = state.levels[mp?.level ?? state.currentLevel]?.def === 'nh:plane-astral';
    showGod = !astral || next2u;
  }
  // the plain forms keep their keys
  if (!halluc && priestly && !o.female && !o.invis && !em?.renegade) {
    const g = godSuffix(state, monAligntypOf(ctx, mon.id));
    if (!showGod) return '@nh:high_priest';
    return high ? `@priest.high_of.${g}` : `@priest.of.${g}`;
  }
  const params: Msg['params'] = {
    adj: adjs.length ? `@priest.adjs.${adjs.join('_')}` : '',
    what,
  };
  if (showGod) params['god'] = haluGname(ctx, monAligntypOf(ctx, mon.id), halluc);
  return msgParam({ key: showGod ? 'priest.name' : 'priest.name_nogod', params }, false);
}

/**
 * Resets the timers that limit temple entry feedback: leaving the level and coming back gives a
 * fresh start. ref: src/priest.c forget_temple_entry() (called when the level is saved)
 */
export function forgetTempleEntry(epri: Epri): void {
  epri.intoneTime = 0;
  epri.enterTime = 0;
  epri.peacefulTime = 0;
  epri.hostileTime = 0;
}

/**
 * The hero is in the temple holding x,y (or `mon`'s square), and it is a sanctuary to her: its
 * peaceful priest is there, coaligned, with his shrine intact, and she has not sinned.
 * A minion kind has no sanctuary to respect.
 * ref: src/priest.c in_your_sanctuary()
 */
export function inYourSanctuary(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  mon: Entity | null,
  x: number,
  y: number,
): boolean {
  if (mon) {
    const def = ctx.defs.monster(mon.def);
    if (def.flags.includes('minion') || isRider(def)) return false;
    const p = mon.c.pos;
    if (!p) return false;
    x = p.x;
    y = p.y;
  }
  if (uState(ctx.state).alignRecord <= ALGN_SINNED) return false; // sinned or worse
  const level = ctx.state.levels[ctx.state.currentLevel];
  if (!level) return false;
  const roomno = templeOccupied(level, uRooms(ctx));
  if (roomno === null || roomno !== templeOccupied(level, inRooms(level, x, y))) return false;
  const priest = findpriest(ctx, roomno);
  const epri = priest === null ? null : epriOf(ctx, priest);
  if (priest === null || !epri) return false;
  const peaceful = ctx.state.entities[String(priest)]?.c.monster?.peaceful === true;
  return hasShrine(ctx, epri) && pCoaligned(ctx, epri) && peaceful;
}
