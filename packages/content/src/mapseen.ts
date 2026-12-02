// The dungeon overview's record of the levels she has visited (C's mapseen chain), kept in
// `modData.nh.mapseen[levelId]`: the shops and temples she has been in (1 seen, 2 seen while
// untended), the automatic annotations that cannot be read back from the map (C's
// mapseen_flags), her own annotation (#annotate) and the branch she took from the level. The
// feature counts (fountains, sinks, thrones, altars and their gods, graves, trees) are not stored:
// they are counted from her map memory (`state.memory`, C's lastseentyp) when the overview is
// shown, so a fountain she never saw is never listed (plan m25 Q4). An entry is made on her first
// arrival on a level (init_mapseen(), which C runs from mklev()), the level she leaves is updated
// before she goes (goto_level()'s recalc_mapseen()), and the current level again whenever the
// overview is shown. A level made from bones has its dead heroes' records (bonesopt.ts
// cemeteryOf()); the first recalculation copies them here (C's final_resting_place), and each
// becomes known once her map memory covers the spot where that hero died.
// ref: include/dungeon.h struct mapseen, mapseen_flags, mapseen_rooms; src/dungeon.c
// init_mapseen(), recalc_mapseen(), count_feat_lastseentyp(), recbranch_mapseen(),
// remdun_mapseen(), mapseen_temple(), room_discovered(), print_level_annotation(),
// query_annotation(), donamelevel()
//
// Not ported: the tutorial, `forgot` (nothing sets it in 5.0), mimics posing as furniture in the
// counts (update_lastseentyp()).
import {
  getLevel,
  inRooms,
  levelIdFor,
  sortedIds,
  specialLevelAt,
  type Ctx,
  type DefId,
  type Json,
  type Level,
  type LevelChange,
  type LevelId,
  type LevelRef,
  type ModApi,
} from '@nh/core';
import { A_CHAOTIC, A_LAWFUL, A_NEUTRAL, altarAlign } from './aligntyp';
import { cemeteryOf, type Cemetery } from './bonesopt';
import { isDrawbridgeWall } from './dbstate';
import { TEMPLE, epriOf, hasShrine, templeOccupied } from './epri';
import { eshkOf, isShopType, shopKeeper } from './eshk';
import { VIBRATING_SQUARE } from './invocation';
import { knoxSource } from './knoxstate';
import {
  LUDIOS,
  QUEST,
  atQuestEntrance,
  inEndgame,
  inQuest,
  invocationLev,
  isAstral,
  isKnox,
  isQstart,
  isSanctum,
  isStronghold,
  isValley,
} from './levelflags';
import { DELPHI } from './oracle';
import { P, heroHas } from './props';
import { questStatus } from './queststate';
import { T } from './terrain';
import { specialRoomsAt, uRooms } from './urooms';

/** C's mapseen_flags that are not counted from the map again each time. */
export interface MapSeenFlags {
  /** Quest expulsion or the endgame made it unreachable (remdun_mapseen()). */
  notreachable?: 1;
  /** Delphi seen (C: a seen room whose orig_rtype is DELPHI). */
  oracle?: 1;
  /** The big room, seen (not blind) the last time it was recalculated. */
  bigroom?: 1;
  /** The Castle's drawbridge seen. */
  castle?: 1;
  /** Fort Ludios's entrance seen. */
  ludios?: 1;
  /** The Valley's temple seen, or entered with its priest there. */
  valley?: 1;
  /** Moloch's temple seen, or entered with its priest there. */
  msanctum?: 1;
  /** The invocation level's vibrating square found (or used). */
  vibratingSquare?: 1;
  /** The quest leader's call heard on the quest's portal level, quest not over (quest_summons). */
  summons?: 1;
  /** The quest given on the home level (questing). */
  questing?: 1;
}

