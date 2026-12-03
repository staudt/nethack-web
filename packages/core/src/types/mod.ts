import type { ActionType, Dir, PlayerAction } from './action';
import type { DefId, EntityId, Glyph, Json, LevelId, Msg, Pos } from './common';
import type { Alignment, ArmorSlot, Dice, Entity, Gender } from './entity';
import type { GameEvent } from './event';
import type { Level, LevelRef, Trap } from './level';
import type { ActionOffer, CoreQuery, OptionKind, Target } from './query';
import type { Rng } from './rng';
import type { GameOver, GameState } from './state';
import type { Prompt } from './prompt';

export interface TerrainDef {
  id: DefId;
  nameKey: string;
  passable: boolean;
  opaque: boolean;
  /** A locked door is a closed door that won't open (ref: rm.h D_LOCKED). */
  door?: 'closed' | 'locked' | 'open' | 'doorway';
  stairs?: 'up' | 'down';
  glyph: Glyph;
  /** Hidden terrain (secret doors/corridors) is shown to clients as this terrain instead. */
  looksLike?: DefId;
  /**
   * A liquid (ref: src/dbridge.c is_pool(), is_lava()): pools, moats and walls of water are
   * 'water', lava and walls of lava 'lava'. Core keeps traps off it, keeps arrivals and travel
   * paths out of it and shows no object or trap on it (ref: include/display.h covers_objects());
   * what happens to whoever enters it is the mod's business. Liquids are usually `passable`.
   */
  liquid?: 'water' | 'lava';
}

/**
 * A role the hero can start as. Only what core and the character menus need lives here; the
 * mechanics (kits, skills, attributes, spells, gods) stay in the defining mod's own tables.
 * ref: src/role.c roles[]
 */
export interface RoleDef {
  id: DefId;
  nameKey: string;
  /** The name of a female hero when it differs (Cavewoman, Priestess). */
  nameKeyFemale?: string;
  speed: number;
  /** The player's map glyph; the player entity's `def` is the role id. */
  glyph: Glyph;
  /** Movement gained at the end of each turn (ref: src/allmain.c u_calc_moveamt); defaults to speed. */
  movement?(ctx: Ctx, hero: EntityId): number;
  /** The RaceDef ids the role allows; the first is the default. ref: roles[].allow */
  races: readonly DefId[];
  /** The genders the role allows; the first is the default. */
  genders: readonly Gender[];
  /** The alignments the role allows; the first is the default. */
  aligns: readonly Alignment[];
  /** Position in the character menus (lowest first); roles without one follow in registration order. */
  order?: number;
}

/** A race the hero can start as. ref: src/role.c races[] */
export interface RaceDef {
  id: DefId;
  /** The noun ("dwarf"). */
  nameKey: string;
  /** The adjective ("dwarven"). */
  adjKey: string;
  /** The genders and alignments the race allows (a role must allow them too). */
  genders: readonly Gender[];
  aligns: readonly Alignment[];
}

/** ref: include/objclass.h enum obj_class_types (the classes implemented so far). */
export type ObjectClass =
  | 'weapon'
  | 'armor'
  | 'ring'
  | 'amulet'
  | 'tool'
  | 'food'
  | 'potion'
  | 'scroll'
  | 'spellbook'
  | 'wand'
  | 'coin'
  | 'gem'
  | 'rock'
  /** The heavy iron ball (ref: BALL_CLASS): punishment's ball. */
  | 'ball'
  /** The iron chain (ref: CHAIN_CLASS): punishment's chain. */
  | 'chain'
  /** Spit venom (ref: VENOM_CLASS): made when spat, never generated at random. */
  | 'venom';

/** Where a wand is aimed (ref: include/objclass.h NODIR, IMMEDIATE, RAY). */
export type WandDir = 'nodir' | 'immediate' | 'ray';

/** An object type, ported from struct objclass (ref: include/objclass.h, include/objects.h). */
export interface ObjectDef {
  id: DefId;
  /** The actual name ("potion of healing"). */
  nameKey: string;
  class: ObjectClass;
  glyph: Glyph;
  /** Fixed unidentified description ("crude dagger"); classes with shuffled appearances leave it out. */
  descKey?: string;
  /** Generation probability within its class (oc_prob). */
  prob: number;
  /** oc_weight */
  weight: number;
  /** oc_cost */
  cost: number;
  /** One of NetHack's materials, lowercased ('iron', 'wood', 'cloth', 'glass', ...). */
  material: string;
  /** oc_merge: equal instances stack. */
  merge: boolean;
  /** oc_magic */
  magic: boolean;
  /** oc_delay: turns to put on/take off armor, or to eat. */
  delay: number;
  weapon?: {
    small: Dice;
    large: Dice;
    /** oc_hitbon */
    hitBonus: number;
    /** Weapon skill name, e.g. 'dagger', 'spear'. */
    skill: string;
    bimanual: boolean;
    kind: 'pierce' | 'slash' | 'whack';
    /**
     * Launchers fire ammo whose `skill` matches theirs (ref: objclass.h is_launcher/is_ammo, where
     * ammo has a negative oc_skill); missiles (darts) are thrown by hand (is_missile).
     */
    role?: 'launcher' | 'ammo' | 'missile';
  };
  armor?: { slot: ArmorSlot; ac: number; mc: number };
  food?: { nutrition: number };
  /**
   * The property this object confers while worn or carried, e.g. 'fire_res' (oc_oprop); keys are
   * content-defined, as in `Components.props`.
   */
  prop?: string;
  /** Wands: how the wand is aimed (oc_dir). */
  wand?: { dir: WandDir };
  /**
   * Containers (ref: objclass.h Is_container, Is_box). `capacity` is the weight limit, null for
   * none; `box` for large boxes and chests (they can be locked); `holding` for a bag of holding.
   */
  container?: { capacity: number | null; box: boolean; holding?: boolean };
  /** Spellbooks: the spell level 1..7 (oc_level), 0 for blank paper. */
  spellbook?: { level: number };
  /**
   * A boulder: it blocks sight like a wall where it lies on the floor and always lies on top of
   * its pile. Core uses it for vision (`sightBlockers`) and pile order only; pushing and every
   * other rule are content's. ref: src/vision.c does_block(), src/mkobj.c place_object()
   */
  boulder?: true;
  /**
   * A per-instance shown id (a legend key, usually an AppearanceDef) for this item, or null for
   * the usual one (`state.appearances[def]` or the def). Used wherever core shows a floor or
   * carried item: the view, object memory and `describe()`. Must read state only (no RNG).
   * Vanilla draws a statue as the monster it depicts. ref: include/display.h obj_to_glyph()
   */
  appearanceOf?(state: Readonly<GameState>, defs: Registry, item: Entity): DefId | null;
  /** Effect when quaffed or read; called by content's actions. */
  use?(ctx: Ctx, user: EntityId, item: EntityId): void;
  /**
   * Effect when zapped; called by content's actions. `dir` is a direction, 'self' (zapped at the
   * user) or null for a 'nodir' wand. ref: src/zap.c weffects()
   */
  zap?(ctx: Ctx, user: EntityId, item: EntityId, dir: Dir | 'self' | null): void;
}

/** A randomized description ("ruby potion") with its glyph; assigned per game via `state.appearances`. */
export interface AppearanceDef {
  id: DefId;
  nameKey: string;
  class: ObjectClass;
  glyph: Glyph;
  /**
   * A monster memory marker (vanilla's remembered-unseen `I`): kept on a visible cell while no
   * perceived monster is there. Other ids in monster memory (a remembered monster, warning digit
   * or disguise) are cleared when their cell is seen empty. ref: src/display.c map_invisible()
   */
  marker?: true;
}

/**
 * A symbol set: other characters (and maybe one colour) for the legend while the hero is on a
 * level whose LevelDef names it (vanilla's is the Rogue level's). Core resolves the legend of
 * every full snapshot through it, so renderers draw it with no change of their own, and
 * `ViewSnapshot.symset` names it. Ids or classes it leaves out keep their own glyphs.
 * ref: src/symbols.c init_rogue_symbols(), assign_graphics(); src/drawing.c def_r_oc_syms[];
 * src/display.c reset_glyphmap() (GMAP_ROGUELEVEL)
 */
