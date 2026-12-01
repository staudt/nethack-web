# Kickoff: NetHack TypeScript port, milestone 27

Milestone 27 is **themed rooms**: NetHack 5.0's `dat/themerms.lua` in the random levels of the Dungeons of Doom. Each room pass of `makerooms()` draws a theme (the plain room 1000 times in 1037, else one of 30 others), and about two in five of those carry a themed fill. Seven steps, one commit each, valuable first: the hook and the theme draw, the fill rooms with ten fills, the other six fills and the post-level pass, the subroom and terrain shapes, the map-shaped rooms, special rooms in shaped rooms, the docs. Read `CLAUDE.md`, `docs/ARCHITECTURE.md` and `DEVIATIONS.md` first, then the plan (`~/.claude/plans/m27.md`).

**One core change** (ARCHITECTURE "Themed rooms", steps 1, 4 and 5): a per-dungeon `ThemeRoomsDef` (`ModApi.defineThemeRooms()`, named by `DungeonDef.themeRooms` as dungeon.lua names themerms.lua) that core's room loop calls once per pass with a `ThemeGen`, whose calls mirror the `des.*` calls a theme makes (`room`, `door`, `terrain`, `fill`, then `map`, `region`, `replaceTerrain`, `exclusion`); the room fields themes need (`themed`, `joined`, `filled: false` on untyped rooms, irregular `cells`); the transient `Level.themeFills`; `Level.arrivalExclusions`. Geometry and every selection draw stay in C's order inside core; the monsters, objects, traps and clouds a fill makes are content, made by a `newLevel` hook through sp_lev.ts's `createMonster()`/`createObject()`/`createTrap()`. No `SAVE_VERSION` bump: every new field is optional and absent means today's room. Old saves are wiped, not migrated, as before.

**Decisions taken** (docs/DECISIONS-PENDING.md, "taken by the orchestrator (user away, 2026-11-30)"): themes as a core hook rather than a JSON format (Q1); irregular rooms as `Room.cells`, read only through core's room helpers (Q2); `themed`/`joined` room fields (Q3); fills made by content after the level's geometry (Q4); buried treasure and buried zombies made for their draws and thrown away until m30's burial (Q5); the temple's alignments shuffled per fill (Q6); arboreal secret doors as a terrain (Q7); the water vault's arrival exclusion (Q8); unported themes gated out until their step (Q12); shaped rooms kept out of special rooms until step 6 (Q13).

## Scope