/** One visited level. ref: include/dungeon.h struct mapseen */
export interface MapSeen {
  /** By index in `Level.rooms`: the shops and temples she has been in (1), untended (2). */
  rooms?: Record<string, 1 | 2>;
  flags?: MapSeenFlags;
  /** Her annotation (#annotate). */
  custom?: string;
  /** The dungeon of the branch she took from this level (C's `br`). */
  br?: DefId;
  /**
   * The level's dead heroes, copied from its cemetery (C's final_resting_place), each `known`
   * once she has seen the spot (bonesknown; C's knownbones is any of them known).
   */
  bones?: Cemetery[];
}

type Table = Record<LevelId, MapSeen>;

function table(state: Readonly<{ modData: Record<string, Json> }>): Table | null {
  const nh = state.modData['nh'];
  if (nh === null || typeof nh !== 'object' || Array.isArray(nh)) return null;
  const t = nh['mapseen'];
  return t !== null && typeof t === 'object' && !Array.isArray(t) ? (t as unknown as Table) : null;
}

/** The record of level `id`, or null for a level she has never visited. ref: find_mapseen() */
export function mapseenOf(state: Readonly<Ctx['state']>, id: LevelId): Readonly<MapSeen> | null {
  return table(state)?.[id] ?? null;
}

/** Every visited level's id, sorted. */
export function mapseenIds(state: Readonly<Ctx['state']>): LevelId[] {
  return Object.keys(table(state) ?? {}).sort();
}

const entry = (ctx: Pick<Ctx, 'state'>, id: LevelId): MapSeen | null =>
  table(ctx.state)?.[id] ?? null;

function setFlag(ms: MapSeen, flag: keyof MapSeenFlags, on: boolean): void {
  if (on) (ms.flags ??= {})[flag] = 1;
  else if (ms.flags) {
    delete ms.flags[flag];
    if (Object.keys(ms.flags).length === 0) delete ms.flags;
  }
}

/** A new, empty record for level `id`. ref: src/dungeon.c init_mapseen() */
export function initMapseen(ctx: Pick<Ctx, 'state'>, id: LevelId): void {
  const md = ctx.state.modData;
  const nh = (md['nh'] ??= {}) as Record<string, Json>;
  const t = (nh['mapseen'] ??= {}) as Record<string, Json>;
  t[id] ??= {};
}

/** The features counted from her map memory of a level (C's mapseen_feat, capped at 3). */
export interface MapFeat {
  nfount: number;
  nsink: number;
  nthrone: number;
  ngrave: number;
  ntree: number;
  naltar: number;
  /** The altars' common alignment, null when mixed, unaligned or unknown (MSA_NONE). */
  msalign: number | null;
  /** Her memory shows the Castle's drawbridge (C's castletune). */
  castletune: boolean;
  /** Her memory shows Fort Ludios's entrance. */
  ludios: boolean;
}

const cap = (n: number): number => Math.min(n + 1, 3);
const ALIGNS: readonly number[] = [A_LAWFUL, A_NEUTRAL, A_CHAOTIC];
const BRIDGE: ReadonlySet<DefId> = new Set<DefId>([
  T.dbwall_h,
  T.dbwall_v,
  T.drawbridge_down_h,
  T.drawbridge_down_v,
]);

/**
 * Counts the remembered features of `level`. An altar's alignment is the one she remembers (the
 * terrain names it); on the Astral Plane it is unknown, as C's when an altar has not been seen
 * from every side. A remembered door is the Castle's portcullis or Fort Ludios's entrance by the
 * real map, as C reads them. ref: src/dungeon.c count_feat_lastseentyp()
 */