export interface SymsetDef {
  id: DefId;
  nameKey: string;
  /** A character per legend id (terrain, role, monster, object, appearance or trap). */
  glyphs?: Readonly<Record<DefId, string>>;
  /**
   * A character for every object and (non-marker) appearance of a class, as C's per-class
   * object symbols; a `glyphs` entry for the id wins.
   */
  classes?: Readonly<Partial<Record<ObjectClass, string>>>;
  /** Every glyph is drawn in this colour (C's NO_COLOR on the Rogue level). */
  fg?: string;
}

/** A bottom-line field computed from state (AC, gold, hunger); null leaves it out. ref: src/botl.c */
export interface StatusDef {
  id: DefId;
  /** Key in `ViewSnapshot.status`; a def may replace a built-in field. */
  field: string;
  value(state: Readonly<GameState>, defs: Registry): string | number | null;
}

/**
 * How the hero perceives the map, beyond plain sight: blindness, extra senses (telepathy) and
 * altered appearances (hallucination). Core vision and the view consult every registered def.
 * All functions read state only and must be deterministic (no RNG): derive any "random" choice
 * from state, e.g. from `turn` and the entity id. ref: src/display.c, src/vision.c
 */
export interface PerceptionDef {
  id: DefId;
  /** True when the hero cannot see; if any def says so, no cell is visible. */
  blind?(state: Readonly<GameState>, defs: Registry): boolean;
  /** True to show this monster although its cell is not visible (telepathy, warning…). */
  senses?(state: Readonly<GameState>, defs: Registry, mon: Entity): boolean;
  /**
   * A legend key (a monster, object or appearance def) to show instead of this creature's or
   * floor object's own glyph, or null for no change. The first def that answers wins.
   */
  shownAs?(state: Readonly<GameState>, defs: Registry, e: Entity): DefId | null;
  /**
   * True when the hero does not see this monster although its cell is visible (invisibility).
   * A hidden monster is left out of the view, `describe()`, `actionsFor()` and monster memory
   * (its cell counts as empty, but a marker there stays) unless some `senses` is true.
   * ref: src/display.h mon_visible()
   */
  hides?(state: Readonly<GameState>, defs: Registry, mon: Entity): boolean;
  /**
   * How the hero is shown to herself: `g` replaces her glyph (a legend key, e.g. a polymorph
   * form) and `unseen` says she cannot see herself (invisible without see invisible). The first
   * non-null answer wins. ref: src/display.c display_self(), src/display.h canspotself()
   */
  self?(state: Readonly<GameState>, defs: Registry): SelfView | null;
  /**
   * Light sources (lit lamps, a lit monster): cells within `radius` that the source can see are
   * lit for the hero, as if `Level.lit` were set. Radius is clamped to 0..15; sources on other
   * levels are ignored. ref: src/light.c do_light_sources()
   */
  lights?(state: Readonly<GameState>, defs: Registry): LightSource[];
  /**
   * m25: cells of `level` drawn with an appearance while they are in sight (C's visible regions:
   * a gas cloud). On a visible cell the overlay hides the terrain, objects and traps there and
   * every monster but those that override it (sensed, or seen and within the X-ray range, at
   * least adjacent); nothing under it is remembered while it is shown, and the overlay itself is
   * never remembered. An `opaque` overlay blocks sight like a wall (`computeVisible()` and
   * `sightBlockers()`). Derived from state each refresh (no saved overlay state). The first
   * def's overlay on a cell gives the glyph; a cell is opaque when any overlay on it is.
   * ref: src/display.c newsym(), show_region(), mon_overrides_region(); src/vision.c does_block()
   */
  overlays?(state: Readonly<GameState>, defs: Registry, level: LevelId): readonly CellOverlay[];
  /**
   * m25: the hero's X-ray range (C's `u.xray_range`): every cell within that circle is in sight,
   * through walls and in the dark. 0 (or absent) for none; the largest answer wins, clamped to
   * 0..15. ref: src/vision.c vision_recalc()
   */
  xray?(state: Readonly<GameState>, defs: Registry): number;
  /**
   * m30: the hero's sight confined to these cells of her current level (C's Underwater: a
   * submerged hero sees only the water next to her), or null for no change; the first non-null
   * answer wins and positions off the level are dropped. While confined, the visible cells are
   * exactly these (light and night vision do not apply; blindness still sees none; X-ray still
   * adds its circle), and the view shows only these cells and her own: every other cell is drawn
   * blank and left out of `describe()`, its terrain, object and monster memory untouched and
   * shown again when the answer is null (she surfaces). Memory is written only on the confined
   * cells in sight. Why core: only core builds visibility, memory and the view, and content
   * could not blank the remembered map without erasing it. ref: src/vision.c vision_recalc()
   * (the Underwater branch), src/display.c under_water(), newsym(), docrt()
   */
  confine?(state: Readonly<GameState>, defs: Registry): readonly Pos[] | null;
  /**
   * m32: the hero's description of a creature she sees (C's far look: "tame kitten called
   * Tibbles, leashed to you"), the hero herself included ("human valkyrie called Brunhilde").
   * `describe()` asks for each creature it lists that is shown as itself (no `shownAs` answer
   * changed its def: never a disguise, a hallucinated kind or a warning digit) and always for
   * the hero, and puts the first non-null answer in `Description.entities[].name`; null (or no
   * def answering) leaves the name out, and the ui words the shown def as before. Pure: reads
   * state only (no RNG, no events, no writes), as the other perception hooks.
   * ref: src/pager.c look_at_monster(), self_lookat()
   */
  lookAt?(state: Readonly<GameState>, defs: Registry, e: Entity): Msg | null;
}

/**
 * A cell overlay (`PerceptionDef.overlays`): `cell` is the index `y * width + x` on the level,
 * `id` an AppearanceDef (its glyph is drawn; `describe()` returns the id, which the ui words as a
 * message key as it does terrain and creatures: give it `nameKey` = id).
 */
export interface CellOverlay {
  cell: number;
  id: DefId;
  /** Blocks sight (C's does_block() for a visible region). */
  opaque?: true;
}

/** How the hero is shown (`PerceptionDef.self`). */
export interface SelfView {
  /** The legend key drawn for her instead of her role's glyph. */
  g?: DefId;
  /** She cannot see herself; renderers may draw her dimmed or not at all. */
  unseen?: true;
}

/** A light source at a cell (ref: src/light.c struct ls_t). */
export interface LightSource {
  level: LevelId;
  x: number;
  y: number;
  radius: number;
}

/** A kind of trap; its effects belong to content (ref: include/trap.h, src/trap.c dotrap). */
export interface TrapDef {
  id: DefId;
  nameKey: string;
  glyph: Glyph;
  /** A trap door or hole: falling through leads to a lower level. */
  hole?: boolean;
  /**
   * Nothing destroys it: the hero's random arrival never deletes it to make room (core's only
   * use; vanilla: the magic portal and the vibrating square). ref: include/trap.h
   * undestroyable_trap(); src/mkmaze.c put_lregion_here()
   */
  undestroyable?: true;
}

/**
 * A dungeon: a chain of levels. Every dungeon but one has an `entry`, a branch staircase (down
 * by default) from a level of another dungeon to its entry level (`entryLevel`, the top by
 * default); the one without is the root, whose levels have ids `dlvl<N>`. Without any DungeonDef
 * the engine uses one endless root dungeon, `core:dungeon`. A mod can attach its own dungeon to
 * another mod's.
 * ref: dat/dungeon.lua, src/dungeon.c init_dungeons()
 */
