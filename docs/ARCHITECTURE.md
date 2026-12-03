# Architecture

This document holds the contracts between packages. The type definitions live in `packages/core/src/types/`; this file explains them. If code and this file disagree, fix one of them in the same commit.

## Data flow

```
 ┌──────────── main thread ──────────────┐        ┌─────────── Web Worker ──────────┐
 │ app ── ui (client mods, input, menus) │ ToCore │ host (core/host.ts)             │
 │   │      │                            │ ─────▶ │   engine = createEngine(mods)   │
 │   │      └─▶ Renderer (render-ascii)  │        │   state: GameState (private)    │
 │   │                                   │ ◀───── │   view diff, events, replies    │
 │   └─ storage (IndexedDB saves, bones) │FromCore│                                 │
 └───────────────────────────────────────┘        └─────────────────────────────────┘
```

- `GameState` exists only inside the worker. The UI sees a `ViewSnapshot` once, then `ViewDelta`s, plus `GameEvent[]`.
- The UI changes the game only by sending a `PlayerAction`. It reads only through `CoreQuery`, which is async across the worker boundary.
- `core/host.ts` is the whole protocol handler. It is pure (it takes a `post` callback), so tests drive it in Node; `app/src/worker.ts` is a thin shim around it.

## State

```ts
type EntityId = number;
type LevelId = string;
type DefId = `${string}:${string}`; // namespaced: "nh:floor"
interface Pos {
  x: number;
  y: number;
}
type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
interface Msg { key: string; params?: Params } // a message; item names nest inside sentences
type Params = { [k: string]: string | number | Msg }; // '@key' strings are keys too, '=Name' proper names, '{...}' JSON messages
type RngState = [number, number, number, number]; // sfc32
interface ModRef {
  id: string;
  version: string;
}

interface GameState {
  version: 13;
  seed: number;
  turn: number;
  nextEntityId: number;
  seq: number; // monotonically increasing tiebreaker (timers etc.)
  rng: { core: RngState; cosmetic: RngState };
  mods: ModRef[]; // load order
  entities: Record<string, Entity>; // iterate via sortedIds(), never key order
  dungeons: DungeonLayout[]; // rolled at new game: the root dungeon first, then each branch after its parent
  levels: Record<LevelId, Level>;
  currentLevel: LevelId;
  playerId: EntityId;
  memory: Record<LevelId, number[]>; // remembered palette index per cell, -1 = never seen
  objectMemory: Record<LevelId, Record<string, DefId>>; // cell index -> remembered top object (shown id)
  monsterMemory: Record<LevelId, Record<string, DefId>>; // cell index -> what a monster last seen there was shown as (its shownAs id: its def, a disguise, a warning digit), or a marker (an appearance flagged `marker`, the `I`); set/cleared by refreshVision for visible cells
  appearances: Record<DefId, DefId>; // object def -> appearance def, shuffled per game
  discovered: DefId[]; // object defs the hero has identified, sorted
  visible: number[]; // sorted cell indices visible to the player now
  timers: Timer[]; // { at, seq, kind: DefId, data: Json }; sorted by (at, seq)
  modData: Record<string, Json>; // per-mod persistent data, keyed by mod id
  options: Record<DefId, Json>; // m33: game options set away from their defaults (absent id = the OptionDef's default); see Mods, Options
  gameOver: { kind: 'died' | 'escaped' | 'quit'; killer: string; turn: number; depth: number; level: number } | null;
  pendingPrompt: { prompt: Prompt; handler: DefId; data: Json } | null; // next action must answer it
  occupation: { action: PlayerAction; data: Json; count?: number } | null; // multi-turn action in progress (travel, run, eating); count: a `count` action's repeats left (m33)
}

interface Entity {
  id: EntityId;
  def: DefId;
  c: Components;
}
interface Components {
  pos?: { level: LevelId; x: number; y: number };
  actor?: { energy: number; speed: number }; // NORMAL_SPEED = 12
  player?: Character; // the starting { role, race, gender, align } (m22 step 8)
  hp?: { cur: number; max: number };
  attributes?: { str; int; wis; dex; con; cha }; // NetHack encoding; Str 18/xx stored as 19..118
  experience?: { level: number; points: number };
  monster?: { level: number; peaceful: boolean; asleep: boolean; lastHero: Pos | null; tame?: number }; // tame = mtame 1..20, absent when not tame
  item?: ItemComponent;
  hunger?: { nutrition: number; state: HungerState }; // u.uhunger, u.uhs
  helpless?: { until: number; reasonKey: string }; // nomul() with negative multi
  props?: Record<string, PropState>; // intrinsic and timed properties (ref: prop.h); keys are content-defined, e.g. 'cold_res', 'stunned'
}
// timeout is the turn the property ends; 0 means none (permanent if intrinsic)
interface PropState { intrinsic: boolean; timeout: number }
// ref: include/obj.h struct obj. An item is in exactly one place: the floor (`pos`), carried, or in a container.
interface ItemComponent {
  quantity: number;
  buc: 'blessed' | 'uncursed' | 'cursed';
  spe: number; // enchantment or charges
  known: { buc: boolean; spe: boolean };
  carriedBy: EntityId | null; // set => no pos
  letter: string | null; // the hero's inventory letter
  equipped: EquipSlot | null; // 'weapon' | ArmorSlot | 'ringL' | 'ringR' | 'amulet' | 'blindfold'
  placed: number; // from state.seq; highest on a cell is the top of the pile
  corpseOf?: DefId; age?: number; eaten?: number;
  containedIn?: EntityId; // set => no pos, carriedBy null (obj->ocontainer)
  locked?: true; broken?: true; lit?: true; // olocked, obroken, lamplit
  erosion?: { e1: 0 | 1 | 2 | 3; e2: 0 | 1 | 2 | 3 }; erodeproof?: true; // oeroded, oeroded2, oerodeproof
  recharged?: number;
  // shop state (6b3): on a shopkeeper's bill (obj->unpaid); in a shop but not for sale (obj->no_charge).
  // The bill itself is content data (modData.nh.eshk); content's mergable() keeps flagged and
  // unflagged stacks apart.
  unpaid?: true; noCharge?: true;
  // m20: a personal name (C's ONAME, an artifact's name included) and the artifact the object is
  // (C's oartifact: a content artifact id such as 'nh:excalibur'). Plain data, absent on every
  // ordinary object; content has the rules (do_name.c oname(), the artifact table artilist.ts,
  // which artifacts exist in modData.nh.arti).
  name?: string; artifact?: DefId;
}

interface Room {
  lx: number;
  ly: number;
  hx: number;
  hy: number;
  lit: boolean;
  type?: DefId; // special room kind ('nh:temple', 'nh:tool_shop'...); absent = ordinary
  parent?: number; // index in Level.rooms of the enclosing room; subrooms follow their parent
  filled?: boolean; // false = a typed room left empty
} // interior bounds, inclusive
// ref: include/dungeon.h struct dungeon, struct branch
interface DungeonLayout {
  id: DefId; // DungeonDef
  depthStart: number; // absolute depth of its top level
  levels: number | null; // null = no bottom
  entry?: number; // the level its branch stairs arrive on; absent = 1 (ref: entry_lev)
  branches: { to: DefId; dlevel: number; dir?: 'up' }[]; // where its branches leave it; dir absent = down
  special: { id: DefId; dlevel: number }[]; // where its special levels went
}
interface LevelRef { dungeon: DefId; dlevel: number } // ref: d_level
interface Level {
  id: LevelId; // root dungeon: dlvl<N>; others: <dungeonId>/<N>
  depth: number; // absolute, shown as Dlvl (ref: depth())
  dungeon: DefId;
  dlevel: number; // 1 = top of its dungeon
  width: number;
  height: number;
  palette: DefId[]; // terrain defs used on this level
  cells: number[]; // row-major (i = y * width + x), index into palette
  lit: (0 | 1)[];
  rooms: Room[];
  up: Pos | null;
  down: Pos | null;
  branch: { pos: Pos; to: LevelRef; dir: 'up' | 'down' } | null; // stairs into another dungeon
  def?: DefId; // the LevelDef it was built from; absent for an ordinary level
  town?: true; // a town level (ref: level.flags.has_town), see inTown
  sokoban?: true; // Sokoban's rules in force (ref: level.flags.sokoban_rules); content clears it when solved
  shrines?: Pos[]; // shrine altars (ref: AM_SHRINE); absent when none
  traps: Trap[]; // sorted by cell index; plain floor only
  boulderSpots?: Pos[]; // transient: corridor boulders asked for by levelgen; content makes and deletes them
  trappedDoorSpots?: Pos[]; // transient: doors levelgen made trapped; content keeps and deletes them
  vaultSpot?: Pos; // transient: the 2x2 vault levelgen made (top-left floor); content types and deletes it
  vaultTeleSpot?: Pos; // transient: the vault teleporter's niche; content keeps and deletes it
}
// ref: include/trap.h struct trap
interface Trap { def: DefId; x: number; y: number; seen: boolean; once?: boolean; data?: Json }
```

The state is JSON-plain: saving is `JSON.stringify`, and `stateHash(state)` is a hash of canonical (key-sorted) JSON. The level size is a parameter, and 80×21 is only the default.

**The step's entity index (m27 perf).** `GameState.entities` is a flat table, and many questions about it are local: what stands or lies on a square (C's `level.monsters[][]`, `level.objects[][]`), what a monster carries (`minvent`), what a box holds (`cobj`). Core answers them from a derived index, never part of the state: `entitiesAt(state, level, x, y)`, `floorItemsOn(state, level)`, `creaturesOn(state, level)` (the entities there without an item component), `heldBy(state, owner)` and `insideOf(state, box)`, each in ascending id order, exactly what a scan of `sortedEntities()` with the same test returns. `itemsAt`, `topObjectEntities`, `sightBlockers`, `inventoryOf`, `contents` and `allContents` use them. The index is made lazily inside the same scope as the cached entity list (`withIdCache()`: a step, a new game, a query's offers; util.ts) and lives on it; outside a scope the lookups scan. Entities added under a fresh id (`ctx.spawn`) are filed when next looked up, and each lookup checks every entity it returns against the table and its current place, so removals and departures need nothing. An arrival does: code that changes an existing entity's `pos`, `item.carriedBy` or `item.containedIn` in place calls `reindex(state, entity)` right after (C does the same with `place_monster()`, `place_object()`, `add_to_minv()`...). Content's helpers that move things (`placeOnFloor`, `placeObject`, `addToInventory`, `rlocTo`, the movement code) do; a game mod that writes those fields itself must too. `setEntityIndexCheck(true)` makes every lookup compare itself with the scan and throw on a difference: `soak.entindex.test.ts` plays with it on, so a missing `reindex` fails there. Why: on the Plane of Water, where gremlins split to ~850 monsters, every monster move scanned the whole table about 20 times (mfndpos's occupied squares, boulders and scare scrolls, `m_at`, the objects at a square, inventories).

**Dungeons.** A `DungeonDef` (`{ id, nameKey, levels?: { base, range? }, entry?: { from, base, range?, chain?, dir?, stairs? }, entryLevel?, filler?, mazeFiller?, special?, roleFiller? }`; `mazeFiller` and `entry.stairs` are m15's, see Mazes and below; `special` see Special levels; `roleFiller` m24's, see there) describes a chain of levels; `levels` omitted means no bottom. Every dungeon but the root has an `entry`: branch stairs from level `base` (or one of `range` levels from it) of dungeon `from` to its entry level, so a mod can attach a dungeon to another mod's. `entry.chain` names a special level of `from` that `base` counts from (base 1 = the level below it; ref: dungeon.lua `chainlevel`, level_range()); it must always exist (`chance` 100). `entry.dir: 'up'` makes the stairs on `from` lead up, so the dungeon lies above that level (ref: `direction`). `entryLevel` is the level the stairs arrive on: 0 or omitted the top, `n > 0` level n, negative from the bottom (-1 = the last), clamped (ref: dungeon.lua `entry`, init_dungeon_set_entry()); the name differs from dungeon.lua's because `entry` is the branch. Sokoban is `{ levels: { base: 4 }, entryLevel: -1, entry: { from: 'nh:main', chain: 'nh:oracle', base: 1, dir: 'up' } }`: up stairs on the level below the Oracle lead to its bottom level, as deep as the Oracle. Without any DungeonDef the engine uses `DEFAULT_DUNGEON` (`core:dungeon`, endless). `loadMods` reports an unknown `entry.from`, an entry below its parent's bottom, a missing or second root and loops; `registry.dungeons` is root first, then breadth-first with each dungeon's children in registration order. At new game, before the `newGame` hooks, `rollDungeons` rolls each size as `base + rn2(range)` and each entry's level in its parent (counted from the chain level, cut at the parent's bottom, skipping levels that already hold a branch end: the parent's own entry level and earlier branches); its depth is `depthStart = branch level's depth + (dir up ? -1 : 1) - (entryLevel - 1)` (ref: src/dungeon.c init_dungeons(), parent_dlevel(), init_dungeon_set_entry(), init_dungeon_set_depth()). `DungeonLayout.entry` is the entry level when it is not 1, and a `branches` item has `dir: 'up'` for an up-branch. A chained branch needs its parent's special levels placed, which they are: each dungeon's specials are placed right after its own size and entry, before its children. `loadMods` also reports a `chain` that is not an always-made special level of `from`, a chained `base` that lands above the top or below the bottom of `from`, a `dir` other than up/down, an `entryLevel` on the root, a non-integer one and a negative one on an endless dungeon. Fixed sizes, no branches and no special levels draw no random numbers. `entry.stairs: 'child'` (m15 step 9; default `'both'`) is dungeon.lua's branchtype "no_down" (BR_NO_END1): no branch stairs on the parent's level, so `levelStairs()` gives that level none and the layout's `branches` item records `stairs: 'child'`; the child's entry level still gets its stairs back, and arriving by them on the parent's level is `goToLevel(..., 'branch')` on a level without branch stairs, so the hero lands in its teleport region for that direction (C's u_on_sstairs() fallback, u_on_rndspot()). The only ways in are falling and level teleports, which content decides (the Castle's trap doors, `level_tele()`'s find_hell()). Why core changes: the stairs a new level gets are core's `levelStairs()`, and a mod's dungeon may need a one-way connection as Gehennom does; it is additive (an optional field on the def and on the layout's branch items: old saves have none and keep both stairs, no `SAVE_VERSION` change). `loadMods` reports a `stairs` other than `'both'`/`'child'`/`'portal'` (m24, below). Vanilla registers `nh:main` (25-29 levels from m15 step 9, with the Oracle on DL5-9, the big room on DL10-12 in 40% of games, Medusa's island 1-4 levels above the bottom and the Castle on the last level; a game saved before m15 keeps its endless layout, the layout being in the save), `nh:gehennom` (m15 step 9's stub: `levels: { base: 20, range: 5 }`, `entry: { from: 'nh:main', chain: 'nh:castle', base: 0, stairs: 'child' }`, `filler: 'nh:mazefill'`; second in registration order as in dungeon.lua, so its rolls come before the Mines'), `nh:sokoban` (above, as said; four special levels `nh:soko1`..`nh:soko4` of two variants each, in `packages/content/src/sokoban.ts`) and `nh:mines`, the Gnomish Mines: `levels: { base: 8, range: 2 }`, `entry: { from: 'nh:main', base: 2, range: 3 }`, `filler: 'nh:minefill'` (a port of `minefill.lua` in `packages/content/src/dungeon.ts`, a worked example of a LevelDef). Helpers: `rootDungeon(state)`, `dungeonLayout(state, id)`, `levelIdFor(state, ref)`, `depthOf(state, ref)`, `levelStairs(state, ref)`. **m24 (the Quest): `entry.stairs: 'portal'`** is dungeon.lua's branchtype "portal" (BR_PORTAL): no branch stairs at either end (`levelStairs()` gives neither the parent's level nor the child's entry level a branch staircase, so the child's level 1 has no up stairs either), the layout's `branches` item records `stairs: 'portal'`, and the child starts at its portal level's own depth (`depthStart = branch level's depth - (entryLevel - 1)`: "portals stay on the same depth", init_dungeon_set_depth()); `goToLevel(..., 'branch')` on either end lands in the teleport region as for `'child'`. Content places a magic portal at each end (vanilla: branchportal.ts). Vanilla's `nh:quest` (`{ levels: { base: 5, range: 2 }, entry: { from: 'nh:main', chain: 'nh:oracle', base: 6, range: 2, stairs: 'portal' } }`, registered after the Mines as in dungeon.lua) and Fort Ludios (`stairs: 'portal'` since m24, so its depth is DL18-21 as in NetHack) use it. Why core changes: a portal keeps the depth, so only core's depth rule can put a portal branch where NetHack has it; the alternative (the `'child'` type with the stairs lifted by content) left both branches one level too deep. Additive: a new enum value; loadMods accepts it.

