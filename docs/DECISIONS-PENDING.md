# Decisions pending review

Design decisions the unattended loop (`docs/RUNBOOK.md`) made or parked without the user. **Taken** ones are already built on and can still be reversed; **parked** ones blocked a milestone until the user answers. Remove an entry once reviewed.

## Taken

- **6b2 donations, cancel costs you** (2026-11-03): cancelling the donation amount counts as offering 0, as in NetHack ("You refuse.", -1 alignment if coaligned, a turn passes). Small change in `packages/content/src/chat.ts` if it should be free.
- **m7a Pw and spell state in content modData** (2026-11-03): `modData.nh.pw` and `modData.nh.uspell`, no core component, no save version bump (the 5b+ pattern). Cheap to move into a core component later.
- **m7a monster spell subset** (2026-11-03): all ten clerical spells plus the mage spells psi bolt, cure self, haste self, stun you, weaken you, curse items, aggravation. Disappear, destroy armor, summon nasties, clone wizard and touch of death count as useless (never chosen); our casters never reach them.
- **m7a spells as a content table** (2026-11-03): `SPELL_INFO` plus a switch in cast.ts, not an `ObjectDef.cast` hook; ROADMAP note for the mod platform.
- **m7a wizard helpers** (2026-11-03): `#wizcast` and a raise-only `#wizlevelchange` in step 7, so the phone check can reach casting with a Valkyrie (Pw 2 at start).
- **m7a dismissed direction prompt** (2026-11-03): "The magical energy is released!" and the spell is cast at the hero herself (the port keeps no last direction as C does).
- **m7c level fixups in content** (2026-11-04): map/object details the LevelDef format can't express go in a before/after-fill fixup table keyed by LevelDef id (like C's `fixup_special()`), not new LevelDef fields.
- **m7c `wallifyLevel` core export** (2026-11-04): the one core public-API addition: the existing wall-joining logic exported as a function, because content's Catacombs maze and broken walls run after core's final wall pass. Fallback: a ~100-line copy in content.
- **m7c Mimic of the Mines without mimics** (2026-11-04): the four mimics are left out; the real gems stay.
- **m7c Catacombs undead subset** (2026-11-04): four zombies, four mummies and the ettin mummy; no vampires (the `V` lines are dropped, else they'd become random monsters), level teleporters or zombification.
- **m7c Orcish Town iron bars and boulders** (2026-11-04): `nh:iron_bars` as a content terrain; the 10-19 boulders skipped until 7b (parked) exists.
- **m7c orcs who left** (2026-11-04): only the migrating gang with its gold, gems and rings; no gang names, no booty items.
- **m7c fountain monsters** (2026-11-04): water moccasin and water demon (with the wish) added; the water nymph uses C's "no nymph" outcome.
- **m7c water damage** (2026-11-04): scrolls and spellbooks blank, items rust; no potion dilution.
- **m7c gems in the Mines** (2026-11-04): every gem allowed there, as C's level numbering does.
- **m7c fountains in ordinary rooms** (2026-11-04): rolled now (golden change); sinks, altars and graves stay unrolled.
- **m7c fountain and Luck state** (2026-11-04): fountain state in `modData.nh.fountains`, no save bump; the luckstone bonus worked out from inventory, not stored.

- **m7d all new object defs in step 1** (2026-11-07): the 8 wands, 5 rings, magical breathing and the scroll of teleportation are added at once (one random-stream shift); until its step, a new wand zaps with no effect and a new ring only sets its property.
- **m7d level flags in a content table** (2026-11-07): noteleport, hardfloor, maze and non-diggable areas keyed by LevelDef id, worked out from `Level.def`; no LevelDef/Level fields, nothing saved.
- **m7d no teleport control** (2026-11-07): the ring of teleport control is left out and a blessed scroll of teleportation teleports at random (DEVIATIONS) until a pick-a-position prompt exists (a 7f question).
- **m7d polymorph, invisibility and see invisible later** (2026-11-07): hero/monster/object polymorph, polytraps, the amulets of change and unchanging, invisibility and see invisible go to a later milestone (7f) because they need core perception/prompt contracts.
- **m7d level teleport depth cap** (2026-11-07): a random level teleport in the main dungeon goes no deeper than DL25, the cap holes use.
- **m7d up/down zaps** (2026-11-07): `<`/`>` (and the pad's extra buttons) pick up/down in the zap and spell direction prompts, added with digging.
- **m7d `wiz:wish` makes traps** (2026-11-07): wishing for a trap name in wizard mode makes it at her feet, as C does.
- **m7d `dofiretrap()` without fire traps** (2026-11-07): ported for the magic trap; no fire trap def since C only makes them in Gehennom.
- **m7d warning digits** (2026-11-07): C's warning digits and colours are kept, though warning `0` looks like the boulder `0`.
- **m7d wand of stasis** (2026-11-07): included (in the vendored objects.h, not on the old ROADMAP list); its only effect is in the teleport code.
- **m7d cancellation, stasis and dug-trap state in content** (2026-11-07): `mcan`, stasis and dug-trap ownership in `modData.nh` and `Trap.data`, no save-version bump.

- **m8 end-of-game questions in the UI** (2026-11-07): an optional `ask?` field on the core `'list'` event; the UI asks "Do you want your possessions identified?" etc. (not core prompts, so not in the replay). Additive core type change.
- **m8 identify at game over in state** (2026-11-07): content's `beforeGameOver` hook at priority -1000 identifies her inventory, as C does.
- **m8 which games are recorded** (2026-11-07): every finished game without `wiz`, including `?seed=` games and quits.
- **m8 score in content** (2026-11-07): `u.urexp` and kill counts in `modData.nh`, one golden update in step 3.
- **m8 `#quit`** (2026-11-07): `#quit` plus `GameOver.kind 'quit'` (additive core type).
- **m8 title screen** (2026-11-07): only when there is no save to resume.
- **m8 player name on the device only** (2026-11-07): not in `GameState`.
- **m8 help text** (2026-11-07): from `help.cmd.*` messages and `action.<id>` labels, no ClientApi change.
- **m8 deferred** (2026-11-07): conduct, dungeon overview, genocide lists and game-side options (autopickup) go to ROADMAP.
- **m7e trapped-door spots** (2026-11-07): a transient optional `Level.trappedDoorSpots?: Pos[]` from core levelgen, read and deleted by content on the level's first build (same pattern as the approved `boulderSpots`); never saved. **Approved by the user 2026-11-07** (tested trapped doors on the phone).
- **m7e trapped boxes** (2026-11-07): in content state `modData.nh.otrapped`, not a core item field (as `mcan`).
- **m7e explosions on screen** (2026-11-07): the existing `'ray'` event with `kind: 'explosion'` and cell offsets; no new core event.
- **m7e webs deferred** (2026-11-07): they need giant/cave spiders, which shift every monster roll.
- **m7e shop damage last** (2026-11-07): step 8, only if budget remains, after breaking wands.
- **m7e dig offers** (2026-11-07): "Dig" / "Dig down" offers while carrying a pick, besides `#apply`.
- **m7e breaking wands** (2026-11-07): its own "Break" offer after a yes/no question, not folded into Apply.
- **m7e golden** (2026-11-07): explained golden updates from new offers are accepted rather than filtering offers out of the soak bot.

- **m9 taken defaults** (2026-11-07, all cheap, planner's recommendations, faithful to NetHack 3.7):
  1. One function per damage type in the 3.7 shape (`adtyping.ts`), existing cases moved in step 1.
  2. About 22 real vanilla monster rows through the converter, not test-only defs.
  3. A minimal `nh:statue` object for stoned monsters (holds their inventory); 7f-c adds display, generation, statue traps.
  4. Engulfing without a core change: engulfer on the hero's cell, map hidden via the blindness hook, an `engulfed` status the UI draws as the swallow box.
  5. Hero lycanthropy without transforming; the per-turn change roll waits for 7f.
  6. Sliming deferred (m9 step 8 or 7f).
  7. Incubus/succubus seduction acts as item theft until monsters have genders. **Superseded by m18 step 5** (m18 plan Q7): `doseduce()` is ported whole with SYSOPT_SEDUCE on, and the amorous demon has a gender.
  8. No real-time clock (night, full moon): gremlins never curse; core stays deterministic.
  9. Cockatrice eggs deferred (m9 step 8 or m10).
  10. Level drain records HP/energy gained per level from m9 on, average-gain fallback for older saves.
  11. Stoning before drain and lycanthropy (7f depends on it).
  12. Monster blindness in content state.
  13. A sickness type flag (food poisoning vs illness).

- **m10 taken defaults** (2026-11-07, all cheap, planner's recommendations, faithful to NetHack 3.7):
  1. Add the missing `MonsterSound` names (shriek, cuss, sqawk, neigh, trumpet, imitate, burble) to core in step 1 (additive).
  2. Snakes and spiders made with a level get C's random object but don't hide yet (hiding needs 7f); DEVIATIONS row.
  3. Mimics, piercers, black light and stalker wait for 7f.
  4. Unicorns deferred to a "unicorns and the unicorn horn" milestone.
  5. Human, elf, giant and ettin rows added as corpse targets for zombies and mummies.
  6. Port monster HP regeneration (missing today) in step 4; moves the golden.
  7. No globs for gray ooze and brown pudding yet; DEVIATIONS row.
  8. Tengu corpses give a real teleport-control intrinsic that does nothing until 7f, keeping C's draws.
  9. Purple worms attack shriekers only if monster-vs-monster targeting exists; otherwise DEVIATIONS.
  10. Batches: 1 early animals/humanoids, 2 spiders and webs, 3 blobs/jellies/vortices/spheres/elementals, 4 undead/imps/regeneration/teleporters, 5 armed humanoids/trolls/eaters; cut 5 first, then step 3's elementals.
  11. Port the dog/cat eating penalty with cannibalism in step 4.

## Approved

- **m7b boulders and Sokoban: four core contract questions** (2026-11-04, approved by the user 2026-11-06: all four recommendations taken). The plan (`~/.claude/plans/m7b-sokoban.md`, `docs/kickoff-m7b.md`, 8 steps: 7b1 boulders/pits/scroll of earth, 7b2 Oracle + Sokoban) needs these core changes, each marked costly to undo by the planner:
  1. Boulder core contract: a `'rock'` object class, `ObjectDef.boulder?: true` (blocks sight, shown on top of a pile), and an optional blocked-cell set for `computeVisible`.
  2. Dungeon contract for chained up-branches: `DungeonEntryDef.chain`/`dir`, `DungeonDef.entry`, layout `entry` and `branches[].dir`, `LevelDef.stairs.branch`. All optional, no save-version bump.
  3. Sokoban rules flag: `LevelDef.flags.sokoban/premapped` plus a live `Level.sokoban?: true` that content clears when the level is solved (no noteleport/hardfloor flags yet).
  4. Corridor boulders from core levelgen: a transient `Level.boulderSpots?: Pos[]` that content turns into boulders on level creation and then deletes (alternatives: a general request list, or keep skipping C's `rn2(50)` corridor boulder roll).
  Also from the planner: Sokoban's entrance is on the level below the Oracle (not above), so a minimal Oracle level comes with it.

## Approved by the user (m8)

- **m8 high-score storage format** (2026-11-07): the user approved the planner's recommendation as written. localStorage key `nh.topten` holding `{format:'nh-ts-topten', version:1, entries}`, top 100, each entry the rendered English line plus seed, date and app version. Unblocks m8 step 4.
  - Entry shape (step 4, fdeec33): each entry stores the end's parts as rendered (the `EndSummary` fields) plus seed, date and app version; `entryText()` joins them for display. **Kept by the user 2026-11-07.**

## Approved by the user (7f)

- **7f core contracts** (2026-11-07, **approved by the user 2026-11-08: D1, D3, D5 and D6 as recommended**). Plan: `~/.claude/plans/m7f.md` (summary at the top; ~16 steps, ~4.8M).
  - **D1 position prompt:** new `Prompt.kind: 'position'` (optional `start`, `valid`), answered `{x, y}` or null; UI reuses the getpos cursor, on a phone tap moves and a second tap picks. In replays, UI hosts and the soak bot.
  - **D3 remembered `I`:** a `monsterMemory` entry that is not a MonsterDef id becomes a marker; kept on visible cells, so `ViewCell.m` may appear on visible cells. In saves; renderer meaning changes.
  - **D5 polymorphed hero:** the hero keeps the role def; the form lives in content (`modData.nh.upoly`), no `player.form` in core. In saves.
  - **D6 hero HP while polymorphed:** the form's HP goes into `c.hp`, her own is parked in `upoly`, so damage paths stay as they are. In saves.
  - Cheap ones (D2, D4, D7-D11) and seven small open questions (jumping, cloak of invisibility, centaurs, stone-to-flesh meat, statue colour, polymorph scope cuts, two-run split): take the plan's recommendations, faithful to NetHack (user guidance 2026-11-07), unless the user says otherwise.

## Taken (m11 objects batch, 2026-11-08)

The planner marked all ten questions cheap to change later; the loop took each recommendation (`~/.claude/plans/m11.md`, Open questions):

1. The 8-step subset; if the budget runs short, drop step 4 (armor II) first, then chain lightning and the helm of opposite alignment.
2. Peak attributes (AMAX) in `modData.nh.amax`, not a core field.
3. Genocide state in `modData.nh.genocided` (sorted ids), checked in content's makemon; mods' monsters genocidable through G_GENO; no extinction.
4. Blessed levitation ended at will: `modData.nh.levAtWill` and a check on `>`.
5. A minimal `#sit` in step 5 (a "Sit" self offer: swallowed, levitating, traps, floor, laying eggs); thrones come with m12.
6. Real polearms and weapons replace the monster-gear stand-ins; the fallbacks stay.
7. Lances without jousting (no steeds).
8. Blessed monster detection acts as uncursed until the timed Detect_monsters property exists.
9. The golden moves in every step, each verified by filtering the step's defs; the bot seed is re-picked if needed.
10. Death by genocide: `'genocided'` in content's `How`; core's `GameOver.kind` stays `'died'` (no score or save format change).

## Taken (m12 special rooms, 2026-11-09)

The planner marked all thirteen questions cheap to change later; the loop took each recommendation (`~/.claude/plans/m12.md`, Open questions):

1. The 7-step cut; if the budget runs short, drop steps 6-7 (vaults and the guard) together first, then step 4's wall-walking.
2. Vaults placed by core's level generator, handed to content through two temporary `Level` fields (consumed and deleted, never saved), like `boulderSpots`. Additive core change, explained in `ARCHITECTURE.md` by step 6.
3. The vault guard's question as a text prompt raised at end of turn; if the engine misbehaves, the step stops and reports instead of changing core.
4. `mk_tt_object()` without a high-score file or player monsters: the roll is drawn, an unnamed human corpse or statue is made.
5. Morgue graves: the roll is drawn, nothing is made; ordinary-room graves are not rolled.
6. Wall-walking for every monster flagged for it (ghosts now, xorns later), in step 4.
7. Wizard aids: 3.7's terrain wish plus a `wiz:mkroom` action (not in NetHack; makes each step phone-checkable).
8. Room kind ids `nh:court`, `nh:leprechaun_hall`, `nh:beehive`, `nh:morgue`, `nh:barracks`, `nh:cockatrice_nest`, `nh:anthole`, `nh:swamp`, `nh:vault`.
9. The whole `makelevel()` room chain in step 1 (unbuilt kinds draw their roll and make nothing), so later steps don't shift deep-level streams.
10. No Fort Ludios portal (no roll) and no "ad aerarium" engraving.
11. A looted throne as a per-cell flag in `modData`, like the fountain flags.
12. The altar and sink rolls in ordinary rooms added in step 5 (moves the golden once).
13. No wizard-mode branches in content (the wizard-only throne prompts and `pick_room()`'s shortcut are skipped).

## Taken (m13 monster batch 2, 2026-11-09)

The planner marked all fourteen questions cheap to change later; the loop took each recommendation (`~/.claude/plans/m13.md`, Open questions):

1. The 8-step cut (leaving out vampires, incubi, shapeshifters, dragons, beholder, displacer beast, genetic engineer, master/arch-lich, Gehennom rows, angels, Kops, never-generated specials, the hero hiding or mimicking as a form, golem drop objects); if the budget runs short drop step 7 (figurines) first, then step 5 (long worms), then step 6's polypiling.
2. Hiding through the existing perception `hides` hook plus a content "undetected" flag; no core change.
3. Mimic disguises through `shownAs`, with an additive core fix: monster memory records what was shown, and an optional `marker` flag on appearances for the remembered `I` (no save-format change; also keeps hallucinated monsters from being remembered as their true kind). The position prompt's monster list still includes a disguised mimic (logged deviation).
4. Long worm tails as content entities with a tail-to-worm lookup; no core multi-cell monsters.
5. `LevelContent.appearAs` as an additive core field, like `montype`/`historic`.
6. Golem drops the port has no object for (leash, saddle, grappling hook, boomerang, iron chain): the rolls are drawn, nothing is made.
7. Figurines at their real probability 25; the golden change is accepted (verified with prob 0).
8. Door mimics rolled in content's trapped-door hook (draws later in the level stream, difficulty 9+).
9. `'mumble'` added to core `MonsterSound`.
10. Vampires and minor demons stay out (`morguemon()`'s branches keep finding nothing).
11. `set_mimic_sym()` makes and removes a throwaway object so the random draws match.
12. Snakes and spiders made with a level object hide under it.
13. A display-only grave appearance for grave mimics (no grave terrain).
14. Master lich and arch-lich left out; lich, demilich and the Nazgul come in.

## Taken (m14 monster item use, 2026-11-09)

The planner marked all ten questions cheap to change later; the loop took each recommendation (`~/.claude/plans/m14.md`, Open questions):

1. The port subset: horns, camera, tins, potion of oil, globs, ladders, the potion ghost and djinni, Ki-rin, Pestilence, Vlad and the Wizard's special cases, and monsters carrying the Amulet stay out; the bag stays in. Drop order if the budget runs short: step 6's life saving, step 5's bag and bullwhip, step 4's vapors from boiled and forced potions.
2. Item acquisition (`rnd_*_item()`) last, in step 7, so the golden moves there (and maybe in step 1).
3. Monster choices are not saved; three new optional `modData` tables (`mwandexp`, `mseenres`, `migrVia`); no save-format change.
4. `m_seenres()`/`monstseesu()` ported in step 3 (monsters stop zapping fire at a fire-resistant hero).
5. Monsters fleeing by stairs arrive on the matching stairs; DL1's up stairs remove them for good.
6. The `find_offensive()` hook is a `mattacku()` wrapper in `monmove.ts` (import cycle otherwise), same callers as NetHack.
7. The hero's thrown potions now break (closes an existing deviation).
8. Monster life saving in `mondead()` with an audit of callers.
9. Pets use items as NetHack's `dochug()` lets them.
10. No horn or camera rows (ROADMAP).

## Approved by the user (m15 deeper dungeon, 2026-11-15)

The m15 planner (`~/.claude/plans/m15.md`, kickoff `docs/kickoff-m15.md`; 9 steps, ~2.7M) marked seven questions **costly to undo**; the user took every recommendation on 2026-11-15:

1. **Liquids as one core terrain flag**, `TerrainDef.liquid: 'water' | 'lava'`, read by core in four places (no traps on it, no hero arrival on it, objects/traps in it hidden, travel avoids it); everything else (drowning, swimming, monsters in water) in content.
2. **Nine required `LevelTerrain` keys** (pool, moat, water, lava, lavawall, ice, iron bars, drawbridge up/down) with map characters `P } W L Z I C \ F`, and wall-joining that treats water walls, lava walls and iron bars as walls, as C does.
4. **Teleport regions as a core `LevelDef` field** honoured by the engine's random arrival (Medusa, the Castle, a big room, Mines' End's minend-2).
5. **A `replace` terrain edit in `LevelDef`** rather than level fixups.
6. **Core maze inits** (`maze`, `mazegrid`, `walkfrom()` moved into core) and `DungeonDef.mazeFiller` for the mazes below Medusa (first to drop if short; the alternative is ordinary levels there, logged in DEVIATIONS).
7. **The main dungeon gets its bottom**: 25-29 levels with the big room, Medusa and the Castle placed; the rogue level, Quest portal, Fort Ludios, Vlad's Tower and the Planes stay out. Old saves keep their endless dungeon.
8. **Where the Castle's trap doors lead** (taken as the planner wrote it: (a) if steps 4 and 9 have room, else (b)): (a) a Gehennom stub of C's size entered from the Castle by a branch with no stairs on the Castle end (new core `DungeonEntryDef.stairs: 'child'`), plain maze levels, the Valley and the rest in ROADMAP; or (b) they become falling rock traps as on any bottom level today, and the Castle ends the game for now. Planner: (a) if there is room, else (b).

The cheap ones are taken with the approval: drawbridges as content (terrains + `modData`), a "Really step into the water?" yes/no prompt instead of the `m` prefix, no limited underwater view, "Improvise?" for every instrument then the passtune prompt, whole eel and dragon classes plus the 18 dragon scales via the converter, all 13 big rooms, ice in this milestone.

## Taken (m16 engravings and Elbereth, 2026-11-15)

The m16 planner (`~/.claude/plans/m16.md`, kickoff `docs/kickoff-m16.md`; 7 steps, ~2.1M) marked all twelve questions cheap to change later; the loop took each recommendation:

1. Engravings are content state (`modData.nh.engr[levelId][cellIndex]`, owned by `engr.ts`), not a core `Level` field; no save-format or mod-contract change.
2. **For the user to review:** no engraving symbol on the map and no farlook text this milestone (showing it needs a core view channel, which would be costly); engravings are read on arrival and with `:`. Listed in ROADMAP.
3. A new `:` "Look here" self action (dolook()), always offered.
4. Engraving texts are literal strings in the state; the rumors, engrave and epitaph files are copied into content as data; the surrounding sentences are message keys.
5. Random lines: one `rn2(lines)` per pick instead of C's byte seek (both uniform).
6. No magic markers or towels (left to m19 tools).
7. Elbereth follows 5.0 (= 3.7): the hero must stand on it, level-made ones guard objects, the immune kinds, not in Gehennom, attacking from it erases it.
8. `setmangry()` gets C's `viaAttack` argument, every caller checked against C.
9. Engraving with a wand of wishing asks the wish and then goes on, as C (fallback: end the engraving after the wish, DEVIATIONS).
10. Graves are the last, droppable step (no burial, no bell, no digging up).
11. The vault's "ad aerarium" wipe rolls happen after core's level build (DEVIATIONS).
12. No literate conduct, no Wis exercise if the port has none, no re-read on restore.

## Taken (m17 Gehennom, 2026-11-15)

The m17 planner (`~/.claude/plans/m17.md`, kickoff `docs/kickoff-m17.md`; 8 steps, ~2.4M) marked all seventeen questions cheap to change later; the loop took each recommendation:

1. All eleven Gehennom specials are placed in step 1 (dungeon.lua's order) and built as the filler until their own step swaps in the LevelDef; the new-game draws move only in step 1.
2. A new optional core field `SpecialLevelDef.chain` (read only when the layout is rolled) lets the tower levels count from wizard1.
3. A variant is drawn only when a level has two or more variants (the Oracle and the Castle draw one needlessly today); fixed in step 1.
4. The Sanctum is placed but never built; holes, trap doors and level teleports stop above it ("Sorry..."); wizard-mode levelport reaches its stand-in.
5. The vibrating square without the invocation.
6. hellfill built by content over two newly exported core maze builders, not seven filler variants.
7. 5.0's level temperature messages replace the stub's 3.6 "It is hot here.  You smell smoke..." line.
8. The Valley's corpses use 13 player-monster rows (never random, never polymorph forms); human corpses as the fallback if an id clashes.
9. Vampires wait for m18; the scripts' vampires are random monsters until then.
10. Orcus Town's magic marker or lamp (m19) draws its coin and makes nothing; the Book of the Dead arrives in step 8.
11. Covetous monsters without the Amulet or the invocation; no harassment after the Wizard dies.
12. Ladders and magic portals as content terrain and a trap, arriving at a fixed spot through a widened core `goToLevel(to, Pos)`; no core multi-stairs lists.
13. A partial port of the Wizard's Tower boundary rule.
14. Orcus's high altar as content state; shops whose keeper is removed.
15. Shades come with Orcus Town and are dropped with it.
16. The demon court; covetous monsters ignore no-teleport levels.
17. Fire traps among random traps on every special level, as NetHack (may move the golden; verified by a switch).

## Taken (m18 monster batch 3, 2026-11-15)

The m18 planner (`~/.claude/plans/m18.md`, kickoff `docs/kickoff-m18.md`; 7 steps, ~2.45M) marked all fourteen questions cheap to change later; the loop took each recommendation:

1. The cut and drop order: step 7 (Angels and minions), then step 5's four stragglers, then step 5, then step 3. The beholder and the vampire mage are compiled out of 5.0, so neither is ported (ROADMAP corrected).
2. Birth counts and the extinct list live in `modData.nh` with no save version bump; older saves start their counts at zero and keep the old "unique alive or died" test as a fallback.
3. Shapeshifters through a content `cham` table (the true kind), born shifted as C does; no core change.
4. Monster gender is drawn only for the amorous demon (a sparse table), not C's coin flip for every monster, which would move every random stream.
5. The succubus is shown through the existing `shownAs` perception on the one row `nh:incubus`.
6. `adj_erinys()` (erinyes strengthened by alignment abuse) is left out: it would need per-monster def overrides in core.
7. **For the user to note:** `doseduce()` is ported whole with seduction on (5.0's default), replacing m9 decision 7 (seduction as theft).
8. The grown-up table (`eggstate.ts`) is fixed to the port's row ids (it uses C's enum names today, so leaders, nobles and lords never grow up); may move the golden.
9. The ring of protection from shape changers and the cream pie at C's probabilities (moves the golden in steps 3 and 6).
10. Angels' artifact roll is drawn but the weapon stays plain (no artifacts).
11. The doppelganger's top-ten lookup always takes C's no-entry branch (no record file).
12. Mines' End variant 3's two vampires are restored, and the scripts' vampire and Angel spots are filled by class or id.
13. `#wipe` is a new action (the creamed face).
14. Core `MonsterSound` gains `'vampire'` and `'arrest'` (additive).

## Taken (m19 tools and potions, 2026-11-15)

Planner's recommendations, all marked cheap to change later (plan `~/.claude/plans/m19.md`, kickoff `docs/kickoff-m19.md`):

- **m19 port subset**: the bell, invocation items, camera, mirror, crystal ball, lenses, saddle, leash, stethoscope, grease, grappling hook, ice box, bag of tricks and sinks stay in ROADMAP.
- **m19 diluted potions in `erosion.e1`** (C's `#define odiluted oeroded`), no new core `diluted` field.
- **m19 all new object rows in step 1** (15 tools, tin, potion of oil): one golden move instead of five.
- **m19 Glib in step 8**, first to drop if the budget runs short.
- **m19 drum of earthquake in** (`do_earthquake()`/`do_pit()`); the leather drum's Deafness out.
- **m19 `#dip` UI**: C's yes/no for a fountain or pool first, then a potion menu; "Dip into" offered on potions too.
- **m19 `#rub` as its own action** (M-r), wielding the lamp first as C does; royal jelly on eggs included; gray stones out.
- **m19 markers follow 5.0's `dowrite()`**: writing by label only for seen labels, the Luck roll for unknown types (non-Wizard 15), names matched against object and called names, not the wish parser.
- **m19 bottle occupants**: 5.0's 1 in (13 + 2 x births), rolled only for milky or smoky potions.
- **m19 wished-for magic lamp** becomes an oil lamp outside wizard mode; wizard mode keeps the djinni.

## Approved by the user (m20 artifacts, 2026-11-16)

m20 is not started yet (plan `~/.claude/plans/m20.md`, kickoff text `~/.claude/plans/m20-kickoff.md`, 8 steps). The user took both recommendations below on 2026-11-16, so m20 can run as planned with its 9 cheap recommendations taken.

- **m20 Q1, object names and artifact identity in core**: two optional `ItemComponent` fields (`name?: string`, `artifact?: DefId`), plain data, no save version bump. Alternative: content side tables `modData.nh.oname[id]`/`oartifact[id]` (lazy pruning, copying at every copy site, a lookup on every hit). **Approved: the core fields.**
- **m20 Q3, artifact existence and discovery state**: `modData.nh.arti` (`exist: Record<artifactId, {origin; found?}>`, `disco: artifactId[]`), stored rather than derived because C's `artiexist` outlives a destroyed artifact. Alternative: a core `GameState.artifacts`. **Approved: `modData.nh.arti`.**
- Also worth a look: the hero is always a neutral Valkyrie until m22, so her first gift is always Mjollnir; `#offer` (sacrifice) does not exist yet and becomes m20 step 7; Angels stay out (Q10).

## Approved by the user (m21 step 6, Rogue level look and doorways, 2026-11-16)

m21 steps 1-5 are done (branch `m21`). Step 6, the only core change, was parked; the user took both recommendations on 2026-11-16, so it can run. Until it does, the Rogue level draws like any other level and its doorways allow diagonal moves (DEVIATIONS).

- **m21 Q1, the Rogue look across the view boundary**: a core `SymsetDef` registered by mods, `LevelDef.symset`, core resolving the snapshot legend through it, and `ViewSnapshot.symset` naming it, so renderers need no change. Alternatives: each renderer owns a Rogue table keyed by `ViewSnapshot.symset` plus object classes in the legend, or no display change. **Approved: the core symset registered by mods** (user: "the rogue level is sort of a mod", so the Rogue look is a symset a mod registers, the vanilla mod for now).
- **m21 Q2, no diagonal moves through Rogue doorways**: `LevelDef.doorwaysBlockDiagonal` read by core `cellRules()`, so the hero, travel and monsters agree. Alternative: content-only checks for the hero and monsters, with travel left as it is. **Approved: the core flag.**

## Taken (m21 Fort Ludios and the Rogue level, 2026-11-16)

Planner's cheap recommendations (plan `~/.claude/plans/m21.md`, kickoff `docs/kickoff-m21.md`); step 6 and its Q1/Q2 are parked above.

- **m21 Q3 client glyph overrides**: render-ascii applies `setGlyph()` overrides only when the snapshot has no symset (moot until step 6).
- **m21 Q4 Ludios's portal branch**: no core change: a `stairs: 'child'` branch whose rolled level gives the draws and depth, the real portal level in `modData.nh.knox`, knox's fixup turning its branch stairs into the return portal.
- **m21 Q5 Rogue level builder**: content: a stone LevelDef plus a fixup running makeroguerooms()/makerogueghost()/sort_rooms()/generate_stairs() in C's order.
- **m21 Q6 other map sizes**: the 3x3 sections scaled to the map (exact at 80x21), ordinary rooms below a minimum size.
- **m21 Q7 `rogue_vision()`** not ported (ordinary vision).
- **m21 Q8 remembered dark floor** on the Rogue level not blanked.
- **m21 Q9 the tribute ghost** unnamed (the name rolls drawn) until monsters have names.
- **m21 Q10 wizard mode and the Ludios portal**: the 1-in-3 roll drawn anyway; its result ignored in wizard mode.
- **m21 Q11 monster-generation exclusions** for Ludios as `MadeLevelFlags.mongenExclude`; Sokoban keeps its stand-in.
- **m21 Q12 "Fort Ludios" on the status line** through a content status field `place` the ui prints instead of `Dlvl:N`.
- **m21 Q13 Ludios made before its portal** (wizard levelport): no return portal until a vault gets the main-side portal, then added to the made level.

## Approved by the user (m22b roles and races: core defs and character creation, 2026-11-16)

m22 (plan `~/.claude/plans/m22.md`, kickoff `docs/kickoff-m22.md`) is split: m22a (steps 1-7) is content only with a test-only role override (`modData.nh.urole`/`urace`, Q12); steps 1-4 are done, 5-7 not run. m22b (steps 8-10: core role and race defs, the character on the hero, new-game options, the save version bump, the character menus, a soak over every role) was parked on four costly questions; the user answered them on 2026-11-16:

- **m22 Q1, character creation flow** (**approved as recommended**): the app asks before the game exists; the worker's `new` message carries a concrete character; core stores it on the hero before the new-game hooks; the replay records it; the menus get their data from a new worker `choices` request answered from the registry.
- **m22 Q2, role ids and the hero's def** (**approved as recommended**, but no old-save migration: see Q5): def ids are global and 11 of the 13 role names are already player-monster ids (`nh:wizard`, `nh:healer`, ...). Rename every role to `nh:role_<key>` (the Valkyrie too), keep the hero's def as the role id, migrate old saves through `RoleDef.formerIds`, add the missing valkyrie monster row. Alternatives in the plan: keep `nh:valkyrie`, per-kind id spaces, a single `nh:hero` role.
- **m22 Q3, core defs vs content tables** (**approved as recommended**): `RoleDef` gains only allowed races/genders/alignments, a menu order, the female name and former ids; a new minimal `RaceDef`; the hero stores starting role, race, gender and alignment; every mechanic (kits, skills, attributes, spells, gods) stays in content tables.
- **m22 Q5, existing Valkyrie-only saves** (**user: wipe them**, saves are only used for tests): bump the save version and drop older saves instead of migrating them; no `RoleDef.formerIds` migration is needed for saves. Old replays and test fixtures are regenerated rather than read with a default character.

## Taken (m22a roles and races, content only, 2026-11-16)

- **m22 Q4 skills state** unchanged; Master and Grand Master levels added.
- **m22 Q6 default character** (tests, golden, old replays): the first registered role and its first race, gender and alignment, with the Valkyrie (human, female, neutral) first, so today's hero stays the default.
- **m22 Q7 random picks** resolved by the app; core only receives concrete choices (DEVIATIONS: C draws them on the game RNG). Only matters once m22b runs.
- **m22 Q8 welcome and status**: the welcome event gains race, gender and alignment params; rank title and alignment are content status fields.
- **m22 Q9 starting-inventory order**: the port's place (before the first level), 5.0's order inside it.
- **m22 Q10 the eight missing kit objects** (stethoscope, expensive camera, leash, saddle, bell, fortune cookie, orange, pancake) added with their uses; the leash without dragging, the saddle without riding.
- **m22 Q11 out of scope**: riding, two-weapon combat, pauper/nudist/reroll, pet names, the quest fix-ups, the player's name in state.
- **m22 Q12 the m22a test override** `modData.nh.urole`/`urace` (no app save can contain it before m22b).
- **m22 Q13 persisting choices** as device options `role`/`race`/`gender`/`align` and URL params with NetHack's file codes (m22b).

## Taken (m23 the Amulet and the endgame, 2026-11-18)

Plan `~/.claude/plans/m23.md` (m23a steps 1-6 the Amulet, m23b steps 7-10 the Planes). The planner marked every question cheap; all taken as recommended. Q3 is a small core type addition, taken by the orchestrator (user away, 2026-11-18: "I leave it up to you").

- **Q1 the Bell before the quest:** only a wizard-mode wish makes the Bell of Opening until m24 (a normal wish gives an ordinary bell, as NetHack); no stand-in placement. In normal play the invocation, Sanctum, Amulet and Planes are reachable only once m24 exists.
- **Q2 the Planes' branch, no core change:** `stairs: 'child'`, DL1's up stairs lead to the endgame with the Amulet, each Plane's setup removes the stairs core makes (Fort Ludios's workaround).
- **Q3 core `LevelContent.align?` and `waiting?`** (optional fields content interprets, like `asleep`/`appearAs`); `SAVE_VERSION` 9 -> 10 in step 2 with the new dungeons (old saves wiped, the user's rule). Fallback: make those monsters in the levels' setup code.
- **Q4 ascension as a content end** (`endHow` 'ascended' under core's existing 'escaped' kind), no new core `GameOver.kind`.
- **Q5 high altars** as a content table keyed by LevelDef id, not a core field.
- **Q6 both new dungeons (`nh:vlad`, `nh:planes`) in step 2:** one golden move, one save bump.
- **Q7 the Amulet, Bell, Candelabrum and Book counted from inventory**, not stored flags.
- **Q8 Water/Air bubbles as content state** (`modData.nh.bubbles`) moved by the `endOfTurn` hook; no core support.
- **Q9 interim if m23b never runs:** climbing out of DL1 with the Amulet ends the game as an escape "with the Amulet".
- **Q10 tower1's vampire lady and named vampires** become plain vampire lords (no monster genders or names).
- **Q11 left out:** the Plane of Fire's fumaroles and the steam vortex's cloud (no gas-cloud regions), the tutorial, bones, achievements; `do_storms()` only if cheap.
- **Step 7 core `LevelTerrain.air`** (`nh:air`, map character `A`) and core `randomSpot()` accepting air as C's `bad_location()` does, so a level of open air (the Plane of Air, Water's stand-in) has cells to arrive on; additive, no save bump (ARCHITECTURE "Open air"). Not foreseen by the plan: taken by step 7's agent, accepted by the orchestrator while the user was away (2026-11-19).
- **Step 9 core `MonsterSound` gains `'rider'`** (MS_RIDER: the Riders' "Who do you think you are, War?" and Death's lines), one more member of the sound union as every earlier sound came (additive, ARCHITECTURE's sound list; no save bump). Not foreseen by the plan: taken by step 9's agent, accepted by the orchestrator while the user was away (2026-11-19).

## Taken (m24 the quest, 2026-11-19)

Plan `~/.claude/plans/m24.md` (m24a steps 1-6: framework and the Valkyrie's quest; m24b steps 7-10: the other twelve roles, three per step). The planner marked every question cheap; all taken as recommended by the orchestrator while the user was away (2026-11-18: "I leave it up to you"). Q1-Q4 are small additive core changes (mod contract): review them first.

- **Q1 core `SpecialLevelDef.roleVariants` and `DungeonDef.roleFiller`** for role-dependent levels. Fallback: a content stand-in level rebuilding itself with core's `buildLevel()`.
- **Q2 core `stairs: 'portal'` branch type** (no stairs at either end, depth kept, as NetHack's portals); Fort Ludios switches to it, so its depth becomes NetHack's 18-21. Fallback: the Ludios pattern (quest one level too deep).
- **Q3 core `goToLevel(to, { trap })`** to arrive on the made level's portal (Samurai and Ranger home portals). Fallback: random arrival, then a move onto the portal.
- **Q4 `MonsterSound` gains 'leader', 'nemesis', 'guardian'.**
- **Q5 quest texts generated** from dat/quest.lua (`pnpm convert:quest`, `quest.<code>.<msgid>` keys, `%` codes as params, four generic ui modifiers `|C`, `|s`, `|S`, `|t`).
- **Q6 delivery:** short texts as messages; long texts as a list event plus the synopsis in the message log.
- **Q7 the Bell is on the nemesis**, as NetHack; the leader does not give it on return (only the "no Bell" line).
- **Q8 quest state** as optional content fields in `modData.nh.quest`; `questart` derived from inventory.
- **Q9 role_init()'s row changes** as content checks at each site, not mutated monster defs.
- **Q10 during the milestone**, roles without their levels get no quest portal (the branch is still rolled for everyone).
- **Q11 keep NetHack's new-game gender draws** for the three nemeses with no gender (Arc/Cav/Wiz games only).
- **Q12 left out:** the legacy intro, livelog/achievements, #overview, bones, the dying nemesis's gas cloud, talking artifacts, the Eyes' x-ray vision, monster genders and names, Deafness branches.
- **Q13 two golden moves** (steps 2 and 3) and one save bump (`SAVE_VERSION` 11 in step 3; old saves wiped).
- **Q14 the m24a/m24b split** with three roles per step; drop order 10, 9, 8, 7, then the crystal ball's failure effects.

## Approved by the user (m25, 2026-11-29)

The m25 plan was replanned on 2026-11-29 to the user's "breadth leftovers" choice (plan `~/.claude/plans/m25.md`: two-weapon combat, exercise, conducts, sinks, the overview, monster names, chain lightning, core overlays/X-ray, gas clouds); the 2026-11-21 plan's other themes (sounds, foods and trees, kicking boxes, gems, the Oracle) go back to ROADMAP.

- **The hero's name in core** (formerly parked Q3): `Character.name?: string` (C's `plname`) from a device option, in the protocol, the replay header and the save (`SAVE_VERSION` bump, old saves wiped); shown where C uses `plname`. Step 3b.
- **Core `PerceptionDef.overlays` and `PerceptionDef.xray`** (new plan Q1): optional hooks for visible, sight-blocking regions (gas clouds) and the X-ray range; additive, no saved state. Steps 8-10.

## Taken (m25 breadth, 2026-11-29)

All cheap, as the planner recommended: monster names as a JSON message in a string param decoded by the ui (Q2); given names in `modData.nh.mname` (Q3); the overview's feature counts from map memory, `modData.nh.mapseen` (Q4); conducts and achievements in `modData.nh` (Q5); `SAVE_VERSION` 12 with conducts (Q6); two-weapon mode as content state (Q7); exercise as designed on 2026-11-21 (Q8); gas clouds as content records with display through Q1 (Q9); the m25a/m25b split (Q10); the superseded themes back to ROADMAP (Q11).

## Taken (m25 superseded plan, 2026-11-21; Q1, Q5 and Q9 carried over)

- **Q1 exercise counters** in content `modData.nh` (no save-version bump).
- **Q2 `dosounds()` room flags** from the level's room types; fountain and sink counts kept per level and updated where that terrain changes, rather than a per-turn map scan.
- **Q4 minefill's either/or monster** ("h" or "G") as a **content fix-up draw**, the planner's cheap fallback, instead of a core LevelDef either/or entry (the level format is the mod contract: that stays for the user / the mod-platform milestone).
- **Q5 the ring a sink keeps** 1 time in 5 is simply gone (no buried objects); DEVIATIONS.
- **Q6 the Oracle's texts** copied by hand into `oracletxt.ts` like the rumors, no converter target.
- **Q7 shopkeepers' gem offers** ported whole, including identifying a gem by a low offer.
- **Q8 the slime mold keeps its default name** (no fruit option).
- **Q9 exercise call sites** step 1 does not reach go to ROADMAP, listed by file.

## Taken (m26 more breadth, 2026-11-29)

Plan `~/.claude/plans/m26.md` (the user chose "More breadth" for after m25). All questions cheap, taken as recommended: Oracle state in `modData.nh.oracle`, #chat only (Q1); Oracle texts as English data in `oracletxt.ts`, a `list` event, the minor rumor as a literal param (Q2); fountain/sink counts scanned once then kept by a `setFeatureTerrain()` helper with a soak invariant (Q3); gem colours as `state.appearances` entries plus three gem appearance defs, no core change (Q4); niches made by content at the start of the random-level fill (Q5); `mineralize()` included, objects may lie on stone (one soak invariant relaxed), the buried third discarded (Q6); `dig_up_grave()` without buried objects, a random player monster's corpse (Q7); tree looted bits in `modData.nh.trees` (Q8); no `SAVE_VERSION` bump (Q9); the step and drop order as planned (Q10).

## Taken (m27 themed rooms, 2026-11-30)

Plan `~/.claude/plans/m27.md` (7 steps). Every question taken as the planner recommended, the costly ones by the orchestrator while the user was away (2026-11-30: "take & log"). **Review Q1, Q2, Q3 and Q8 first** (core interface).

- **Q1 (costly) themes as a core hook:** `ThemeRoomsDef` registered with `defineThemeRooms()`, named by `DungeonDef.themeRooms`, called once per room pass with a `ThemeGen` mirroring `des.*`; not a JSON format or LevelDefs (room sizes and contents depend on draws and the room just made). A later data format can sit on the same `ThemeGen`.
- **Q2 (costly) irregular rooms as `Room.cells`** (sorted floor cells), read only through core's room helpers plus `roomCells()`.
- **Q3 (costly, additive) room fields** `themed?: true`, `joined?: false`, and `filled: false` meaning "no normal contents" on untyped rooms.
- **Q4** a fill's monsters/objects/traps made by a content `newLevel` hook via a transient `Level.themeFills`; geometry and selection draws keep C's order in core.
- **Q5** buried treasure and buried zombies in the pool, their objects made for the draws and discarded until m30's burial.
- **Q6** the temple of the gods' `align` shuffled per fill.
- **Q7** arboreal secret doors as content terrain `nh:sdoor_tree`.
- **Q8 (costly by rule, additive) `Level.arrivalExclusions`** for the water vault, checked by core's random arrival (C's `is_exclusion_zone()`).
- **Q9** `mindiff`/`maxdiff` from the level difficulty. **Q10** `wiz:themerm` in `modData.nh.themerm`. **Q11** no `SAVE_VERSION` bump. **Q12** unported themes gated out until their step. **Q13** shaped rooms out of special rooms until step 6. **Q14** step and drop order as planned.
- **Core interface of the perf commit c5f2fb5 (the step's entity index)**, taken by the orchestrator while the user was away (2026-11-30): new core exports `entitiesAt`, `floorItemsOn`, `creaturesOn`, `heldBy`, `insideOf` (derived lookups, ascending ids, never in the state; no save change), `reindex(state, e)` and `setEntityIndexCheck(on)` (tests); and a mod-contract rule: a game mod that changes an entity's `pos`, `item.carriedBy` or `item.containedIn` in place must call `reindex()` right after (content's `placeOnFloor`/`placeObject`/`addToInventory`/`rlocTo` already do). ARCHITECTURE "The step's entity index". Alternative: no index (the Plane of Water soak timed out at 240 s).

## Taken (m28 riding, 2026-12-01)

Plan `~/.claude/plans/m28.md` (8 steps). Every question taken as the planner recommended, the costly one by the orchestrator while the user was away (2026-11-30: "take & log"). **Review Q1 first.**

- **Q1 (costly) the steed off the map:** while ridden, the steed stays a monster entity with no position, its id in `modData.nh.steed` (C's `u.usteed`); every "monster on this square" lookup misses it, as C's `m_at()`; it travels with her on every level change and teleport. Every read goes through one leaf module (`steedstate.ts`), so it is reversible. No core change, no save bump.
- **Q2** the steed's own turn from an end-of-turn hook (after the other monsters; logged). **Q3** she is drawn as her steed when visible (5.0). **Q4** offers: "Ride <monster>", "Dismount", "Saddle <monster>", "Remove the saddle", "Kick your steed". **Q5** #kick while riding kicks the steed. **Q6** wizard forced mount as a `wiz:ride` offer. **Q7** bones, knockback, the bullwhip, grease, pets' ranged attacks, livelog out. **Q8** the soak bot rides when offered; a riding soak. **Q9** no core change, no save bump (an ARCHITECTURE note on positionless content monsters). **Q10** the steed's flying/swimming cached in `modData.nh.steed`. **Q11** step and drop order as planned.

## Taken (m29 shops, traps and boulders, 2026-12-01)

Plan `~/.claude/plans/m29.md` (8 steps). Every question taken as the planner recommended, by the orchestrator while the user was away (2026-11-30: "take & log"). None is costly: m29 is content only, adds only optional modData fields, no save bump.

- **Q1** object migration as JSON records in `modData.nh.migrObjs` (re-made at a random spot on arrival), not pos-less item entities or a core `ItemComponent.migrating`. **Q2** boulder breakers end their move as C (`mspec_used`). **Q3** no general `m` prefix; a "Step over" offer for a giant hero. **Q4** shop gold exactly as shk.c (debit, loan, credit). **Q5** "angry once per move" by `heroSeq()`. **Q6** setting traps as a resumable occupation in `modData.nh.trapset` with a "Set" offer. **Q7** her own traps credit her as C. **Q8** a giant hero's boulders weigh nothing as C. **Q9** no save bump. **Q10** monster keys as C (`monhaskey()`). **Q11** stale ROADMAP rows struck with where each was done. **Q12** `ship_object()` and `impact_drop()` left for later. **Q13** step and drop order as planned.

## Taken (m30 cross-cutting systems, 2026-12-01)

Plan `~/.claude/plans/m30.md` (9 steps). Every question taken as the planner recommended, the costly ones by the orchestrator while the user was away (2026-11-30: "take & log"). **Review Q1 and Q2 first.**

- **Q1 (costly) buried objects as placeless item entities, their place in a content table** `modData.nh.buried` (per level, newest first, C's `buriedobjlist`), owned by one leaf module (`buriedstate.ts`); testkit's "exactly one place" invariant counts the entry. Not a core `ItemComponent.buried` location, not m29-style records (they lose ids, so timers, contents and the quest artifact would break). Reversible: one owner module plus the invariant.
- **Q2 (costly, core interface) the underwater view as an optional core hook `PerceptionDef.confine`**: her sight confined to the given cells (plus X-ray), the rest of the map blank without erasing memory, as C's `under_water()`. Additive, no save change; an unused optional hook is simple to remove. Done in m30 step 8: `packages/core/src/types/mod.ts` (`PerceptionDef.confine`), `packages/core/src/perception.ts` (`heroConfine()`, `heroWindow()`), `vision.ts` (`confinedVisible()`), engine `refreshVision`, `view.ts` and `query.ts`; vanilla's answer is `packages/content/src/perception.ts` `underwaterCells()`; ARCHITECTURE "Confined sight (m30 step 8)".
- **Q3** You_hear as fragment keys wrapped by `hear.you` / `hear.barely` / `hear.dream` (`youHear()`). **Q4** Unaware You_feel/You_see only where a helpless hero can meet them; the rest to ROADMAP. **Q5** makemon()'s gender draw for every kind, object genders in `modData.nh.ogender` (moves the golden once). **Q6** zombification in full. **Q7** gendered names by key (`<defId>.female`). **Q8** underwater as C: m15 Q10 reversed. **Q9** buried timers keep running while she is away. **Q10** no save bump. **Q11** "Dig N east M south" (vendor themerms.lua), not "X marks the spot". **Q12** hallucinated pronouns draw `rn2(4)` from the game RNG as C. **Q13** step and drop order as planned.

## Approved by the user (m29/m30, 2026-12-01)

- **m30 Q1** buried objects as placeless items with their place in `modData.nh.buried`, and **m30 Q2** the optional core hook `PerceptionDef.confine` (with `describe()`/`actionsFor()` answering nothing outside the window under water): approved by moving `main` to m30.
- **m29 step 2** the kicked gold-box credit (C 5.0's repeatable free credit when she kicks the keeper's own box of gold inside his shop): kept as NetHack (DEVIATIONS "Kicking").
- **CLAUDE.md** the `reindex()` rule added to Conventions.

## Taken (m31 bones, 2026-12-01)

Plan `~/.claude/plans/m31.md` (7 steps). Every question taken as the planner recommended, the costly ones by the orchestrator while the user was away (run 16: "take & log"). **Review Q1 and Q2 first.**

- **Q1 (costly) the bones payload is a level slice** (the Level, its entities, timers relative to the death turn, the `modData.nh` slices that belong to them); on import every entity gets a fresh id and every reference is remapped, as C does. A registry (`bonestab.ts`) names every content table and timer kind, with a strict test that fails on an unregistered one, so every later milestone must register new tables. Not rebuilding through content constructors, not per-game id ranges (same-seed games collide). Costly: the shape lives in players' device storage.
- **Q2 (costly, core interface) the bones channel**: core `BonesFile` envelope (format, `SAVE_VERSION`, exact mod list, key, death turn, payload), `EngineOptions.bones` (host-filled source), `Ctx.loadBones()`/`Ctx.saveBones()`, `Hooks.loadLevel` (installs a whole level before generation), `StepResult.bones`, `Replay.bones` (every file a game read goes into its replay, so a save that found bones carries it twice). `savebones()` runs on a throwaway copy: the dying game's state, RNG and end screen are untouched. Additive and optional.
- **Q3** no save version bump (state shape unchanged, `Replay.bones` optional); a resumed pre-m31 game takes the new `rn2(3)` draws, so its old replay will not reproduce. **Q4** keys as C's bones file names from a content table of dungeon.lua's bones tags; untagged levels, other map sizes and other mods' dungeons get none. **Q5** mod lists must match exactly (wizard bones load only into wizard games: C lets them into normal games; DEVIATIONS); other-mod-list files stay on the device, other-version files are deleted. **Q6** `wiz:bones` toggles for C's four prompts (save yes, replace no, get yes, unlink yes); wizard mode skips the chances as C. **Q7** one device file per key, never replaced except by the wizard toggle, deleted when used; the `bones` option only stops sending/storing, the draws always happen. **Q8** no wall-clock date in the cemetery record (death turn instead). **Q9** headstone text as a message key + params. **Q10** only vanilla's tables travel until the mod platform adds a per-mod bones hook. **Q11** step and drop order as planned (steps 1-5 must run; drop 7's extras, then 6's naming, then 5's option).

## Taken (m32 the long tail, 2026-12-01)

Plan `~/.claude/plans/m32.md` (8 steps: doors and stairs, far look, trycall, poisoned weapons, monster tracking and keep-distance, amulets of guarding/flying + bag of tricks + ice box, globs, grease + docs). Every question taken as the planner recommended, the costly ones by the orchestrator while the user was away (run 16: "take & log"). **Review Q1 and Q2 first.**

- **Q1 (costly, core interface) far look through an optional core hook** that returns the description, plus an optional `name` on each entity in `describe()` results (`Description.entities`), so Look can say "tame kitten called Tibbles", "peaceful watchman", "[seen: telepathy]". Not a monster-namer setter, not the ui composing "tame"/"peaceful" itself.
- **Q2 (costly, saved shape) poisoned and greased objects as content tables** keyed by object (`modData.nh.opoisoned`, `modData.nh.greased`), each owned by one small module (as m30's object genders), registered in `bonestab.ts`; not new core item fields.
- **Q3** `trycall()` as C (text prompt after a use that showed nothing; Escape stores nothing; skipped when another prompt is pending). **Q4** doors as 5.0 ("The door resists!" for open and close, also when walking into a door; "Unlock it?" with a carried key; "Close" offered on herself with a direction prompt only when an open door is adjacent). **Q5** the monster trail in game state, reset on level change, not carried by bones. **Q6** 5.0's keep-distance `m_balks_at_approaching()` now (golden moves). **Q7** the wail's last turn in state. **Q8** new objects: amulets of guarding and flying, bag of tricks, ice box, globs, can of grease; grappling hook, boomerang, iron ball/chain, punishment, novel stay out. **Q9** glob shrink timers keep running off-level. **Q10** no save version bump. **Q11** "[seen: ...]" on the same Look line. **Q12** order and drop order as planned (drop grease, then globs, then bag of tricks/ice box, then keep-distance; steps 1-4 must run).

## Taken (m33 options, the quiver and the missing commands, 2026-12-02)

Plan `~/.claude/plans/m33.md` (9 steps: options channel, behaviour options, autopickup, fruit and new-game options, the quiver, firing as 5.0, counts and the `m` prefix, `#turn` and `#terrain`, `#tip` + docs). Every question taken as the planner recommended, the costly ones by the orchestrator (run 17: "take & log"). **Review Q1, Q2, Q5 and Q8 first.**

- **Q1 (costly, core state) options live in core `GameState.options`** with a core registry (`OptionDef`, `ModApi.defineOption`), storing only values that differ from the default; read through `ctx.option()`/`setOption()`, listed by `CoreQuery.options()`; new-game options travel in `NewGameOptions`/`Replay.options`. Not content `modData`, not the hero component. `SAVE_VERSION` 13 (old saves wiped).
- **Q2 (costly, core interface) setting an option is a zero-time `{type:'option'}` action**, so it is replayed and deterministic; the Options sheet is how a phone player reaches it.
- **Q5 (costly, core interface) counts are a core `{type:'count'; n; action}`** that repeats any action like C's `multi` (`ctx.multi()`), interrupted as C does.
- **Q8 (costly, saved shape) the quiver is content state `modData.nh.uquiver`**, like `uswapwep`, owned by one module; not a core EquipSlot.
- **Q3** the title's Options sheet keeps game-option preferences on the device and sends them with each new game; changing one in a game updates the preference. **Q4** 5.0 names and defaults for the planned set; `verbose`, autopickup exceptions and presentation options stay out. **Q6** counts on the phone: a "Count" menu entry; digits with vi keys, `n` with the number pad. **Q7** `m` prefix as `nh:movem`, offered only where it differs from a plain move; "Wait/Search anyway" (safe_wait). **Q9** `f` fires the quiver (5.0); per-item "Fire" readies the stack first. **Q10** `how_lost` as a content table. **Q11** fruit chain stored only once a fruit is named; fruit id in `item.spe` as C. **Q12** `paranoid_confirmation:Confirm` asks for a typed "yes". **Q13** `#terrain` ui-only. **Q14** `SAVE_VERSION` 13 in step 1. **Q15** `travel` off also disables tap-to-travel (C). **Q16** `#turn` offered to Priests, Knights and spell-knowers; the key runs it for everyone. **Q17** order as planned; drop `#tip` (docs still run), then `#terrain`, then pauper/nudist, then the `m` offers.

## Taken (m34 religion and monster AI, 2026-12-03)

Plan `~/.claude/plans/m34.md` (10 steps: saved monster traits, prayer + talking artifacts, monster blindness + psychic blast, `m_seenres`/wand experience/`GP_CHECKSCARY`, monsters fighting and displacing each other, overcrowding, pets' ranged attacks, pets' `postmov` + cockatrice wielders, hurtle and knockback, docs). Every question taken as the planner recommended, the costly one by the orchestrator (run 17: "take & log"). **Review Q1 first.**

- **Q1 (costly, saved shape) `omonst` now, as a content table of snapshots**: each corpse or statue made from a live monster stores the monster's def, its core monster/hp/actor components and its row in every bones-`entity` table; revival puts them back through the bones rules. Pulled forward from m37 because `pray_revive()` needs it (m37 drops the item).
- **Q2** prayer's punishment waits for m35 (black glow until the ball and chain exist). **Q3** the displacer beast row stays in m37; m34 ports displacement for the Riders. **Q4** `mm_aggression()` exactly as 5.0, `mgenmklev` as an entity table. **Q5** overcrowding as C (limbo returns near the old spot; `besieged` game key). **Q6** the hero's `hurtle()` whole; boomerang/grappling hurtles with those objects in m35. **Q7** knockback as 5.0 (stun, unhorsing; golden moves). **Q8** no monsters putting on rings (not in 5.0). **Q9** pets' ranged attacks as 5.0 (every pet each move; at her under Conflict). **Q10** no save bump. **Q11** talking artifacts as C. **Q12** order as planned; drop step 6, then step 8's cockatrice half, then step 9's non-knockback hurtle sites, then step 4's `GP_CHECKSCARY`.

## Taken (m35 punishment, falling objects and the missing objects, 2026-12-03)

Plan `~/.claude/plans/m35.md` (8 steps: the six missing objects, punishment, dragging, the other `Punished` sites, falling objects, boomerang and grappling hook, novel and leash, docs). Every question taken as the planner recommended, the costly ones by the orchestrator (run 17: "take & log"). **Review Q1, Q2 and Q3 first.**

- **Q1 (costly, saved shape) the ball and chain are ordinary item entities** (the ball carried or on the floor, the chain on the floor at her chain square) named by a content record `modData.nh.punish = { ball, chain }` (C's `uball`/`uchain`); while unplaced (swallowed, between levels) they have no position and no carrier, like the steed, and testkit's "exactly one place" invariant gains that place. Every read goes through the leaf `ballstate.ts`. Not a core equip slot or `chainedTo` field; not a drawn-only chain.
- **Q2 (costly, public core type) core `ObjectClass` gains `'ball'` and `'chain'`** (C's BALL_CLASS/CHAIN_CLASS), rather than filing them under weapon/rock/tool.
- **Q3 (costly, saved shape) migrating objects keep their entity** (no position plus a `migrObj` record `{ to, via, from, nobreak, noscatter }`), replacing objmigrate.ts's serialized `{ def, item }` records, so a falling container keeps its contents and every id-keyed table stays valid; boulders on level teleporters use it too.
- **Q4** the ball's weight in a content `ballOwt` table. **Q5** feeling the ball and chain while blind not modelled (DEVIATIONS). **Q6** handedness drawn as 5.0 (`rn2(10)`, golden moves once) with its readers. **Q7** the tribute converted whole by `pnpm convert:tribute` (~380 KB generated text). **Q8** leashes as C (`next_to_u()` everywhere, the dog_move kludge). **Q9** `ship_object()`/`impact_drop()` at every C caller. **Q10** the scroll's probability from step 1. **Q11** no save bump. **Q12** the aklys tether stays out. **Q13** order as planned; drop the leash half of step 7, then step 4's rare sites, then the grappling hook, then Death's quotes and bookstores.

## Taken (m36 item behaviour leftovers, 2026-12-03)

Plan `~/.claude/plans/m36.md` (8 steps: breaking as C, throwing up and down, small item rules, light, Archeologist and Tourist, shops/pets/pits, map browsing, docs). No question is costly; every one taken as the planner recommended.

- **Q1** one `breakobj.ts` (C's `breaktest`/`breakmsg`/`breakobj`/`hero_breaks`/`breaks`/`release_camera_demon`) replaces four local copies. **Q2** up and down offered in the throw prompt, not `.`. **Q3** map browsing at every C `browse_map()` detection site, ui autodescribe on by default; detections still leave what they found in memory. **Q4** light-emitting monsters and forms with gold dragon armor. **Q5** the Tourist reading a dunce cap in; the lifesaving reason out. **Q6** photographed types and the starting pet in `modData.nh.photo`; no `seen_close`. **Q7** pet shoplifting as C (pickup and eating bookkeeping, no Kops). **Q8** hitval's trident and pick bonuses with the blessed one. **Q9** no save bump. **Q10** items that already exist dropped and their docs rows struck (scroll of fire's `explode()`, charging's `wand_explode()`, `retouch_object()` for forms, shopkeepers buying gems). **Q11** drop order if short: step 7, step 4's monster lights, step 5's dunce cap, step 6's pit flow.
