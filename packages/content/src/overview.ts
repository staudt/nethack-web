// The dungeon overview (#overview, ^O) and level annotations (#annotate, M-A): the levels she has
// visited with what she remembers of them, by dungeon, as one list; the end-of-game disclosure
// shows every level. The records are mapseen.ts's; the feature counts come from her map memory.
// ref: src/dungeon.c dooverview(), show_overview(), traverse_mapseenchn(), interest_mapseen(),
// print_mapseen(), seen_string(), br_string2(), endgamelevelname(), shop_string(),
// tunesuffix(), donamelevel(), query_annotation(); src/end.c disclose()
//
// Not ported: the 'm' prefix's menu to annotate another level (show_overview(-1)), the
// tutorial; the dying hero's own resting place line is worded as her tombstone, without C's
// "himself" -> "yourself" rephrasing (the death is a message the ui words).
import {
  getLevel,
  specialLevelAt,
  type ActionDef,
  type Ctx,
  type DefId,
  type Level,
  type LevelId,
  type ModApi,
  type Msg,
  type Params,
} from '@nh/core';
import { deathMsg } from './bones';
import { castleTune, uheardTune } from './dbstate';
import { endHow } from './endstate';
import { TEMPLE } from './epri';
import { SHOP_TYPES, isShopType } from './eshk';
import { alignGname } from './gods';
import { wizardMode } from './knoxstate';
import { LUDIOS, QUEST, inEndgame, isQstart, isRogueLevel } from './levelflags';
import { uState } from './luck';
import {
  knownBones,
  mapFeat,
  mapseenIds,
  mapseenOf,
  recalcMapseen,
  setAnnotation,
  type MapFeat,
  type MapSeen,
} from './mapseen';
import { mungspaces } from './objnam_read';
import { questStatus } from './queststate';
import { ldrname } from './questpgr';

export const OVERVIEW_ID: DefId = 'nh:overview';
export const ANNOTATE_ID: DefId = 'nh:annotate';

/** getlin()'s buffer less its terminator. ref: include/global.h BUFSZ */
const ANNOTATION_MAX = 255;

/** 0: #overview; 1: the end of a game she survived; 2: of one she died in. */
export type OverviewWhy = 0 | 1 | 2;

interface Seen {
  id: LevelId;
  level: Level;
  ms: Readonly<MapSeen>;
  dnum: number;
}

/** Shops, temples and Delphi from the rooms she has seen. ref: recalc_mapseen() */
interface RoomFeat {
  nshop: number;
  /** One shop's type, 'untended', or null for different types. */
  shoptype: DefId | 'untended' | null;
  ntemple: number;
}

function roomFeat(level: Readonly<Level>, ms: Readonly<MapSeen>): RoomFeat {
  const f: RoomFeat = { nshop: 0, shoptype: null, ntemple: 0 };
  const rooms = Object.keys(ms.rooms ?? {})
    .map(Number)
    .sort((a, b) => a - b);
  for (const r of rooms) {
    const type = level.rooms[r]?.type;
    if (isShopType(type) && type !== undefined) {
      if (ms.rooms?.[String(r)] === 2) f.shoptype = 'untended';
      else if (!f.nshop) f.shoptype = type;
      else if (f.shoptype !== type) f.shoptype = null;
      f.nshop = Math.min(f.nshop + 1, 3);
    } else if (type === TEMPLE) f.ntemple = Math.min(f.ntemple + 1, 3);
  }
  return f;
}

const ofInterest = (f: MapFeat, r: RoomFeat): boolean =>
  f.nfount + f.nsink + f.nthrone + f.naltar + f.ngrave + f.ntree + r.nshop + r.ntemple > 0;

/** The deepest dlevel she has reached in each dungeon (C's dunlev_ureached). */
function ureached(all: readonly Seen[], dungeon: DefId): number {
  let n = 0;
  for (const s of all) if (s.level.dungeon === dungeon && s.level.dlevel > n) n = s.level.dlevel;
  return n;
}

