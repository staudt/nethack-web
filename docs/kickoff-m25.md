# Kickoff: NetHack TypeScript port, milestone 25

Milestone 25 is **breadth: the leftovers a NetHack player misses most**. Ten steps, one commit each, in two parts. **m25a** (steps 1-7, content and ui only): two-weapon combat, attribute exercise, conducts and achievements, sinks, the dungeon overview, monster names with `#attributes`, and chain lightning with the other spell leftovers. **m25b** (steps 8-10, two small additive core hooks): visible regions and X-ray vision in core, then gas clouds (the scroll of stinking cloud, the stench and the poison gas) and the other clouds (fumaroles, steam, fog). Read `CLAUDE.md`, `docs/ARCHITECTURE.md` and `DEVIATIONS.md` first, then the plan (`~/.claude/plans/m25.md`).

**m25a is content plus one ui grammar addition.** All new state lives in `modData.nh` (two-weapon mode, exercise counters, conducts, achievements, the overview's remembered levels, monster names, the sinks' looted bits). `SAVE_VERSION` goes from 11 to 12 once, in step 3, so that an older save cannot claim conducts it never kept (old saves are wiped, not migrated: the user's rule). In step 6 the ui's message grammar gains one form: a string param that holds a JSON message (`'{"key":...}'`, or `'={...}'` for a proper name). That way `monNam()` stays a string and can still say "the Angel of Mitra", "a renegade Angel of Set" and "Fido".

**m25b needs one user decision first (plan Q1).** Two optional `PerceptionDef` hooks in core: `overlays` (cells drawn over the map while in sight, the opaque ones blocking sight: C's visible regions) and `xray` (C's `u.xray_range`). Gas clouds are content records in `modData.nh.regions`. Steps 1-7 do not depend on that decision and run first.

**The ROADMAP was stale on spells.** Every spellbook in 5.0's objects.h is castable except chain lightning. Flame sphere and freeze sphere are `#if 0` (DEFERRED) in the vendor tree, so they stay out.

## Scope

### m25a: the leftovers (content and ui)

1. **Two-weapon combat:** `#twoweapon` (`X`) with `can_twoweapon()`'s refusals and `drop_uswapwep()`, the second weapon's blow in `hitum()`, the two-weapon skill's to-hit and damage limits and its training, `untwoweapon()` wherever C ends it (wielding, a shield, polymorph, slippery fingers, a cursed or stolen or dropped weapon, throwing it), the inventory's "(wielded in other hand)" (ref: src/wield.c can_twoweapon(), dotwoweapon(), untwoweapon(), drop_uswapwep(), set_twoweap(); src/uhitm.c hitum(), find_roll_to_hit(); src/weapon.c weapon_hit_bonus(), weapon_dam_bonus(); src/objnam.c doname_base(); the u.twoweap sites of ported functions).
2. **Attribute exercise:** `exercise()`, `exerper()` and `exerchk()` (the first check at turn 600, then every `rn1(200, 800)` turns, with its six messages such as "You must have been exercising diligently."), then the call sites across the port, most frequent first (ref: src/attrib.c exercise(), exerper(), exerchk(); src/allmain.c moveloop_core(); the exercise() lines of every ported function).
3. **Conducts and achievements:** the thirteen `u.uconduct` counters at their C sites, `#conduct` (M-C, also offered on herself) with "Voluntary challenges:" and the achievements list, the end-of-game disclosure's conduct question; `SAVE_VERSION` 12 (ref: include/you.h struct u_conduct, achievements; src/insight.c doconduct(), show_conduct(), show_achievements(), record_achievement(); src/end.c disclose(); the u.uconduct and record_achievement() sites).
4. **Sinks:** quaffing from a sink (`drinksink()`'s twenty outcomes), dipping into one (`dipsink()`, washing her hands), rings dropped down the drain (`dosinkring()`'s lines, the ring that comes back, the sink that turns into something else), levitating over one (`dosinkfall()`), kicking one (the pipes, the black pudding, the dish washer, the ring that backs up) (ref: src/fountain.c drinksink(), dipsink(), wash_hands(), sink_backs_up(); src/do.c dosinkring(), polymorph_sink(), teleport_sink(); src/hack.c dosinkfall(); src/dokick.c kick_nondoor(); src/potion.c dodrink(), dodip()).
5. **The dungeon overview:** `#overview` (^O, now outside wizard mode too) listing every level she has seen with its remembered features, shops, temples, annotations and branches; `#annotate` (M-A; ^N with the number pad); the automatic annotations (the Oracle, Sokoban solved, the big room, the Castle, the Valley, the Sanctum's gateway, Fort Ludios, the Rogue level, the quest's call and home); the end-of-game overview question (ref: src/dungeon.c init_mapseen(), recalc_mapseen(), recbranch_mapseen(), interest_mapseen(), print_mapseen(), dooverview(), show_overview(), donamelevel(), mapseen_temple(); src/end.c disclose()).
6. **Monster names and #attributes:** the ui's JSON-message param; minions named for their god ("the Angel of Mitra", "a renegade Angel of Set", "the guardian Angel of Tyr"); the Astral Plane's player monsters named ("Mike the Champion"); naming a monster (`#name` "m", also offered on the monster) and the name in every message about it; `#attributes` (^X): her background, basics and characteristics (ref: src/do_name.c x_monnam(), christen_monst(), do_mgivenname(); src/priest.c priestname(); src/mplayer.c mk_mplayer(), get_mplname(); src/insight.c doattributes(), background_enlightenment(), basics_enlightenment(), characteristics_enlightenment()).
7. **Chain lightning and the spell leftovers:** the spellbook of chain lightning and its spell, the timed monster detection at Skilled and from the blessed potion, the spell menu's `+` sorting; then the m25a docs (ref: src/spell.c cast_chain_lightning(), propagate_chain_lightning(), dovspell(), spellsortmenu(), sortspells(); src/detect.c monster_detect(); src/potion.c peffect_monster_detection(); src/timeout.c).

### m25b: clouds and X-ray (two core hooks)

8. **Visible regions and X-ray in core:** `PerceptionDef.overlays` and `PerceptionDef.xray`; the Eyes of the Overworld's X-ray range (ref: src/display.c newsym(), show_region(), mon_overrides_region(); src/vision.c vision_recalc() xray, does_block(); src/artifact.c set_artifact_intrinsic() SPFX_XRAY).
9. **Gas clouds:** the gas-cloud regions (their spread, lifetime, damage and fading), the hero and monsters inside them (coughing, poison, blindness), the scroll of stinking cloud with its position prompt, the sink's stench, the chest trap's gas, the dying nemesis's cloud, the vrock's (ref: src/region.c create_gas_cloud(), make_gas_cloud(), inside_gas_cloud(), expire_gas_cloud(), in_out_region(), m_in_out_region(), run_regions(); src/read.c seffect_stinking_cloud(); src/fountain.c drinksink(); src/trap.c chest_trap(); src/quest.c; src/monmove.c).
10. **The other clouds:** the hezrou's stench, the steam vortex's and fog cloud's vapour trails and the steam vortex's death, poison-gas breath, boiling water's steam, the fumaroles of the Plane of Fire and hot lava levels, level files' gas clouds; then the m25b docs (ref: src/monmove.c m_everyturn_effect(), m_postmove_effect(); src/mon.c; src/zap.c; src/mkmaze.c fumaroles(); src/sp_lev.c gas_cloud).

## Out of scope

Level sounds, the missing foods and kicking trees, kicking boxes, fountains, graves and iron bars, gems and the touchstone, the Oracle's consultations, the hero's name in the game (`Character.name`, still parked for the user), the level-generation leftovers (niches and the like); flame and freeze sphere (DEFERRED in 5.0); pet names at birth and the `dogname`/`pettype` options; monster genders; livelog and `#chronicle`; bones; the role-play options (reroll, blind, deaf, pauper, nudist conducts); punishment; regions other than gas clouds. They stay in ROADMAP.

## Exit criteria

- A Valkyrie with a long sword and a dagger can `x` then `X`, hits with both and trains two-weapon combat; putting on a shield ends it.
- Over a long game her Str, Dex, Con and Wis rise and fall by exercise, with C's messages.
- `#conduct` lists her conducts and achievements, and the end of the game discloses them; `#overview` lists the levels she has seen with their fountains, altars, shops and branches, and her annotations.
- A ring dropped into a sink names itself by its line; kicking a sink can bring a black pudding.
- The Angel is "the Angel of Mitra"; a named pet is called by its name; ^X shows "You are a neutral female human Valkyrie."
- After m25b, a read scroll of stinking cloud puts a cloud where she chooses that blocks sight, poisons and fades; the Eyes of the Overworld show her what is behind walls.
- `pnpm check` is green locally and in CI; replays and the golden test are deterministic, with explained golden updates in steps 2, 3, 5, 7 and 9.

## Testing

- Unit tests: `can_twoweapon()`'s refusals; `exercise()`'s bounds and the `exerchk()` schedule; the conduct counters and the conduct text per state; the overview lines for a built dungeon; the ui's JSON-param grammar (articles, proper names, nesting); the chain lightning row against objects.h (converter test); region spread and expiry.
- Scenario tests, outcome-based with pinned monsters and searched seeds: two-weapon hits with both weapons, and each way it ends; each exerchk message; a vegetarian, atheist or pacifist game broken by its first act; each sink outcome class and every `dosinkring()` line; overview annotations; a named minion and a named pet in messages; a monster and the hero inside a cloud.
- The soak bot and its invariants stay green (the bot does not twoweapon, use sinks or read stinking cloud; the golden moves only where listed).
- Phone check uses wizard mode: `wiz:wish` for weapons, rings, a scroll of stinking cloud and the Eyes; `#levelchange`, `wiz:levelport`, `wiz:map`, `wiz:genesis`.

## Status

Not started. Branch `m25` off the m24 tip after m24b (steps 8-10) lands. An older branch `m25` (3cf20b3, the superseded 2026-11-21 plan) must be renamed or removed first.
