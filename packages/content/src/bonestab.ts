// What a bones file carries of `modData.nh` (m31 Q1): every key of the content mod's flat state
// bag and every content timer kind, classified. A bones level travels as a slice of the dead
// game (bonesfile.ts): the Level, its entities, its timers and the parts of these tables that
// belong to them. Each key is
// - `game`: the hero's or the game's (her attributes, skills, conduct, knowledge, the artifacts
//   that exist, the monsters born and killed, occupations, migrating monsters and objects): left
//   behind, as C's bones file holds none of `u`, `svc.context` or the game's other globals;
// - `entity`: keyed by entity id, the carried entities' entries rekeyed to their new ids (C keeps
//   these in struct monst / struct obj and their mextra/oextra); a value function remaps ids or
//   levels inside, or moves a countdown kept as a turn onto the new clock;
// - `level`: keyed by level id, the bones level's entry rekeyed to its new id (C keeps these in
//   the level file: the location bits, level flags, engravings, damage, regions);
// - `custom`: cut out and filed by its own functions.
// A key missing here is left behind in play and throws in strict mode (the tests), so a later
// milestone adding a table adds one line here (the soaks and the golden run extract their final
// level once to check it). A leaf (core only): the rules read the stored shapes directly, so
// extracting does not drag the tables' owners in.
// ref: src/save.c savelev(), savemonchn(), saveobjchn(); src/restore.c getlev(),
// reset_oattached_mids(), bones_time_adjust(); src/timeout.c restore_timers()
import type { Ctx, EntityId, GameState, Json, LevelId } from '@nh/core';
import { SLIME_MOLD, fruitadd, fruitName } from './fruit';

/** An old entity id's new id, or null when the entity did not come along. */
export type IdMap = (oldId: number) => number | null;

/** How references in carried data are carried over. */
export interface Remap {
  /** Old entity id -> new id (C's lookup_id_mapping()). */
  id: IdMap;
  /** The bones level's old id -> its new id; null for any other level. */
  level(old: LevelId): LevelId | null;
  /** A turn of the dead game's clock on this game's (C's `moves - omoves + t`). */
  turn(t: number): number;
  /** The bones level's id in the dead game and in this one. */
  from: LevelId;
  to: LevelId;
}

export type TableRule =
  | 'game'
  | 'entity'
  | 'level'
  | { entity: (v: Json, r: Remap) => Json | null }
  | { level: (v: Json, r: Remap) => Json | null }
  | {
      custom: {
        out(
          state: Readonly<GameState>,
          level: LevelId,
          ids: ReadonlySet<EntityId>,
        ): Json | undefined;
        in(ctx: Ctx, part: Json, r: Remap): void;
      };
    };

/** A content timer kind: its data fields holding entity ids, or the one holding a level id. */
export interface TimerRule {
  ids: readonly string[];
  level?: string;
}

type Table = { [k: string]: Json };

/** A plain JSON object (not an array). */
export const isTable = (v: unknown): v is Table =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

const nhTable = (state: Readonly<GameState>): Table | null => {
  const nh = state.modData['nh'];
  return isTable(nh) ? nh : null;
};

const nhWrite = (ctx: Pick<Ctx, 'state'>): Table => {
  const nh = ctx.state.modData['nh'];
  if (isTable(nh)) return nh;
  const fresh: Table = {};
  ctx.state.modData['nh'] = fresh;
  return fresh;
};

/** An id kept as a value, remapped (null: its entity stayed behind). */
const idValue = (v: Json, r: Remap): Json | null => (typeof v === 'number' ? r.id(v) : null);

/** A list of ids, remapped; those left behind are dropped. */
const idList = (v: Json, r: Remap): number[] =>
  Array.isArray(v)
    ? v.flatMap((x) => {
        const id = typeof x === 'number' ? r.id(x) : null;
        return id === null ? [] : [id];
      })
    : [];

/** Field `k` of an object value: the bones level's id becomes the new one. */
const withLevel =
  (...ks: string[]) =>
  (v: Json, r: Remap): Json | null => {
    if (!isTable(v)) return v;
    for (const k of ks) {
      const lv = typeof v[k] === 'string' ? r.level(v[k]) : null;
      if (lv !== null) v[k] = lv;
    }
    return v;
  };

/** An entity-keyed table's keys in ascending id order. */
export const numericKeys = (t: Readonly<Table>): string[] =>
  Object.keys(t).sort((a, b) => Number(a) - Number(b));