/** Whether a level is worth listing in #overview. ref: src/dungeon.c interest_mapseen() */
function interesting(ctx: Ctx, s: Seen, all: readonly Seen[]): boolean {
  const { state } = ctx;
  if (s.id === state.currentLevel) return true;
  const fl = s.ms.flags ?? {};
  if (fl.notreachable) return false;
  // a level with an automatic annotation
  if (
    fl.oracle ||
    fl.bigroom ||
    isRogueLevel(s.level) ||
    fl.castle ||
    fl.valley ||
    fl.msanctum ||
    fl.vibratingSquare ||
    fl.summons ||
    fl.questing
  )
    return true;
  // in Sokoban every Sokoban level visited; elsewhere the unsolved ones
  const here = getLevel(state);
  if (s.level.dungeon === SOKOBAN && (here.dungeon === SOKOBAN || s.level.sokoban === true))
    return true;
  // in the endgame only the endgame's levels, which have no annotations
  if (inEndgame(state)) return inEndgame(state, s.level);
  return (
    ofInterest(mapFeat(ctx, s.level), roomFeat(s.level, s.ms)) ||
    knownBones(s.ms, wizardMode(state)).length > 0 ||
    s.ms.custom !== undefined ||
    s.ms.br !== undefined ||
    s.level.dlevel === ureached(all, s.level.dungeon)
  );
}

const SOKOBAN: DefId = 'nh:sokoban';

/** A count's phrase: "a fountain", "some fountains", "many fountains". ref: seen_string() */
const countOf = (what: string, n: number): string => `@overview.n.${what}.${String(n)}`;

/** One shop's phrase: "a general store", "an untended shop". ref: shop_string() */
const shopOf = (t: DefId | 'untended' | null): string =>
  t === 'untended'
    ? '@overview.shop.untended'
    : t !== null && SHOP_TYPES.includes(t)
      ? `@overview.shop.${t}`
      : '@overview.shop.unknown';

/** "Stairs down", "Portal", "Sealed portal"... ref: src/dungeon.c br_string2() */
function branchKind(ctx: Ctx, b: { to: DefId; dir?: 'up'; stairs?: 'child' | 'portal' }): string {
  if (b.stairs === 'portal')
    return b.to === QUEST && questStatus(ctx.state).qexpelled
      ? '@overview.br.sealed_portal'
      : '@overview.br.portal';
  // a branch with no stairs at this end: C's "Connection" (BR_NO_END1) going down, its "One way
  // stairs up" (BR_NO_END2: the Planes from level 1) going up, as wizard/where.ts reads them
  if (b.stairs === 'child')
    return b.dir === 'up' ? '@overview.br.one_way_up' : '@overview.br.connection';
  return b.dir === 'up' ? '@overview.br.stairs_up' : '@overview.br.stairs_down';
}

/**
 * One level's lines: the dungeon's heading when it changes, "Level N:" with her annotation and
 * where she is, the remembered features, the automatic annotation, the quest leader's call and
 * the branch she took. ref: src/dungeon.c print_mapseen()
 */