1. **The hook, the theme draw and the default room:** `themerooms_generate()` once per room pass with reservoir sampling over the eligible themes (frequencies, `mindiff`, `maxdiff`), `check_room()`'s themed mode (a room that does not fit fails instead of shrinking), `build_room()`'s chance roll, the `themeroom_failed` break; the stairs' and branch's room choice by `generate_stairs_room_good()`'s phases; `fill_ordinary_room()`'s subroom recursion and `ROOM_IS_FILLABLE`; themed and unjoined rooms never special rooms, niches or corridor ends; `wiz:themerm` to ask for a room or fill by name (C's THEMERM/THEMERMFILL) (ref: src/mklev.c makerooms(), generate_stairs_find_room(); src/sp_lev.c check_room(), lspo_room(), build_room(); dat/themerms.lua themerooms_generate(), is_eligible(); dat/nhlib.lua).
2. **The fill rooms and fills I:** "Default room with themed fill", the unlit one and the one with normal contents too; `themeroom_fill()`; the trap room, boulder room, spider nest, statuary, massacre, meat, light source, temple of the gods, ghost of an adventurer and storeroom (ref: dat/themerms.lua themeroom_fills, themeroom_fill(); src/sp_lev.c lspo_object(), lspo_monster(), lspo_trap()).
3. **Fills II and the post-level pass:** the ice room with its melting, the cloud room (`create_gas_cloud_selection()`, a harmless permanent cloud and sleeping fog clouds), the garden (wood nymphs, fountains, walls of trees, arboreal secret doors), the teleportation hub (seen teleporters with fixed destinations), buried treasure and buried zombies (made and thrown away), `post_level_generate()` and the wall pass after it (ref: dat/themerms.lua make_garden_walls(), make_a_trap(), make_dig_engraving(); src/region.c create_gas_cloud_selection(); src/mkmaze.c set_levltyp()).
4. **Subroom and terrain shapes:** fake Delphi, room in a room, huge room with another room inside, nesting rooms, pillars, the mausoleum, a random dungeon feature in the middle of an odd-sized room, twin businesses (two shops in one room); subrooms on random levels (ref: src/sp_lev.c create_subroom(), create_door(), lspo_terrain()).
5. **Map-shaped rooms:** irregular rooms in core (`flood_fill_rm()`, `topologize()`, `finddpos_shift()`'s walk, `somexy()` and `inside_room()` for irregular rooms); the L, T, S and Z shapes, the three circles, the cross, the four-leaf clover, the blocked centre and `filler_region()`'s 30% fill; the water-surrounded vault with its escape item and `des.exclusion` (ref: src/sp_lev.c lspo_map(), lspo_region(), lspo_exclusion(); src/mkmap.c flood_fill_rm(); src/mkmaze.c is_exclusion_zone()).
6. **Special rooms in shaped rooms:** shops, zoos, temples and the rest in irregular rooms and rooms with subrooms, as C's irregular checks; entering them, their sounds (ref: src/mkroom.c fill_zoo(), mkshop(), pick_room(); src/shknam.c stock_room(); src/hack.c in_rooms()).
7. **The m27 docs** and a slow soak forcing every theme and fill.

## Out of scope

Buried objects (the buried treasure's chest and its "Dig" engraving, the buried zombies rising: m30); nhlib.lua's `align` drawn once per Lua state; level flipping; themes in other dungeons (C has none); either/or entries in the `LevelDef` format (not needed: themes are code); irregular rooms for the existing special levels (Sokoban's zoo, the quest temples, Fort Ludios: now possible, listed in ROADMAP); `des.exclusion` for monster generation. They stay in ROADMAP.

## Exit criteria

- Random Dungeons of Doom levels show themed rooms at NetHack's rates; `wiz:themerm` makes any of the 31 rooms and 16 fills on the next new level.
- A garden's walls are trees with a door to find; a cloud room is filled with harmless vapor; a teleportation hub's traps keep their destinations; a temple of the gods has the three altars.
- Shaped rooms (an L, a circle, a clover) are joined by corridors through their own walls and can become shops or zoos; the water-surrounded vault is closed and never an arrival spot.
- `pnpm check` is green locally and in CI; replays and the golden test are deterministic, with explained golden updates in steps 1-5 (and 6 if the bot meets a shaped special room).

## Testing

- Unit tests: the theme draw against the table, themed `check_room()` never shrinking a room, the stairs' room phases, each core `ThemeGen` call on a built grid (subrooms, doors, map placement never overlapping, irregular cells and edges, `finddpos_shift()`), `create_gas_cloud_selection()`.
- Scenario tests, outcome-based with forced themes and searched seeds: each fill's things and counts, each shape's geometry, fills in nested and shaped rooms, the twin shops' keepers, the water vault's escape item and exclusion, a zoo and a shop in an L.
- The soak bot and its invariants stay green, with a room-cell invariant and the theme soak (every room and fill forced on new levels at depths 1-12).
- Phone check uses wizard mode: `wiz:themerm` then `wiz:levelport` to new levels and `wiz:map`.

## Status

(m27 in progress: the step agents fill this in.)

- Step 1 (the hook, the theme draw, the default room): done. Dungeons of Doom random levels draw their rooms through `nh:themerms` (only the default room is ported); themed `check_room()`, the chance roll, the stairs' room phases (stairs now made before the corridors), `fill_ordinary_room()`'s FILL_NONE and subroom recursion, `wiz:themerm`.
- Step 2 (the fill rooms, fills I): done. "Default room with themed fill", "Unlit room with themed fill" and "Room with both normal contents and themed fill" with `themeroom_fill()`'s draw; content's themefill.ts makes the trap room, boulder room, spider nest, statuary, massacre, meat, light source, temple of the gods, ghost of an adventurer and storeroom after the level's geometry.
- Step 3 (fills II, the post-level pass): done. The ice room (melt timers), the cloud room (`createGasCloudSelection()`: a permanent harmless cloud, sleeping fog clouds), the garden (sleeping wood nymphs, fountains; walls of trees and arboreal secret doors `nh:sdoor_tree_*`), the teleportation hub (seen teleporters with fixed destinations, `teledest` in the trap's data), buried treasure and buried zombies (made for their draws and thrown away until m30); content's themepost.ts runs `post_level_generate()`'s list and the wall pass on every Dungeons of Doom random level.