export interface DungeonDef {
  id: DefId;
  nameKey: string;
  /** Number of levels: `base + rn2(range)` (ref: rn1(range, base)); omitted for no bottom. */
  levels?: { base: number; range?: number };
  /** Where its branch stairs leave from. */
  entry?: DungeonEntryDef;
  /**
   * The level its branch stairs arrive on: 0 or omitted the top, `n > 0` level n, `n < 0`
   * counted from the bottom (-1 = the last level); clamped to the dungeon. A negative value needs
   * `levels`. ref: dat/dungeon.lua `entry`; src/dungeon.c init_dungeon_set_entry()
   */
  entryLevel?: number;
  /** LevelDef for its ordinary levels; omitted for the rooms-and-corridors generator. */
  filler?: DefId;
  /**
   * m15: mazes deep in a dungeon without a `filler`. When special level `below` is in this
   * game's layout of the dungeon, each ordinary level draws `rn2(roomsOneIn)`, and one deeper
   * than `below` is built from LevelDef `def` unless the roll is 0 (else, and above `below`, the
   * rooms-and-corridors generator). Inert while `below` is not placed. ref: src/mklev.c
   * makelevel(): `rn2(5) && u.uz.dnum == medusa_level.dnum && depth(&u.uz) >
   * depth(&medusa_level)`
   */
  mazeFiller?: { below: DefId; def: DefId; roomsOneIn: number };
  /** Its fixed special levels, placed in this order when the layout is rolled. */
  special?: SpecialLevelDef[];
  /**
   * m24: its ordinary levels by the hero's role (her entity's `def`, a RoleDef id): built from
   * `byRole[role][0]` above special level `split` and from `byRole[role][1]` below it; a role
   * without an entry (or a game where `split` was not placed) uses `filler` and the rest as
   * usual. ref: src/mklev.c makelevel() In_quest(): "%s-fila" / "%s-filb" by `dunlev <
   * qlocate_level.dlevel`
   */
  roleFiller?: { split: DefId; byRole: Readonly<Record<DefId, readonly [DefId, DefId]>> };
  /**
   * m27: the ThemeRoomsDef its rooms-and-corridors levels draw their rooms from (not its
   * fillers, mazes or special levels): each room pass of the generator is one call of its
   * `generate`. Omitted: plain random rooms. ref: dat/dungeon.lua `themerooms`
   */
  themeRooms?: DefId;
}

/**
 * m27: themed rooms (NetHack 5.0's dat/themerms.lua), registered with
 * `ModApi.defineThemeRooms()` and named by `DungeonDef.themeRooms`. Core's room loop calls
 * `generate` once per room pass of a rooms-and-corridors level, where C calls
 * themerooms_generate(); it makes zero or more rooms through `g`, whose calls mirror the `des.*`
 * calls a theme makes. It runs inside level generation: it must draw only from `g.rng` and
 * must not change `g.state`. ref: src/mklev.c makerooms(); dat/themerms.lua
 */
export interface ThemeRoomsDef {
  id: DefId;
  /** One room pass of makerooms(). ref: dat/themerms.lua themerooms_generate() */
  generate(g: ThemeGen): void;
}

/**
 * A room as a theme sees it, in Level coordinates (ref: src/sp_lev.c l_push_mkroom_table()).
 * `index` is a handle in creation order (subrooms counted): the room's `Level.rooms` index is
 * known only once the rooms are sorted.
 */
export interface ThemeRoom {
  index: number;
  lx: number;
  ly: number;
  hx: number;
  hy: number;
  /** `1 + hx - lx` and `1 + hy - ly`. */
  width: number;
  height: number;
  lit: boolean;
  irregular: boolean;
  joined: boolean;
}

/**
 * A `des.room()` while themed rooms are made (ref: src/sp_lev.c lspo_room()). `type`: an
 * ordinary room (it can become a special room), a themed one (never), or (m27 step 4) a special
 * room kind's def id, such as `nh:weapon_shop`, whose owner fills it (C's `rtype`). At the top
 * level `x`,`y` (1..5) and `w`,`h` put it on the 5x5 grid (both of each pair or neither; omitted:
 * random); in a room's `contents` it is a subroom (ref: create_subroom()): `x`,`y` are the
 * offset of its floor in the current room's floor (0 or 1 puts it against the wall, sharing it),
 * any of `x`,`y`,`w`,`h` omitted random. `lit` omitted is random (litstate_rnd()). `filled`
 * (ordinary contents, or a special room's stock) defaults to false, as C's themed default;
 * `joined` (corridors) to true. `chance` (0..100, default 100) is drawn (`rn2(100)`) unless 0: a
 * failed roll makes an ordinary room.
 */
export interface ThemeRoomOpts {
  type?: 'ordinary' | 'themed' | DefId;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  lit?: boolean;
  filled?: boolean;
  joined?: boolean;
  chance?: number;
}

/**
 * A `des.door()` on the current room's walls (ref: src/sp_lev.c lspo_door() without x,y,
 * create_door()): `state` as a LevelDef door's, or `secret`; `wall` the walls allowed (default
 * `all`).
 */
export interface ThemeDoorOpts {
  state: DoorState | 'secret';
  wall?: 'north' | 'south' | 'east' | 'west' | 'all' | 'random';
}

/**
 * A `des.region()` while themed rooms are made (ref: src/sp_lev.c lspo_region()), only its
 * irregular form (m27 step 5): `area`'s top-left square seeds a flood fill over its terrain
 * (ref: src/mkmap.c flood_fill_rm()) and the flooded squares are the room (`Room.cells`, their
 * bounding box its rectangle), the walls and doors round them its edge. Inside a map's
 * `contents` `area` is relative to the map's top-left square, else Level coordinates. `type`
 * ordinary (default) or themed; `filled` defaults to false, `joined` to true; `lit` omitted is
 * random (litstate_rnd()).
 */
export interface ThemeRegionOpts {
  area: LevelRect;
  type?: 'ordinary' | 'themed';
  irregular: true;
  filled?: boolean;
  joined?: boolean;
  lit?: boolean;
}

/**
 * A `des.replace_terrain()` (ref: src/sp_lev.c lspo_replace_terrain()): each square of `area`
 * (map-relative inside a map's `contents`, room-relative in a room's, else Level coordinates)
 * whose terrain is the map character `from` becomes `to` when `rn2(100) < chance` (default
 * 100, drawn for every matching square), in column order.
 */
export interface ThemeReplaceTerrainOpts {
  area: LevelRect;
  from: string;
  to: string;
  chance?: number;
}

/**
 * What a theme pass works with (C's `des` table while `in_mk_themerooms`). Rooms are made in
 * core, with C's draws in C's order; what a fill puts in a room is recorded with `fill()` and
 * made by the owning mod once the level exists (`Level.themeFills`).
 */