function printMapseen(
  ctx: Ctx,
  s: Seen,
  all: readonly Seen[],
  why: OverviewWhy,
  printdun: boolean,
  out: Msg[],
  killer: string,
): void {
  const { state } = ctx;
  const { level, ms } = s;
  const layout = state.dungeons.find((d) => d.id === level.dungeon);
  if (!layout) return;
  const endgame = inEndgame(state, level);
  // the Quest and Fort Ludios count from 1, to match their other texts
  const depthstart = level.dungeon === QUEST || level.dungeon === LUDIOS ? 1 : layout.depthStart;
  if (printdun) {
    const dungeon = `@${ctx.defs.dungeon(level.dungeon).nameKey}`;
    const entryLev = layout.entry ?? 1;
    const reached = ureached(all, level.dungeon);
    const buildsUp = layout.levels !== null && layout.levels > 1 && entryLev === layout.levels;
    if (reached === entryLev || endgame) out.push({ key: 'overview.dungeon', params: { dungeon } });
    else if (buildsUp)
      out.push({
        key: 'overview.dungeon.levels_up',
        params: {
          dungeon,
          from: depthstart + entryLev - 1,
          to: depthstart + reached - 1,
        },
      });
    else
      out.push({
        key: 'overview.dungeon.levels',
        params: { dungeon, from: depthstart, to: depthstart + reached - 1 },
      });
  }
  // "Level N:", or the plane's name in the endgame
  const sp = specialLevelAt(state, { dungeon: level.dungeon, dlevel: level.dlevel });
  const spName = sp ? ctx.defs.dungeon(level.dungeon).special?.find((x) => x.id === sp.id) : null;
  const head: Msg | string =
    endgame && spName
      ? `@${spName.nameKey}`
      : { key: 'overview.level_n', params: { n: depthstart + level.dlevel - 1 } };
  const here = s.id === state.currentLevel;
  const how = why === 0 ? null : endHow(state);
  const hereKey =
    why === 0 || (why === 1 && how === 'ascended')
      ? 'overview.here.are'
      : why === 1 && how === 'escaped'
        ? 'overview.here.left'
        : 'overview.here.were';
  out.push({
    key: 'overview.line',
    params: {
      head,
      // wizard mode names the special level
      proto:
        wizardMode(state) && sp
          ? { key: 'overview.proto', params: { p: `=${sp.id.replace(/^[^:]*:/, '')}` } }
          : '',
      custom:
        ms.custom !== undefined
          ? { key: 'overview.custom', params: { text: `=${ms.custom}` } }
          : '',
      here: here ? `@${hereKey}` : '',
    },
  });

  // the features, in an order vaguely corresponding to how important they are
  const f = mapFeat(ctx, level);
  const r = roomFeat(level, ms);
  if (ofInterest(f, r)) {
    const items: (string | Msg)[] = [];
    if (r.nshop > 1) items.push(countOf('shop', r.nshop));
    else if (r.nshop === 1) items.push(shopOf(r.shoptype));
    if (f.naltar > 0 || r.ntemple > 0) {
      const ta: string | Msg =
        r.ntemple && f.naltar
          ? {
              key: 'overview.and',
              params: { a: countOf('temple', r.ntemple), b: countOf('altar', f.naltar) },
            }
          : r.ntemple
            ? countOf('temple', r.ntemple)
            : countOf('altar', f.naltar);
      // only print out altar's god if they are all to her god
      const align = uState(state).alignType;
      items.push(
        f.msalign !== null && f.msalign === align
          ? { key: 'overview.to_god', params: { what: ta, god: alignGname(state, align) } }
          : ta,
      );
    }
    if (f.nthrone) items.push(countOf('throne', f.nthrone));
    if (f.nfount) items.push(countOf('fountain', f.nfount));
    if (f.nsink) items.push(countOf('sink', f.nsink));
    if (f.ngrave) items.push(countOf('grave', f.ngrave));
    if (f.ntree) items.push(countOf('tree', f.ntree));
    const params: Params = {};
    items.forEach((it, i) => (params[String.fromCharCode(97 + i)] = it));
    out.push({ key: `overview.feat.${String(items.length)}`, params });
  }

  // the automatic annotations, assumed to be mutually exclusive
  const fl = ms.flags ?? {};
  const q = questStatus(state);
  let note: Msg | null = null;
  if (fl.oracle) note = { key: 'overview.oracle' };
  else if (level.dungeon === SOKOBAN)
    note = { key: level.sokoban ? 'overview.unsolved' : 'overview.solved' };
  else if (fl.bigroom) note = { key: 'overview.bigroom' };
  else if (isRogueLevel(level)) note = { key: 'overview.rogue' };
  else if (isQstart(state, level)) {
    note = { key: fl.notreachable ? 'overview.home_no_way_back' : 'overview.home' };
    if (q.qcompleted) note = { key: 'overview.quest_completed', params: { leader: ldrname(ctx) } };
    else if (fl.questing) note = { key: 'overview.quest_given', params: { leader: ldrname(ctx) } };
  } else if (fl.ludios) note = { key: 'overview.ludios' };
  else if (fl.castle) note = castleNote(ctx, f);
  else if (fl.valley) note = { key: 'overview.valley' };
  else if (fl.vibratingSquare) note = { key: 'overview.gateway' };
  else if (fl.msanctum) note = { key: 'overview.sanctum' };
  if (note) out.push(note);
  // the quest entrance is not exclusive with the big room or the Rogue level
  if (fl.summons) out.push({ key: 'overview.summoned', params: { leader: ldrname(ctx) } });

  // the branch she took; an upward one says which level it leads to, but not to the endgame
  if (ms.br !== undefined) {
    const b = layout.branches.find((x) => x.to === ms.br);
    const child = state.dungeons.find((d) => d.id === ms.br);
    if (b && child) {
      const kind = branchKind(ctx, b);
      const dungeon = `@${ctx.defs.dungeon(child.id).nameKey}`;
      if (b.dir === 'up' && !inEndgame(state, { dungeon: child.id, dlevel: 1 }))
        out.push({
          key: 'overview.branch_level',
          params: { kind, dungeon, n: child.depthStart + (child.entry ?? 1) - 1 },
        });
      else out.push({ key: 'overview.branch', params: { kind, dungeon } });
    }
  }

  // maybe print out bones details; disclosure occurs before bones creation, so listing the dead
  // hero here doesn't give away whether bones are produced
  const diedHere = why === 2 && here;
  const known = knownBones(ms, wizardMode(state) || why > 0);
  let kncnt = known.length + (diedHere ? 1 : 0);
  if (kncnt > 0) {
    out.push({ key: 'overview.resting' });
    if (diedHere && how !== null)
      out.push({
        key: --kncnt ? 'overview.resting.you' : 'overview.resting.you_last',
        params: { how: deathMsg(killer, how) },
      });
    for (const bp of known)
      out.push({
        key: --kncnt ? 'overview.resting.who' : 'overview.resting.who_last',
        params: { who: `=${bp.who}`, how: deathMsg(bp.killer, bp.how) },
      });
  }
}