export function mapFeat(ctx: Pick<Ctx, 'state' | 'defs'>, level: Readonly<Level>): MapFeat {
  const f: MapFeat = {
    nfount: 0,
    nsink: 0,
    nthrone: 0,
    ngrave: 0,
    ntree: 0,
    naltar: 0,
    msalign: null,
    castletune: false,
    ludios: false,
  };
  const memory = ctx.state.memory[level.id];
  if (!memory) return f;
  const astral = isAstral(ctx.state, level);
  const stronghold = isStronghold(ctx.state, level);
  const knox = isKnox(level);
  const terrainAt = (x: number, y: number): DefId | undefined =>
    x >= 0 && y >= 0 && x < level.width && y < level.height
      ? level.palette[level.cells[y * level.width + x] ?? -1]
      : undefined;
  for (let i = 0; i < memory.length; i++) {
    const m = memory[i] ?? -1;
    if (m < 0) continue;
    const id = level.palette[m];
    if (id === undefined) continue;
    const x = i % level.width;
    const y = Math.floor(i / level.width);
    if (id === T.tree) f.ntree = cap(f.ntree);
    else if (id === T.fountain) f.nfount = cap(f.nfount);
    else if (id === T.throne) f.nthrone = cap(f.nthrone);
    else if (id === T.sink) f.nsink = cap(f.nsink);
    else if (id === T.grave) f.ngrave = cap(f.ngrave);
    else if (altarAlign(id) !== null) {
      const a = altarAlign(id);
      const msa = astral || a === null || !ALIGNS.includes(a) ? null : a;
      if (!f.naltar) f.msalign = msa;
      else if (f.msalign !== msa) f.msalign = null;
      f.naltar = cap(f.naltar);
    } else if (knox && ctx.defs.terrain(id).door !== undefined) {
      // the throne is four columns to the left, in line or one row up or down
      for (let ty = y - 1; ty <= y + 1; ty++)
        if (terrainAt(x - 4, ty) === T.throne) f.ludios = true;
    } else if (stronghold) {
      const door = ctx.defs.terrain(id).door !== undefined;
      if (BRIDGE.has(id) || (door && isDrawbridgeWall(ctx, level, x, y) !== null))
        f.castletune = true;
    }
  }
  return f;
}

/** A shop or temple of `level` whose keeper is not in it. ref: recalc_mapseen() `untended` */
function untended(ctx: Pick<Ctx, 'state'>, level: Readonly<Level>, room: number): boolean {
  const type = level.rooms[room]?.type;
  if (isShopType(type)) {
    // shop_keeper(uroom) && inhishop()
    const shk = shopKeeper(ctx, level.id, room);
    const p = shk === null ? undefined : ctx.state.entities[String(shk)]?.c.pos;
    const e = shk === null ? null : eshkOf(ctx, shk);
    return !p || !e || p.level !== level.id || !inRooms(level, p.x, p.y).includes(e.shoproom);
  }
  // findpriest(uroom) && inhistemple()
  for (const id of sortedIds(ctx.state)) {
    const mon = ctx.state.entities[String(id)];
    const p = mon?.c.pos;
    const epri = epriOf(ctx, id);
    if (!mon?.c.monster || !p || !epri || p.level !== level.id || epri.shrlevel !== level.id)
      continue;
    if (epri.shroom !== room || templeOccupied(level, inRooms(level, p.x, p.y)) !== room) continue;
    return !hasShrine(ctx, epri);
  }
  return true;
}

export const isBigroom = (state: Readonly<Ctx['state']>, level: Readonly<Level>): boolean =>
  specialLevelAt(state, { dungeon: level.dungeon, dlevel: level.dlevel })?.id === 'nh:bigroom';

/**
 * recalc_mapseen() for `level`, with her in the typed rooms `rooms` there: the rooms marked seen
 * (and untended), the flags brought up to date. The feature counts are left to the display.
 */