export interface ThemeGen {
  readonly rng: Rng;
  /** The game the level is made for, read-only (level difficulty, wizard-mode choices). */
  readonly state: Readonly<GameState>;
  readonly level: Readonly<Pick<Level, 'id' | 'depth' | 'dungeon' | 'dlevel' | 'width' | 'height'>>;
  /** A room of this pass failed (C's `themeroom_failed`); further `room()` calls do nothing. */
  readonly failed: boolean;
  /**
   * Makes a room (ref: lspo_room(), build_room(), create_room()) and runs `contents` with it
   * as the current room; null (and `failed`) when it does not fit. Inside `contents` it makes a
   * subroom of the current room (ref: create_subroom(); m27 step 4).
   */
  room(o: ThemeRoomOpts, contents?: (rm: ThemeRoom) => void): ThemeRoom | null;
  /**
   * A door on the current room's walls (ref: lspo_door() without x,y, create_door()); only
   * inside a room's `contents`. Made even after `failed` (C's lspo_door() does not ask).
   */
  door(o: ThemeDoorOpts): void;
  /**
   * Terrain at x,y of the current room's floor (0,0 its top-left floor cell), `key` a map
   * character (spdef.ts `MAP_LEGEND`: `-` a wall, `T` a tree, `P` a pool, `L` lava, `I` ice, `C`
   * a cloud...). `lit` omitted leaves the lighting (C's `lit = -2`); lava is always lit. Only
   * inside a room's `contents`. ref: src/sp_lev.c lspo_terrain(), sel_set_ter(); src/mkmaze.c
   * set_levltyp_lit(). m27 step 5: inside a map's `contents` (and no room's), x,y are relative
   * to the map's top-left square.
   */
  terrain(x: number, y: number, key: string, lit?: boolean): void;
  /**
   * Records fill `id` (with `data`) for the current room: the mod that owns `id` makes it once
   * the level exists (`Level.themeFills`). Only inside a room's `contents`.
   */
  fill(id: DefId, data?: Json): void;
  /**
   * m27 step 5: places a map fragment (`rows` of `MAP_LEGEND` characters, `x` transparent) at a
   * random spot (ref: src/sp_lev.c lspo_map() while themed rooms are made: `x = 1 + rn2(COLNO -
   * 1 - wid)`, `y = rn2(ROWNO - hei)`, 100 tries until neither the map nor the square round it
   * overwrites anything (stone, or the same terrain outside every room, only), else `failed`),
   * unlit, then runs `contents` with its size; `region()`, `replaceTerrain()`, `terrain()` and
   * `exclusion()` inside take map-relative spots. False (nothing made) when it did not fit or the
   * pass had failed. Only at the top level, not in a room's `contents`.
   */
  map(rows: readonly string[], contents?: (m: { width: number; height: number }) => void): boolean;
  /**
   * m27 step 5: an irregular room from a flood fill (see `ThemeRegionOpts`) and runs `contents`
   * with it as the current room (fills go to it; no room, door or subroom inside it). Throws
   * when its first square is not floor (C's IS_ROOM() terrain) or inside a room's `contents`.
   */
  region(o: ThemeRegionOpts, contents?: (rm: ThemeRoom) => void): ThemeRoom | null;
  /** m27 step 5: see `ThemeReplaceTerrainOpts`. */
  replaceTerrain(o: ThemeReplaceTerrainOpts): void;
  /**
   * m27 step 5: no random arrival on the level (falling, level teleport) lands in `area`
   * (map-relative inside a map's `contents`; `Level.arrivalExclusions`). ref: src/sp_lev.c
   * lspo_exclusion() type "teleport"; src/mkmaze.c is_exclusion_zone()
   */
  exclusion(area: LevelRect): void;
}

/**
 * A special level of a dungeon (ref: dat/dungeon.lua `levels`; src/dungeon.c init_level(),
 * place_level()). At new game it exists with `chance`% and goes on one of the levels
 * `base .. base + range - 1` that no earlier special level of the dungeon took; a negative `base`
 * counts from the bottom (-1 = the last level), and with `chain` from another special level's.
 * When that level is first made one of `variants` (LevelDef ids) is picked with `rnd(n)` when
 * there are two or more, else the only one without a draw (ref: src/mkmaze.c makemaz():
 * `rnd(sp->rndlevs)` only for dungeon.lua's `nlevels`).
 */
export interface SpecialLevelDef {
  id: DefId;
  nameKey: string;
  base: number;
  /** How many levels from `base` it may go on; default 1. */
  range?: number;
  /**
   * m17: an earlier, always-made (`chance` 100) special level of the same dungeon that `base`
   * counts from: `base` 1 is the level below wherever that one was placed (no from-the-bottom
   * rule). ref: dat/dungeon.lua `chainlevel`; src/dungeon.c level_range() (chain >= 0)
   */
  chain?: DefId;
  /** 0..100, default 100; `rn2(100)` is drawn either way. */
  chance?: number;
  variants: DefId[];
  /**
   * m24: LevelDef ids by the hero's role (her entity's `def`, a RoleDef id) that replace
   * `variants` for that role, picked by the same rule (`rnd(n)` for two or more). A role without
   * an entry uses `variants`. ref: dat/dungeon.lua "x-strt" names; src/dungeon.c init_level()
   * (the role's file code for "x")
   */
  roleVariants?: Readonly<Record<DefId, readonly DefId[]>>;
  /** A town level: `Level.town` is set (ref: dungeon.lua flags "town"). */
  town?: boolean;
}

/** ref: dat/dungeon.lua branches; src/dungeon.c parent_dlevel(), level_range() */
export interface DungeonEntryDef {
  /** The DungeonDef whose level has the branch stairs. */
  from: DefId;
  /**
   * On level `base` of `from`, or one of `base .. base + range - 1`. With `chain` the levels
   * count from that special level's: `base` 1 is the level below it (`base` may then be any
   * integer that stays inside `from`).
   */
  base: number;
  range?: number;
  /**
   * A SpecialLevelDef id of `from` that `base` counts from; it must always exist (`chance` 100).
   * ref: dat/dungeon.lua `chainlevel`; src/dungeon.c level_range() (chain >= 0)
   */
  chain?: DefId;
  /**
   * Which way the stairs on `from` lead: `down` (default) or `up` into this dungeon, which then
   * lies above that level. ref: dat/dungeon.lua `direction`; src/dungeon.c init_dungeon_set_depth()
   */
  dir?: 'up' | 'down';
  /**
   * m15: which ends get branch stairs: `both` (default), or `child` for none on `from`'s level
   * (only the child's entry level has stairs, back to it): the only way in is falling or a level
   * teleport, and arriving on `from`'s level by the child's stairs lands in its teleport region
   * for that direction. ref: dat/dungeon.lua branchtype "no_down" (BR_NO_END1); src/mklev.c
   * place_branch()
   * m24: `portal` for branch stairs at neither end (dat/dungeon.lua branchtype "portal",
   * BR_PORTAL): the child dungeon starts at the depth of `from`'s level ("portals stay on the
   * same depth"); content places a magic portal at each end. Arriving by `'branch'` on either end
   * lands in the level's teleport region. ref: src/dungeon.c init_dungeon_set_depth();
   * src/mklev.c place_branch() (mkportal())
   */
  stairs?: 'both' | 'child' | 'portal';
}

/**
 * A level written as plain data (no functions), the counterpart of a NetHack `dat/*.lua` file.
 * Core lays out the map (`init`) and the stairs the dungeon asks for, at random dry spots; content
 * then makes `contents` in order. See docs/ARCHITECTURE.md "Level definitions".
 * ref: src/sp_lev.c lspo_level_init(), lspo_stair(), lspo_monster(), lspo_object(), lspo_trap()
 */
export interface LevelDef {
  id: DefId;
  init: LevelInit;
  /**
   * A hand-drawn block laid over the `init` map. Once a LevelDef has one, the coordinates of its
   * regions, edits, doors, features, stairs and contents are relative to the block's top-left
   * corner unless the entry says `coords: 'level'` (ref: src/sp_lev.c lspo_map(),
   * get_location()). At most one block per LevelDef.
   */
  map?: LevelMap;
  /**
   * Walled rooms, placed on NetHack's 5x5 grid or at random, with subrooms, doors, features,
   * stairs and contents of their own. ref: src/sp_lev.c lspo_room(), create_room()
   */
  rooms?: RoomDef[];
  /** `random`: join the top-level rooms with corridors. ref: src/sp_lev.c lspo_random_corridors() */
  corridors?: 'random';
  /** Lit or unlit areas, and typed rooms over map areas. ref: src/sp_lev.c lspo_region() */
  regions?: RegionDef[];
  /** Terrain changes, some at random. ref: src/sp_lev.c lspo_terrain() with nhlib percent() */
  edits?: TerrainEdit[];
  /** ref: src/sp_lev.c lspo_door() */
  doors?: DoorDef[];
  /** ref: src/sp_lev.c lspo_feature(), lspo_altar() */
  features?: FeatureDef[];
  /**
   * Where the up and down stairs go; the dungeon still decides which exist. Omitted: a random
   * floor or corridor cell (inside the map block when there is one).
   * `branch` places the branch stairs, when the dungeon gives the level some; omitted they go
   * on a random floor or corridor cell of the whole level.
   * ref: src/sp_lev.c lspo_stair(), lspo_levregion() (type "branch"); src/mkmaze.c
   * place_lregion()
   */
  stairs?: { up?: StairPlace; down?: StairPlace; branch?: StairPlace };
  /**
   * `inaccessibles`: join every open area to the stairs (ref: src/sp_lev.c ensure_way_out()).
   * `sokoban`: the level is built with `Level.sokoban` set, Sokoban's rules, which the mod that
   * owns them clears once the puzzle is solved (ref: sp_lev.c level flag "sokoban",
   * `level.flags.sokoban_rules`). `premapped`: the whole level is known on the first arrival;
   * core only stores the flag, the owning mod maps the level (ref: level flag "premapped",
   * src/mkmaze.c sokoban_detect()).
   */
  flags?: { inaccessibles?: boolean; sokoban?: boolean; premapped?: boolean };
  /**
   * m15: where the hero lands when she arrives without stairs (falling, level teleport, a branch
   * with no stairs at this end). See TeleRegionDef. ref: src/sp_lev.c lspo_teleport_region()
   */
  teleportRegions?: TeleRegionDef[];
  contents?: LevelContent[];
  /**
   * m21: the SymsetDef the level is drawn with (the view's legend is resolved through it while
   * the hero is here). ref: src/do.c goto_level() assign_graphics(ROGUESET)
   */
  symset?: DefId;
  /**
   * m21: every door square, doorways and broken doors included, blocks diagonal moves as an
   * intact door does (`cellRules().intactDoor`): the hero, travel, pushed boulders and monsters.
   * ref: src/hack.c doorless_door() (Is_rogue_level); src/mon.c mfndpos()
   */
  doorwaysBlockDiagonal?: true;
}