/** The entries of an entity-keyed table whose entities go. */
export function entityPart(v: Json | undefined, ids: ReadonlySet<EntityId>): Json | undefined {
  if (!isTable(v)) return undefined;
  const out: Table = {};
  for (const k of numericKeys(v)) if (ids.has(Number(k))) out[k] = v[k] as Json;
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * The shopkeeper: his shop's level (C's restshk() re-points it at the new level in getbones())
 * and the bill's objects; a line whose object stayed behind (used up, or hers) is dropped.
 * ref: src/restore.c restshk()
 */
function eshkIn(v: Json, r: Remap): Json | null {
  withLevel('shoplevel')(v, r);
  if (isTable(v) && Array.isArray(v['bill']))
    v['bill'] = v['bill'].filter((b) => {
      if (!isTable(b)) return false;
      const id = idValue(b['oid'] as Json, r);
      if (id === null) return false;
      b['oid'] = id;
      return true;
    });
  return v;
}

/** A long worm's segments, tail end first; its record goes only with all of them. */
function wormIn(v: Json, r: Remap): Json | null {
  if (!isTable(v) || !Array.isArray(v['segs'])) return null;
  const segs = idList(v['segs'], r);
  if (segs.length !== v['segs'].length) return null;
  v['segs'] = segs;
  return v;
}

/**
 * Saved monster traits (omonst.ts): each saved row goes through its own table's rule (the pet's
 * EDOG, a table of the game's, stays behind), and the pet's owner died: neither tame nor
 * peaceful. ref: src/restore.c reset_oattached_mids() (ghostly: `mtmp->mpeaceful = mtmp->mtame
 * = 0`)
 */
function omonstIn(v: Json, r: Remap): Json | null {
  if (!isTable(v) || !isTable(v['c']) || !isTable(v['rows'])) return null;
  const m = v['c']['monster'];
  if (isTable(m)) {
    delete m['tame'];
    m['peaceful'] = false;
  }
  const rows: Table = {};
  const old = v['rows'];
  for (const k of Object.keys(old).sort()) {
    const rule = BONES_TABLES[k];
    const val = old[k] as Json;
    if (rule === 'entity') rows[k] = val;
    else if (typeof rule === 'object' && 'entity' in rule) {
      const out = rule.entity(val, r);
      if (out !== null) rows[k] = out;
    }
  }
  v['rows'] = rows;
  return v;
}

/**
 * Lit objects' burn records: the turn due moves onto the new clock with its timer, and the new
 * game's token counter skips past the carried tokens, so a token handed out later never matches
 * a carried timer. ref: src/timeout.c restore_timers()
 */
const burn: TableRule = {
  custom: {
    out: (state, _level, ids) => entityPart(nhTable(state)?.['burn'], ids),
    in(ctx, part, r) {
      if (!isTable(part)) return;
      const nh = nhWrite(ctx);
      const t = isTable(nh['burn']) ? nh['burn'] : (nh['burn'] = {});
      let tok = typeof nh['burnTok'] === 'number' ? nh['burnTok'] : 0;
      for (const k of numericKeys(part)) {
        const rec = part[k];
        const id = r.id(Number(k));
        if (id === null || !isTable(rec) || typeof rec['due'] !== 'number') continue;
        t[String(id)] = { ...rec, due: r.turn(rec['due']) };
        if (typeof rec['tok'] === 'number') tok = Math.max(tok, rec['tok']);
      }
      nh['burnTok'] = tok;
    },
  },
};

/**
 * Vault guards: a guard on the level comes with his entry; a parked one (his corridor still to
 * be taken back: no entity, C's guard at 0,0 on the level's monster list) comes as an entry under
 * a fresh id (C's next_ident()). ref: src/vault.c parkguard(); src/restore.c restmonchn()
 */
const egd: TableRule = {
  custom: {
    out(state, level, ids) {
      const t = nhTable(state)?.['egd'];
      if (!isTable(t)) return undefined;
      const out: Table = {};
      for (const k of numericKeys(t)) {
        const g = t[k];
        const parked = !state.entities[k] && isTable(g) && g['gdlevel'] === level;
        if (ids.has(Number(k)) || parked) out[k] = g as Json;
      }
      return Object.keys(out).length > 0 ? out : undefined;
    },
    in(ctx, part, r) {
      if (!isTable(part)) return;
      const nh = nhWrite(ctx);
      const t = isTable(nh['egd']) ? nh['egd'] : (nh['egd'] = {});
      for (const k of numericKeys(part)) {
        const id = r.id(Number(k)) ?? ctx.state.nextEntityId++;
        t[String(id)] = withLevel('gdlevel')(part[k] as Json, r);
      }
    },
  },
};