function recalcLevel(ctx: Ctx, level: Readonly<Level>, rooms: readonly number[]): void {
  const ms = entry(ctx, level.id);
  if (!ms) return;
  const { state } = ctx;
  if (ms.flags?.notreachable) {
    // reached it; Eye of the Aethiopica? Getting back to the Quest revives every Quest level
    setFlag(ms, 'notreachable', false);
    if (inQuest(state, level))
      for (const id of mapseenIds(state)) {
        const other = entry(ctx, id);
        if (other && state.levels[id]?.dungeon === QUEST) setFlag(other, 'notreachable', false);
      }
  }
  // the big room keeps its previous value while she is blind
  if (!heroHas(state, P.BLINDED)) setFlag(ms, 'bigroom', isBigroom(state, level));
  const q = questStatus(state);
  setFlag(
    ms,
    'summons',
    atQuestEntrance(state, level) &&
      q.qcalled === true &&
      !(q.qcompleted || q.qexpelled || q.leaderIsDead),
  );
  setFlag(ms, 'questing', isQstart(state, level) && q.gotQuest === true);
  // track the rooms she is in (only shops and temples are ever listed)
  for (const r of rooms) {
    const type = level.rooms[r]?.type;
    if (!isShopType(type) && type !== TEMPLE) continue;
    (ms.rooms ??= {})[String(r)] = untended(ctx, level, r) ? 2 : 1;
  }
  const feat = mapFeat(ctx, level);
  if (feat.castletune) setFlag(ms, 'castle', true);
  if (feat.ludios) setFlag(ms, 'ludios', true);
  // the Valley and the Sanctum have one altar each: annotated once it is mapped
  if (isValley(state, level)) {
    if (feat.naltar > 0) setFlag(ms, 'valley', true);
  } else if (isSanctum(state, level)) {
    if (feat.naltar > 0) setFlag(ms, 'msanctum', true);
    if (ms.flags?.msanctum) {
      const above = entry(
        ctx,
        levelIdFor(state, { dungeon: level.dungeon, dlevel: level.dlevel - 1 }),
      );
      if (above) setFlag(above, 'vibratingSquare', false);
    }
  } else if (invocationLev(state, level)) {
    // the square found, or gone (the invocation was performed) while the Sanctum's temple has
    // not been annotated
    const t = level.traps.find((x) => x.def === VIBRATING_SQUARE);
    const below = entry(
      ctx,
      levelIdFor(state, { dungeon: level.dungeon, dlevel: level.dlevel + 1 }),
    );
    setFlag(ms, 'vibratingSquare', t ? t.seen : !below?.flags?.msanctum);
  }
  // clone the bonesinfo so we aren't dependent upon this level being in memory
  const cemetery = cemeteryOf(state, level.id);
  if (cemetery.length > 0 && !ms.bones) ms.bones = cemetery.map((bp) => ({ ...bp }));
  // decide which past hero deaths have become known; there's no guarantee of either a grave or
  // a ghost, so we go by whether the current hero has seen the map location where each old one
  // died (C's lastseentyp, which is STONE until seen)
  const memory = state.memory[level.id];
  for (const bp of ms.bones ?? []) {
    const m = memory?.[bp.y * level.width + bp.x] ?? -1;
    if (m >= 0 && level.palette[m] !== T.stone) bp.known = true;
  }
}

/**
 * The level's dead heroes she knows of (C's knownbones), or every one (`all`: wizard mode, the
 * end of the game).
 */
export function knownBones(ms: Readonly<MapSeen>, all: boolean): readonly Readonly<Cemetery>[] {
  return (ms.bones ?? []).filter((bp) => all || bp.known === true);
}

/** recalc_mapseen() for the level she is on, as #overview and the disclosure run it. */
export function recalcMapseen(ctx: Ctx): void {
  recalcLevel(ctx, getLevel(ctx.state), uRooms(ctx));
}

/**
 * A shop, temple or Delphi has given its entry message, or magic mapping has shown room `room`
 * of her level: it is known even if she is blind. ref: src/dungeon.c room_discovered()
 */
export function roomDiscovered(ctx: Ctx, room: number): void {
  const level = getLevel(ctx.state);
  const ms = entry(ctx, level.id);
  const type = level.rooms[room]?.type;
  if (!ms) return;
  // C: a seen room whose orig_rtype is DELPHI (the port's Delphi loses its type on entry)
  if (type === DELPHI) setFlag(ms, 'oracle', true);
  else if ((isShopType(type) || type === TEMPLE) && ms.rooms?.[String(room)] === undefined) {
    (ms.rooms ??= {})[String(room)] = 1;
    recalcMapseen(ctx);
  }
}