*Special levels.* `DungeonDef.special` lists a dungeon's fixed special levels: `{ id, nameKey, base, range?, chance?, chain?, variants, town? }` (ref: dat/dungeon.lua `levels`). After its size and entry, `rollDungeons` draws `rn2(100)` for each (it exists unless `chance` (default 100) `<= ` the roll; NetHack skips the roll in wizard mode, we never do), then places them in order, each on a level of `base .. base + range - 1` (range default 1, cut at the bottom; a negative base counts from the bottom, -1 = last) that no earlier one took, picked with `rn2(n)`; when a later one finds no level the earlier choice is undone and another tried, and if nothing fits the roll throws (ref: src/dungeon.c init_level(), possible_places(), pick_level(), place_level(), level_range()). The result is `DungeonLayout.special: { id, dlevel }[]` (in def order; left-out ones are absent), and `specialLevelAt(state, ref)` finds the one on a level. m17: `chain` names an earlier special level of the same dungeon that must always be made (`chance` 100); `base` then counts from wherever that one was placed (`base` 1 is the level below it; no from-the-bottom rule), and its range is computed when it is placed, after the chain level, so backtracking that moves the chain level moves it too (ref: dungeon.lua `chainlevel`, level_range() with `chain >= 0`; vanilla's Wizard's Tower levels 2 and 3 chain to the first). The field is additive: only `rollDungeons` reads it, the layout keeps `{ id, dlevel }`, and no existing level moves. When that level is first made the engine draws `rnd(variants.length)` before anything else, only when there are two or more variants (m17: C's makemaz() draws `rnd(sp->rndlevs)` only for levels with dungeon.lua's `nlevels`; before m17 the single-variant Oracle and Castle drew `rnd(1)`), builds that `LevelDef` (`Level.def` is the variant id) and sets `Level.town` for `town: true` (ref: src/mkmaze.c makemaz()). `loadMods` reports a missing id or nameKey, a duplicate id, a `base` of 0 or outside the fewest levels the dungeon can roll (or negative on an endless dungeon), a `chain` that is not an earlier special level with `chance` 100, a chained `base` that leaves the dungeon wherever the chain level may go (for the fewest levels), a bad `range`, a `chance` outside 0..100, empty `variants`, a variant that is not a LevelDef and a non-boolean `town`. **m24: levels by role.** `SpecialLevelDef.roleVariants?: Record<RoleDefId, LevelDefId[]>` replaces `variants` for the hero's role (her entity's `def`), picked by the same rule (`rnd(n)` for two or more, nothing drawn for one); `DungeonDef.roleFiller?: { split, byRole: Record<RoleDefId, [above, below]> }` builds an ordinary level above the special level `split` from `above` and below it from `below` (the Quest's "%s-fila"/"%s-filb" by `dunlev < qlocate_level.dlevel`, mklev.c makelevel()), ahead of `filler`; a role without an entry, or a game where `split` was not placed, falls back to `variants`/`filler` (ref: dat/dungeon.lua's "x-strt" names; src/dungeon.c init_level()). `loadMods` reports a non-object or empty list, an unknown role, an unknown LevelDef and a `split` that is not a special level of the same dungeon. Why core changes: NetHack substitutes the role's file code in the level names when it makes the level, and only core picks a special level's LevelDef; the alternative (a content stand-in level rebuilding itself through `buildLevel()`) would rewrite `Level.def` behind core's back. Additive: two optional def fields; nothing is saved (`Level.def` already records the LevelDef used). Vanilla's `nh:mines` has `{ id: 'nh:minetown', nameKey: 'nh:minetown', base: 3, range: 2, town: true }` with the six variants of `packages/content/src/minetown.ts` (ports of `minetn-2.lua` .. `minetn-7.lua`, worked examples of rooms and map blocks); wizard mode's `wiz:where` lists each special level under its dungeon (`*` on the hero's level).

**Stairs.** `levelStairs` decides a new level's stairs (ref: src/mklev.c generate_stairs(), place_branch()): up stairs except on a branch dungeon's top level, down stairs except on a dungeon's last level, and `Level.branch` (`{ pos, to: LevelRef, dir }`) on the level a branch leaves from (the branch's way, to the child's entry level) and on the child's entry level (the other way back); a `'child'` branch has none on the parent's level and a `'portal'` branch none at either end (see Dungeons). So Sokoban's bottom (entry) level has up stairs and down branch stairs but no down stairs, and its top no up stairs, as in NetHack. The generator makes the stairs right after the rooms (before the corridors, as makelevel()) and the branch stairs after the corridors and the vault, each in a room by generate_stairs_find_room()'s phases (m27: a joined ordinary room without stairs, then a themed one, then one with stairs, then any room), using the ordinary stair terrain. Content's `>`/`<` on branch stairs call `goToLevel(branch.to, 'branch')`, arriving on the other end's branch stairs. Only one branch per level is supported.

**Fixed arrival spots** (m17 step 8). `goToLevel(to, at)` also takes a `Pos`: the hero arrives on that cell of `to` (generated first on a first visit), and a monster standing there is moved to the nearest free cell, as on stairs (ref: src/do.c goto_level() u_on_newpos(); companions follow her through the `levelChange` hooks as for stairs). A spot outside the level throws a `RangeError`. Vanilla uses it for the Wizard's Tower's ladders (content terrains `nh:ladder_up`/`nh:ladder_down` with `stairs: 'up' | 'down'`, so the up/down offers find them) and the magic portal between the first fake tower and the tower's bottom level (a TrapDef `nh:magic_portal` whose `data` holds its destination): content knows the matching ladder or portal of the other level (on a level not yet built, from its LevelDef's fixed spot). Why core changes: a level with more ways in than its up, down and branch stairs needs its arrival spot said by the caller; the alternative, several stairways per `Level` (NetHack's stairway list), would change the level format, the save and the view. Additive: a widened argument type of an existing call; nothing is saved, no `SAVE_VERSION` change. **m24: `goToLevel(to, { trap: DefId })`** arrives on the first trap of that kind in `Level.traps` order once the level is made and its `newLevel` hooks have run, else at random as `'random'` (C's goto_level() arriving on the corresponding magic portal, `u_on_newpos(ttrap)`, or "no corresponding portal!" and u_on_rndspot()). Why: a portal placed at random (the Quest's home levels put theirs anywhere in a rectangle, the main dungeon's end in a random room) cannot be known before the level is made, while the `Pos` form needs the spot first. Vanilla's magic portals all arrive this way. Additive: a widened argument; nothing saved.

**Level definitions.** A `LevelDef` is a level written as plain JSON data, with no functions, so a mod (or an AI reading this section) can add a level by writing one object. It is the counterpart of a NetHack `dat/*.lua` file. A dungeon uses it for its ordinary levels through `DungeonDef.filler`; without a filler they come from the rooms-and-corridors generator.

```ts
interface LevelDef {
  id: DefId; // 'mymod:name'
  init: // how the map starts (ref: src/sp_lev.c splev_initlev())
    | { style: 'rooms' } // the ordinary generator; its rooms are filled as usual
    | { style: 'solidfill'; fg: DefId; lit?: boolean } // every cell is terrain fg; lit omitted = coin flip
    | { style: 'mines'; fg: DefId; bg?: DefId; smoothed?: boolean; joined?: boolean;
        walled?: boolean; lit?: boolean } // a cave of fg in bg (default stone); see below
    | { style: 'maze'; corrwid?: number | { min: number; max: number }; wallthick?: number;
        deadends?: boolean | { percent: number }; filler?: boolean } // m15: a maze in stone; see Mazes
    | { style: 'mazegrid'; bg: DefId }; // m15: a grid for content's maze walks; see Mazes
  map?: LevelMap; // a hand-drawn block; see Map blocks
  rooms?: RoomDef[]; corridors?: 'random'; // walled rooms; see Rooms
  regions?: RegionDef[]; edits?: TerrainEdit[]; doors?: DoorDef[]; features?: FeatureDef[];
  stairs?: { up?: StairPlace; down?: StairPlace; branch?: StairPlace };
  flags?: { inaccessibles?: boolean; sokoban?: boolean; premapped?: boolean };
  teleportRegions?: TeleRegionDef[]; // m15: where random arrivals land; see Teleport regions
  contents?: LevelContent[]; // made in order, after the map and stairs
  symset?: DefId; // m21: the SymsetDef the level is drawn with; see View boundary, Symbol sets
  doorwaysBlockDiagonal?: true; // m21: every door square blocks diagonal moves; see Terrain rules
}
interface LevelContent {
  kind: 'monster' | 'object' | 'trap';
  id?: DefId; // a MonsterDef, ObjectDef or TrapDef
  class?: string; // monster: a glyph character ('G'); object: an ObjectClass ('gem'); traps have none
  count?: number | { min: number; max: number }; // default 1; min..max inclusive
  percent?: number; // 0..100, rolled once for the whole entry before its count
  x?: number; y?: number; // a fixed spot (both or neither); see Map blocks for the origin
  coords?: 'map' | 'level';
  peaceful?: boolean; // monsters: forced peaceful or hostile; omitted = peace_minded()
  asleep?: true; // m15, monsters: des.monster's `asleep`
  montype?: string; // m7f-c, objects showing a monster (statues, corpses): a MonsterDef id, or one glyph character for a random monster of that class
  historic?: true; // m7f-c, statues: des.object's `historic`
  appearAs?: { kind: 'object' | 'furniture' | 'monster'; id: DefId }; // m13, monsters: des.monster's `appear_as`
  align?: 'lawful' | 'neutral' | 'chaotic' | 'noalign'; // m23, monsters: des.monster's `align`
  waiting?: true; // m23, monsters: des.monster's `waiting`
}
```

An entry with `x`,`y` goes on that spot as given, with no terrain check (ref: src/sp_lev.c get_location() for fixed coordinates); in Level coordinates -1 is the last column or row, and a spot outside the level throws a RangeError naming the LevelDef. A monster whose spot is taken goes to a close free one; a trap whose spot is not plain floor is not made. `peaceful` sets the monster's peacefulness after it is made (ref: create_monster() `m->peaceful > BOOL_RANDOM`); members of its group are unaffected. `loadMods` reports an `x` without `y` (or the reverse), a non-integer coordinate, a `peaceful` that is not a boolean and `peaceful` on a non-monster.

`asleep` (m15 step 6) is des.monster's `asleep=1`: content makes the monster asleep (makemon's MM_ASLEEP), so Medusa sleeps on her down stairs and her golems, cobras and the nesting yellow dragon in their rooms. `loadMods` reports an `asleep` that is not `true` and `asleep` on a non-monster. Why a core change: LevelContent is core's type and the Medusa levels need it in their level data; it is optional and additive (no save-format change: LevelDefs are not saved).

`montype` and `historic` (m7f-c) are des.object's: content makes the object with `id`, then sets the monster it shows (a class letter is rolled with `mkclass()` before the spot is chosen, as lspo_object() reads the table first) and the historic flag; `loadMods` reports a `montype` that is neither a registered monster nor a class some monster has. Why a core change: LevelContent is core's type and the Oracle's centaur statues and Grotto's gnome king statue need both fields; they are optional and additive.

`appearAs` (m13 step 3) is des.monster's `appear_as` (`"obj:boulder"`, `"ter:..."`, `"mon:..."`): content makes the monster, then gives a mimic that disguise in place of the one it took where it stands (ref: src/sp_lev.c create_monster(), the m_ap_type branch); other monsters ignore it. `loadMods` reports an `appearAs` on an entry that is not a monster, or whose `id` is not an object (`object`), a terrain or appearance (`furniture`) or a monster (`monster`). Why a core change: LevelContent is core's type and Sokoban's boulder mimics and the Mimic of the Mines' gray-stone mimics need it in the level data; it is optional and additive (no save-format change: LevelDefs are not saved).

`align` and `waiting` (m23 step 2) are des.monster's: `align` makes an aligned priest or a minion serving that god (content's `mk_roamer()`: the Sanctum's and the Astral Plane's priests and Angels), `waiting` gives the monster STRAT_WAITFORU (content's create_monster(): it waits for the hero to come near, and a vampire born shifted turns back into a vampire; Vlad's Tower's vampire lords). Content interprets both, as it does `asleep`; vanilla uses `waiting` from m23 step 2 and `align` from step 3 (until then a level using `align` throws when it is made). `loadMods` reports a `waiting` that is not `true`, an `align` outside the four values and either on a non-monster. Why a core change: LevelContent is core's type and these are level data that the scripts give per entry; the alternative, making those monsters in the levels' fixups, would move them out of the level data and make the scripts' draw order harder to keep. Additive: optional fields, no save data (plan m23 Q3).

With neither `id` nor `class` the thing is random: `makemon` with a random type (and its group), `mkobj` of a random class, or a random trap kind for the level's difficulty. A monster class picks with `mkclass()` (ref: src/makemon.c), which may choose `nogen` monsters as special levels do. Every thing goes on a random *dry* spot of the map block, or of the whole level without one: passable terrain that is not a door, so floor, corridor or stairs (ref: src/sp_lev.c get_location(), is_ok_location() DRY; 100 random tries, then the first in column order); a monster whose spot is taken goes to a close free one (`enexto`); traps need plain floor. Holes become falling rock traps where one cannot fall through (ref: src/mklev.c mktrap()).

The dungeon decides which stairs a level gets (see Stairs); `LevelDef.stairs` only says where. Without an entry core puts them on random floor or corridor cells (of the map block when there is one), up stairs first, then down, then branch stairs anywhere on the level, or where `stairs.branch` says (des.levregion type "branch") (ref: src/sp_lev.c lspo_stair() with good_stair_loc(), lspo_levregion(); src/mkmaze.c place_lregion()). `flags.sokoban: true` builds the level with `Level.sokoban` set (sp_lev.c level flag "sokoban"); `flags.premapped` is only stored on the LevelDef: content's sp_lev newLevel hook maps such a level for the hero once its contents and fixups are made (ref: sp_lev.c load_special() then premap_detect()). A `solidfill` map with no floor or corridor cannot hold stairs and throws when built.

`loadMods` validates every LevelDef and reports each problem with its path: an unknown `init.style`, a missing `fg`, a `bg` that is not a string, a `smoothed`/`joined`/`walled`/`lit` that is not a boolean, an unknown `contents[i].kind`, both `id` and `class`, a class on a trap, an object class that is not an ObjectClass, a monster class longer than one character, a bad `count` (`min > max`, negative, not an integer) or `percent` outside 0..100; and, once every mod has registered, a `fg` or `bg` that is not a terrain, an `id` that is not a def of its kind, a monster class no monster has, and a `filler` that is not a LevelDef. `registry.level(id)` and `registry.levels` list them.

The `mines` style is NetHack's cellular-automaton cave (ref: src/mkmap.c mkmap()); `minefill.lua` uses `{ style: 'mines', fg: 'nh:floor', smoothed: true, joined: true, walled: true }`. About 2/5 of the inner cells start as `fg`, then a birth/death pass and a thinning pass run; `smoothed` adds two passes that drop cells with fewer than 3 open neighbours; `joined` fills in regions of 3 cells or fewer and digs a winding path of `fg` from each region to an earlier one, so all open cells are one 8-connected area; `walled` turns each `bg` cell next to `fg` into a wall and then picks the wall piece that joins its neighbours (corners, T-walls `tuwall tdwall tlwall trwall` and `crwall`, ref: src/sp_lev.c wallify_map(); src/mkmaze.c wall_cleanup(), fix_wall_spines()). `lit` omitted is a coin flip; a lit cave lights its `fg` cells and walls, never `bg`. Open cells never touch the map edge, so the walls fit. Cave levels have the five T-wall terrains (`LevelTerrain` keys `CAVE_PALETTE_KEYS`) after the usual palette, and no rooms. The map must be at least `MIN_MKMAP_WIDTH` x `MIN_MKMAP_HEIGHT` (10x10); a small map that comes out with fewer than 4 open cells is made again from the continuing RNG stream. Stairs go on its `fg` cells when `fg` is the floor terrain.

**Map blocks.** The special-level fields are applied in this order after `init`: `map`, `rooms` (with their subrooms, doors and `corridors`, then room features), `regions`, `edits`, `doors`, `features`, `stairs`; then `flags.inaccessibles`, door orientation and wall fixing; content makes `contents` last. A LevelDef without any of them builds exactly as before.

```ts
type LevelCoords = 'map' | 'level';
type LevelRect = [x1: number, y1: number, x2: number, y2: number]; // corners inclusive
interface LevelMap {
  rows: string[]; // equal-length rows: ' ' stone . floor # corridor - | walls + doorway S secret door
                  // H secret corridor { fountain K sink T tree x keep what init made
  halign?: 'left' | 'half-left' | 'center' | 'half-right' | 'right'; // default center
  valign?: 'top' | 'center' | 'bottom'; // default center
  x?: number; y?: number; // instead of the aligns: Level coordinates of the top-left
  lit?: boolean; // default false: every cell the block sets is lit or dark
}
interface RegionDef { area: LevelRect; coords?: LevelCoords; lit?: boolean; type?: DefId; filled?: boolean }
interface DoorDef { x: number; y: number; coords?: LevelCoords;
  state: 'open' | 'closed' | 'locked' | 'nodoor' | 'broken' | 'random' }
interface FeatureDef { kind: 'fountain' | 'sink' | 'tree' | 'altar'; x: number; y: number; coords?: LevelCoords;
  align?: 'lawful' | 'neutral' | 'chaotic' | 'noalign' | 'random'; shrine?: boolean }
type StairPlace = { x: number; y: number; coords?: LevelCoords }
  | { region: LevelRect; exclude?: LevelRect; coords?: LevelCoords; excludeCoords?: LevelCoords };
interface TerrainEdit { percent?: number; set?: TerrainSet[]; replace?: TerrainReplace; // m15
  then?: TerrainEdit; else?: TerrainEdit }
interface TerrainReplace { from: string; to: string; area?: LevelRect; coords?: LevelCoords; chance?: number }
interface TeleRegionDef { area: LevelRect; exclude?: LevelRect; coords?: LevelCoords;
  excludeCoords?: LevelCoords; dir?: 'up' | 'down' }
interface TerrainSet { char: string; at?: [number, number]; line?: LevelRect; area?: LevelRect; coords?: LevelCoords }
```

*Coordinates.* A LevelDef has at most one map block. Once it has one, every `x`,`y`, `area`, `region`, `exclude`, `at`, `line` and content spot is relative to the block's top-left corner (0,0) and must lie inside the block, as lua coordinates are after `des.map` (ref: src/sp_lev.c get_location(), cvt_to_abscoord()). An entry with `coords: 'level'` (`excludeCoords` for a stair exclusion, lua's `region_islev`/`exclude_islev`) uses Level coordinates instead, where a negative value counts from the right or bottom edge (-1 = last column or row), so a spot can stay at an edge on any map size. Without a block, coordinates are Level coordinates. NetHack's level x is one more than ours (its column 0 is unused): lua `region_islev` x1 = 1 is our 0. Core exports `mapBlock(def, width, height)` (the placed block, or null), `levelDefArea` (the block or the whole level: where random spots come from), `levelDefPos` and `levelDefRect` (an entry's Level position; a RangeError naming the LevelDef for a spot off the level), which content uses for `contents`. Placement is a pure function of the def and the level size, so nothing is stored on the Level. Example, a shop in a 9x4 block centred on any level, its stairs near the right edge:

```ts
{ id: 'mymod:hamlet', init: { style: 'solidfill', fg: 'nh:floor', lit: true },
  map: { rows: ['---------', '|...|...|', '|...+...+', '---------'] },
  regions: [{ area: [1, 1, 3, 2], lit: true, type: 'nh:tool_shop' }],
  doors: [{ x: 4, y: 2, state: 'closed' }, { x: 8, y: 2, state: 'random' }],
  features: [{ kind: 'fountain', x: 6, y: 1 }],
  stairs: { down: { region: [-6, 0, -1, -1], coords: 'level' } },
  contents: [{ kind: 'monster', id: 'nh:gnome', x: 2, y: 1, peaceful: true }] }
```

*Map.* Aligned blocks follow lspo_map(): `left` starts at our column 0, `center` at `2 + (x_maze_max - 2 - w) / 2` in NetHack columns (C division, odd start), `top` at row 3, and a block that runs off the bottom moves up 2 rows or to row 0; a block that fits the level is then moved inside it whole (C clips at the right edge). A block bigger than the level, or one that does not fit at its `x`,`y`, throws a RangeError naming the level and both sizes; a block the size of the level covers it exactly. `'-'` and `'|'` are plain walls: after everything else the whole level goes through wallification (walls with only rock around become rock, then each wall becomes the corner, T-wall or cross that joins its neighbours, doors counting as wall; ref: src/mkmaze.c wallification()). Stairs are never overwritten by a block or an edit.