/** The Castle's line, with the tune once she knows of it. ref: tunesuffix() */
function castleNote(ctx: Ctx, f: MapFeat): Msg {
  const heard = uheardTune(ctx);
  if (!f.castletune || !heard) return { key: 'overview.castle' };
  return heard === 2
    ? { key: 'overview.castle_notes', params: { notes: `=${castleTune(ctx)}` } }
    : { key: 'overview.castle_tune' };
}

/**
 * The overview's lines: the endgame's levels first while she is there, then (unless she is
 * there, or at the end of the game) every other dungeon's, each dungeon's levels in order; at
 * the end of the game every level, interesting or not. ref: src/dungeon.c show_overview(),
 * traverse_mapseenchn()
 */
export function showOverview(ctx: Ctx, why: OverviewWhy, killer = ''): Msg[] {
  const { state } = ctx;
  // lazy initialization
  recalcMapseen(ctx);
  const order = ctx.defs.dungeons.map((d) => d.id);
  const all: Seen[] = [];
  for (const id of mapseenIds(state)) {
    const level = state.levels[id];
    const ms = mapseenOf(state, id);
    if (level && ms) all.push({ id, level, ms, dnum: order.indexOf(level.dungeon) });
  }
  all.sort((a, b) => a.dnum - b.dnum || a.level.dlevel - b.level.dlevel);
  const out: Msg[] = [];
  let lastdun = -1;
  const traverse = (endgame: boolean): void => {
    for (const s of all) {
      if (inEndgame(state, s.level) !== endgame) continue;
      if (why !== 0 || interesting(ctx, s, all)) {
        printMapseen(ctx, s, all, why, s.dnum !== lastdun, out, killer);
        lastdun = s.dnum;
      }
    }
  };
  if (inEndgame(state)) traverse(true);
  if (why > 0 || !inEndgame(state)) traverse(false);
  return out;
}