/**
 * She has met the priest in the Valley's or the Sanctum's temple. ref: src/dungeon.c
 * mapseen_temple()
 */
export function mapseenTemple(ctx: Pick<Ctx, 'state'>): void {
  const level = getLevel(ctx.state);
  const ms = entry(ctx, level.id);
  if (!ms) return;
  if (isValley(ctx.state, level)) setFlag(ms, 'valley', true);
  else if (isSanctum(ctx.state, level)) setFlag(ms, 'msanctum', true);
}

/**
 * Marks every visited level of dungeon `dungeon` (all of them for null) unreachable: the Quest
 * when she is expelled, everything when she enters the endgame. ref: src/dungeon.c
 * remdun_mapseen()
 */
export function remdunMapseen(ctx: Pick<Ctx, 'state'>, dungeon: DefId | null): void {
  for (const id of mapseenIds(ctx.state)) {
    const ms = entry(ctx, id);
    if (ms && (dungeon === null || ctx.state.levels[id]?.dungeon === dungeon))
      setFlag(ms, 'notreachable', true);
  }
}

/**
 * She is about to take the stairs, fall or use a portal to `dest`: if that is a branch out of
 * her level's dungeon (from its parent end, not back), her level records it. Level teleports
 * do not call it. ref: src/dungeon.c recbranch_mapseen(); src/do.c goto_level() (`at_stairs ||
 * falling || portal`)
 */
export function recbranchMapseen(ctx: Pick<Ctx, 'state'>, dest: LevelRef): void {
  const { state } = ctx;
  const src = getLevel(state);
  if (src.dungeon === dest.dungeon) return;
  const layout = state.dungeons.find((d) => d.id === src.dungeon);
  const br = layout?.branches.find((b) => b.to === dest.dungeon);
  if (!br) return; // not a forward branch from here
  // Fort Ludios's branch was re-inserted on the level of the vault with its portal
  const from = br.to === LUDIOS ? knoxSource(state)?.dlevel : br.dlevel;
  const child = state.dungeons.find((d) => d.id === dest.dungeon);
  if (from !== src.dlevel || !child || dest.dlevel !== (child.entry ?? 1)) return;
  const ms = entry(ctx, src.id);
  if (ms) ms.br = dest.dungeon;
}

/**
 * Her annotation of level `id` is replaced by `text` (spaces collapsed; an all-blank one removes
 * it). ref: src/dungeon.c query_annotation()
 */
export function setAnnotation(ctx: Pick<Ctx, 'state'>, id: LevelId, text: string): void {
  const ms = entry(ctx, id);
  if (!ms) return;
  delete ms.custom;
  if (text !== '') ms.custom = text;
}

/**
 * On each level change: the level she leaves is brought up to date where she stood, the level
 * she arrives on gets its record on her first arrival (after every record is marked
 * unreachable when she enters the endgame), and her annotation of it is recalled.
 * ref: src/do.c goto_level() (recalc_mapseen(), remdun_mapseen() for `cant_go_back`,
 * print_level_annotation()); src/mklev.c mklev() (init_mapseen())
 */
function onLevelChange(ctx: Ctx, change: LevelChange): void {
  const { state } = ctx;
  const from = change.from === null ? undefined : state.levels[change.from];
  if (from && change.fromPos) {
    recalcLevel(ctx, from, specialRoomsAt(from, change.fromPos.x, change.fromPos.y));
    if (!inEndgame(state, from) && inEndgame(state, state.levels[change.to]))
      remdunMapseen(ctx, null);
  }
  initMapseen(ctx, change.to);
  const custom = mapseenOf(state, change.to)?.custom;
  if (custom !== undefined)
    ctx.emit({ type: 'msg', key: 'overview.remember', params: { text: `=${custom}` } });
}

/** Registered after the pets arrive and before the rooms' entry messages, as goto_level(). */
export function registerMapseen(api: ModApi): void {
  api.on('levelChange', onLevelChange);
}