/**
 * Named fruits: each carried slime mold takes its fruit's name along (whether or not the dead
 * game kept a chain), and becomes the fruit of that name in this game, added when missing (a
 * bones level's fruits never need the dead game's ids). Read for every bones level, as C's
 * savefruitchn() always writes the chain. ref: src/bones.c goodfruit(), savebones() (the fids
 * marked nonexistent first); src/restore.c ghostfruit()
 */
const fruits: TableRule = {
  custom: {
    out(state, _level, ids) {
      const out: Table = {};
      for (const id of [...ids].sort((a, b) => a - b)) {
        const it = state.entities[String(id)];
        if (it?.def === SLIME_MOLD && it.c.item) out[String(id)] = fruitName(state, it.c.item.spe);
      }
      return Object.keys(out).length > 0 ? out : undefined;
    },
    in(ctx, part, r) {
      if (!isTable(part)) return;
      for (const k of numericKeys(part)) {
        const id = r.id(Number(k));
        const name = part[k];
        const it = id === null ? undefined : ctx.state.entities[String(id)]?.c.item;
        if (it && typeof name === 'string') it.spe = fruitadd(ctx, name);
      }
    },
  },
};

/** C's `level.flags.graveyard`: the list of graveyard levels gains the new id. */
const graveyard: TableRule = {
  custom: {
    out(state, level) {
      const l = nhTable(state)?.['graveyard'];
      return Array.isArray(l) && l.includes(level) ? true : undefined;
    },
    in(ctx, part, r) {
      if (part !== true) return;
      const nh = nhWrite(ctx);
      const l = Array.isArray(nh['graveyard']) ? nh['graveyard'] : [];
      if (!l.includes(r.to)) nh['graveyard'] = [...l, r.to].sort();
    },
  },
};

/**
 * Every `modData.nh` key. Turn stamps C keeps as absolute moves stay as they are (C does not
 * adjust them on a bones level: engravings' `engr_time`, a worm's `wgrowtime`, a priest's
 * times); countdowns stay countdowns.
 */