/**
 * des.teleport_region: a random arrival goes on a spot of `area` outside `exclude` (corners
 * inclusive, with `coords`/`excludeCoords` as StairPlace's). `dir` 'down' is for arrivals from
 * above (she went down), 'up' from below; omitted both. When several fit, the last one counts
 * (each overwrites C's `dndest`/`updest`). Without one the whole level is used.
 * ref: src/sp_lev.c lspo_teleport_region(); src/mkmaze.c fixup_special() LR_TELE, LR_UPTELE,
 * LR_DOWNTELE; src/dungeon.c u_on_rndspot()
 */
export interface TeleRegionDef {
  area: LevelRect;
  exclude?: LevelRect;
  coords?: LevelCoords;
  excludeCoords?: LevelCoords;
  dir?: 'up' | 'down';
}

/**
 * Which origin an entry's coordinates use. `map` (the default when the LevelDef has a map
 * block): relative to the block's top-left, inside the block. `level`: Level coordinates, where a
 * negative value counts from the right or bottom edge (-1 = the last column or row); NetHack's
 * level x is one more than ours (its column 0 is unused). ref: lua `region_islev`
 */
export type LevelCoords = 'map' | 'level';

/** An area `[x1, y1, x2, y2]`, corners inclusive. */
export type LevelRect = [x1: number, y1: number, x2: number, y2: number];

/**
 * A hand-drawn map block (ref: src/sp_lev.c lspo_map(); src/nhlua.c splev_chr2typ()). `rows` are
 * equal-length strings of: ' ' stone, '.' floor, '#' corridor, '-' and '|' walls (corners and
 * T-walls are worked out), '+' doorway (a `doors` entry gives it a door), 'S' secret door,
 * 'H' secret corridor, '{' fountain, 'K' sink, 'T' tree, 'x' keep what `init` made there.
 * Placed by `halign`/`valign` (both default 'center'), or with its top-left at Level `x`,`y`.
 * `lit` (default false) lights or darkens every cell it sets.
 */
export interface LevelMap {
  rows: string[];
  halign?: 'left' | 'half-left' | 'center' | 'half-right' | 'right';
  valign?: 'top' | 'center' | 'bottom';
  x?: number;
  y?: number;
  lit?: boolean;
}

/**
 * Lights (`lit: true`, which also lights the cells around it) or darkens `area`; omitted `lit` is
 * random as for rooms. With `type` the area also becomes a Room of that type (`filled` false by
 * default). ref: src/sp_lev.c lspo_region(), light_region(); src/mklev.c do_room_or_subroom()
 */
export interface RegionDef {
  area: LevelRect;
  coords?: LevelCoords;
  lit?: boolean;
  type?: DefId;
  filled?: boolean;
}

/** `random` picks one of nodoor, broken, open, closed, locked. ref: src/sp_lev.c rnddoor() */
export type DoorState = 'open' | 'closed' | 'locked' | 'nodoor' | 'broken' | 'random';

/** A door at a spot (made a door if it is not one). ref: src/sp_lev.c lspo_door(), sel_set_door() */
export interface DoorDef {
  x: number;
  y: number;
  coords?: LevelCoords;
  state: DoorState;
}

/**
 * A dungeon feature at a spot; nothing happens on stairs or another feature. An altar's `align`
 * defaults to random (lawful, neutral or chaotic); `shrine` is kept for the temple (6b2).
 * ref: src/sp_lev.c lspo_feature(), sel_set_feature(), lspo_altar(), create_altar()
 */
export interface FeatureDef {
  kind: 'fountain' | 'sink' | 'tree' | 'altar';
  x: number;
  y: number;
  coords?: LevelCoords;
  align?: 'lawful' | 'neutral' | 'chaotic' | 'noalign' | 'random';
  shrine?: boolean;
}

/**
 * A door on a wall of its room: `wall` (default any wall) and `pos` (cells from the wall's
 * top or left end; default random). `random` state rolls create_door()'s table (doorway 2/3,
 * else open, locked or closed). ref: src/sp_lev.c lspo_door() without x,y, create_door()
 */
export interface RoomDoorDef {
  state: DoorState;
  wall?: 'north' | 'south' | 'east' | 'west' | 'random';
  pos?: number;
}

/**
 * A walled room (ref: src/sp_lev.c lspo_room(), build_room(), create_room(), create_subroom()).
 * Top level: `x`,`y` pick a cell 1..5 of a 5x5 grid over the level and `xalign`/`yalign` place the
 * room in it; omitted they are random, and with no `x`,`y`,`w`,`h` or aligns at all the room is
 * placed like an ordinary random room. Subroom (in `rooms` of a room): `x`,`y` are the offset of
 * its floor in the parent's floor. `w`,`h` are the floor size (both or neither; omitted random).
 * `percent` (0..100) decides whether the room exists at all (lua `if percent(n)`), `chance`
 * (0..100) whether it gets its `type` (else it is ordinary). `lit` omitted is random. `filled`
 * (typed rooms; default true) lets the type's owner stock it. `features`, `contents` and the
 * `x`,`y` of an altar are relative to the room's floor (0,0 = its top-left floor cell); without
 * `x`,`y` contents go on a random spot of the room outside its subrooms. `stairs` puts the
 * dungeon's up or down stairs on a random floor spot of the room.
 */
export interface RoomDef {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  xalign?: 'left' | 'center' | 'right';
  yalign?: 'top' | 'center' | 'bottom';
  type?: DefId;
  chance?: number;
  percent?: number;
  lit?: boolean;
  filled?: boolean;
  doors?: RoomDoorDef[];
  features?: FeatureDef[];
  stairs?: ('up' | 'down')[];
  contents?: LevelContent[];
  rooms?: RoomDef[];
}

/**
 * Stairs at a fixed spot, or on a random floor or corridor cell of `region` outside `exclude`
 * (ref: lua levregion `region`, `exclude`, `region_islev`, `exclude_islev`).
 */
export type StairPlace =
  | { x: number; y: number; coords?: LevelCoords }
  | { region: LevelRect; exclude?: LevelRect; coords?: LevelCoords; excludeCoords?: LevelCoords };

/**
 * Terrain changes. With `percent` (0..100) a roll decides: `set`, `replace` then `then` on
 * success, `else` otherwise; without it they always apply. ref: nhlib.lua percent();
 * src/sp_lev.c lspo_terrain(), lspo_replace_terrain()
 */
export interface TerrainEdit {
  percent?: number;
  set?: TerrainSet[];
  /** m15: des.replace_terrain(), see TerrainReplace. */
  replace?: TerrainReplace;
  then?: TerrainEdit;
  else?: TerrainEdit;
}

