# Kickoff: NetHack TypeScript port, milestone 33

Milestone 33 is **options, the quiver and the missing commands**: the game-side options NetHack keeps in `flags` and `iflags` (autopickup and its family, `paranoid_confirmation`, `safe_pet`, `safe_wait`, the fruit name, the pet options and the rest that change play) as game state with an options sheet and the protocol to carry them; the quiver with `Q`, autoquiver and 5.0's fire assist; counted commands and the `m` move prefix; `#turn`, `#terrain` and `#tip`. Nine steps, one commit each. Read `CLAUDE.md`, `docs/ARCHITECTURE.md` and `DEVIATIONS.md` first, then the plan (`~/.claude/plans/m33.md`).

**Two core changes.** Options become core data with content rules (plan Q1, Q2): a `ModApi.defineOption()` registry, `GameState.options` (only the values set away from the default), `ctx.option()`/`ctx.setOption()`, a zero-time recorded `{ type: 'option' }` action, `CoreQuery.options()` for a generic sheet, and new-game options in the protocol's `new`, `NewGameOptions` and `Replay.options` (the device keeps the player's preferences and sends them with each new game). Counted commands are a core `{ type: 'count'; n; action }` that repeats any action as C's `multi`, with `ctx.multi()` for content (Q5). **`SAVE_VERSION` 13** (step 1); old saves are wiped, not migrated. Everything else is content, ui and app. **Every new `modData.nh` key is registered in `packages/content/src/bonestab.ts`** (`uquiver`, `howLost`, `fruits`).

**What already exists.** The `m` prefix's mechanics (`domove(nopick)` since m29: the bump, no questions, stepping over boulders) reach play only through the giant's "Step over" offer; turn undead exists as a spell and wand but not as `#turn`; the paranoid confirmations, safe_pet, confirm, autoopen and autounlock are hardcoded at 5.0's defaults. Nothing in the scope was already done, so nothing is dropped.

## Scope