export const BONES_TABLES: Readonly<Record<string, TableRule>> = {
  // --- the hero and the game ---
  abon: 'game',
  achieve: 'game',
  aexe: 'game',
  afternmv: 'game',
  amax: 'game',
  arti: 'game', // the artifacts that exist (getbones() un-creates what comes back: bonesload.ts)
  attrHeld: 'game',
  besieged: 'game', // elemental_clog()'s static msgmv: the turn of "You feel besieged."
  bldrpush: 'game',
  born: 'game',
  burnTok: 'game', // the token counter (burn's rule moves it past the carried tokens)
  called: 'game',
  cknown: 'game', // her knowledge of objects (resetobjs() clears it on the objects)
  conduct: 'game',
  corpsenmDigested: 'game',
  debugMongen: 'game',
  delayedKiller: 'game',
  digging: 'game',
  edog: 'game', // pets become wild: savebones() `mtmp->mtame = mtmp->mpeaceful = 0`
  endHow: 'game',
  extinct: 'game',
  familiar: 'game', // goto_level()'s `familiar`, only from getbones() to the arrival (bonesopt.ts)
  followmsg: 'game',
  fumbleFrom: 'game',
  gehennomEntered: 'game',
  genoKiller: 'game',
  genocided: 'game',
  handed: 'game', // u.uhandedness (handed.ts)
  jingle: 'game',
  knowsEgg: 'game',
  knox: 'game',
  lastinvnr: 'game',
  legSides: 'game',
  legsHurt: 'game',
  levAtWill: 'game',
  levelLeft: 'game', // when she left each level (the new game's levels are its own)
  lknown: 'game',
  mapseen: 'game', // her overview (init_mapseen() runs on arrival)
  migrObj: 'game', // bound for a level: C's migrating_objs are the game's (the entities stay behind)
  migrVia: 'game',
  migrWTower: 'game',
  migrXY: 'game', // MIGR_APPROX_XY's old spot (limbo: overcrowd.ts)
  migrating: 'game', // C's migrating_mons
  mvlChange: 'game',
  nextAttribCheck: 'game',
  noise: 'game',
  nomovemsg: 'game',
  numbones: 'game', // u.uroleplay.numbones (bonesload.ts)
  novel: 'game', // svc.context.novel, the passages left to read (tribute.ts)
  nudist: 'game', // u.uroleplay.nudist, the conduct (roleplay.ts)
  oldcap: 'game',
  oracle: 'game',
  pantheon: 'game',
  poleHitmon: 'game', // C's context.polearm (restored only when not ghostly)
  prevDecor: 'game', // iflags.prev_decor (decorstate.ts)
  prize: 'game',
  punish: 'game', // uball/uchain (ballstate.ts); savebones() unpunishes first
  pw: 'game',
  quest: 'game',
  readTribute: 'game', // u.uevent.read_tribute (tribute.ts)
  regionLeft: 'game',
  rknown: 'game',
  savedHs: 'game',
  seerTurn: 'game',
  sick: 'game',
  skillAdvance: 'game',
  skillMax: 'game',
  skillRecord: 'game',
  skills: 'game',
  skillsAdvanced: 'game',
  spbook: 'game', // C's context.spbook (restored only when not ghostly)
  spells: 'game',
  stealmid: 'game',
  stealoid: 'game',
  steed: 'game', // she is off her steed before bones (dismount_steed(DISMOUNT_BONES))
  stethoscopeSeq: 'game',
  strLoss: 'game',
  themePost: 'game', // only while a level is made
  themerm: 'game',
  tin: 'game', // C's context.tin
  tknown: 'game',
  tourNewLevel: 'game',
  trapset: 'game',
  tribute: 'game', // svc.context.tribute: the bookstore's novel, Death's notice (tribute.ts)
  tune: 'game',
  twoweap: 'game',
  u: 'game',
  ucreamedUntil: 'game',
  uedibility: 'game',
  ueninc: 'game',
  ugender: 'game',
  ugraveArise: 'game', // u.ugrave_arise (ugrave.ts)
  ulevelmax: 'game',
  ulycn: 'game',
  uheardTune: 'game',
  uhpinc: 'game',
  uinvault: 'game',
  uinwater: 'game',
  umoney0: 'game',
  umoved: 'game',
  uopenedDbridge: 'game',
  upoly: 'game',
  uquiver: 'game', // the quiver (quiver.ts)
  urexp: 'game',
  urooms: 'game',
  uspell: 'game',
  ustuck: 'game',
  uswallow: 'game',
  uswapwep: 'game',
  utrack: 'game', // her trail (track.ts; C's utrack[], saved with the game)
  utrap: 'game',
  uvibrated: 'game',
  vanquished: 'game',
  victual: 'game', // C's context.victual (restored only when not ghostly)
  vomiting: 'game',
  wailmsg: 'game', // maybe_wail()'s last turn (wail.ts)
  weaponSlots: 'game',
  whoosh: 'game',
  wizBones: 'game', // wizard mode's bones questions (bonesopt.ts)
  wormMigr: 'game',
  xlock: 'game',

  // --- the level's monsters and objects (struct monst, struct obj, their mextra/oextra) ---
  burn,
  cham: 'entity',
  ebones: 'entity', // EBONES: who the risen hero or ghost was (bones.ts)
  egd,
  emin: 'entity',
  fruits, // the fruit chain and current fruit (fruit.ts): the carried slime molds' names
  epri: { entity: withLevel('shrlevel') }, // restpriest() re-points it (bonesload.ts)
  eshk: { entity: eshkIn },
  gearchk: 'entity',
  ghostly: 'entity', // obj->ghostly: savebones() sets it, fix_ghostly_obj() clears it (ghostly.ts)
  historic: 'entity',
  iswiz: 'entity',
  leash: { entity: idValue }, // unleash_all() empties it first; a leash names its pet
  mappear: 'entity',
  mblinded: 'entity',
  mcan: 'entity',
  mconf: 'entity',
  meating: 'entity',
  mfemale: 'entity',
  mflee: 'entity',
  mfrozen: 'entity',
  mgenmklev: 'entity', // made with its level (mstate.ts; mm_aggression())
  mintrinsics: 'entity', // mintrinsics given at death (mresist.ts)
  minvis: 'entity',
  mname: 'entity',
  mrevived: 'entity',
  mseenres: 'entity',
  mspecUsed: 'entity',
  mspeed: 'entity',
  mstrat: 'entity',
  mstun: 'entity',
  mtrack: 'entity',
  mtrapped: 'entity',
  mtrapseen: 'entity',
  mundetected: 'entity',
  mux: 'entity',
  mwandexp: 'entity',
  nowep: 'entity',
  ogender: 'entity',
  omonst: { entity: omonstIn }, // saved monster traits of corpses and statues (omonst.ts)
  opoisoned: 'entity', // obj->opoisoned (poisonstate.ts)
  globOwt: 'entity', // a glob's obj->owt (globstate.ts)
  ballOwt: 'entity', // a heavy iron ball's obj->owt once made heavier (ballstate.ts)
  novelidx: 'entity', // a novel's obj->novelidx (noveltitle.ts)
  greased: 'entity', // obj->greased (greasestate.ts)
  howLost: { entity: () => null }, // obj->how_lost: resetobjs() clears it (howlost.ts)
  otrapped: 'entity',
  saddled: { entity: idValue }, // a worn saddle -> its monster
  spestudied: 'entity',
  wormTail: { entity: idValue }, // segment -> its worm
  worms: { entity: wormIn },

  // --- the level (the location bits, level flags, engravings, damage, regions) ---
  bubbles: 'level',
  buried: { level: (v, r) => (Array.isArray(v) ? remapBuried(v, r) : null) },
  cemetery: 'level', // svl.level.bonesinfo, the dead heroes' records (bonesopt.ts)
  damage: {
    // ref: src/restore.c restdamage() `if (ghostly) tmp_dam->when += (moves - omoves)`
    level: (v, r) =>
      Array.isArray(v)
        ? v.map((d) =>
            isTable(d) && typeof d['when'] === 'number' ? { ...d, when: r.turn(d['when']) } : d,
          )
        : null,
  },
  doorTraps: 'level',
  drawbridges: 'level',
  emptyGraves: 'level', // the location's emptygrave bit (grave.ts)
  engr: 'level',
  fountains: 'level',
  graves: 'level',
  graveyard,
  icedpool: 'level',
  levelFeat: 'level',
  levflags: {
    // VISITED is the game's level_info, not the level's
    level: (v) => {
      if (!isTable(v)) return null;
      delete v['visited'];
      return Object.keys(v).length > 0 ? v : null;
    },
  },
  nicheTraps: 'level',
  regions: 'level', // rest_regions() ghostly: bonesload.ts
  sinks: 'level',
  stairsUsed: 'level', // C's stairway u_traversed bits travel with the level
  // ref: src/restore.c rest_adjust_levelflags(), bones_time_adjust()
  stasis: { level: (v, r) => (typeof v === 'number' ? r.turn(v) : null) },
  thrones: 'level',
  trees: 'level',
  vaultTele: 'level',
  watchWarned: 'level',
};