/** #overview (^O), offered on herself; takes no time. ref: src/dungeon.c dooverview() */
const overviewAction: ActionDef = {
  id: OVERVIEW_ID,
  labelKey: `action.${OVERVIEW_ID}`,
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self'
      ? [{ action: { type: 'mod', action: OVERVIEW_ID }, labelKey: `action.${OVERVIEW_ID}` }]
      : [],
  perform(ctx) {
    ctx.emit({ type: 'list', titleKey: 'overview.title', items: showOverview(ctx, 0) });
    return 0;
  },
};

/**
 * "What do you want to call this dungeon level?" (or "Replace annotation ... with?"), answered
 * by #annotate: also #name's "record an annotation for the current level".
 * ref: src/dungeon.c donamelevel()
 */
export function askAnnotation(ctx: Ctx): void {
  const ms = mapseenOf(ctx.state, ctx.state.currentLevel);
  if (!ms) return;
  const custom = ms.custom;
  ctx.ask(
    custom === undefined
      ? { id: 'annotate', kind: 'text', key: 'overview.ask', maxLength: ANNOTATION_MAX }
      : {
          id: 'annotate',
          kind: 'text',
          key: custom.length > 30 ? 'overview.ask_replace_long' : 'overview.ask_replace',
          params: { text: `=${custom.slice(0, 30)}` },
          maxLength: ANNOTATION_MAX,
        },
    ANNOTATE_ID,
    ctx.state.currentLevel,
  );
}

/**
 * #annotate (M-A), offered on herself; takes no time: "What do you want to call this dungeon
 * level?", or "Replace annotation "..." with?" when it has one. An empty answer keeps it, an
 * all-blank one removes it. A leading '@' is dropped (message parameters starting with it are
 * read as keys), as #name does. ref: src/dungeon.c donamelevel(), query_annotation()
 */
const annotateAction: ActionDef = {
  id: ANNOTATE_ID,
  labelKey: `action.${ANNOTATE_ID}`,
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self'
      ? [{ action: { type: 'mod', action: ANNOTATE_ID }, labelKey: `action.${ANNOTATE_ID}` }]
      : [],
  perform(ctx) {
    askAnnotation(ctx);
    return 0;
  },
  answer(ctx, value, data) {
    // empty input or ESC means don't add or change the annotation
    if (typeof value !== 'string' || value === '' || typeof data !== 'string') return 0;
    // strip leading and trailing spaces, compress out consecutive spaces
    setAnnotation(ctx, data, mungspaces(value).replace(/^[@{]+/, ''));
    return 0;
  },
};

/**
 * The end-of-game question "Do you want to see the dungeon overview?", after the conduct;
 * `killer` is the game over's (her own resting place line when she died).
 * ref: src/end.c disclose()
 */
export function discloseOverview(ctx: Ctx, killer = ''): void {
  // C's `how >= PANICKED`: she quit, escaped or ascended
  const how = endHow(ctx.state);
  const alive = how === 'escaped' || how === 'ascended' || how === 'quit';
  ctx.emit({
    type: 'list',
    ask: 'end.ask.overview',
    titleKey: 'overview.title',
    items: showOverview(ctx, alive ? 1 : 2, killer),
  });
}

export function registerOverview(api: ModApi): void {
  api.defineAction(overviewAction);
  api.defineAction(annotateAction);
}