/**
 * des.replace_terrain({ region, fromterrain, toterrain, chance }): each cell of `area` (default
 * the whole level) whose terrain is map character `from` becomes `to` when `rn2(100) < chance`
 * (default 100; the roll is drawn for every such cell), columns then rows. `from` matches the
 * terrain that character makes (so '-' is a plain horizontal wall, as NetHack's HWALL before
 * the walls are joined). Neither may be 'x'. ref: src/sp_lev.c lspo_replace_terrain()
 */
export interface TerrainReplace {
  from: string;
  to: string;
  area?: LevelRect;
  coords?: LevelCoords;
  chance?: number;
}

/**
 * One map character (as in LevelMap, but not 'x') at a spot `at`, along a `line` (from corner
 * to corner, ref: selvar.c selection_do_line()) or over a filled `area`; give exactly one.
 */
export interface TerrainSet {
  char: string;
  at?: [x: number, y: number];
  line?: LevelRect;
  area?: LevelRect;
  coords?: LevelCoords;
}

/**
 * How the map starts. `rooms`: the ordinary rooms-and-corridors generator, rooms filled as usual.
 * `solidfill`: every cell is terrain `fg`; `lit` omitted is a coin flip.
 * `mines`: a cellular-automaton cave of `fg` in `bg` (default the generator's stone), see
 * LevelInitMines. `maze` and `mazegrid` (m15): see LevelInitMaze and LevelInitMazeGrid.
 * ref: src/sp_lev.c splev_initlev()
 */
export type LevelInit =
  | { style: 'rooms' }
  | { style: 'solidfill'; fg: DefId; lit?: boolean }
  | LevelInitMines
  | LevelInitMaze
  | LevelInitMazeGrid;

/**
 * A maze walked through stone (ref: src/mkmaze.c create_maze()), unlit. `corrwid` and
 * `wallthick` (integers 1..5) are the widths of its corridors and walls; omitted, `corrwid` is
 * `rnd(4)` and `wallthick` `rnd(4) - corrwid` (at least 1). `deadends` (default true) keeps the
 * dead ends; false opens a wall at each (ref: maze_remove_deadends()). m15 step 5: `corrwid`
 * may be `{ min, max }`, drawn `min + rn2(max - min + 1)` (lua `3 + nh.rn2(3)`), and `deadends`
 * `{ percent }`, kept when `rn2(100) < percent` (lua `percent(50)`), drawn in that order before
 * the maze (des.level_init's table is read first; ref: dat/bigrm-11.lua). `filler: true` is
 * NetHack's own filler maze instead (ref: src/mkmaze.c makemaz("")), and then the other fields
 * are omitted: a corridor maze without walls 1 time in 3 (`Level.corrmaze`), then half the time
 * random widths with the dead ends opened 1 time in 5, else one-wide corridors and walls; its
 * up and down stairs go on random corridor spots (ref: mazexy()). The walls are joined at the
 * end unless the maze is a corridor maze.
 */
export interface LevelInitMaze {
  style: 'maze';
  corrwid?: number | { min: number; max: number };
  wallthick?: number;
  deadends?: boolean | { percent: number };
  filler?: boolean;
}

/**
 * A grid for content's maze walks (ref: src/sp_lev.c lvlfill_maze_grid()), unlit: from the
 * third column to x_maze_max and down to y_maze_max (NetHack's bounds, see mazeMax()), the cells
 * with both NetHack coordinates odd (the Level's x even, y odd) and the top two rows are stone,
 * the others terrain `bg` (a wall); the rest of the level is stone. As on any special level the
 * walls are joined at the end, so grid walls with nothing open next to them become stone.
 */
export interface LevelInitMazeGrid {
  style: 'mazegrid';
  bg: DefId;
}

/**
 * A cave map (ref: src/mkmap.c mkmap()). Booleans default to false, as in des.level_init().
 * `smoothed`: two extra smoothing passes; `joined`: every open region is dug through to the others
 * and regions of 3 cells or fewer are filled in; `walled`: `bg` cells next to `fg` become walls,
 * with corners and T-walls; `lit` omitted is a coin flip, and lights the `fg` cells and walls.
 */
export interface LevelInitMines {
  style: 'mines';
  fg: DefId;
  bg?: DefId;
  smoothed?: boolean;
  joined?: boolean;
  walled?: boolean;
  lit?: boolean;
}

/** A fixed count, or `min..max` inclusive (ref: nhlua math.random(min, max)). */
export type LevelCount = number | { min: number; max: number };

/**
 * Things to make at random dry spots (or at `x`,`y`). `id` names a def; a monster `class` is a
 * monster glyph character ('G'), an object `class` an ObjectClass ('gem'); neither picks at
 * random. `percent` (0..100) is rolled once for the entry, then `count` (default 1) things are made.
 */
export interface LevelContent {
  kind: 'monster' | 'object' | 'trap';
  id?: DefId;
  class?: string;
  count?: LevelCount;
  percent?: number;
  /**
   * A fixed spot instead of a random dry one; give both or neither. Relative to the map block
   * when there is one, else Level coordinates (see LevelCoords). A random spot is inside the map
   * block when there is one (ref: src/sp_lev.c get_location()).
   */
  x?: number;
  y?: number;
  coords?: LevelCoords;
  /** Monsters: forced peaceful (true) or hostile (false); omitted = peace_minded() as usual. */
  peaceful?: boolean;
  /** Monsters: made asleep (des.monster `asleep`; m15). Content interprets it. */
  asleep?: true;
  /**
   * Monsters: des.monster `align` (m23): an aligned priest or minion serving that god (content's
   * mk_roamer()). Content interprets it.
   */
  align?: 'lawful' | 'neutral' | 'chaotic' | 'noalign';
  /**
   * Monsters: des.monster `waiting` (m23): it waits for the hero to come near (STRAT_WAITFORU).
   * Content interprets it.
   */
  waiting?: true;
  /**
   * Objects that show a monster (corpses, statues): a monster def id, or a one-character monster
   * class for a random monster of that class (des.object `montype`).
   */
  montype?: DefId | string;
  /** Statues: a historic statue (des.object `historic`). */
  historic?: true;
  /**
   * Monsters: what a mimic (or a shapeshifter) appears as (des.monster `appear_as`): an object
   * def ("obj:boulder"), a terrain def or display-only appearance ("ter:...") or a monster def
   * ("mon:..."). Content interprets it after making the monster. ref: src/sp_lev.c
   * create_monster() (the m_ap_type branch)
   */
  appearAs?: { kind: 'object' | 'furniture' | 'monster'; id: DefId };
}

/** Names an item for the player, from player knowledge only (ref: src/objnam.c doname). */
export type ItemNamer = (state: Readonly<GameState>, defs: Registry, item: Entity) => Msg;

/** An offer as returned by `ActionDef.offer`; the engine adds `source`. */
export type Offer = Omit<ActionOffer, 'source'>;

export interface ActionDef {
  id: DefId;
  labelKey: string;
  /** Which PlayerAction type this def performs. Built-ins use their own type; mod actions use 'mod' and match on `action.action === id`. */
  handles: ActionType;
  /** Offers this action contributes to `actionsFor(target)`. */
  offer(ctx: Ctx, target: Target): Offer[];
  /** Performs the action; returns the energy cost (0 = no time passes). */
  perform(ctx: Ctx, action: PlayerAction): number;
  /** Handles the answer to a prompt this action raised with `ctx.ask`; returns the energy cost. */
  answer?(ctx: Ctx, value: Json, data: Json): number;
  /**
   * Multi-turn actions (travel, running, eating). After a move that took time and wasn't
   * interrupted, returning true keeps `state.occupation` set, so the next
   * `{ type: 'continue' }` performs the action again. Per-action progress belongs in
   * `state.occupation.data` (null on the first move), never in module variables.
   */
  continues?(ctx: Ctx, action: PlayerAction): boolean;
}