/** A level's buried objects: their ids remapped (newest first, as C's buriedobjlist). */
function remapBuried(v: Json[], r: Remap): Json[] {
  return v.flatMap((b) => {
    if (!isTable(b)) return [];
    const id = idValue(b['id'] as Json, r);
    return id === null ? [] : [{ ...b, id }];
  });
}

/**
 * Every content timer kind: which data fields hold entity ids (the timer goes when they all
 * go), or which holds the level (it goes with that level); neither: the game's (left behind).
 * ref: src/timeout.c relink_timers() (object timers by o_id), restore_timers()
 */
export const BONES_TIMERS: Readonly<Record<string, TimerRule>> = {
  'nh:burn_object': { ids: ['item'] },
  'nh:fig_transform': { ids: ['id'] },
  'nh:hatch_egg': { ids: ['id'] },
  'nh:melt_ice_away': { ids: [], level: 'level' },
  'nh:prayer_done': { ids: [] }, // hers
  'nh:revive_mon': { ids: ['id'] },
  'nh:rot_corpse': { ids: ['id'] },
  'nh:rot_organic': { ids: ['id'] },
  'nh:shrink_glob': { ids: ['id'] },
  'nh:zombify_mon': { ids: ['id'] },
};

let strict = false;

/** Unclassified `modData.nh` keys and timer kinds throw in extractBones() (tests). */
export function setBonesStrict(on: boolean): void {
  strict = on;
}

/** Whether unclassified keys throw. */
export const bonesStrict = (): boolean => strict;