*Regions* light `area` and the cells around it (`lit: true`, ref: light_region()), or darken just the area (`lit: false`); omitted `lit` is random as for rooms (litstate_rnd()). With `type` the area also becomes a wall-less `Room` of that type (kept off the level edge, lit with its edge when lit, never darkened; `filled` default false). *Edits* roll `percent` (`rn2(100) < percent`, nhlib percent()) and apply `set`, `replace` and `then`, or `else`; without `percent` they always apply. A `replace` (m15, des.replace_terrain()) walks `area` (default the whole level) columns then rows and, for each cell whose terrain is the one map character `from` makes (`-` is a plain horizontal wall, as NetHack's HWALL before the walls are joined), draws `rn2(100)` and sets `to` below `chance` (default 100: the roll is drawn anyway, as lspo_replace_terrain() does). *Doors* make their spot a door with that state (`random` = rnddoor(): nodoor, broken, open, closed or locked; nodoor and broken are both `nh:doorway`); a secret door stays secret (locked or not). A map `+` with no door entry is a doorway. Open and secret doors face their walls (ref: set_door_orientation()). *Features* do nothing on stairs or another feature (an altar only refuses stairs); an altar's `align` defaults to random (lawful, neutral or chaotic); a `shrine: true` altar that is placed is also appended to `Level.shrines` (both the top-level and the room feature paths; ref: sp_lev.c create_altar() AM_SHRINE). The shrine lives on the level, not on a priest, because it outlives him; core does not know temples, so the mod that owns them decides what a shrine outside a temple room means (C gives it no AM_SHRINE: vanilla's `newLevel` drops it from `Level.shrines` and makes a temple priest for each shrine left). *Stairs* at `x`,`y` go there as given; with `region` they go on a random floor or corridor cell of it outside `exclude` (200 tries, then the first in column order, ref: place_lregion()); a region with no such cell throws. *`inaccessibles`* (ref: ensure_way_out()) floods from the first staircase and, for each open area it does not reach, turns a wall between that area and a reached cell into a secret door; where no wall qualifies it digs a corridor (doorways through walls) along a shortest path (DEVIATIONS.md).

`loadMods` reports, with paths: rows that are missing, empty, of unequal width or with a character outside the legend (naming it and its column), a bad `halign`/`valign`, `x` without `y`, both `x`,`y` and aligns, a non-boolean `lit`/`filled`/`shrine`/`inaccessibles`, an unknown door state, feature kind or alignment, `align`/`shrine` on a non-altar, `filled` on an untyped region, a rect that is not four integers or upside down, an edit `set` with not exactly one of `at`/`line`/`area` or with `'x'`, an `else` without `percent`, stairs with both a spot and a region, a `coords` other than `map`/`level`, `coords: 'map'` without a block, and a map coordinate outside the block.

**Rooms.** `rooms` are walled rooms as in `des.room` (ref: src/sp_lev.c lspo_room(), build_room(), create_room(), create_subroom(), create_door(); src/mklev.c makecorridors()). Every field is optional:

```ts
interface RoomDef {
  x?: number; y?: number; // top level: a cell 1..5 of the 5x5 level grid; subroom: offset of its floor in the parent's floor
  w?: number; h?: number; // floor size (both or neither); omitted = random
  xalign?: 'left' | 'center' | 'right'; yalign?: 'top' | 'center' | 'bottom'; // top level only; omitted = random
  type?: DefId; chance?: number; // the room type, kept with chance% (rn2(100) < chance); else ordinary
  percent?: number; // the room exists with percent% (lua `if percent(n) then des.room(...)`)
  lit?: boolean; // omitted = random (litstate_rnd())
  filled?: boolean; // typed rooms: default true (the type's owner stocks it)
  doors?: RoomDoorDef[]; // on the room's walls
  features?: FeatureDef[]; // x,y relative to the room's top-left floor cell; no coords
  stairs?: ('up' | 'down')[]; // the dungeon's stairs go on a random floor cell of this room
  contents?: LevelContent[]; // in this room: x,y room-relative, else a random spot outside its subrooms
  rooms?: RoomDef[]; // subrooms
}
interface RoomDoorDef { state: DoorState; wall?: 'north' | 'south' | 'east' | 'west' | 'random'; pos?: number }
```

*Placement.* Rooms are built in order, each followed by its subrooms, then its doors. A top-level room with none of `x`,`y`,`w`,`h`,`xalign`,`yalign` is placed like an ordinary random room (a free rectangle of the level, ref: rect.c rnd_rect(), check_room(), split_rects()). Otherwise `x`,`y` (random: rnd(5) each) pick a cell of a 5x5 grid of `(width + 1) / 5` by `height / 5` cells (NetHack's COLNO/5 and ROWNO/5, C division), so the grid scales with the level; `xalign` puts the room at the cell's left, centre or right (random: rnd(3), which is left two times in three and centre otherwise, as in C), the room is clamped 2 cells from the edges, and it is made only where it fits in a free rectangle and in stone (100 tries); a room that cannot be placed is skipped with its subrooms, doors and contents. Random `w`,`h` are 3..17 by 2..9. A subroom needs a parent floor of at least 4x4; an offset of 1 moves onto the parent's wall (shared wall), as does an offset that leaves one floor cell on the far side; random sizes and offsets follow create_subroom(). Subrooms are not checked against the parent at build time (loadMods checks fixed ones). `percent` is drawn first, then `chance` (only when given), then the light.

*Doors* go on a random allowed wall (`wall` omitted = any) at `pos` cells from its top or left end (default random), only where the cell beyond the wall is open and okdoor() allows (no door next to a door; 100 tries, else no door). So a top-level room in solid stone gets its doors from `corridors` only, as in NetHack. `random` uses create_door()'s table: a doorway 2/3 of the time, else open (1/5), locked (1/6 of the rest) or closed. *`corridors: 'random'`* joins the top-level rooms in the order they were made (ref: makecorridors(); sp_lev does not sort them), never into a subroom, then core makes sure every top-level room is connected, as for ordinary levels (DEVIATIONS.md). *Features* of a room go at their room-relative spot, except on a cell a subroom covers (lua builds the subroom over it); an altar that is not on floor moves to a random floor cell of the room (ref: get_free_room_loc()). *Stairs* named by a room replace the random spot (not with `LevelDef.stairs` for the same direction; at most one room per direction).

Each room goes to `Level.rooms`, a parent before its subrooms, with `defPath`: its indexes in `LevelDef.rooms` and then each `rooms` (`[0, 6]` = `rooms[0].rooms[6]`). Content resolves it with `levelDefRoom(def, path)` and makes each room's `contents` in `Level.rooms` order, then `LevelDef.contents`. Core exports `roomHas(level, i, x, y)` (a floor cell of room `i` outside its subrooms), `roomSomexy(rng, level, i)` (ref: mkroom.c somexy(): 100 tries outside the subrooms, then the first such cell) and `roomDefPos(def, width, height, room, x, y, what)` (a room-relative spot; a RangeError off the level). Example, a town square with a temple and a shop, a stair room and a dwarf's room:

```ts
{ id: 'mymod:square', init: { style: 'solidfill', fg: 'nh:stone' },
  rooms: [
    { x: 3, y: 3, xalign: 'center', yalign: 'center', w: 20, h: 9, lit: true,
      features: [{ kind: 'fountain', x: 10, y: 4 }],
      contents: [{ kind: 'monster', id: 'nh:watchman', peaceful: true, count: 2 }],
      rooms: [
        { type: 'nh:temple', x: 2, y: 2, w: 4, h: 4, lit: true, doors: [{ state: 'closed', wall: 'east' }],
          features: [{ kind: 'altar', x: 2, y: 2, align: 'random', shrine: true }] },
        { type: 'nh:tool_shop', chance: 90, x: 13, y: 2, w: 3, h: 3, doors: [{ state: 'closed', wall: 'west' }] },
        { percent: 75, x: 13, y: 7, w: 2, h: 2, doors: [{ state: 'locked', wall: 'north' }] } ] },
    { stairs: ['up'] },
    { stairs: ['down'], contents: [{ kind: 'trap' }] },
    { contents: [{ kind: 'monster', id: 'nh:dwarf' }] } ],
  corridors: 'random' }
```

`loadMods` reports, with paths: `x` without `y`, `w` without `h`, a top-level `x`,`y` outside 1..5, a negative subroom offset, a size below 1, an unknown align, aligns on a subroom, a fixed subroom that does not fit its fixed parent, `chance`/`percent` outside 0..100, `chance` or `filled` without `type`, a non-boolean `lit`/`filled`, a door with `x`,`y`, an unknown door state or wall, a `pos` without a wall or past the wall's end, room features and contents with `coords` or a spot outside a fixed floor, a stair direction that is not `up`/`down` or already placed (by `LevelDef.stairs` or another room), a `corridors` other than `random`, and room contents as for `LevelDef.contents` (including unknown ids).

**Features and rooms.** `LevelTerrain` also names the dungeon features of special levels: `fountain`, `sink`, `tree` and one altar per alignment (and, from m15, the liquids, ice, clouds, thrones and iron bars: see Liquids) (`altar_lawful`, `altar_neutral`, `altar_chaotic`, `altar_unaligned`), so a 6b2 altar conversion swaps the terrain. They are not in `PALETTE_KEYS`; a level that uses one appends it to its own palette, so ordinary levels and saves are unchanged. Content draws them as NetHack does (`{` bright blue fountain, `{` white sink, `#` green tree that blocks movement and sight, `_` altar named "neutral altar" and so on); altars are the only ones with behaviour so far (content `align.ts`: the altar's god and alignment, curse status shown on a drop, its wrath when kicked). `Room.type` marks a special room; core does not check the id, the owning mod gives it meaning. Subrooms (`parent`) come after their parent in `Level.rooms` (see Rooms; `defPath` links a room to its `RoomDef`); code that wants NetHack's top-level `rooms[]` (mklev's room filling, `nroom`) filters `parent === undefined`. `inTown(level, x, y)` ports in_town(): false unless `level.town`; then inside (walls included) a top-level room that has subrooms, or anywhere when no room has any (ref: src/hack.c in_town(), src/mkroom.c inside_room(); `insideRoom` is exported too). `inRooms(level, x, y)` ports in_rooms(x, y, 0): the indexes of the rooms whose floor or walls hold the cell, innermost first, where a subroom's interior belongs to the subroom only but its walls and doors to both it and its parent (NetHack's SHARED roomno), so standing in a temple's doorway counts as in the temple.

Core's `buildLevel(rng, opts, def)` lays out the terrain and stairs and sets `Level.def`; content's `newLevel` hooks fill it (`mklev.ts` fills the rooms of ordinary and `rooms` levels, then `sp_lev.ts` makes `contents`).

**Corridor boulders: `Level.boulderSpots`** (added in m7b step 2). NetHack's dig_corridor() puts a boulder on a new cell of an extra (`nxcor`) corridor 1 time in 50 (`mksobj_at(BOULDER)`, after the secret-corridor roll). Core levelgen draws that roll exactly there but makes no objects, so `generateLevel` (and a LevelDef's `corridors: 'random'`) records the cells, in digging order, as `Level.boulderSpots`, absent when there are none. The mod that owns boulders turns them into objects in its first `newLevel` hook and deletes the field (vanilla: `mklev.ts` `mkCorridorBoulders()`, before any room is filled, as C makes them while digging; a boulder draws no random numbers in mksobj()), so a level in a save never has it and a level from an older save simply had none. A mod without boulders can ignore or delete the field. It is optional, so no SAVE_VERSION bump (ref: src/sp_lev.c dig_corridor()).

**Trapped doors: `Level.trappedDoorSpots`** (added in m7e step 4). NetHack marks a door booby-trapped with `doormask |= D_TRAPPED` in `dosdoor()` (a closed or locked door from difficulty 5 1 time in 25, a secret door from difficulty 4 1 time in 20) and `create_door()` (a special level's random door). Core levelgen already drew those rolls; it now records the doors whose roll hit, in making order, as `Level.trappedDoorSpots` (absent when there are none; a door made again on the same spot forgets its first trap). Core has no door traps, so the mod that owns them reads the field in its first `newLevel` hook and deletes it (vanilla: `mklev.ts` `keepTrappedDoors()` moves them into `modData.nh.doorTraps` by level and cell index, beside the corridor boulders), so a level in a save never has it. No random draw changes and the field is optional, so no SAVE_VERSION bump and no golden change; a mod without door traps can ignore or delete it. Why a core change: the rolls live in core levelgen and their outcome was dropped there, so content could not know which doors were trapped (the alternative was no door traps at all) (ref: src/mklev.c dosdoor(); src/sp_lev.c create_door()).

**Vaults: `Level.vaultSpot`, `Level.vaultTeleSpot`** (added in m12 step 6). NetHack rolls for the treasure vault inside `makerooms()` (once a sixth of the room cap is made, a coin each pass until it is tried: `create_vault()` takes a 2x2 spot from the free-rectangle list), and `makelevel()` makes it after the corridors (`check_room()` in vault mode, else one more rectangle), walled, lit and joined to nothing, then 1 time in 3 the vault teleporter's niche (`makevtele()`: a secret corridor square behind a secret door off an ordinary room, with a once-only teleportation trap on it). The roll and the rectangle list live in core levelgen, so core makes the geometry there with C's rolls (in `generateLevel`, right after the stairs, before the branch stairs) and reports it: `vaultSpot` is the vault's top-left floor square (the room is *not* in `Level.rooms`: core has no room kinds) and `vaultTeleSpot` the niche square, each absent when not made. The mod that owns vaults reads them in its first `newLevel` hook, adds the room (vanilla: `vault.ts` `mkVault()` pushes `{ type: 'nh:vault', lit: true }` last, as C adds it after the others, fills it with gold, and keeps the teleporter in `modData.nh.vaultTele` until its corridor is found, because core keeps traps on plain floor only) and deletes both fields, so a level in a save never has them and a level from an older save simply had none; a mod without vaults can delete them and is left with a closed lit 2x2 room. Why a core change: the vault roll and its rectangle are drawn in the middle of `makerooms()`, so placing it from content would skip C's rolls and shape every level differently from NetHack; the alternative was no vaults. The change is additive (two optional fields, no SAVE_VERSION bump, no `LevelDef` or mod-contract change), but it moves every rooms-and-corridors level's random stream (ref: src/mklev.c makerooms(), makelevel(), makevtele(), makeniche(); src/sp_lev.c create_room(), check_room()).

**Themed rooms: `ThemeRoomsDef`, `ThemeGen`** (added in m27 step 1; plan m27 Q1-Q4). NetHack 5.0 makes the rooms of a Dungeons of Doom random level through `dat/themerms.lua`: each room pass of `makerooms()` calls `themerooms_generate()`, which draws one of 31 themes by frequency (the plain room 1000 times in 1037) and makes its rooms with `des.room()` and friends. A mod registers the same thing with `ModApi.defineThemeRooms({ id, generate(g) })`, and a `DungeonDef.themeRooms` names it (vanilla: `nh:main` names `nh:themerms`, as dungeon.lua names themerms.lua for the Dungeons of Doom only). The engine passes it in `GenOptions.themes` (with the game, read-only) only to the rooms-and-corridors generator of that dungeon: never to its fillers, mazes, special levels or the Rogue level. Core's `makeRooms()` then calls `generate(g)` once per pass where it made one random room, with C's break (`themeroom_failed` 12 times, or once a sixth of the room cap is made). `ThemeGen` mirrors the `des.*` calls a theme makes, one to one: `room(opts, contents?)` is lspo_room() in themed mode (`build_room()`'s `rn2(100) < chance` roll, `litstate_rnd()`, the 5x5 grid for a fixed `x,y,w,h`, `filled` false by default, `joined`, `type` ordinary or themed; a room that does not fit sets `failed` and the pass makes nothing more), and `check_room()` in themed mode never shrinks a room: anything but stone near it fails it. `fill(id, data?)` records a fill for the current room (inside `contents`): core makes no monsters or objects, so `generateLevel` writes them, in the order asked and with their final room indexes, as the transient `Level.themeFills`, which the mod that owns the fills reads and deletes in its first `newLevel` hook (like `boulderSpots`). Geometry and every draw a theme makes while rooms are made stay in core, in C's order; the draws of what a fill makes come after the level's corridors, stairs and vault (DEVIATIONS "Themed rooms (m27)"). A theme runs inside level generation: it draws only from `g.rng`, reads `g.state` and `g.level`, and writes nothing. Room fields (Q3, additive, absent = as before): `Room.themed: true` (C's THEMEROOM: never a special room, a niche's or the vault teleporter's room, stairs only when no ordinary room will do), `Room.joined: false` (C's `needjoining` false: no corridor, door spot or niche, not joined by the deterministic connector, stairs only as a last resort), and `filled: false` on an untyped room (FILL_NONE: no ordinary contents; a themed room's default). The stairs follow `generate_stairs_room_good()`'s phases (see Stairs). Why a core change: themerms.lua runs inside makerooms(), one pass at a time, and its rooms depend on draws and on the size of the room just made, which a JSON `LevelDef` cannot say without an expression language; a later data format can be an interpreter over the same `ThemeGen`, whose calls are `des.*`'s. No `SAVE_VERSION` bump: the new fields are optional and `themeFills` never reaches a save (ref: src/mklev.c makerooms(), generate_stairs_find_room(), fill_ordinary_room(); src/sp_lev.c lspo_room(), build_room(), check_room(); dat/themerms.lua; dat/dungeon.lua).

**Themed rooms: subrooms, doors and terrain** (m27 step 4). Inside a room's `contents`, `ThemeGen.room()` makes a subroom of the current room (create_subroom(): `x`,`y` are its floor's offset in the parent's floor, 0 or 1 putting it against the wall it then shares, any of `x`,`y`,`w`,`h` random; a parent under 4x4 fails the pass), and its own `contents` can nest further. Its walls are joined at once (C's do_room_or_subroom() calls wallification() over the subroom's box), so a later door never goes on a T-wall where walls meet. `type` may also be a special room kind's def id (twin businesses' `nh:weapon_shop`), recorded as the room's `type` for its owner to fill, as LevelDef rooms do. `door({ state, wall })` is lspo_door() without a spot (create_door() on the current room's walls; `secret` makes a closed secret door) and `terrain(x, y, key, lit?)` is lspo_terrain() at a spot of the current room's floor (`key` a `MAP_LEGEND` character; lava is always lit; `lit` omitted leaves the lighting). On the generator's internal grid a liquid, ice, cloud or furniture cell is `FURN` and a T-wall or cross wall `TLCORNER` (a wall no door goes in), each with its terrain key beside it (`Grid.keys`, by cell; never in the state); the level's palette gets the keys it needs after `PALETTE_KEYS`, as `buildLevel` does. `Level.rooms` lists each subroom right after its parent with `parent`, depth first (as LevelDef rooms: content's `parent === undefined` filter is C's `svr.rooms[]`), and a fill recorded inside a subroom carries the subroom's index. A room with subrooms is NetHack's irregular room (lspo_room(): "added a subroom, make parent room irregular"): its own squares are those outside the subrooms' boxes (`roomHas()`), which somexy() for the stairs, fill_ordinary_room(), the zoo, the shop (good_shopdoor(), stock_room_goodpos()), shrine_pos(), mkswamp() and the niches use. LevelDef subrooms (sprooms.ts) share the subroom and door code (`levelgen/roomparts.ts`) but keep their walls for the level's final wall pass, as before (ref: src/sp_lev.c lspo_room(), create_subroom(), lspo_door(), create_door(), lspo_terrain(), sel_set_ter(); src/mklev.c add_subroom(); src/mkmaze.c wallification(), set_levltyp_lit()).

**Themed rooms: map-shaped (irregular) rooms** (m27 step 5; plan m27 Q2, Q8). `ThemeGen.map(rows, contents?)` is lspo_map() while themed rooms are made: the fragment (`MAP_LEGEND` characters, `x` transparent) goes at a random spot (`x = 1 + rn2(COLNO - 1 - wid)`, `y = rn2(ROWNO - hei)` in the generator's NetHack coordinates), tried again up to 100 times until neither it nor the square of cells round it overwrites anything (stone only, or the same terrain where it belongs to no room), else the pass fails; it is loaded unlit, and `contents` then runs with map-relative coordinates for `region()`, `replaceTerrain()`, `terrain()` and `exclusion()`. `region({ area, irregular: true, type, filled, joined, lit })` is lspo_region()'s irregular room: `lit` drawn by litstate_rnd() unless given, then flood_fill_rm() from the area's first square over its terrain (a row at a time, as C), the flooded squares lit as the room; the room's rectangle is their bounding box and the walls and doors 8-adjacent to them its edge (lit too when the room is). Its `contents` gets it as the current room (`ThemeRoom.irregular` true), so `fill()` goes to it; a room, door or subroom inside it is refused (C has none). **`Room.cells`** (Q2, additive) holds an irregular room's floor as ascending `y * width + x` (C's squares whose `roomno` is the room's and not `edge`); absent for a rectangle. Read it only through core's helpers: `roomHas()` (the room's own square: a cell), `roomSomexy()` (C's irregular somexy(): 100 random squares of the rectangle, then the first cell in column order), `insideRoom(room, x, y, level)` (the cells only, as C's inside_room(); without `level` the rectangle), `inRooms()` (the cells and the squares next to them, its walls and doors) and the new `roomCells(level, i)` (selection.room(): the cells in column order); then a later representation changes one file. Inside the generator the Grid's room keeps its cells and edges as sets (never in the state), and: corridors find door spots through finddpos_shift()'s walk (a door spot on the rectangle's edge line that is stone or corridor walks inwards until it meets the room's own wall, so an L's inner walls get doors), a door spot's inner square must be one of the cells, the stairs' and the branch's somexy() and has_upstairs() use the cells, the vault teleporter's niche counts an irregular room's doors on its edge, and the deterministic connector starts from its first cell, offers door spots next to its cells, never walks through a theme's liquids, and leaves a joined room it cannot reach as it is (a theme can close one off behind water). `replaceTerrain({ area, from, to, chance })` is lspo_replace_terrain() (column order, `rn2(100) < chance` drawn for each matching square, lighting kept). **`Level.arrivalExclusions`** (Q8, additive): `exclusion(area)` is lspo_exclusion() type "teleport"; core's random arrival (falling, level teleport, u_on_rndspot()) never lands in one, as is_exclusion_zone() for LR_TELE, LR_UPTELE and LR_DOWNTELE; within-level teleports and monster creation ignore it, as C. Why core: a map room's shape and placement are drawn among the room passes and its corridors depend on its walls, so the geometry must be core's; content stocks the rooms afterwards as for any room. No `SAVE_VERSION` bump: both fields are optional (ref: src/sp_lev.c lspo_map(), lspo_region(), lspo_replace_terrain(), lspo_exclusion(); src/mkmap.c flood_fill_rm(); src/mklev.c finddpos_shift(), good_rm_wall_doorpos(), cardinal_nextto_room(); src/mkroom.c somexy(), inside_room(); src/mkmaze.c is_exclusion_zone(), put_lregion_here()).

**Themed rooms: special rooms in shaped rooms** (m27 step 6, the end of plan m27 Q13). An ordinary (untyped, not themed) irregular room, a map-shaped one or one with subrooms, can be made a shop, a zoo-like room, a temple or a swamp, as C's `pick_room()`, `mkshop()` and `mkswamp()` take one; themed rooms never are. No core change: content reads the room through core's helpers and three of its own in `somexy.ts`: `isIrregular(level, i)` (C's `irregular`: `Room.cells` or subrooms), `onCellsEdge(level, i, x, y)` (a square next to the cells, 8 ways: C's `edge` with the room's `roomno`) and `cellsEdgeWhere(level, i, pick)` (the edge squares for which `pick` holds, row by row as `link_doors_rooms()` walks, so a shaped room's doors are those on its edge, in C's order: `pick_room()`'s and `mkshop()`'s door count, `fill_zoo()`'s and `good_shopdoor()`'s door). The shopkeeper's post, the stock, a zoo's monsters, the shrine and the swamp's pools keep to the room's own squares (`roomHas()`) by C's irregular branches; has_upstairs()/has_dnstairs() and mkshop()'s stairs test use the cells (C's inside_room()). `check_special_room()` (entering, the zoo waking, the level sounds' room tests) goes by `inRooms()`, C's `in_rooms()` over `levl[][].roomno`, so a subroom's floor no longer counts for its parent. `inRooms()` stays an approximation for a shaped room: its cells and every square next to them (C: the cells by `roomno`, plus its walls and doors as `edge` squares, but not a liquid or furniture square inside it that the flood never took, which only the blocked centre's lava or pool can be; DEVIATIONS "Themed rooms (m27)"). Content loops over a room's `lx..hx`/`ly..hy` box are kept only where C loops over the box too (shk.c's deserted_shop(), the shop's lighting) or the room can only be a rectangle (vaults, LevelDef rooms, the Rogue level; commented). The soak invariant `checkRoomCells()` holds every shaped room's cells to its rectangle and every shopkeeper's post and priest's shrine to his room's own squares, and the theme soak (`soak.themes.*.test.ts`, step 7) forces each of the 31 rooms and 16 fills through `modData.nh.themerm` on new levels 1-12 and lets the bot play among them with every invariant on (ref: src/mkroom.c pick_room(), mkshop(), mkswamp(), fill_zoo(), shrine_pos(); src/shknam.c good_shopdoor(), stock_room_goodpos(); src/hack.c in_rooms(), check_special_room(); src/sp_lev.c link_doors_rooms()).

**Mazes** (m15 step 4). Two more `init` styles, both starting from unlit stone (ref: src/sp_lev.c splev_initlev() LVLINIT_MAZE, LVLINIT_MAZEGRID). `maze` is create_maze(): `corrwid` and `wallthick` (integers 1..5; omitted, `rnd(4)` and `rnd(4) - corrwid`, at least 1) give the widths of corridors and walls; a one-wide grid of walls and stone nodes over NetHack's x 2..rdx*2, y 2..rdy*2 (rdx = x_maze_max / (corrwid + wallthick)) is walked from a random odd node, its dead ends opened when `deadends: false` (default true, des.level_init's `deadends`), then scaled up to the widths; the walls are joined at the end. `filler: true` (no other fields) is NetHack's own filler maze, makemaz(""): a corridor maze without walls 1 time in 3 (`rn2(3)`; the level gets `Level.corrmaze`, its maze is corridor and its walls are not joined), then `rn2(2)` for random widths with the dead ends opened 1 time in 5 or one-wide corridors and walls; its up and down stairs go on `mazexy()` spots (both are drawn; only the ones the dungeon wants are made). `mazegrid` is lvlfill_maze_grid(): from NetHack's x 2 to x_maze_max and down to y_maze_max, cells with both NetHack coordinates odd and the top two rows are stone, the rest terrain `bg`; it is there for content maze walks, and as on any special level the walls are joined at the end of `buildLevel` (so grid walls with nothing open next to them become stone, which a later walk carves through exactly as NetHack's walk through the grid). NetHack's maze bounds are `mazeMax(width, height)` = `{ x: width & ~1, y: (height - 1) & ~1 }` (x_maze_max with COLNO = width + 1, y_maze_max), in NetHack coordinates (x one more than the Level's). Core exports the maze walk, `walkfrom(rng, grid, x, y)` over a `MazeWalkGrid` (`minX..maxX`, `minY..maxY` node bounds in Level coordinates, `stone(x, y)`, `door(x, y)`, `carve(x, y)`; NetHack's iterative walkfrom(): `rn2(n)` of the directions whose node two cells away is in bounds and still stone, carving the cell between and the node, backing up when none is left), which content's des.mazewalk port (mazewalk.ts) uses, and `mazexy(rng, level, terrain)` (100 tries of `rnd(x_maze_max)`, `rnd(y_maze_max)` for maze floor, or corridor on a `corrmaze` level, then the first in column order; null when there is none). `DungeonDef.mazeFiller?: { below, def, roomsOneIn }` puts mazes deep in a dungeon without a `filler`: when special level `below` is in the game's layout of that dungeon, each of its ordinary levels draws `rn2(roomsOneIn)` and one deeper than `below` is built from LevelDef `def` unless the roll is 0 (ref: src/mklev.c makelevel()'s `rn2(5) && ... depth(&u.uz) > depth(&medusa_level)`); while `below` is not placed nothing is drawn. `loadMods` reports `corrwid`/`wallthick` outside 1..5, non-boolean `deadends`/`filler`, the other fields given with `filler`, a `mazegrid` without a terrain `bg` or with an unknown one, a `mazeFiller` that is not an object, with an empty `below` or `def`, an unknown `def` LevelDef or `roomsOneIn` below 1, and a `mazeFiller` on a dungeon with a `filler`. Why core changes: the maze is the level's map, which core lays out for every LevelDef (as the `mines` caves), the filler choice happens where core picks a level's generator, and content's maze walks must share the one walkfrom(); all of it is additive (`Level.corrmaze` is optional, no `SAVE_VERSION` change, no existing level changes). Vanilla's `nh:mazefill` is `{ init: { style: 'maze', filler: true } }` with a content fixup for populate_maze() (mazefill.ts), and `nh:main` has `mazeFiller: { below: 'nh:medusa', def: 'nh:mazefill', roomsOneIn: 5 }`, inert until Medusa's level is placed. m17 step 3 exports the builders behind these styles from the package root, for content that lays out a level itself in its script's order (Gehennom's `hellfill`, whose fixup picks one of seven kinds of level before any width is drawn, so the init cannot be a LevelDef field): `createMaze(rng, width, height, { corrwid?, wallthick?, rmDeadends, corrmaze })` and `mazeGrid(width, height, corrmaze)` return the maze's cells as `MZ_STONE`/`MZ_WALL`/`MZ_OPEN` kinds (row-major, Level coordinates) for the caller to turn into terrain, and `mkmap(rng, { width, height, smoothed, joined, walled })` with its `MK` kinds (`MkmapOptions`) does the same for a cave map. Why core changes: these were already core's (the `maze`, `mazegrid` and `mines` inits) and content must draw exactly what NetHack's des.level_init() draws mid-script; the change is exports only (no behaviour, type or save change).

**Teleport regions and terrain replacement** (m15 step 5). `LevelDef.teleportRegions?: { area, exclude?, coords?, excludeCoords?, dir?: 'up' | 'down' }[]` is des.teleport_region: when the hero arrives without stairs (`goToLevel(to, 'random')`: falling, level teleport; and `'branch'` on a level with no branch stairs, C's u_on_sstairs() falling back), the engine picks her spot inside the last region whose `dir` fits the way she came (`'down'` when the new level is deeper, `'up'` when shallower, none for both; each region overwrites NetHack's `dndest`/`updest`) outside its exclusion, else anywhere on the level: room floor (or corridor on a `Level.corrmaze` level, standing in for `CORR && is_maze_lev`) without a trap, 200 tries of `rn1()` over the area that also pass over a monster, then the first good cell in column order (a monster there is moved off as before); with no other choice (a one-square area: its monster is moved off on the first try; or the column-order pass) a trap on the square that is not `undestroyable` is deleted first, as put_lregion_here() does (m32 fix) (ref: src/sp_lev.c lspo_teleport_region(); src/mkmaze.c fixup_special(), place_lregion(), put_lregion_here(), bad_location(); src/dungeon.c u_on_rndspot(); src/do.c goto_level()). Coordinates follow the LevelDef's (map-relative with a map block unless `coords: 'level'`), and the area is clamped to the level as place_lregion() does. Vanilla uses it for bigrm-10 (falling never lands in the fog maze), minend-2 (the wine cellar's middle) and Orcish Town (outside the town). The `replace` terrain edit (see Map blocks, *Edits*) is des.replace_terrain() as level data; bigrm-12 is built from it. The maze init (see Mazes) also takes a random `corrwid: { min, max }` (`min + rn2(max - min + 1)`) and `deadends: { percent }` (kept when `rn2(100) < percent`), drawn in that order before the maze, for bigrm-11's `corrwid = 3 + nh.rn2(3)` and `deadends = t_or_f()`; a fixup cannot pick them, since core has built the maze before any fixup runs. `loadMods` reports a teleport region's bad `area`/`exclude` (as stair regions), `coords`/`excludeCoords` that are not 'map'/'level', an `excludeCoords` without `exclude`, a `dir` other than up/down; a `replace` that is not an object, a `from`/`to` that is not one map character (not 'x'), a bad `area`, `coords` without an area, a `chance` outside 0..100; and a random `corrwid` outside 1..5 or with min > max, or a `deadends.percent` outside 0..100. Why core changes: the hero's random arrival is the engine's (a content `levelChange` hook moving her after core's arrival would draw extra numbers and leave other mods' levels unable to say it), and replacement is ordinary level data that runs where the other edits do, before the stairs; the maze widths are the init core builds. All additive: optional fields and widened optional types, no `SAVE_VERSION` change, no existing level changes (an arrival on a level without regions draws as before, except that a random try landing on a monster is now redrawn, as put_lregion_here() does).

**Changing a built level: `wallifyLevel(level, terrain, area?)`** (added in m7c for Mines' End). Content that changes the terrain of a level after `buildLevel` (the Catacombs' maze walk; Orcish Town's broken walls) calls it to redo the wall pass: stone next to open ground (`floor`, the furniture, `crwall`; 8 neighbours) inside `area` (default the whole level) becomes wall as `des.wallify()` does, then the whole level goes through wallification as at the end of `buildLevel`. `terrain` is the `LevelTerrain` the level was built with (vanilla: `VANILLA_TERRAIN`). It is an additive export: no type, `LevelDef` field or save shape changed (ref: src/sp_lev.c wallify_map(), src/mkmaze.c wallification()). m17 step 6 adds an optional fourth argument, `opts: WallifyOptions` (`{ area?, keep? }`, Level rectangles): `area` limits the wall pass (cleanup and joining) to it, and inside `keep` walls with only rock around stay and join only to walls, not to rock, as NetHack's `wallification(x1, y1, x2, y2)` with `bughack.inarea` that `baalz_fixup()` uses for Baalzebub's beetle, whose legs are walls in solid rock (pass `area` `[0, 0, -1, -1]` to skip the stone-to-wall step). Why core changes: the wall pass is core's, and content cannot redo it for part of a level; the argument is optional, so every caller and the save are unchanged (ref: src/mkmaze.c wallification(), wall_cleanup(), fix_wall_spines(), baalz_fixup()).

**Level fixups (content).** What a lua level does that the `LevelDef` format cannot say (shuffled spots, `buc`, a maze walk, a door that exists only when a `percent` block ran) is a content `SpLevFixup` keyed by LevelDef id, as NetHack's own `fixup_special()` is: `registerSpLev(api, fixups)` runs `before(ctx, level, def)` ahead of `fillSpecialLevel` (terrain that later random spots must see) and `after` once the contents are made. dungeon.ts builds the table (`SPLEV_FIXUPS`) from minesend.ts (Mines' End) and orctown.ts (Orcish Town: iron bars, corpses, the orc horde and `stolenBooty()`, whose gang waits in content's `modData.nh.migrating` table, through migrate.ts, until the hero reaches its level); sp_lev.ts never imports the level modules. Terrain a LevelDef map cannot draw is set by a fixup: Orcish Town draws its iron bars as walls (so wallification joins walls to them, as NetHack's `iswall()` counts bars), calls `wallifyLevel` with the map area plus one cell (`des.wallify()`), and only then sets the content terrain `nh:iron_bars` (impassable, not opaque). A later mod-platform milestone may expose this as a `LevelDef` hook. Core has placed the stairs before any fixup runs, whereas a lua script often changes its terrain first: the big rooms' fixups (bigroom.ts, m15) lift the stairs, change the terrain as the script does (seeing floor under them), then put each back on its spot, or on a new random floor spot of the map when its spot is no longer floor.

**Terrain rules.** `cellRules(level, registry)` flattens the palette into per-cell flag arrays: `passable`, `opaque`, `closedDoor` (closed *or* locked, so travel paths go through doors as `test_move` does for `TEST_TRAV`), `lockedDoor` (locked only) and `intactDoor` (doors that block diagonal moves). On a level whose LevelDef sets `doorwaysBlockDiagonal` (m21 step 6, vanilla's Rogue level) every door terrain, doorways and broken doors included, is an `intactDoor` (ref: src/hack.c doorless_door(): "all rogue level doors are doorless but disallow diagonal access"), so the hero's step, travel's paths, pushed boulders, crawling out of water and monsters' `mfndpos()` agree without a check of their own; why core: `cellRules()` is the one place all of them read, and a doorway made later on such a level (kicking, digging, a found secret door) follows by itself. `checkStep` returns `ok` or a reason: `bounds`, `blocked`, `closedDoor`, `lockedDoor` or `diagonalDoor`. `lockedDoor` is checked before `closedDoor`; content turns it into "This door is locked." with no time passing. Levelgen draws NetHack's exact `dodoor`/`dosdoor` rolls and so makes locked doors (about 1/3 * 4/5 * 1/6 of doors) and locked secret doors (1 in 5 below depth 2); trapped doors are not made, though their rolls are still drawn.

**Vision.** A cell is seen when it is in line of sight and either adjacent to the hero or lit. A lit cell that blocks sight (a wall or closed door) is seen from afar only if its neighbor one step toward the hero is also lit, which hides lit room walls at the end of dark corridors (ref: src/vision.c vision_recalc()).

**Boulders (m7b).** An `ObjectDef` with `boulder: true` (vanilla: `nh:boulder`, the one object of the `'rock'` class) is the only object core treats specially, in two places. Sight: `sightBlockers(registry, state, levelId)` returns the cell indices holding such an object on the floor, and `computeVisible(level, rules, from, lights?, blocked?)` treats those cells like opaque terrain (seen themselves, shadowing what lies behind, and under the dark-corridor rule above); the engine's `refreshVision` passes them, and content's `clearPath()` takes the same set (ref: src/vision.c does_block()). Pile order: `itemsAt` and `topObjectEntities`/`topObjects` put boulders above every other object, then the most recently placed (ref: src/mkobj.c place_object()), so a boulder is what the map shows and remembers. Why a core change: vision runs in core and must not call into content each step; one flag on the def keeps the mod contract small (a separate `blocksSight`/`onTop` pair had no second user). `blocked` is optional, `ObjectDef.boulder` is optional and the class list only grew, so no existing mod, save or renderer changes; renderers only see `cls: 'rock'`. The class list grew once more in m9 step 5 with `'venom'` (C's VENOM_CLASS: the splashes of venom a cobra spits, made only when spat and never at random); the union is additive, so no mod, save or renderer changes. It grew again in m35 step 1 with `'ball'` and `'chain'` (C's BALL_CLASS `0` and CHAIN_CLASS `_`: the heavy iron ball and the iron chain of punishment). Why a core change: C's class tests read them in a dozen places (`nofetch[]`, `dogfood()`, engraving, `erosion_matters()`, `dmgval()`, shops, `inv_order[]`, `def_oc_syms[]` for `pickup_types` and object detection), and filing them under `'weapon'`/`'rock'`/`'tool'` would turn each into an id test and give them the wrong symbols, menu headings and `pickup_types` (plan m35 Q2). Additive again: no new field, no protocol change; `registry.ts`'s `OBJECT_CLASSES` lists them, so a mod may define objects (or symset `classes` entries) of these classes; renderers see `cls: 'ball'`/`'chain'`. Pushing (`moverock()`), monsters avoiding boulder squares and every other rule are content's.

**Perception.** Every `PerceptionDef` is consulted. If any `blind` returns true, `refreshVision` makes no cell visible, so nothing new is remembered (content may "feel" cells by writing `state.memory` itself). A monster on a cell that is not visible is still in `ViewSnapshot.entities` and in `describe().entities` when some `senses` returns true. `shownAs` replaces the shown id of creatures (not the hero) and of live floor objects in the view and in `describe()`. Object memory keeps the item's true shown id; monster memory keeps what the creature was shown as (see Monster memory). A monster on a *visible* cell is hidden when some `hides` returns true and no `senses` does (C's `mon_visible()`: invisibility): it is left out of `entities`, `describe().entities` and monster memory (its cell counts as empty there), and core's `perceivesMonster(registry, state, mon, cellVisible)` answers the same question for content. `actionsFor({ kind: 'entity', id })` returns `[]` for any creature the hero neither sees nor senses (on another level, out of view, or hidden), so a client cannot probe a hidden id. `self` says how the hero is shown (C's `display_self()`/`canspotself()`): the first non-null answer's `g` replaces her glyph in the view and in `describe()` (a polymorph form) and `unseen: true` sets `ViewEntity.unseen` (invisible without see invisible); it is separate from `shownAs`, so hallucination never disguises her. Why a core change (m7f-b): core alone builds the view and `describe()`, so content could not hide a monster standing in plain sight nor change the hero's glyph; both hooks are optional and additive, so no existing mod, save or renderer changes (`hides` beside `senses` rather than a three-valued `senses`, which would break every existing def; a core `invisible` flag would hard-code one property).

**Polymorphed hero (content state, m7f-d step 3).** The hero entity keeps the role def while she is in a monster form: core's `registry.roles`, `player.role`, the legend and every `playerId` check stay as they are (decision D5; changing `def` to the monster would break them silently, and a core `PlayerComponent.form` would be a GameState field for a rule core never reads). The form lives in content's `modData.nh.upoly` (`upoly.ts`: `form` MonsterDef id, `mtimedone`, her own `uhp`, `mfemale`, her ring-free attributes `macurr`, and `neuter` for poly_gender()), so it is in saves with no SAVE_VERSION bump (old games have none). While polymorphed `c.hp` *is* the form's hit points (C's `u.mh/u.mhmax`) and her own are parked in `upoly.uhp` (decision D6): every damage path keeps writing `c.hp`, the core status line shows the form's HP as C's botl does, and only the code that touches her own pool branches as C does (`ownHp()`: level gain and drain, newman(), life saving, prayer, the poison FIXME); `losehp()`, `mdamageu()` and explosions call `rehumanize()` at 0 through a late binding in `upoly.ts` (`setRehumanize()`), so `hp.ts` stays low in the graph. The form is shown through the Perception `self` hook (its `g`), its speed through `RoleDef.movement` (content's `heroMovement()`; the actor speed is untouched, so core's positive-speed check still holds and a speed-0 form simply gains no movement until it ends), its properties as `props['<name>:form']` entries (C's FROMFORM bits, like `:worn` for worn items), and its level as the status field `hd` (the ui prints `HD:n` in place of `Xp`). Fighting as a form is `hmonas.ts`'s `hmonas()`, late-bound into `combat.ts` by `setHmonas()` (`registerHmonas()` at registration) so `combat.ts` stays below the damage-type code it calls; the form's passive against monsters is `passiveum.ts`, and `#monster` is `monability.ts` (offered on herself only while her form has an ability the port has). No core change.

**Monsters with no position (content state, m28).** Content keeps monster entities that have no `pos`, which core never sees: migrating monsters (waiting in `modData.nh.migrating` for her arrival on their level, migrate.ts) and her steed while she rides (C's `u.usteed`: the steed's id in `modData.nh.steed`, with `rideTurns`, `gallop`, the cached `flyer`/`swimmer` bits and `umoved`). Core's lookups (`entitiesAt()`, `creaturesOn()`, `describe()`, the view, the monsters' moves) miss them, as C's `m_at()` misses the steed, and level changes leave nothing behind, so the steed goes wherever she goes. Content reaches the steed by name through the leaf steedstate.ts: `uSteed()`, `isSteed()`, `monPos()` (her square, read-only, for C's reads of the steed's `mx,my`) and `withSteedAt()`, which puts it on her square (with `reindex()`) for the few C calls that need it there (a fight, a trap, a polymorph) and takes it off again. She is drawn as her steed through the perception `self` hook (C's `maybe_display_usteed()`), "Ride" is a status def, and the steed's own turn (hunger, eating, Conflict) runs from content's end-of-turn hook. No core interface changed and no save version was bumped (the record is absent until she mounts). The testkit invariant: every monster without a position is migrating or the steed, and the steed is tame and wears the saddle it carries.

**Buried objects (content state, m30).** A buried object (C's `OBJ_BURIED`, on the level's `buriedobjlist`) is an ordinary item entity with no `pos`, no `carriedBy` and no `containedIn`; its place is content's `modData.nh.buried = { [levelId]: { id, x, y }[] }`, newest first, owned by the leaf buriedstate.ts (`addToBuried()`, `buriedAt()`, `buriedOn()`, `buriedLoc()`, `extractBuried()`), so moving that place into core later changes one module. It keeps its id, so its timers (`nh:rot_organic`, the corpse timers), its contents and the tables other modules keep by object id go on working; m29's object migration records (`modData.nh.migrObjs`) lose the id and never carry a buried object. Core's entity index files entities by place, so no lookup ever returns a buried object and burying needs no `reindex()`; unearthing places it with content's `placeObject()`, which reindexes. Entries of entities removed without `extractBuried()` are skipped on read and pruned on the next write. The testkit invariant counts an entry as the item's place (exactly one place), and reports an entry on a level that does not exist; the shop flags check reads the buried square as the item's location (C's `BURIED_TOO`). No core interface changed and no save version was bumped (the table is absent until something is buried).

**The bones payload and its registry (content state, m31).** Vanilla's bones file payload (`BonesFile.data`, see "Bones (m31 step 1)" under Worker protocol) is a level slice, content's `BonesData` (bonesfile.ts): the Level under its old id, every entity whose place leads to it (monsters and worm tails, floor and buried objects, what they carry or contain, recursively; never the hero or what she carries), its timers (relative to the death turn) and the parts of `modData.nh` that belong to those entities and that level. `extractBones(state, level, turn)` cuts it from a state without changing it; `importBones(ctx, data, at, install)` installs the level and gives every entity a fresh id (C's ghostly id mapping), remapping `carriedBy`, `containedIn`, `pos.level`, timer data and the tables, rebasing timers and object ages onto the new clock (unless `age_is_relative()`) and renumbering pile order. What travels is decided by one registry, bonestab.ts (a leaf: core only), which classifies **every** `modData.nh` key as `game` (the hero's or the game's: left behind, as C's bones file holds none of `u` or the game's globals), `entity` (keyed by entity id: the carried entities' entries, rekeyed, with an optional value function remapping ids, levels or turns inside), `level` (keyed by level id: the bones level's entry, rekeyed) or `custom` (its own out/in functions: burning objects, vault guards (a parked guard has no entity), the graveyard flag), and every content timer kind by the data fields that hold entity ids or a level id. **The registry rule:** a milestone that adds a `modData.nh` key or a content timer kind adds its line to bonestab.ts; in strict mode (content's and testkit's test setup, `setBonesStrict()`) an unclassified key or timer kind throws, and every soak and the golden run extract their final level once, so a key any of them writes is checked (in play an unclassified key is left behind silently). Only vanilla's tables travel: another game mod's own per-entity data is not carried until the mod platform gives mods a bones hook (m31 Q10; a file loads only into a game with the same mods, so nothing mismatches). Making the payload (`savebones()` on core's throwaway copy) and the rules of finding it (`getbones()`, the vanilla `loadLevel` hook: the monsters' births, peacefulness, artifacts, shopkeepers, priests, regions) are content (bones.ts, bonesload.ts); the level's dead heroes are `modData.nh.cemetery[levelId]` (a `level` table), which the overview copies into her mapseen to mark the ones she has found (C's `final_resting_place`).

**Light sources.** Each `PerceptionDef.lights` returns light sources; those on the current level light, for the hero, every cell within the source's circle (`circle_data`, radius clamped to 0..15) that the source can see, as if `Level.lit` were set there (ref: src/light.c do_light_sources). A source on the hero's cell uses her own line of sight; any other source uses shadowcasting from its cell. The hero still needs line of sight, and the dark-corridor rule for walls and doors applies to light from both kinds. `computeVisible(level, rules, from, lights?, blocked?)` takes them; core's `heroLights(registry, state)` collects them.

**Overlays and X-ray (m25 step 8).** `PerceptionDef.overlays(state, defs, level)` returns cells drawn over the map while they are in sight: C's visible regions (a gas cloud; ref: src/display.c newsym(), show_region(), mon_overrides_region()). Each is `{ cell, id, opaque? }`: `cell` is `y * width + x` on that level and `id` an AppearanceDef, checked through the registry each time core collects them (`heroOverlays(registry, state, level)`, a Map by cell: the first def's overlay gives the id, any opaque one makes the cell opaque; an id that is not an AppearanceDef or a cell off the level throws, naming the perception). An opaque overlay blocks sight like a wall (C's does_block() for a region): `sightBlockers()` adds those cells, so `computeVisible()`'s `blocked` and content's line-of-sight checks both see it, and the cloud's own near cells are in sight as a wall's are. On a visible cell with an overlay, the snapshot sets `ViewCell.r` (renderers draw it over terrain, trap and object, under a marker and creatures), and nothing under it is mapped: the cell's terrain, object and monster memory keep what she knew (`g` and `o` show that), and `describe()` gives `overlay` with no objects. A monster there is shown (in `entities`, `describe()` and monster memory) only when it overrides the overlay: some `senses` answers true, or it is seen (no `hides`, not shown as a non-monster id: a mimic posing as an object) within the X-ray range, at least next to her (`distu <= r * (r + 1)`, r = max(xray, 1)); core's `showsMonster()` answers that for the view, while `perceivesMonster()` (content's "can she see it") ignores overlays, as C's canseemon() does. Overlays are derived from state each refresh and never remembered: no saved state, no `SAVE_VERSION` change. `PerceptionDef.xray(state, defs)` gives the hero's X-ray range (C's `u.xray_range`; core's `heroXray()`: the largest answer, clamped to 0..15, 0 for none): `computeVisible(level, rules, from, lights?, blocked?, xray?)` puts every cell within that circle (`circle_data`) in sight, through walls and in the dark (ref: src/vision.c vision_recalc()). Why a core change (plan m25 Q1, approved 2026-11-29): only core builds vision, memory and the view, so content could neither block sight with a cloud nor draw one without mapping what lies under it; region records in core `Level` would have changed the state shape and the save, and core would have run content's clouds. Both hooks are optional and additive: no existing mod, save or renderer changes (a renderer that ignores `r` draws what she remembers there).

**Confined sight (m30 step 8).** `PerceptionDef.confine(state, defs)` confines the hero's sight to the cells it returns, on her current level (C's Underwater: a submerged hero sees only the water next to her; ref: src/vision.c vision_recalc(), src/display.c under_water(), newsym(), docrt()). The first non-null answer wins (as `self`); positions off the level are dropped (core's `heroConfine(registry, state)`: sorted cell indices, or null). While confined, `refreshVision` makes visible exactly those cells plus the X-ray circle (`confinedVisible()`: no line of sight, light or night vision; a blind hero still sees none, as C tests Blind first), and the view window is those cells and her own (`heroWindow()`): only visible cells inside the window are mapped (terrain, object and monster memory), and `buildSnapshot()` draws every other cell as `{ g: null, v: false }` and leaves its monsters out of `entities`, sensed or not (C's newsym() returns for them); `describe()` answers as for an unknown cell there and `actionsFor()` offers nothing on a creature outside it. An X-ray cell outside the window is in sight (`state.visible`, so content's "can she see it" holds, as C's cansee()) but is neither drawn nor remembered, as in C. Memory is never erased: when the hook answers null again (she surfaces), the next snapshot shows the remembered map, as C's docrt(). Vanilla answers with the pools among her square and the eight around it while `u.uinwater`, not on the Plane of Water (its own view) and not swallowed (content's `underwaterCells()`). Why a core change (plan m30 Q2, taken 2026-12-01): only core builds visibility, memory and the view, so content could not blank the remembered map without erasing it (the alternative, `blind` plus content writing memory for the adjacent cells, would have left the whole remembered map on screen while she is under). The hook is optional and additive: no existing mod, save or renderer changes, and the snapshot shape is unchanged (a blank cell is what an unexplored one already is).

**The far look (m32 step 2).** `PerceptionDef.lookAt(state, defs, e)` returns the hero's description of a creature as a `Msg` (C's `lookat()`: "tame kitten called Tibbles, leashed to you", "jackal, asleep, trapped in a bear trap [seen: telepathy]"; ref: src/pager.c look_at_monster(), self_lookat()). `describe()` asks the perception defs, in registration order, for each creature it lists that is shown as itself (no `shownAs` answer changed its def: never a disguise, a hallucinated kind or a warning digit, so a look cannot leak what the map hides) and always for the hero (her `self` glyph may be a form or her steed: she still knows who she is); the first non-null answer becomes `Description.entities[i].name` (core's `lookAt(registry, state, e)`), null everywhere leaves `name` out, and the ui's look line words `name` when present, else the shown def as before. The hook is pure, as every perception hook: state only, no RNG, no events, no writes (content's test compares the state's JSON before and after), since `describe()` also runs from the ui between steps and from offers. Vanilla answers from content's lookat.ts (registered from index.ts as `nh:lookat`; null while she hallucinates, as C's `accurate` is false). Why a core change (plan m32 Q1, taken 2026-12-01): only core builds `describe()`, and names and statuses are game knowledge (tameness, given names, traps, how she perceives it), so neither the ui nor a client mod could word them; a per-def hook rather than one `setMonsterNamer()` lets a mod that adds monsters add its own looks without replacing vanilla's. Additive and optional: an optional hook and an optional field, no state shape, save or `SAVE_VERSION` change, and an absent hook gives today's output; renderers never see it.

**Containers.** An item inside a container has `containedIn` set, no `pos` and `carriedBy: null`, so floor piles (`itemsAt`, `topObjects`), `inventoryOf`, `describe()` and the view never see it. Core's `objects.ts` helpers keep the one-place rule: `contents(state, box)` lists what is directly inside, newest first; `putIn(registry, state, box, item)` requires a detached item (like `add_to_container()` requires a free object), refuses non-containers and nesting loops, and does not merge stacks (content merges first); `takeOut(state, item)` leaves the item detached for the caller to place. `allContents(state, box)` lists nested contents too. Testkit checks that a contained item's container is an existing container item, with no loop. A mod may also let a non-container item hold others by setting `containedIn` itself: vanilla statues (m9 step 6, `nh:statue`, whose `corpseOf` names the monster) hold the possessions of a monster turned to stone; they are not containers the hero can open, `putIn` refuses them, and testkit accepts `nh:statue` as a holder. Both `corpseOf` and `containedIn` changed only in their doc comments (corpses *and statues*; non-container holders).

**Liquids** (m15). `TerrainDef.liquid?: 'water' | 'lava'` is NetHack's is_pool()/is_lava() class: pools, moats, walls of water (and, later, a raised drawbridge) are `'water'`, lava and walls of lava `'lava'`. Liquids are usually `passable` (the hero and monsters may enter; what happens then is content's: drowning, crawling out, swimming forms, water walking, levitation over it), and walls of water and lava are `opaque`. Core reads the flag in four places and nowhere else: `isPlainFloor()` refuses it (no trap on water or lava, as mktrap()); the engine's `nearestFree()` (moving a monster off an arrival spot) skips it and the random arrival spot is ordinary room floor anyway (goodpos()/bad_location()); the view, `describe()` and the object memory show no object and no trap on a liquid cell (`coversObjects(registry, level, i)`, display.c covers_objects()/covers_traps(); there is no Underwater hero); and `findPath()` never crosses a remembered liquid cell, though the goal may be one (test_move()'s TEST_TRAV rule; content's travel search lets a levitating, flying or clinging hero cross). `CellRules.liquid` carries the flag per palette entry. Ice, clouds, thrones and iron bars are ordinary terrain (passable/opaque as ACCESSIBLE()/does_block()). `LevelTerrain` gains nine keys for NetHack's terrain (`pool`, `moat`, `water` (a wall of water), `lava`, `lavawall`, `ice`, `cloud`, `throne`, `iron_bars`), not in `PALETTE_KEYS` (appended per level like the features), with the map characters `P } W L Z I C \ F` (ref: src/nhlua.c char2typ[]); wallification joins walls to walls of water, lava walls and iron bars as it does to doors (src/mkmaze.c iswall()), `ensureWayOut()` treats water, lava and bars as not ACCESSIBLE(), a door next to bars counts them as a wall (IS_DOORJOIN()), thrones are furniture and ice and clouds are room for `wallify`. `loadMods` reports a `liquid` that is not `'water'` or `'lava'`. All of it is additive: an optional field and new required `LevelTerrain` keys (only vanilla builds a `LevelTerrain`; a mod with its own must name the nine terrains), no `SAVE_VERSION` change, and no level built before m15 has any of the new terrain.

**Open air** (m23 step 7). `LevelTerrain.air` (vanilla `nh:air`, rm.h AIR: passable, not opaque, not a liquid) with the map character `A` (src/nhlua.c char2typ[]), not in `PALETTE_KEYS` (appended per level). The hero's random arrival (`goToLevel(to, 'random')`, see Teleport regions) accepts it as it accepts room floor: C's bad_location() takes ROOM, AIR and a maze's CORR. Vanilla's Plane of Air is air with drifting clouds and the Plane of Water water with drifting air bubbles (m23 step 10, below); the endgame's arrivals land in their teleport regions, which hold no floor there. Why core changes: the random arrival spot is the engine's, and without the key a level made only of air has no cell to arrive on (the engine throws). Additive: a new required `LevelTerrain` key (only vanilla builds a `LevelTerrain`) and one more accepted terrain in the arrival check; no level before m23 has air, so no arrival draws change and there is no `SAVE_VERSION` change.

**The Planes of Water and Air: moving terrain as content state** (m23 step 10; plan m23 Q8). Water's air bubbles and Air's clouds are content data, `modData.nh.bubbles[levelId] = { list: { x, y, dx, dy, n }[], up, hero? }` (C's file-scope bubble chain, its static `up` and `hero_bubble`; `n` indexes content's `BUBBLE_SHAPES`, C's `bmask`), made by the levels' fixups (`setupWaterlevel()`) and moved by a content `endOfTurn` hook (priority -12, after the demigod's countdown, as moveloop_core()) and a `levelChange` hook (priority -1, after the pets arrive, as goto_level()) while the hero is on one of them. Each move rewrites cells with `setTerrain()` (core computes `cellRules()` from the palette, so nothing is cached), changes `Level.lit` for the drawn cells, carries what a Water bubble holds (the hero's position, monsters through `goodpos`/`enexto`, floor objects bottom first, traps with `Level.traps` re-sorted by cell index) and then overwrites the level's `state.memory` with the level's element and clears its object and monster memory (C's `hero_memory = 0`), which the engine's vision recompute after the hook fills in for the cells she sees. The bounds come from the level's size (C's 80 x 21 margins), so any map size works. No core change: core has no notion of moving terrain or regions, and the data exists only on two endgame levels.

**Traps.** A `TrapDef` (`{ id, nameKey, glyph, hole?, undestroyable? }`) only names and draws a trap; its effects belong to content. **`undestroyable`** (m32 fix, additive) marks a kind nothing destroys (vanilla: the magic portal and the vibrating square, C's undestroyable_trap()); core reads it only in the hero's random arrival, which, with no other choice (a one-square teleport region, or the column-order pass), deletes any other trap on the square as put_lregion_here() does (the Plane of Fire's one-square arrival under one of its 40 random fire traps had thrown "has no stairs to arrive on"). Why core: the arrival is core's and must tell a trap it may delete from one it may not; content's own checks keep `undestroyableTrap()`. Optional field, nothing saved. Traps live in `Level.traps` and change only through `ctx.placeTrap` (which replaces a trap on the same cell and throws unless the cell is *plain floor*: passable terrain with no `door`, `stairs`, `looksLike` or `liquid`) and `ctx.removeTrap`. Game logic finds traps with core's `trapAt(level, x, y)`, seen or not. Players only learn of a trap when content sets `seen` (it went off, or a search found it): `query.trapAt` and `describe().trap` report seen traps only, and the snapshot shows them as `ViewCell.t`, visible or remembered. Renderers draw monster > object > trap > terrain. Vanilla's effects are content's `trap.ts` (`dotrap`, `mintrap`); a kind whose code sits above `trap.ts` in the module graph (the magic trap and the anti-magic field, `magictrap.ts`, which tames and uncurses through modules that import `trap.ts`) hands its effects in at registration with `setTrapEffect`. Per-level teleport and digging rules (Sokoban's `noteleport`, `hardfloor`, non-diggable walls) are a content table keyed by LevelDef id (`levelflags.ts`), as the level fixups are, so they add nothing to `Level` or the save.

**Monster memory.** `refreshVision` updates `monsterMemory` for the cells now visible: a monster the hero perceives there (seen and not hidden, or sensed) is recorded *as it was shown* (`shownAs(registry, state, e, e.def)`: a mimic's disguise, a hallucinated monster, a warning digit), an empty cell is cleared. Cells out of view keep their entry, so a monster glyph stays where it was last seen until that cell is seen again. The snapshot exposes it as `ViewCell.m` on cells that are not visible, and live monsters stay in `entities` only, never duplicated as `m`. Deltas include `m` changes.

**Markers (m7f-b, narrowed in m13).** An entry that is an AppearanceDef flagged `marker: true` is a *marker* (`isMarker(registry, id)`); vanilla's is the remembered-unseen `I`. Any other entry (a monster, a warning digit, an object, terrain or appearance a monster was shown as) is cleared like a remembered monster when its cell is seen empty. On a visible cell `refreshVision` keeps a marker while no perceived monster is there, and a perceived monster replaces it (C's `newsym()`: `display_monster()` "also gets rid of any invisibility glyph", else `map_invisible()` again); the hero's own visible cell never keeps one (C's `map_invisible()` skips it and `newsym()` maps over it). Content places and clears markers with `setMonsterMark(state, levelId, pos, id | null)` (C's `map_invisible()`/`unmap_invisible()`); a marker is shown as `ViewCell.m` on *any* cell, visible or not. Testkit accepts any legend key (monster, appearance, object or terrain) as an entry. Why a core change: C keeps the `I` on a square in plain view until the hero learns otherwise, but vision runs in core and cleared every visible empty cell; a marker kind inside the existing map needed no new state field, no SAVE_VERSION bump and no new ViewCell field, only a wider meaning of `m` (a renderer that drew `m` only on cells out of view simply misses the `I` on visible cells). Why the m13 change (remembering the shown id, the `marker` flag): C's `newsym()` keeps the glyph it displayed, so a mimic posing as a door is remembered as a door and a hallucinated monster as what was shown; core remembered `e.def`, which spoiled a disguised mimic out of sight. Since a disguise can be an AppearanceDef (the strange object), "any non-monster id is a marker" would have kept a killed mimic's disguise on a cell in plain view, so markers are now flagged explicitly. Both are additive: `marker` is an optional field (only vanilla's `I` sets it), memory already held `DefId`s (no state shape change, no SAVE_VERSION bump), and the view and `describe()` are unchanged.

## Randomness

- `ctx.rng` (`state.rng.core`) drives every gameplay outcome. `ctx.cosmetic` (`state.rng.cosmetic`) is for flavour that never affects outcomes, so adding a cosmetic roll can't shift the gameplay stream.
- sfc32, seeded by splitmix32(seed), throws away its first 12 outputs. Helpers: `rn2(x)` ∈ [0, x), `rnd(x)` ∈ [1, x], `d(n, s)`. `Rng` is a thin wrapper that reads and writes the `RngState` array in place.
- `core` and `content` ban `Math.random`, `Date`, `performance`, `crypto` and `for…in` through lint.

## Actions, steps and turns

```ts
type Dir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
type PlayerAction =
  | { type: 'move'; dir: Dir }
  | { type: 'wait' }
  | { type: 'search' }
  | { type: 'answer'; promptId: string; value: Json } // prompt reply
  | { type: 'continue' } // performs the next move of state.occupation (no-op without one)
  | { type: 'option'; id: DefId; value: Json } // m33: sets a game option; engine-handled, zero time (see Mods, Options)
  | { type: 'count'; n: number; action: PlayerAction } // m33: repeats `action` n times as C's multi (see "Counts" below)
  | { type: 'mod'; action: DefId; args?: Json }; // mod-defined action

interface StepResult {
  state: GameState;
  events: GameEvent[];
  prompt: Prompt | null;
  continuing: boolean; // state.occupation is set: send { type: 'continue' } for the next move
}

type GameEvent =
  | { type: 'msg'; key: string; params?: Record<string, string | number> }
  | { type: 'moved'; id: EntityId; from: Pos; to: Pos }
  | { type: 'doorOpened'; pos: Pos }
  | { type: 'blocked'; pos: Pos; terrain: DefId }
  | { type: 'turnEnded'; turn: number }
  | { type: 'searched' }
  | { type: 'projectile'; g: DefId; path: Pos[] } // a flying object, the cells she sees it cross
  | { type: 'ray'; kind: string; fg: string; path: RayStep[] } // a ray's seen cells and directions; kind 'explosion': the 3x3 box, each dx,dy the offset from the centre (m7e)
  | { type: 'list'; titleKey: string; items: Msg[]; ask?: string } // informational sheet (discoveries); ask: a y/n/q question first (game over)
  | { type: 'mod'; mod: string; name: string; data: Json };

interface Prompt {
  id: string;
  kind: 'yn' | 'direction' | 'menu' | 'text' | 'position'; // 'text' is answered with a string of at most maxLength characters (null cancels); 'position' with { x, y } on the hero's level or null (7f-a)
  key: string;
  params?: Params;
  options?: { value: Json; key: string; params?: Params; glyph?: DefId; max?: number }[]; // max: a count 1..max may be chosen (a stack size)
  multi?: boolean; // menus only: the answer is the array of chosen values ([] = none); an option with max may be answered as { value, count }
  maxLength?: number; // text prompts: the longest accepted answer
  numeric?: boolean; // text prompts: a whole number (gold to donate); the UI shows a number pad and takes digits only, the answer stays a string
  cancellable?: boolean; // single-select menus and yn: Cancel and Escape answer null (NetHack's ESC)
  start?: Pos; // position prompts: where the cursor starts (default the hero)
  valid?: Pos[]; // position prompts: cells to highlight and jump between; a hint the handler re-checks
}
```

`createEngine(mods: Mod[])` returns:

```ts
interface Engine {
  newGame(opts: { seed: number; width?: number; height?: number; character?: Partial<Character> }): StepResult; // events include 'welcome'
  step(state: GameState, action: PlayerAction): StepResult; // mutates state in place; ONE move of a multi-turn action
  stepAll(state: GameState, action: PlayerAction): StepResult; // step, then `continue` until done (up to MAX_REPEAT); for tests and tools
  query(state: GameState): CoreQuery;
  save(state: GameState, replay: Replay): string;
  load(text: string): { state: GameState; replay: Replay };
}
```

Each step does the following (ref: src/allmain.c moveloop_core):

1. If the game is over, the step throws. If a prompt is pending, the action must be its `answer`, which goes to the handler's `answer()`. A `'position'` prompt's answer must be null or `{ x, y }` (integers inside the current level, no other keys); anything else throws and the prompt stays pending.
   Any action other than `continue` first clears `state.occupation` (this is how input cancels a multi-turn action). `continue` takes the action to perform from `state.occupation.action` instead (and does nothing without one). If the action's def has `continues`, the engine sets `state.occupation = { action: <clone>, data: null }` before performing a fresh action.
2. `beforeAction` hooks run, and any of them may cancel the action (which also clears the occupation).
3. The action's `perform` runs and returns its energy cost. The default cost is 12, and a cost of 0 means no time passes (for example, bumping a wall). Vision is refreshed.
4. `afterAction` hooks run.
5. Until the hero has 12 energy again (ref: src/mon.c movemon):
   - every monster on the current level with at least 12 energy pays 12 and runs its brain's `act`, in sorted id order;
   - this repeats while any monster can still act;
   - otherwise the turn ends: monsters gain `brain.movement()` (or their speed), the hero gains speed, `turn++`, due timers fire, and the `endOfTurn` hooks run.
6. Vision is recomputed and memory updated.
7. The occupation is kept only if the move took time (cost > 0), nothing called `ctx.interrupt()`, there is no game over or prompt, and the def's `continues(ctx, action)` returned true. Otherwise it is cleared. `StepResult.continuing` says whether it is still set. The step ends here: one move per `step()`.

A multi-turn action (travel, running, eating) is therefore a series of steps. The UI sends `{ type: 'continue' }` after a short delay while `continuing` is true, which animates the move and lets any other input cancel it by sending (or just swallowing and not sending) a different action. Per-move progress belongs in `state.occupation.data` (JSON; `null` on the first move), never in module variables, so the state can be saved, loaded and replayed in the middle of a travel. `engine.stepAll` loops `continue` until the occupation ends or `MAX_REPEAT` continues were made.

**Counts (m33 step 7, plan Q5).** `{ type: 'count', n, action }` is C's repeat count (`20s`, `5l`; ref: src/cmd.c parse(), rhack(); src/allmain.c moveloop_core() `gm.multi > 0`). The engine handles it (no `ActionDef` may): `n` must be an integer from 1 to `MAX_COUNT` (32767) and `action` any action but `count`, `option`, `answer` and `continue`, else it throws before anything changes. It performs `action` like a fresh action and sets `state.occupation = { action: <clone>, data: null, count: n - 1 }`; each `continue` first decrements `count`, then performs the action again. The occupation goes on (step 7 above) while `count > 0`, with the same stops as any occupation (no time, `ctx.interrupt()` = C's `nomul(0)`, a prompt, game over); an action that is itself multi-turn (`continues`, a run) is also stopped by its own `continues`, so a count caps it at `n` moves; an action that replaces the occupation with its own (autodig, fire assist) ends the count there. `ctx.multi()` is C's `gm.multi`: the repeats still to come after the one being performed (`n - 1` first, 0 on the last; 0 without a count or once interrupted), for content rules that read it (safe_wait, `pickup(1)`'s "busy", `interrupt_multi()`). It is recorded in the replay as one action plus its `continue`s. Not an `actionsFor` offer: the ui builds it from typed digits (vi keys), the number pad's `n` prefix, or Menu > Count (a number sheet), and wraps the next action it sends (rule 6: the menu entry is the touch surface). Why core: a mod cannot re-dispatch an arbitrary action, C counts any command, and only the engine can stop a repeat mid-way (the ui sending `n` actions would make `n` replay entries and leave `multi` unknown to the rules).

The game stops at once (mid-turn, too) when `ctx.endGame` is called or a prompt is raised.

**The end-of-game disclosure (m8).** At game over content identifies the pack (C's really_done() loop) and emits its disclosure lists as `'list'` events with `ask` set (a message key: "Do you want your possessions identified?"). The UI asks each question with Yes / No / Quit before showing the list (Quit skips every later asking list, C's `done_stopprint`), then shows the tombstone and the summary. The answers change nothing in the game, so they are UI questions: they never become actions, prompts or replay entries, and a dead hero needs no extra step. `ask` was added to the core event type for this; it is optional and additive (events are never saved or replayed, and a list without it shows at once as before). Content does this work in a `beforeGameOver` hook at priority -1000, so it runs only once every other hook has let the game end: **a mod's `beforeGameOver` hook must use a priority above -1000 to be able to cancel** a game over.

**The ascended end (m23 step 8; plan m23 Q4).** Ascension is a content end under core's existing `'escaped'` kind: content's `endAlive(ctx, 'ascended')` calls `ctx.endGame({ kind: 'escaped', killer: 'ascended', ... })` and content's statuses carry the rest (`endHow` 'ascended', `role` "Demigod"/"Demigoddess", `endDungeon`, the topten place `endPlane` such as "on the Astral Plane", `deathSuffix` "(in celestial disgrace)" for an escape there); ui's end screen ("went to your reward") and app's score list ("ascended to demigod-hood") read them. Core's kind only says "no killer", so no core type changed.

**Quitting (m8).** `GameOver.kind` gained `'quit'` (view status `dead: 'quit'`) for NetHack's `#quit` (content's self offer `nh:quit`, "Really quit without saving?", ref: src/end.c done2()). Quitting is a way the game ends, not a death or an escape, and the score list and summary word it differently (no tombstone; all the gold counts), so it needed its own kind rather than a content flag on `'died'`. The change is additive: existing kinds keep their meaning, game-over states are never resumed (the app deletes the save at game over), and a renderer that does not know `'quit'` can treat it like `'escaped'`. The app's Menu > New game during a live game goes through the same offer, so a game is never thrown away without the question.

Messages are always keys plus params. English text lives in `content/src/messages.en.ts` and is loaded on the client side.
A string param that starts with `@` is itself a message key, which the UI translates before interpolating. For example, `{ key: 'welcome', params: { role: '@role.valkyrie', race: '@race.human.adj', gender: '@gender.female', align: '@align.neutral', who: { key: 'welcome.who', params: { race: '@race.human.adj', role: '@role.valkyrie' } } } }` becomes "Hello, welcome to NetHack! You are a neutral human Valkyrie." (the text may use any of the params; `who` is a nested message, see The character under Worker protocol).
A string param that starts with `=` is a proper name (a shopkeeper's, 6b3): the UI prints the rest as is and the `|the`, `|The` and `|an` modifiers add no article (`{mon|The_s}` with `'=Izchak'` is "Izchak's").

A string param that starts with `{` is a message as JSON (`'{"key":"priest.name","params":{...}}'`, m25 step 6): the UI parses it and translates it as a `{ key, params }` param, so the article modifiers apply to its text ("the Angel of Mitra", "a renegade Angel of Set"); one that starts with `={` is the same as a proper name ("Mike the Champion", "Gregory's ghost": no article). A param that does not parse to an object with a string `key` renders `[bad param]` (warned once). Why: `monNam()` returns a string param at some 590 call sites; a minion's or a named monster's name is a message, and this carries it without changing any of them (plan m25 Q2). Content is the only producer (`msgParam()` in mname.ts); names typed by the player lose a leading `@` or `{`, and core's `okName()` refuses both for the hero's name.
`{mon|plural}` is the English plural of the param's text (m8, the vanquished list: `{ n: 3, mon: '@nh:jackal' }` in "{n} {mon|plural}" is "3 jackals"; a port of C's makeplural(), in `ui/src/plural.ts`), so monster names need no plural keys.
`{x|C}`, `{x|s}`, `{x|S}` and `{x|t}` (m24, for the generated quest texts) apply to any param, proper names included: the text capitalized, its possessive (s_suffix(): "the Norn's", "its", "the Eyes'"), the possessive capitalized, and the text without a leading "the ".

Due timers fire at the end of each turn, before the `endOfTurn` hooks, in `(at, seq)` order.

## Mods

```ts
interface Mod {
  id: string;
  version: string;
  dependsOn?: string[];
  register(api: ModApi): void;
}

interface TerrainDef {
  id: DefId;
  nameKey: string;
  passable: boolean;
  opaque: boolean;
  door?: 'closed' | 'locked' | 'open' | 'doorway'; // locked is a closed door that does not open (ref: rm.h D_LOCKED)
  stairs?: 'up' | 'down';
  glyph: { ch: string; fg: string };
}
interface RoleDef {
  id: DefId;
  nameKey: string;
  nameKeyFemale?: string; // Cavewoman, Priestess
  speed: number;
  glyph: { ch: string; fg: string }; // the player entity's def is the role id
  movement?(ctx: Ctx, hero: EntityId): number; // per-turn movement (ref: src/allmain.c u_calc_moveamt)
  races: DefId[]; // allowed RaceDef ids, the first the default (ref: src/role.c roles[].allow)
  genders: ('male' | 'female')[]; // allowed, the first the default
  aligns: (-1 | 0 | 1)[]; // allowed (chaotic, neutral, lawful), the first the default
  order?: number; // position in the character menus; roles without one follow in registration order
}
interface RaceDef {
  id: DefId;
  nameKey: string; // "dwarf"
  adjKey: string; // "dwarven"
  genders: ('male' | 'female')[]; // a role must allow them too
  aligns: (-1 | 0 | 1)[];
}
interface Character { role: DefId; race: DefId; gender: 'male' | 'female'; align: -1 | 0 | 1 }
interface ActionDef {
  id: DefId;
  labelKey: string;
  offer(ctx: Ctx, target: Target): Omit<ActionOffer, 'source'>[]; // the engine adds `source`
  perform(ctx: Ctx, action: PlayerAction): number; // energy cost
  handles: PlayerAction['type']; // at most one handler per built-in type; mod actions use 'mod'
  answer?(ctx: Ctx, value: Json, data: Json): number; // answers a prompt this action raised
  continues?(ctx: Ctx, action: PlayerAction): boolean; // multi-turn actions: true keeps state.occupation set (see step 7)
}
interface MonsterDef {
  // ref: include/permonst.h struct permonst
  id: DefId; nameKey: string; glyph: { ch: string; fg: string };
  level: number; speed: number; ac: number; mr: number; alignment: number; // level -1..127 (C's schar; widened from 50 in m17 step 4 for the demon princes, Asmodeus is 105)
  attacks: { at: AttackType; ad: string; n: number; d: number }[]; // at most 6
  size: 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gigantic';
  flags: string[]; frequency: number; group: 'small' | 'large' | null; genFlags: string[];
  difficulty: number;
  resists: string[]; conveys: string[]; // mresists / mconveys, lowercased MR_ names: 'fire', 'cold', 'sleep', 'disint', 'elec', 'poison', 'acid', 'stone'
  weight: number; nutrition: number; // corpse cwt / cnutrit
  brain: DefId; // must name a registered BrainDef (checked after all mods load)
  sound?: MonsterSound; // msound, what #chat gets: 'bark' | 'mew' | 'squeak' | 'orc' | 'humanoid' | 'soldier' | 'priest' | 'sell' | 'groan' | 'djinni' | ... (MS_ names lowercased; 'groan' and 'djinni' added additively in m7c step 2 for zombies and the water demon, 'seduce' and 'laugh' in m9 step 3 for nymphs and the leprechaun, 'shriek', 'cuss', 'sqawk', 'neigh', 'trumpet', 'imitate' and 'burble' in m10 step 1 for the m10 monster batch, 'boast' in m10 step 4 for the giant row that zombies and mummies need as a corpse, 'were' and 'spell' in m9 step 7 for the human were forms and the barrow wight, 'guard' in m12 step 7 for the vault guard's #chat line, 'mumble' in m13 step 8 for the nagas, their hatchlings and the liches: "mumbles incomprehensibly" and the hatchling's cry, 'gurgle' and 'bribe' in m17 step 4 for Juiblex and the demon princes Baalzebub and Asmodeus, 'bones' and 'wail' in m17 step 7 for the skeleton ("rattles noisily", freezing her for a moment) and the shade, 'vampire' in m18 step 2 for the vampire and the vampire lord: MS_VAMPIRE's lines by tameness and peacefulness, 'arrest' in m18 step 6 for the four Keystone Kops: MS_ARREST's "Just the facts, Ma'am." and arrest lines, 'rider' in m23 step 9 for Death, Pestilence and Famine: MS_RIDER's "Who do you think you are, War?", 'leader', 'nemesis' and 'guardian' in m24 step 1 for the quest leaders, nemeses and guardians: MS_LEADER, MS_NEMESIS, MS_GUARDIAN, the sounds content's quest rules key on (the hero's own leader and nemesis are decided by her role, content's questmon.ts)); absent = silent
}
interface ObjectDef {
  // ref: include/objclass.h struct objclass
  id: DefId; nameKey: string;
  class: 'weapon' | 'armor' | 'ring' | 'amulet' | 'tool' | 'food' | 'potion' | 'scroll' | 'spellbook' | 'wand' | 'coin' | 'gem' | 'rock' | 'ball' | 'chain' | 'venom'; // 'rock' = ROCK_CLASS (m7b); 'venom' = VENOM_CLASS (m9 step 5); 'ball', 'chain' = BALL_CLASS, CHAIN_CLASS (m35 step 1)
  glyph: { ch: string; fg: string };
  descKey?: string; // fixed unidentified description; shuffled classes use appearances instead
  prob: number; weight: number; cost: number; material: string;
  merge: boolean; magic: boolean; delay: number;
  weapon?: { small: Dice; large: Dice; hitBonus: number; skill: string; bimanual: boolean; kind: 'pierce' | 'slash' | 'whack'; role?: 'launcher' | 'ammo' | 'missile' }; // launchers fire ammo of the same skill; missiles (darts) are thrown by hand
  armor?: { slot: ArmorSlot; ac: number; mc: number };
  food?: { nutrition: number };
  prop?: string; // oc_oprop: property conferred when worn (content-defined key, as in props)
  wand?: { dir: 'nodir' | 'immediate' | 'ray' }; // oc_dir; required for class 'wand'
  container?: { capacity: number | null; box: boolean; holding?: boolean }; // box: large box/chest (lockable); holding: bag of holding
  spellbook?: { level: number }; // 1..7 (0 for blank paper); required for class 'spellbook'
  boulder?: true; // m7b: blocks sight where it lies (sightBlockers) and lies on top of its pile; pushing is content's
  appearanceOf?(state: Readonly<GameState>, defs: Registry, item: Entity): DefId | null; // m7f-c: a per-instance shown id (see Objects never leak identity)
  use?(ctx: Ctx, user: EntityId, item: EntityId): void; // quaff/read effect
  zap?(ctx: Ctx, user: EntityId, item: EntityId, dir: Dir | 'self' | null): void; // weffects; null for nodir
}
interface AppearanceDef { id: DefId; nameKey: string; class: ObjectClass; glyph: Glyph; marker?: true } // "ruby potion"; marker: a monster memory marker (the `I`)
interface StatusDef {
  id: DefId;
  field: string; // key in ViewSnapshot.status; may replace a built-in field
  value(state: Readonly<GameState>, defs: Registry): string | number | null; // null leaves it out
}
type ItemNamer = (state: Readonly<GameState>, defs: Registry, item: Entity) => Msg; // doname
interface BrainDef {
  id: DefId;
  act(ctx: Ctx, self: EntityId): void; // the engine has already deducted 12 energy
  movement?(ctx: Ctx, self: EntityId): number; // per-turn movement (ref: src/mon.c mcalcmove)
}
interface PerceptionDef {
  // how the hero perceives the map beyond plain sight; read-only and deterministic (no RNG)
  id: DefId;
  blind?(state: Readonly<GameState>, defs: Registry): boolean; // any true: no cell is visible
  senses?(state: Readonly<GameState>, defs: Registry, mon: Entity): boolean; // shown though unseen (telepathy)
  shownAs?(state: Readonly<GameState>, defs: Registry, e: Entity): DefId | null; // disguise (hallucination); first answer wins
  hides?(state: Readonly<GameState>, defs: Registry, mon: Entity): boolean; // not seen on a visible cell (invisible); senses overrides
  self?(state: Readonly<GameState>, defs: Registry): { g?: DefId; unseen?: true } | null; // how the hero is shown; first answer wins
  lights?(state: Readonly<GameState>, defs: Registry): { level: LevelId; x: number; y: number; radius: number }[]; // light sources (lit lamps)
  overlays?(state: Readonly<GameState>, defs: Registry, level: LevelId): readonly CellOverlay[]; // m25: cells drawn over in sight (gas clouds)
  xray?(state: Readonly<GameState>, defs: Registry): number; // m25: X-ray range, the largest answer wins
  confine?(state: Readonly<GameState>, defs: Registry): readonly Pos[] | null; // m30: sight confined to these cells (Underwater); first non-null wins
  lookAt?(state: Readonly<GameState>, defs: Registry, e: Entity): Msg | null; // m32: the far look's words for a creature shown as itself or the hero; first non-null wins
}
interface CellOverlay { cell: number; id: DefId; opaque?: true } // cell = y * width + x; id an AppearanceDef

interface ModApi {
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
  defineTrap(d: TrapDef): void; // { id, nameKey, glyph, hole?, undestroyable? }
  defineDungeon(d: DungeonDef): void; // see Dungeons
  defineLevel(d: LevelDef): void; // see Level definitions
  defineSymset(d: SymsetDef): void; // m21: see View boundary, Symbol sets
  defineOption(d: OptionDef): void; // m33: a game option, see Options below
  setItemNamer(fn: ItemNamer): void; // the last mod to set it wins; core has a plain default
  on<K extends keyof Hooks>(hook: K, fn: Hooks[K], opts?: { priority?: number }): void;
}

interface Hooks {
  beforeAction(ctx: Ctx, a: PlayerAction): 'continue' | 'cancel';
  afterAction(ctx: Ctx, a: PlayerAction): void;
  endOfTurn(ctx: Ctx): void;
  newGame(ctx: Ctx, hero: EntityId): void; // once, before the first level exists
  newLevel(ctx: Ctx, level: Level): void; // when a level is first generated
  loadLevel(ctx: Ctx, at: NewLevelAt, install: (level: Level) => Level): boolean; // m31: before a level is generated; true = this hook installed it (bones), see Worker protocol
  levelChange(ctx: Ctx, c: { from: LevelId | null; fromPos: Pos | null; to: LevelId }): void; // the hero arrived: at new game (from null, after placement) and after goToLevel (pets follow here)
  beforeGameOver(ctx: Ctx, over: GameOver): 'continue' | 'cancel'; // in ctx.endGame(), before the game ends; 'cancel' keeps it going (wizard mode's "Die?")
}

interface TimerDef {
  id: DefId;
  fire(ctx: Ctx, data: Json): void;
}

interface Ctx {
  readonly state: GameState;
  rng: Rng;
  cosmetic: Rng;
  schedule(delay: number, kind: DefId, data: Json): void; // timer fires `delay` turns from now
  defs: Registry;
  emit(e: GameEvent): void;
  query: CoreQuery;
  spawn(e: Omit<Entity, 'id'>): EntityId;
  remove(id: EntityId): void; // never the hero; a container takes its contents with it (obfree delete_contents)
  goToLevel(to: LevelRef, at: 'up' | 'down' | 'branch' | 'random' | Pos | { trap: DefId }): void; // generates the level on first visit; arrive on that staircase, on a random trap-free room floor cell (u_on_rndspot; inside the level's teleport region, m15; also for 'branch' when the level has no branch stairs), on a fixed spot (a Pos, m17: ladders and magic portals; a monster there is moved off as on stairs), or (m24) on the made level's first trap of that kind, else at random; throws outside the layout or for a spot off the level
  placeTrap(level: LevelId, t: Trap): void; // replaces a trap on the cell; throws unless plain floor
  removeTrap(level: LevelId, pos: Pos): void;
  ask(prompt: Prompt, handler: DefId, data: Json): void;
  interrupt(): void; // stop a multi-turn action
  multi(): number; // m33: a `count` action's repeats still to come after this one (C's gm.multi), 0 without
  endGame(over: GameOver): void; // runs the beforeGameOver hooks first; the caller checks state.gameOver afterwards
  loadBones(key: string, opts?: { keep?: boolean }): Json | null; // m31: a usable bones file's payload, recorded; see Worker protocol
  saveBones(key: string, build: (ctx: Ctx) => Json | null, opts?: { replace?: boolean }): void; // m31: build on a throwaway copy of the state
  option(id: DefId): Json; // m33: the option's value in this game (its default unless set); throws for an unknown id
  setOption(id: DefId, value: Json): void; // m33: as the option action (validated; the default removes the setting; runs changed())
}
```

**Options (m33 step 1, plan Q1/Q2).** NetHack's game-side `flags`/`iflags` (autopickup, fruit, pettype...) are core data with mod rules. A mod registers an `OptionDef { id, labelKey, helpKey?, section?, kind: 'bool' | 'choice' | 'set' | 'text' | 'int', choices?, min?, max?, maxLength?, default, when: 'game' | 'new', normalize?, changed? }` (`defineOption`; `registry.option(id)`, `hasOption`, `options` in registration order). `loadMods` checks the id's namespace, the kind, that `choices` (distinct non-empty values) are given exactly for choice and set, `min`/`max` only for int (`min <= max`), `maxLength` only for text, and that the default is a valid value of its own kind (a set's default is kept sorted). Values by kind: a boolean; one of the choices' values; an array of distinct choice values, kept sorted; a string of at most `maxLength` characters; an integer within `min`..`max`; then the def's `normalize()` may rewrite or refuse it (`checkOptionValue()`). `GameState.options` holds only the values away from the defaults; game logic reads `ctx.option(id)`. They are set three ways. (1) **At new game**: `NewGameOptions.options` and the protocol's `new.options` (the device's preferences); `resolveOptions()` keeps the known ids with valid values that differ from the default and drops the rest silently (a stale preference never blocks a game); they are in the state before the `newGame` hooks run and the replay records them (`Replay.options`, absent when none). (2) **The `option` action** `{ type: 'option', id, value }`: handled by the engine (no `ActionDef` may handle it), it throws for an unknown id, a `when: 'new'` option or a refused value (the host answers `error` and records nothing), stores the value (the default removes the key), runs `changed(ctx, value, old)` when the value moved, ends an occupation like any action, and takes no time: no hooks, no energy, no monster moves, the turn does not advance (C's `doset()` is ECMD_OK). It is recorded in the replay like any action. Like `answer` and `continue` it is not an `actionsFor` offer: the options sheet is its touch surface (rule 6). (3) **`ctx.setOption(id, value)`**, the same checks, for mod commands that toggle an option (C's `@`). The ui lists them through `CoreQuery.options()` (`OptionView`: the def's plain data with `default` and `value`), and the title, with no game, through `CharacterChoices.options` (the defaults as values). Bones never carry options (the player's, not the level's). Why core: an option must reach the game at new game (before the first level), be recorded in the replay, be set by a recorded action and be listed for a generic sheet without knowing the mod, so a third-party mod's options show on the same sheet. The ui's generic sheet (`ui.showOptions({ title, options, newGame, set, onClose })`, `packages/ui/src/options.ts`): rows grouped by `section` (translated keys; the unsectioned first), labels from the mods' catalogs, a bool toggling in place, a choice as a list, a set as the multi-select sheet, text through the text prompt, an int through a stepper; `when: 'new'` options are read-only in a game. The app keeps the player's preferences in `nh.options.game` (only values away from the default; unknown ids kept), sends them with every `new`, and shows "Game options" in Options (and `O`): at the title over `choices` (editing the preferences), in a game over `query.options()` (each change sent as an `option` action and stored as the preference too, plan Q3). **Save version 13**: the state gained a required field, so `SAVE_VERSION` and `GameState.version` are 13 and older saves (and bones files) are refused (the user's rule: wiped, not migrated).

**Vanilla's options and the paranoid questions (m33 step 2).** Content registers 5.0's game options in `options.ts` (ids `nh:<optlist name>`, except `nh:travelcmd`: def ids share one namespace and `nh:travel` is the travel action) and reads them through the leaf `opt.ts` (`OPT`, `optBool()`, `optHas()`, `paranoid(ctx, bit)`, `autounlockHas()`, and `optOf(state, defs, id)` where only the state is at hand). `paranoid.ts` is C's `paranoid_query(be, prompt)`: with `be` it asks a `text` prompt that only a typed "yes" accepts (`paranoid.ask`, `{q}` the y/n question's own message; with the Confirm bit "no" too, asking again up to six times), routed to the content action `nh:paranoid`, which hands the result to the question's own handler as `true`/`false`; without `be` it is the plain cancellable y/n to that handler. To call another action's `answer()`, `nh:paranoid` keeps a table filled at registration: a mod whose handlers take paranoid questions registers its actions through `withParanoidAnswers(api)` (vanilla's whole `register()`, and the wizard mod's "Die?"). **Engine (m33 step 2):** an action without `continues` may start another action's occupation in its `perform()` (autodig: a step into rock starts the dig); the engine keeps it when that action's `continues()` says so, as it already did after an answer (before, a `perform()` of an action without `continues` always ended the occupation).

Inside `offer()` and queries, every mutating `Ctx` member throws, and so do `rng` and `emit`.

- Hooks run in a fixed order: priority descending, then mod load order, then registration order.
- The loader validates every definition and fails loudly with `ModLoadError { modId, defId?, path, reason }`. It rejects:
  - ids that aren't namespaced, or whose namespace isn't the registering mod's id
  - duplicate ids
  - missing references
  - unknown or cyclic `dependsOn`
  - unknown hook names
  - malformed fields
- **Vanilla gets no special access.** `@nh/content` exports `vanillaMod` (id `nh`), which registers terrain, the 13 roles and 5 races, monsters, their brain, actions and its hooks (hero stats, regeneration, generation) through `ModApi`.
- Game mods are recorded in saves as `ModRef[]`. Loading a save with a different mod list fails with a clear error.
- **Wizard mode is an ordinary game mod.** `@nh/content` also exports `wizardMod` (id `wiz`, depends on `nh`, def ids `wiz:*`, code in `packages/content/src/wizard/`), NetHack's `-D` debug mode. It is not part of `vanillaMod`: the app loads `[vanillaMod, wizardMod]` for `?wizard=1`, and the save's mod list (`nh@…, wiz@…`) keeps a wizard game a wizard game (see Worker protocol). It registers only through `ModApi`: actions offered on `{ kind: 'self' }` (`wiz:map`, `wiz:where`, `wiz:levelport`, `wiz:teleport`, `wiz:wish`, `wiz:identify`, `wiz:genesis`), the `wiz:die` prompt handler and a `beforeGameOver` hook. Loading it draws no random numbers, so a seed builds the same game with or without it. "Die?": content's `done()` calls `ctx.endGame()`; the hook asks a yn prompt and cancels for deaths (not escapes); `done()` then sees the game still going and runs `savelife()`, as after life saving, and the engine's prompt pause stops time until the answer, which either ends the game with the recorded `GameOver` or says "OK, so you don't die." The hook is the one core interface the mod needed: a death happens deep inside a monster's move, and nothing else lets another mod stop the game from ending. A future score list must skip games whose mod list includes `wiz` (ROADMAP).
- **Typed names go through the message catalog.** The wish parser (`content/src/objnam_read.ts readobjnam()`) and genesis (`nameToMon()`) match what the player types against names built from the English catalog (`wishNames(state, defs, messagesEn)`): object names stripped to NetHack's `objects[]` form ("potion of healing" -> "healing"), this game's appearances, fixed descriptions, called names and monster names. The parser returns a plain `WishSpec`; making the object (`wish.ts mkWished()`, which draws the RNG) is separate, so a later wand of wishing reuses both. A different-language client would need its own catalog passed in.

## Queries

```ts
type Target =
  | { kind: 'self' }
  | { kind: 'cell'; pos: Pos }
  | { kind: 'entity'; id: EntityId }
  | { kind: 'item'; id: EntityId }; // the hero's own items only; anything else offers nothing
interface ActionOffer {
  action: PlayerAction;
  labelKey: string;
  params?: Record<string, string | number>;
  priority?: number; // higher first in actionsFor: what the place suggests (pick up, open a door)
  source: string;
}

interface CoreQuery {
  describe(pos: Pos): {
    terrain: DefId | null;
    remembered: boolean;
    visible: boolean;
    entities: { id: EntityId; def: DefId; name?: Msg }[]; // creatures; m32: name from PerceptionDef.lookAt
    objects: { id: EntityId; def: DefId; name: Msg }[]; // top of the pile first, shown ids
    trap: DefId | null; // a trap the hero has seen here
    overlay?: DefId; // m25: the overlay shown on a visible cell (a gas cloud); see Perception
  };
  actionsFor(target: Target): ActionOffer[]; // the union of every ActionDef.offer, by offer priority (higher first), then registration order
  pathTo(pos: Pos): Pos[] | null; // A*, 8-dir, over remembered passable cells; excludes start
  trapAt(level: LevelId, pos: Pos): Readonly<Trap> | null; // seen traps only
  options(): OptionView[]; // m33: every game option in registration order with its value here (see Mods, Options)
}
```

Queries only answer from what the player knows: memory and the currently visible cells. `actionsFor` is the single source of available actions. The UI's touch menus and the soak bot both use it, so no feature needs a keyboard.

## View boundary

```ts
interface ViewCell {
  g: DefId | null; // remembered terrain glyph key
  v: boolean; // visible now?
  o?: DefId; // top object's shown id: live when visible, remembered otherwise
  m?: DefId; // monster remembered on a cell not seen now, or a marker (`I`) on any cell; live monsters are only in `entities`
  t?: DefId; // a trap the hero has seen; drawn under objects
  r?: DefId; // m25: an overlay on a visible cell (a gas cloud), drawn over g, t and o, under m and creatures
}
interface ViewItem { id: EntityId; letter: string | null; g: DefId; cls: ObjectClass; name: Msg; equipped: EquipSlot | null }
interface ViewEntity {
  id: EntityId;
  g: DefId; // perception may disguise it (hallucination)
  x: number;
  y: number;
  tame?: true; // the hero's pet (hilite_pet)
  unseen?: true; // the hero only: she cannot see herself (render-ascii dims her)
}
interface ViewSnapshot {
  kind: 'full';
  levelId: LevelId;
  width: number;
  height: number;
  legend: Record<DefId, { ch: string; fg: string }>; // glyphs from defs, through the level's symbol set; client mods may override
  symset?: DefId; // m21: the level's SymsetDef, when it has one (full snapshots only)
  cells: ViewCell[];
  entities: ViewEntity[];
  player: { id: EntityId; x: number; y: number };
  turn: number;
  status: Record<string, string | number>;
  inventory: ViewItem[]; // the hero's items in letter order
}
interface ViewDelta {
  kind: 'delta';
  turn: number;
  cells: [index: number, cell: ViewCell][]; // only changed cells
  entities: ViewEntity[]; // full visible list (small)
  player: { id: EntityId; x: number; y: number };
  status: Record<string, string | number>;
  inventory: ViewItem[]; // full list
}

interface Renderer {
  mount(el: HTMLElement): void;
  apply(v: ViewSnapshot | ViewDelta): void;
  setGlyph(id: DefId, glyph: { ch: string; fg: string }): void;
  cellAt(clientX: number, clientY: number): Pos | null;
  resize(): void;
  destroy(): void;
}
```

Renderers draw only the cells inside the camera. The camera follows the player with a dead zone, so levels of any size scroll.

**Overlays in the view (m25 step 8).** Renderers and the ui see a cell overlay (a gas cloud) only as `ViewCell.r`, set on cells in view; it is a legend key like any other, so a client mod may restyle it and a symbol set may change it. Draw order on a cell is creature > marker or remembered monster (`m`) > overlay (`r`) > object (`o`) > trap (`t`) > terrain (`g`); a cell with `r` may have `g: null` (a cloud over a cell she has never mapped) and must still be drawn. Under `r`, `g` and `o` are what she remembers, not what lies there, and `entities` leaves out the monsters the overlay hides, so no client learns more than the hero sees. The ui skips such cells when gathering objects for the position prompt and names them by `describe().overlay`. Deltas compare `r` like the other fields.

`status` always has `dlvl` and `turn`. When the hero has the matching components it also has `hp`, `hpmax`, `ac`, `xl`, `xp` and `str`/`int`/`wis`/`dex`/`con`/`cha`, and `name` (the player's name as typed, m25 step 3b) when her character has one. After the game ends it adds `dead` (`'died' | 'escaped' | 'quit'`), `killer`, `endTurn`, `endDepth` and `endLevel`. The `killer` string is a message reference the ui words as topten.c's formatkiller() does: `@key` (a monster id takes `a`/`an`, a `killer.*` phrase stands as is) or `=name` after content's `end.killer.<how>` prefix ("killed by"), and with a leading `!` the whole text with no prefix (NO_KILLER_PREFIX: `!@killer.poly.stuck` reads "killed while stuck in creature form"; m7f-d step 4, a ui and content convention, no core change). A `killer.*` phrase may carry one message param after a `|`, its `{what}` (m20 step 5, same convention: `@killer.touching_artifact|=Stormbringer` reads "killed by touching Stormbringer", `@killer.handling|@nh:silver_saber` "killed by handling a silver saber"). Mods add fields with `defineStatus` (content adds `ac`, `gold`, `hunger`, `encumbrance`, and `pw`/`pwmax` for spell energy, which the ui prints as `Pw:2(2)` after HP). Fountains (7c) needed none either: each fountain's magic, looted and warned bits live in `modData.nh.fountains` (`{ [levelId]: { [cellIndex]: bits } }`, dropped at 0), and the luckstone's Luck is worked out from the inventory on read. Spellcasting (7a) needed no core change: the hero's energy and spell state live in content's `modData.nh.pw` and `modData.nh.uspell`, monster spell delays and confusion in `modData.nh.mspecUsed` / `mconf`, like luck, hunger and shops before them. The legend covers terrain, roles, monsters, objects, appearances and traps.

**Objects never leak identity.** `entities` lists creatures only; objects appear as `ViewCell.o`, in `inventory` and in `describe().objects`, always by *shown id*: `itemShownId(registry, state, item)`, which is the def's `appearanceOf(state, defs, item)` answer when it gives one, else `state.appearances[def] ?? def`. Object memory stores the same id, so a remembered object keeps its look. Names come from the item namer, which only uses what the hero knows (`discovered`, `known`). Vanilla's statue answers `appearanceOf` with one AppearanceDef per monster (`nh:statue-<monster>`: the monster's letter in the statue's white), so a statue looks like the monster it shows, as in NetHack 3.6+, and a client mod can restyle those ids. Why a core change (m7f-c): core alone builds the view, memory and `describe()` from a per-def shown id, so every statue looked alike; the hook is optional and additive (no state, save or renderer change), and it must read state only, as perception hooks do.

**Symbol sets (m21 step 6).** A game mod registers a `SymsetDef` (`defineSymset`) and a LevelDef names it (`symset`):

```ts
interface SymsetDef {
  id: DefId;
  nameKey: string;
  glyphs?: Record<DefId, string>; // a character per legend id (terrain, role, monster, object, appearance, trap)
  classes?: Partial<Record<ObjectClass, string>>; // a character for every object and non-marker appearance of the class; a glyphs entry wins
  fg?: string; // every glyph in this colour
}
```

While the hero is on such a level, `buildSnapshot()` resolves the legend through the set (each entry's character from `glyphs`, else from its class, else its own; the set's `fg`, else its own) and sets `ViewSnapshot.symset` to its id; elsewhere the legend is the defs' and `symset` is absent. A level change always sends a full snapshot, and so does a change of set (`diffSnapshot()`). Vanilla's `nh:rogue-symset` is C's ROGUESET (ref: src/symbols.c init_rogue_symbols(); src/drawing.c def_r_oc_syms[]; src/display.c reset_glyphmap() GMAP_ROGUELEVEL): stairs `%`, every door `+`, armour `]`, amulets `,`, food `:`, gold `*`, every glyph gray (C's NO_COLOR). Renderers and the ui need nothing new to draw it; `symset` lets them react: render-ascii and the ui apply client `setGlyph()` overrides only while no set is in force (C keeps `roguesymset` apart from `symset`). `loadMods` reports a set's empty `nameKey` or `fg`, a `glyphs`/`classes` that is not an object, a value that is not one character, an unknown object class, a `glyphs` key that is no legend id, and a LevelDef whose `symset` is not a string, names no registered set, or whose `doorwaysBlockDiagonal` is not `true`. Why a core change: C switches the whole glyph map per level, the view is built only by core, and only core knows each legend id's kind and object class (a renderer-side table would need every renderer to carry it and would miss third-party objects); the Rogue level is "sort of a mod" (the user, plan m21 Q1), so the set is a def any mod can register. Additive: optional fields and a new def kind; nothing is saved (the snapshot is derived and `Level.def` already names the LevelDef), so no `SAVE_VERSION` change.

## Client mods

```ts
type UiCommand = { type: 'action'; action: PlayerAction } | { type: 'ui'; id: string };
interface ClientMod {
  id: string;
  version: string;
  register(api: ClientApi): void;
}
interface ClientApi {
  bindKey(key: string, cmd: UiCommand): void; // key = KeyboardEvent.key or .code, or 'Ctrl+d' / 'Alt+l'
  addMessages(locale: string, catalog: Record<string, string>): void;
  setGlyph(id: DefId, glyph: { ch: string; fg: string }): void;
  onEvent(fn: (e: GameEvent) => void): void;
  addMenuItem(item: { id: string; labelKey: string; run(): void }): void;
}
```

Client mods run in the UI and are never saved. The default keymap is itself a client mod.

**Position cursor.** Look (`;` or the Look button) puts a keyboard cursor on the hero (NetHack's `getpos()`, `packages/ui/src/getpos.ts`): direction keys resolved through the keymap move it, `.` `,` `;` `:` pick, Esc cancels, `m`/`o`/`@`/`<`/`>` jump. It works on the UI's own copy of the last `ViewUpdate` (never `GameState`); in Look a tap still picks a cell directly. A renderer shows it by implementing the optional `setCursor(pos | null)` (feature-detected, like `flash()`), and the ASCII renderer's camera then follows the cursor instead of the hero.

**Position prompts (7f-a, D1).** When the core needs a map cell (controlled teleport, wizard `^T`, later `#jump`), content asks a `Prompt` of kind `'position'` (`askPosition()` in `packages/content/src/getpos.ts`) with an optional `start` and `valid` list, and the answer is `{ x, y }` or null. Why a core change: before it, core could only ask yes/no, a direction, a menu or text, and a menu of cells is unusable on an 80x21 map and cannot say "anywhere"; NetHack's `getpos()` serves teleport control, jumping, polearms and more. The engine checks the answer's shape (see step 1), never its meaning: the handler re-checks the cell (C's `teleok()` and "Sorry..."), so `valid` is only a hint for the UI and must list only cells the hero knows of. The UI reuses the Look cursor for it: the question goes to the log, the cursor starts on `start` (else the hero), the main bar is replaced by Pick and Cancel, keys work as in Look plus `z`/`Z` to cycle the valid cells, and a tap moves the cursor while a second tap on the same cell picks it (one stray tap must not decide where she lands). A renderer marks the valid cells by implementing the optional `setHighlights(cells | null)` (feature-detected; the ASCII renderer draws a background). The soak bot answers with a random valid cell, else a random cell she sees, else null. Answers are recorded in replays like any other.

## Worker protocol

```ts
type ToCore =
  | { t: 'new'; seed: number; width: number; height: number; character?: Partial<Character>; bones?: BonesFile[]; options?: Record<DefId, Json> } // m33: options = the device's game option preferences
  | { t: 'choices'; id: number } // the character menus' data; answered with or without a game
  | { t: 'load'; save: string; bones?: BonesFile[] }
  | { t: 'act'; action: PlayerAction }
  | { t: 'query'; id: number; q: keyof CoreQuery; args: Json[] }
  | { t: 'save' }
  | { t: 'hash' };
type FromCore =
  | { t: 'view'; view: ViewSnapshot | ViewDelta; events: GameEvent[]; prompt: Prompt | null; continuing: boolean }
  | { t: 'reply'; id: number; result: Json }
  | { t: 'saved'; save: string }
  | { t: 'hash'; hash: string }
  | { t: 'choices'; id: number; roles: RoleChoice[]; races: RaceChoice[]; options: OptionView[] } // CharacterChoices; m33: options with their defaults
  | { t: 'bones'; made: { file: BonesFile; replace: boolean }[]; used: string[] } // m31: after the view
  | { t: 'error'; message: string };

interface Replay {
  seed: number;
  width: number;
  height: number;
  mods: ModRef[];
  character: Character; // always concrete: what the new game resolved
  actions: PlayerAction[];
  bones?: BonesFile[]; // m31: the bones files the game read, in order
  options?: Record<DefId, Json>; // m33: the new-game options the game kept (absent when none)
}
// Save text = JSON.stringify({ format: 'nh-ts', version: 13, mods, state, replay }); a save of an older version is refused (see below)
```

After `new` or `load`, the host sends a full snapshot. After each `act`, it sends a delta. Every action, including each `continue`, is appended to the replay, and replaying `{ seed, width, height, mods, character, options, actions }` must reproduce `stateHash`.

**Bones (m31 step 1, plan Q2).** A bones file is a dead hero's level kept on the device and found by later games (C's `savebones()`/`getbones()`). Core knows only its envelope, `BonesFile { format: 'nh-ts-bones', version, mods, key, turn, data }`: `version` is the `SAVE_VERSION` it was made under, `mods` the making game's exact mod list, `key` the mod's level key (vanilla: C's bonesid, "D0.5"), `turn` the death turn, `data` the mod's payload (vanilla: the level slice, content's). The channel: `EngineOptions.bones` is a `BonesSource` (`get(key)`, each file handed out once); `ctx.loadBones(key, { keep })` returns a copy of the payload only for a usable file (the format, this `SAVE_VERSION`, the same `id@version` list as the game, the key) and records it in the step's `StepResult.bones.read`; `ctx.saveBones(key, build, { replace })` deep-copies the state and runs `build` on a Ctx over the copy (its own copy of the RNG, its events dropped; `ask`, `endGame`, `goToLevel`, `loadBones` and `saveBones` throw), and a non-null result becomes a file in `StepResult.bones.made`. `Hooks.loadLevel(ctx, at, install)` runs before a level is generated, at new game and on first visits, before any generation draw (C's `mklev()` calls `getbones()` before `makelevel()`): a hook that supplies the level calls `install(level)` once (core rewrites its `id`, `dungeon`, `dlevel`, `depth` and branch target to `at`, the new game's layout; stores it with blank memory; a level of another size throws), places its entities and returns true; core then neither generates the level nor runs the `newLevel` hooks for it. The worker host keeps the pool `new` and `load` send (`bones`, by key), copies every file a step read into `Replay.bones`, and after that step's `view` posts `{ t: 'bones', made, used }` (`used`: the keys read and not kept), for the app to store and delete; the testkit's `runReplay()` serves `Replay.bones` as the source (`bonesSource()`), and `recordGame()`, `runScenario()` and `soak()` take an optional one. **The determinism rule:** a game's state depends on device files only through files its replay carries, so a replay reproduces without the device; without a source (tests, soaks, the golden run) no game finds bones. Why core: a level found in a file must replace generation inside the engine's level making, which no hook could do; the files must reach the replay, which only the host writes; and savebones() mutates a whole level, which on the live state would change the dying game's end screen (C does it after computing the rip values) — the copy keeps the dying game's state, RNG and events untouched. All of it is optional and additive: no save version bump (`Replay.bones` is optional). A save of a game that found bones carries the file twice (the installed level and the replay entry). **The device (m31 step 5):** the app keeps the files in the IndexedDB store `bones` of `webhack` (database version 2, beside `saves`), one per mod id list and key (`"nh,wiz|D0.5"`, so a wizard file never blocks a normal game's slot); before `new` and `load` it reads the pool for the game's mod ids (deleting files of another format or `SAVE_VERSION`, keeping other mod lists' files), stores each made file whose slot is free, holds a stale file or is `replace`d, and deletes the `used` ones (app `bones.ts`, behind a `BonesStore` interface the tests fake). The device option `bones` (default on) off sends no pool and stores nothing; the game's draws and the copy happen either way, so the option never changes a replay.

**A pending prompt is never lost (run 13 fix).** Every `view` message carries the prompt still waiting for an answer, the full one after `load` too (a game autosaved while "Die?" was up asks it again). An `act` that is not the pending prompt's answer (any other action, or an answer with another id) is not an error and is not stepped or recorded: the host replies with an empty delta, no events and the prompt again (it insists, like C's `yn_function()` asking until it gets an answer). Why here and not in the engine: `engine.step()` keeps throwing for it (its contract and the replay stay exact; turning a stray action into a default answer would decide a question the player never saw, such as "Die?"), while the worker host is what a UI talks to, so a UI that lost the question (or a key that arrived while it was off screen) gets it back instead of a "must be answered first" error on every input. The UI's side: a prompt counts as shown only while its sheet or cursor is on screen; the sheet closes before its answer is sent, so the next prompt is shown even when it has the same id (wizard mode's "no" to "Die?" can be followed, in the same step, by another "Die?" while she is helpless, as in C).

**The character (m22 step 8).** Roles and races are defs (`defineRole`, `defineRace`; the hero entity's `def` is still the role id, D5), and a new game starts as a `Character`: `NewGameOptions.character` and the worker's `new` take a `Partial<Character>`, and `resolveCharacter(registry, partial)` fills what is left out with the defaults (the first registered role that goes with the rest, then that role's first race, gender and alignment, in its own lists, that make a whole character) and throws for an unknown id or a forbidden combination, before anything is made. The result is stored on the hero as `PlayerComponent` before the `newGame` hooks run, and recorded in the replay. Which choices go together is C's `ok_role()`/`ok_race()`/`ok_gend()`/`ok_align()` over the defs' allow lists (`okRole(set, partial)` and the others, a field left out meaning "any"; gender and alignment do not constrain each other), exported for the app's menus, which get their data from the worker's `choices` request (`characterChoices(registry)`: plain `RoleChoice`/`RaceChoice` records, roles in `order`). Random picks are the app's (plan m22 Q7): core only ever receives concrete values, so a replay is exact. `loadMods` reports a role's empty or repeated `races`, `genders` or `aligns`, values outside male/female and -1/0/1, a non-integer `order`, an unknown race and a race that shares no gender or no alignment with the role; and a race's missing names or bad lists. `welcome` and `welcome.back` carry `{ role, race, gender, align, who }` (`welcomeParams(registry, c, newGame = true)`: the role's female name when she is female and it has one, the race's adjective, and the keys `gender.<male|female>` and `align.<lawful|neutral|chaotic>` the game mods' catalogs define; since m22 step 9 also `who`, a nested message `welcome.who` ("{race} {role}") or, for a new game whose role allows both genders and has no female name, `welcome.who.gender` ("{gender} {race} {role}"), so the catalogs can word allmain.c welcome()'s "You are a neutral human Valkyrie." without a conditional; `newGame` false, for `welcome.back`, never shows the gender. Why: which roles show the gender is the role def's to say, and only core holds it). Only the starting choice lives in core (C's `flags.initrole`, `initrace`, `initgend` and `u.ualignbase[A_ORIGINAL]`); her current gender and alignment change in play and stay content state, and every mechanic (kits, skills, attributes, spells, gods) stays in the defining mod's tables keyed by the role and race (vanilla: `roletab.ts`, `racetab.ts`, read through `urole()`/`urace()`). Vanilla's ids are `nh:role_<key>` and `nh:race_<key>`, since `nh:wizard`, `nh:human` and the like are the player and race monsters' (plan m22 Q2; the valkyrie monster row now exists too). **The player's name (m25 step 3b).** `Character.name?: string` is C's `plname`: the app's name option ("Who are you?", asked on Play while the device has none; `wizard` in wizard mode, as `set_playmode()`), sent in the protocol `new` with the rest of the character, recorded in the replay header and kept on the hero's `PlayerComponent`, so the save carries it. `resolveCharacter()` keeps it as given and adds none (C has no default name: its `askname()` is the app's), and throws for a name `okName()` refuses: empty, longer than `PL_NAME_MAX` (31, `PL_NSIZ` - 1) or starting with `@`, `=` or `{` (the message-param prefixes, so a name always shows as typed). Core shows it in two places: the status's `name` field (the ui's "Brunhilde the Stripling", the stone, "Goodbye" and the score list; the ui's former `playerName` option is gone) and `welcomeParams()`'s `name` (`=Brunhilde`, or the role's name key in a game without one). Every other use is the game mods' (vanilla: content `plname.ts`, `plname()` and `heroName()`). Why core: the name must reach the game at new game like the role (the shopkeepers greet her by it on the first level), live in the save and be shown by the ui, which reads no state (approved by the user, 2026-11-29). Why core changes: the kit and the first level depend on the role, and u_init runs before the first level, so the choice must reach `newGame` with the seed; a mod's roles must reach the menus without app changes. **Save version 9** (10 since m23 step 2, see below): the player component and the replay changed shape, and older saves are **not migrated** (the user's choice, plan m22 Q5: saves were only used for tests): `parseSave()` refuses any version below 9 with "This save was made by an older version of the game (save version N, now 9) and can't be restored", and the app treats that like any unreadable save (it says so, drops it and starts a new game). The v3-v8 migrations are gone with it.

**Save version 10 (m23 step 2).** Vanilla registers two more dungeons, Vlad's Tower (`nh:vlad`: three levels, `entryLevel: -1`, entered by stairs up from Gehennom 9-13) and the Elemental Planes (`nh:planes`: six levels above DL1, `entryLevel: -2`, its branch `{ from: 'nh:main', base: 1, dir: 'up', stairs: 'child' }`: C's "no_down" upwards puts the stairs on DL1, where the dungeon's own up stairs are that staircase, so no extra stairs are made and the Planes' levels lift the ones core gives them). The layout is rolled at new game and kept in the save, so a game saved before has neither: `SAVE_VERSION` is 10 and older saves are refused as above (the user's rule: wiped, not migrated). `registry.dungeons` stays breadth-first, so the Planes (a child of the main dungeon) are rolled before Vlad's Tower (a child of Gehennom), the reverse of dungeon.lua; nothing else depends on the order. No core logic change.

**Save version 11 (m24 step 3).** Vanilla registers the Quest (`nh:quest`, five or six levels behind a portal branch 6-7 levels below the Oracle, see Dungeons) and Fort Ludios's branch becomes a portal branch (one level shallower). The layout is rolled at new game and kept in the save, so `SAVE_VERSION` is 11 and older saves are refused (the user's rule: wiped, not migrated). The core changes of this step (the `'portal'` branch type, `roleVariants`/`roleFiller`, `goToLevel(to, { trap })`) are additive. They are m24's whole core footprint with step 1's `MonsterSound` values `'leader' | 'nemesis' | 'guardian'` (see MonsterDef) and the ui's four generic modifiers `|C`, `|s`, `|S`, `|t` (see Messages); everything else of the Quest (its levels by role, the portals, the texts, the leader's rules, the nemesis's death and the artifact's return, the quest state `modData.nh.quest`) is content, registered through the ModApi like any mod's.

**Save version 12 (m25 step 3).** Vanilla keeps the hero's conducts and achievements (content state `modData.nh.conduct`, `modData.nh.achieve` and the prizes' marks `modData.nh.prize`), which a game saved before never counted: loading one would show conducts it did not keep ("You have been a pacifist." after any number of kills). So `SAVE_VERSION` and `GameState.version` are 12 and older saves are refused (the user's rule: wiped, not migrated). No other core change: the counters, `#conduct` and the disclosure are content. Version 12 also carries the player's name (m25 step 3b, before any version-12 save shipped): `Character.name` on the hero's player component and in the replay's `character` (see "The character").

**Choosing the character (m22 step 9)** is the app's (`packages/app/src/character.ts`), before any game exists: it asks the worker for `choices`, runs role.c's `genl_player_setup()` over them with core's `okRole()`..`okAlign()` ("Shall I pick ...? [ynaq]", the four filtered menus as UI sheets, "Is this ok?"), resolves random picks with its own randomness (outside the game RNG), and sends `new` with the whole character. The device options `role`/`race`/`gender`/`align` and the URL words `?role=&race=&gender=&align=` fix facets and skip their menus; quitting the menus returns to the title. Nothing of it is in `GameState`.

**Object names and artifacts (m20 step 1).** `ItemComponent` gains two optional fields: `name` (C's `ONAME`: the personal name of any object, an artifact's name included) and `artifact` (C's `oartifact`: the id of a row of the vanilla artifact table, `nh:excalibur`...). Why core: a name is generic object data that every copy of an item must carry, and the codebase copies items in many places (`{ ...item }` in splitting a stack, polymorph, statue contents, wishes); a per-entity side table in `modData` would need copying at each of those sites and pruning when objects go (the m19 survey found both already needed for `rknown` and burn records). Core has no artifact logic: the fields are data, and the table (`artilist.ts`), which artifacts exist and which the hero has discovered (`modData.nh.arti`, C's `artiexist[]`/`artidisco[]`), naming (`oname()`), the namer's " named X" and the rules are content's. The artifact id is a `DefId` so that artifacts can become a ModApi def kind with the mod platform (ROADMAP) without touching saves. Both fields are absent on every object of a game saved before m20, which therefore loads as it was: no save version bump. They were m20's only core change (steps 2-8 are content: naming, wishes, the attacks, touching and the artifacts' intrinsics in the worn-property cache, `#invoke`, `#offer`, crowning, and the artifact state in `modData.nh.u`/`modData.nh.arti`; the killer's one-param convention of step 5 is a ui and content convention, see the status paragraph).

The app's worker adds one message of its own in front of the host (`packages/app/src/modhost.ts`): `{ t: 'mods'; ids: string[] }` names the game mods (`nh`, `wiz`) and replaces the host, so the app sends it right before `new` or `load`. A stored save is loaded with the mods its file lists, so a wizard game stays a wizard game; new games load `[nh]`, or `[nh, wiz]` with `?wizard=1`. `wizard=1` over a save made without the wizard mod starts a new wizard game, like `new=1` or an explicit seed. The UI's "Wizard" status word comes from that mod list, not from `GameState`.

## Package boundaries

| Package                                    | May depend on                             |
| ------------------------------------------ | ----------------------------------------- |
| core                                       | nothing                                   |
| content, testkit                           | core (testkit tests may also use content) |
| ui, render-ascii, render-canvas, modern-ui | core, `import type` only                  |
| app                                        | everything                                |

`vendor/nethack` is reference only. dependency-cruiser enforces this table (`pnpm boundaries`).