/** ref: include/monattk.h AT_* */
export type AttackType =
  | 'claw'
  | 'bite'
  | 'kick'
  | 'butt'
  | 'touch'
  | 'sting'
  | 'hug'
  | 'spit'
  | 'engulf'
  | 'breath'
  | 'explode'
  | 'boom'
  | 'gaze'
  | 'tentacle'
  | 'weapon'
  | 'magic'
  /** AT_NONE: a passive response when the monster is hit (molds, floating eye, acid blob). */
  | 'passive';

/** ref: include/monattk.h. `ad` is the lowercased AD_ name without the prefix ('phys', 'elec', 'plys', ...). */
export interface AttackDef {
  at: AttackType;
  ad: string;
  n: number;
  d: number;
}

/** ref: include/permonst.h struct permonst */
export interface MonsterDef {
  id: DefId;
  nameKey: string;
  glyph: Glyph;
  level: number;
  speed: number;
  ac: number;
  mr: number;
  alignment: number;
  attacks: AttackDef[];
  size: 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gigantic';
  /** Lowercased M1_/M2_/M3_ flag names without prefix, e.g. 'animal', 'nohands', 'hostile'. */
  flags: string[];
  /** Generation frequency 0..7 (G_FREQ); 0 = never randomly generated. */
  frequency: number;
  group: 'small' | 'large' | null;
  /** Extra generation flags, e.g. 'nogen', 'nohell', 'genocidable'. */
  genFlags: string[];
  difficulty: number;
  /** Resistances (mresists), lowercased MR_ names without the prefix: 'fire', 'cold', 'sleep', 'disint', 'elec', 'poison', 'acid', 'stone'. */
  resists: string[];
  /** Resistances its corpse can convey (mconveys), same names. */
  conveys: string[];
  /** Corpse weight (cwt). */
  weight: number;
  /** Corpse nutrition (cnutrit). */
  nutrition: number;
  /** BrainDef that runs this monster's turns. */
  brain: DefId;
  /** What #chat gets from it (msound); absent means silent. ref: include/permonst.h msound */
  sound?: MonsterSound;
}

/**
 * The noise a monster makes when the hero chats with it: NetHack's MS_ names lowercased (MS_SQEEK
 * is 'squeak'). Only the sounds the vanilla content can answer are listed; a mod adds more by
 * extending this union in core. ref: include/monflag.h ms_sounds
 */
export type MonsterSound =
  | 'silent'
  | 'bark'
  | 'mew'
  | 'growl'
  | 'roar'
  | 'squeak'
  | 'hiss'
  | 'buzz'
  | 'grunt'
  | 'moo'
  | 'bellow'
  | 'chirp'
  | 'orc'
  | 'humanoid'
  | 'soldier'
  | 'priest'
  | 'sell'
  | 'groan'
  | 'djinni'
  | 'oracle'
  | 'seduce'
  | 'laugh'
  | 'shriek'
  | 'cuss'
  | 'sqawk'
  | 'neigh'
  | 'trumpet'
  | 'imitate'
  | 'burble'
  | 'boast'
  | 'were'
  | 'spell'
  | 'nurse'
  | 'guard'
  | 'mumble'
  | 'gurgle'
  | 'bribe'
  | 'bones'
  | 'wail'
  | 'vampire'
  | 'arrest'
  | 'rider'
  | 'leader'
  | 'nemesis'
  | 'guardian';

/** Runs a non-hero actor's turn. The engine deducts NORMAL_SPEED before calling `act`. */
export interface BrainDef {
  id: DefId;
  act(ctx: Ctx, self: EntityId): void;
  /** Movement gained at the end of each turn (ref: src/mon.c mcalcmove); defaults to actor speed. */
  movement?(ctx: Ctx, self: EntityId): number;
}

/** Fires when a scheduled timer comes due at end of turn. */
export interface TimerDef {
  id: DefId;
  fire(ctx: Ctx, data: Json): void;
}

/**
 * m33: a game option (NetHack's `flags`/`iflags` that change play: autopickup, fruit, pettype).
 * Its value lives in `GameState.options` only while it differs from `default`; game logic reads
 * it with `ctx.option()`. Values by kind: bool a boolean, choice one of `choices`' values, set an
 * array of distinct `choices` values (kept sorted), text a string of at most `maxLength`
 * characters, int an integer within `min`..`max`. ref: include/optlist.h; src/options.c
 */
export interface OptionDef {
  id: DefId;
  /** The sheet's label ('option.nh:autopickup'). */
  labelKey: string;
  /** The sheet's one-line description (C's optlist text). */
  helpKey?: string;
  /** The sheet's group key (C's Behavior, General, Advanced...). */
  section?: string;
  kind: OptionKind;
  /** choice and set: the values and their labels (required for them, not allowed otherwise). */
  choices?: { value: string; labelKey: string }[];
  /** int: the bounds (inclusive). */
  min?: number;
  max?: number;
  /** text: the longest value. */
  maxLength?: number;
  default: Json;
  /** 'game': settable any time (C's set_in_game); 'new': only at new game (C's set_gameview). */
  when: 'game' | 'new';
  /**
   * Extra validation after the kind's own: the value to keep (it may rewrite it), or null to
   * refuse it. Must be deterministic and must not touch the state.
   */
  normalize?(value: Json): Json | null;
  /**
   * After a change in play (the `option` action or `ctx.setOption()`, not at new game) that moved
   * the value: fruit's fruitadd(). May emit messages; takes no time.
   */
  changed?(ctx: Ctx, value: Json, old: Json): void;
}

export interface Ctx {
  readonly state: GameState;
  rng: Rng;
  cosmetic: Rng;
  defs: Registry;
  emit(e: GameEvent): void;
  query: CoreQuery;
  /** Schedule a registered timer to fire `delay` (>= 1) turns from now. */
  schedule(delay: number, kind: DefId, data: Json): void;
  /** Adds an entity and returns its new id. */
  spawn(e: Omit<Entity, 'id'>): EntityId;
  /** Removes an entity (never the hero). */
  remove(id: EntityId): void;
  /**
   * Moves the hero to level `to`, generating it on first visit, arriving on its up, down or
   * branch staircase, on a random room floor cell without a trap ('random', for falling
   * through a trap door; ref: src/dungeon.c u_on_rndspot()), or on a fixed spot of it (a `Pos`:
   * a ladder or a magic portal the caller knows; a monster there is moved off as on stairs;
   * ref: src/do.c goto_level() u_on_newpos()), or (m24) on its first trap of kind `trap` (in
   * `Level.traps` order) once the level is made and its `newLevel` hooks have run, else as
   * 'random' (a magic portal: ref: src/do.c goto_level() "no corresponding portal!"). Throws for a
   * level outside the layout.
   */
  goToLevel(to: LevelRef, at: 'up' | 'down' | 'branch' | 'random' | Pos | { trap: DefId }): void;
  /**
   * Puts a trap on `level`, replacing any trap already on that cell (ref: src/trap.c
   * maketrap()). Throws unless the cell is plain floor (see `isPlainFloor`) or the def is unknown.
   */
  placeTrap(level: LevelId, t: Trap): void;
  /** Removes the trap at `pos` of `level`, if any. ref: src/trap.c deltrap() */
  removeTrap(level: LevelId, pos: Pos): void;
  /** Ends this step with `prompt`; the next action must answer it and is routed to `handler`. */
  ask(prompt: Prompt, handler: DefId, data: Json): void;
  /** Stops a multi-turn action after the current step. */
  interrupt(): void;
  /**
   * m33: the repeats still to come of the command a `count` action is repeating, after the one
   * being performed (C's `gm.multi`): `n - 1` on the first performance, 0 on the last, and 0
   * without a count or once `interrupt()` was called this step. ref: src/cmd.c parse()
   */
  multi(): number;
  endGame(over: GameOver): void;
  /** m33: option `id`'s value in this game (its default unless set); throws for an unknown id. */
  option(id: DefId): Json;
  /**
   * m33: sets a game option as the `option` action does (validated against its def: an unknown
   * id, a `when: 'new'` option or a bad value throws; the default removes the setting; the
   * def's `changed()` runs when the value moved). For mod commands that toggle an option (`@`).
   */
  setOption(id: DefId, value: Json): void;
  /**
   * m31: the payload of bones file `key` when the engine's bones source has one this game can
   * use (the bones format, this `SAVE_VERSION` and exactly this game's mod list), else null. The
   * file is recorded in the step's `StepResult.bones.read` (the host copies it into the replay,
   * so the replay reproduces without the device); `keep` asks the host not to delete it from the
   * device. The payload is a copy: the hook owns it. ref: src/bones.c getbones()
   */
  loadBones(key: string, opts?: { keep?: boolean }): Json | null;
  /**
   * m31: runs `build` on a throwaway deep copy of the state, through a Ctx of its own (its own
   * copy of the RNG; its events dropped; `ask`, `endGame`, `goToLevel`, `loadBones` and
   * `saveBones` throw); a non-null result becomes bones file `key` (this game's mod list,
   * `SAVE_VERSION`, the current turn) in the step's `StepResult.bones.made`. The live state and
   * RNG never see `build`. `replace` lets the host overwrite a file of that key.
   * ref: src/bones.c savebones()
   */
  saveBones(key: string, build: (ctx: Ctx) => Json | null, opts?: { replace?: boolean }): void;
}