1. **The options channel:** `OptionDef` (bool, choice, set, text, int; `when: 'game' | 'new'`), `GameState.options`, the `option` action, `CoreQuery.options()`, `CharacterChoices.options`, protocol `new.options` and `Replay.options`, `SAVE_VERSION` 13; the ui's generic options sheet; the app's game-option preferences on the title's and the in-game Options sheet, and the `O` key (ref: include/optlist.h; src/options.c doset(), initoptions_init()).
2. **Behaviour options at their existing sites:** `autoopen`, `autounlock`, `autodig`, `safe_pet`, `confirm`, `paranoid_confirmation` (every bit at its caller; Confirm asks for a typed "yes"), `pushweapon`, `travel`, `mention_walls`, `mention_decor`, `implicit_uncursed`; every vanilla option registered (ref: include/flag.h ParanoidConfirm(); src/hack.c test_move(), domove(); src/lock.c autokey(); src/dig.c; src/uhitm.c attack_checks(), do_attack(); src/wield.c ready_weapon(); src/cmd.c dotravel(); src/objnam.c doname_base()).
3. **Autopickup:** `autopickup`, `pickup_types`, `pickup_thrown`, `pickup_stolen`, `dropped_nopick`, `pickup_burden`, `pile_limit`, objects' `how_lost`, the `@` toggle (ref: src/pickup.c pickup(), autopick(), autopick_testobj(), lift_object(); src/invent.c look_here(); src/cmd.c dotogglepickup(); src/dothrow.c; src/steal.c; src/do.c).
4. **Fruit and the new-game options:** the fruit name and the fruit chain (names, wishes, eating, bones' `goodfruit()`), `pettype`, `dogname`, `catname`, `horsename`, `pauper`, `nudist` (ref: src/options.c fruitadd(); src/objnam.c; src/mkobj.c; src/eat.c; src/bones.c goodfruit(); src/dog.c makedog(); src/u_init.c; src/insight.c).
5. **The quiver:** `uquiver` at every slot site, `Q` ("Ready"), "(in quiver)" names, starting ammo quivered, the wield, swap and two-weapon rules (ref: src/wield.c setuqwep(), ready_ok(), dowieldquiver(), doquiver_core(), uqwepgone(), ready_weapon(); src/objnam.c; src/u_init.c ini_inv(); src/invent.c; src/steal.c).
6. **Firing as 5.0:** `f` fires the quiver; the polearm and whip; autoquiver; fire assist wielding or swapping to the launcher; "You have no ammunition readied."; the throw command's default (ref: src/dothrow.c ok_to_throw(), autoquiver(), find_launcher(), dofire(), dothrow(), throw_obj()).
7. **Counts, the `m` prefix and safe_wait:** counted commands (`20s`, `5l`, the number pad's `n`), counted moves stopping as `lookaround()` says, the general `m` prefix ("Move into the watchman", "Step there without picking up"), "Are you waiting to get hit?" with "Wait anyway" (ref: src/cmd.c get_count(), rhack(), do_reqmenu(); src/allmain.c moveloop_core(); src/hack.c lookaround(), nomul(), monster_nearby(), domove_bump_mon(); src/do.c cmd_safety_prevention(), donull(); src/detect.c dosearch()).
8. **`#turn` and `#terrain`:** turning undead for Priests and Knights (and the spell for others), the three terrain views as a ui display mode (ref: src/pray.c doturn(); src/cmd.c doterrain(); src/detect.c reveal_terrain()).
9. **`#tip`; the m33 docs:** tipping a container out (floor or carried, into another container as 5.0), the horn of plenty, the bag of tricks, the can of grease; then DEVIATIONS, ROADMAP "From m33" and the closed rows, TESTPLAN "33 options, the quiver and the commands", ARCHITECTURE, PORTMAP (ref: src/pickup.c dotip(), tipcontainer(), tipcontainer_gettarget(), tipcontainer_checks(); src/apply.c).

## Out of scope

`verbose` (always on), autopickup exceptions (a pattern list), the presentation options (`sortloot`, `sortpack`, `lootabc`, `menu_objsyms`, `menustyle`, `lit_corridor`, `dark_room`, `sparkle`, `showexp`, `time`, `tombstone`, `tips`, `goldX`, `cmdassist`, `rest_on_space`), the score list's `end_*`, `m` before other commands (`m,`, `mF`), the wizard's full-map `#terrain` views. They stay in ROADMAP.

## Exit criteria

- With autopickup on and `pickup_types` `$`, walking over gold picks it up and over a dagger does not; her thrown daggers come back to her pack; `@` toggles it.
- The fruit option names slime molds ("kumquat") in names, wishes and bones; `pettype` and `dogname` give a little dog named Rex.
- A Ranger starts with her arrows "(in quiver)"; `f` asks only the direction; an empty quiver with autoquiver on fills itself; ammo without its launcher wielded makes fire assist wield it.
- Count 20 then Search searches 20 turns unless a monster appears; Wait next to a hostile says "Are you waiting to get hit?", "Wait anyway" waits; the `m` prefix bumps a peaceful ("Pardon me, watchman.").
- A Priest's Turn undead scares or destroys undead; Menu > Terrain shows the bare map; Tip spills a chest.
- Every option is reachable from the Options sheet by touch; every new command is an offer or a menu entry.
- `pnpm check` is green locally and in CI; replays and the golden test are deterministic. The golden changes in steps 1, 3 and 6 (and maybe 5, 7 and 9), each proven against the old hash with the change forced off.

## Testing

- Unit tests: core option validation, defaults, set/reset, the refusals, new-game filtering, replay and save round trips; the core count's bounds, interrupts and replay; the ui options sheet and the terrain filter; `autopick_testobj()`'s order; `autoquiver()`'s choice.
- Scenario tests, outcome-based with pinned monsters and searched seeds, one per behaviour named in the scope, each option on and off; bones: `howLost`, `uquiver` and the fruit chain through the strict registry test.
- Phone check uses wizard mode: the title's Game options (autopickup, fruit, pettype, dogname), `wiz:wish` "slime mold", "chest", "horn of plenty"; `wiz:genesis` "jackal", "watchman", "zombie"; a Ranger and a Priest new game.

## Status

**Done** (steps 1-9 on branch `m33`, one commit each). Golden at the start `0af152059634351716e365d8a90f` (742 actions, bot seed 4, 400 turns: the m32 tip); it moved in step 1 (`"options":{}` and `version` 13: `02aced13936ea31b8f35b6c12463`) and step 6 (the bot's fire readies the stack: `108dc422e2c368146b649c2c6308`, 792 actions), and held in steps 2-5 and 7-9 (step 3's `howLost` writes and step 7's safe_wait never reach the final state; the new self offers are left out of the bot's random choice). Phone check in TESTPLAN "33 options, the quiver and the commands"; leftovers in ROADMAP "From m33".