/** m31: the level a `loadLevel` hook may supply: where it goes in this game's layout. */
export interface NewLevelAt {
  id: LevelId;
  ref: LevelRef;
  /** Absolute depth (ref: src/dungeon.c depth()). */
  depth: number;
  width: number;
  height: number;
}

/**
 * Passed to the `levelChange` hook: where the hero was just before `ctx.goToLevel`, or null
 * when she has just arrived on the first level of a new game.
 */
export interface LevelChange {
  from: LevelId | null;
  fromPos: Pos | null;
  to: LevelId;
}

export interface Hooks {
  beforeAction(ctx: Ctx, a: PlayerAction): 'continue' | 'cancel';
  afterAction(ctx: Ctx, a: PlayerAction): void;
  endOfTurn(ctx: Ctx): void;
  /** Once, after the hero entity exists and before the first level is generated. */
  newGame(ctx: Ctx, hero: EntityId): void;
  newLevel(ctx: Ctx, level: Level): void;
  /**
   * m31: before a level is generated (at new game and on first visits), before any generation
   * draw (ref: src/mklev.c mklev(): getbones() before makelevel()). A hook that supplies the level
   * calls `install(level)` once (core rewrites its `id`, `dungeon`, `dlevel`, `depth` and branch
   * target to `at`, stores it with blank memory and returns it; a level of another size throws),
   * places its entities and returns true: the first true wins, and core neither generates the
   * level nor runs the `newLevel` hooks for it. A hook that returns false must not install.
   * `state.currentLevel` is still the level the hero is leaving ('' at new game).
   */
  loadLevel(ctx: Ctx, at: NewLevelAt, install: (level: Level) => Level): boolean;
  /**
   * After the hero arrives on a level: once at the start of a new game (`from` null, after she
   * is placed on the up stairs; ref: src/allmain.c newgame() makedog()), and after each
   * `ctx.goToLevel` (after `newLevel` on a first visit). Companions that follow
   * (ref: src/dog.c keepdogs(), losedogs()) move here.
   */
  levelChange(ctx: Ctx, change: LevelChange): void;
  /**
   * In `ctx.endGame()`, before the game ends: any hook may return 'cancel' to keep it going
   * (the game is then not over, and the caller of `endGame` must check `state.gameOver`).
   * Wizard mode's "Die?" uses it. Not called once the game is already over.
   */
  beforeGameOver(ctx: Ctx, over: GameOver): 'continue' | 'cancel';
}

export type HookName = keyof Hooks;

export interface HookOptions {
  /** Higher runs first. Default 0. */
  priority?: number;
}

export interface ModApi {
  defineTerrain(d: TerrainDef): void;
  defineRole(d: RoleDef): void;
  defineRace(d: RaceDef): void;
  defineAction(d: ActionDef): void;
  defineTimer(d: TimerDef): void;
  defineMonster(d: MonsterDef): void;
  defineBrain(d: BrainDef): void;
  defineObject(d: ObjectDef): void;
  defineAppearance(d: AppearanceDef): void;
  defineStatus(d: StatusDef): void;
  definePerception(d: PerceptionDef): void;
  defineTrap(d: TrapDef): void;
  defineDungeon(d: DungeonDef): void;
  defineLevel(d: LevelDef): void;
  /** m27: themed rooms for the dungeons that name them (`DungeonDef.themeRooms`). */
  defineThemeRooms(d: ThemeRoomsDef): void;
  defineSymset(d: SymsetDef): void;
  /** m33: a game option (shown on the options sheet, stored in `GameState.options`). */
  defineOption(d: OptionDef): void;
  /** Replaces the item namer; the last mod to set it wins. */
  setItemNamer(fn: ItemNamer): void;
  on<K extends HookName>(hook: K, fn: Hooks[K], opts?: HookOptions): void;
}

export interface Mod {
  id: string;
  version: string;
  dependsOn?: string[];
  register(api: ModApi): void;
}

export interface RegisteredHook<K extends HookName = HookName> {
  mod: string;
  priority: number;
  fn: Hooks[K];
}

/** Read-only view of everything loaded mods registered. Arrays are in deterministic order. */
export interface Registry {
  readonly mods: readonly { id: string; version: string }[];
  terrain(id: DefId): TerrainDef;
  hasTerrain(id: DefId): boolean;
  role(id: DefId): RoleDef;
  race(id: DefId): RaceDef;
  timer(id: DefId): TimerDef;
  hasTimer(id: DefId): boolean;
  monster(id: DefId): MonsterDef;
  isMonster(id: DefId): boolean;
  brain(id: DefId): BrainDef;
  object(id: DefId): ObjectDef;
  isObject(id: DefId): boolean;
  appearance(id: DefId): AppearanceDef;
  isAppearance(id: DefId): boolean;
  trap(id: DefId): TrapDef;
  isTrap(id: DefId): boolean;
  dungeon(id: DefId): DungeonDef;
  /**
   * The root dungeon first, then breadth-first: each dungeon's children (those entered from it)
   * in registration order;
   * `[DEFAULT_DUNGEON]` when no mod defines one.
   */
  readonly dungeons: readonly DungeonDef[];
  /** m27: a registered ThemeRoomsDef. */
  themeRooms(id: DefId): ThemeRoomsDef;
  level(id: DefId): LevelDef;
  /** In registration order. */
  readonly levels: readonly LevelDef[];
  symset(id: DefId): SymsetDef;
  /** In registration order. */
  readonly symsets: readonly SymsetDef[];
  /** m33: a registered option (throws for an unknown id). */
  option(id: DefId): OptionDef;
  hasOption(id: DefId): boolean;
  /** m33: in registration order. */
  readonly options: readonly OptionDef[];
  /** Names an item with the active namer (a default one if no mod set it). */
  itemName(state: Readonly<GameState>, item: Entity): Msg;
  /** In registration order. */
  readonly monsters: readonly MonsterDef[];
  /** In registration order. */
  readonly objects: readonly ObjectDef[];
  /** In registration order. */
  readonly appearances: readonly AppearanceDef[];
  /** In registration order (later defs win for the same field). */
  readonly statuses: readonly StatusDef[];
  /** In registration order. */
  readonly perceptions: readonly PerceptionDef[];
  /** In registration order. */
  readonly traps: readonly TrapDef[];
  /** In registration order (the first is the default role). */
  readonly roles: readonly RoleDef[];
  /** In registration order. */
  readonly races: readonly RaceDef[];
  readonly terrains: readonly TerrainDef[];
  /** In registration order. */
  readonly actions: readonly (ActionDef & { mod: string })[];
  /** Sorted: priority desc, then mod load order, then registration order. */
  hooks<K extends HookName>(name: K): readonly RegisteredHook<K>[];
}
