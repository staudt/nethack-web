# Kickoff: NetHack TypeScript port, milestone 29

Milestone 29 is **shops, traps and boulders**: what is left of NetHack's giants and boulders, shop gold, monster doors, boulders on traps, shop goods leaving a shop by force, setting traps and the vibrating square's sites. Much of the run 15 list was done earlier (shop damage and repair and rolling boulder traps in m7e, boulders into water in m15, fire traps, portals and the vibrating square in m17/m23/m24); m29 ports the rest and strikes the stale ROADMAP rows. Eight steps, one commit each, valuable first: giants and boulders, shop gold, monster doors and boulder breakers, boulders on traps and shop goods, setting traps, the hero as a giant, trap and portal sites, the docs. Read `CLAUDE.md`, `docs/ARCHITECTURE.md` and `DEVIATIONS.md` first, then the plan (`~/.claude/plans/m29.md`).

**Content only.** No core interface change, no testkit invariant change, no `SAVE_VERSION` bump: the new state is optional (`Eshk.loan`, `breakSeq`, `seqPeaceful`, `modData.nh.migrObjs`, `modData.nh.trapset`) and absent means today's. Old saves are wiped, not migrated, as before. m29 branches off the m28 tip; step 1 reconciles the plan with m28's changes (golden, moverock's steed lines, `set_trap()`'s steed line).

**Decisions taken** (docs/DECISIONS-PENDING.md, "taken by the orchestrator (user away, 2026-11-30)"): objects leaving for another level kept as JSON records in `modData.nh.migrObjs` and made again on arrival (Q1); boulder breakers end their move as C (Q2); a "Step over" offer for a giant hero instead of a general `m` prefix (Q3); shop gold exactly as shk.c (Q4); "angry once per move" by `heroSeq()` (Q5); setting traps as a resumable occupation (Q6); `ship_object()` and `impact_drop()` left for later (Q12).

## Scope

1. **Giants and boulders (monsters):** `throws_rocks()` monsters step onto boulder squares, pick boulders up (`likerock`, unlimited and weightless for them), throw them (`select_rwep()`, `m_throw()`: "You are hit by a boulder!", landing in pits, holes and water), snatch a rolling boulder 2 times in 3, are spared when a boulder fills their pit; giants in Sokoban as C (ref: src/mon.c mon_allowflags(), mfndpos(), can_carry(), curr_mon_load(); src/monmove.c mon_would_take_item(); src/weapon.c select_rwep(); src/mthrowu.c m_throw(), thitu(), drop_throw(); src/trap.c launch_obj(); src/do.c flooreffects()).
2. **Shop gold:** picking up the shop's gold eats credit then becomes debit and loan ("You owe Izchak 23 zorkmids."), dropping gold in a shop pays the debt then becomes credit ("You have established 20 zorkmids credit."), kicked and thrown gold, the loan in `#pay` and in robbery (ref: src/shk.c costly_gold(), donate_gold(), dopay(), rob_shop(), setpaid(); src/dokick.c really_kick_object(); src/dothrow.c check_shop_obj()).
3. **Monster doors and boulder breakers:** giants bust doors ("You see a door crash open."), the Wizard and key carriers unlock them, shop doors broken by monsters repaired for free; Riders, shopkeepers, priests and quest leaders break boulders in their way ("Izchak mutters an incantation.", "The boulder falls apart.") (ref: src/mon.c mon_allowflags(); src/monmove.c m_can_break_boulder(), m_break_boulder(), postmov(), monhaskey(); src/priest.c move_special(); src/muse.c).
4. **Boulders on traps and shop goods:** a boulder pushed onto a teleportation trap lands elsewhere, onto a level teleporter goes to a random level (object migration, also for rolling boulders), shop boulders pushed out are billed, shop boulders and statues she fractures are billed, shop goods she breaks from outside anger the keeper (the last `make_angry_shk()` caller), scattered goods leaving the shop are billed (ref: src/hack.c moverock_core(), dopush(); src/mkobj.c add_to_migration(); src/dokick.c obj_delivery(); src/zap.c fracture_rock(); src/dothrow.c breakobj(); src/explode.c scatter()).
5. **Setting traps:** applying a bear trap or land mine sets it over a few turns (resumable, refused on stairs, altars, in Sokoban and the like, a cursed one going off under her); her traps are hers; the squeaky board oiled with a potion of oil (ref: src/apply.c use_trap(), set_trap(), reset_trapset(); src/trap.c disarm_squeaky_board()).
6. **The hero as a giant:** pushing "With little effort", stepping over a boulder she cannot push ("However, you maneuver over it."), a "Step over" offer, picking boulders up, carrying them weightless, throwing them; very small and Passes_walls forms onto boulders; a filled pit does not squish her (ref: src/hack.c could_move_onto_boulder(), cannot_push(), dopush(), inv_weight(); src/pickup.c lift_object(); src/dothrow.c).
7. **Trap and portal sites:** "You can't go down here yet." on the vibrating square, travel and teleports treating it as terrain, no Untrap offer on it, pets approaching her next to a magic portal, the wizard wish's "magic portal to nowhere" (ref: src/do.c, src/hack.c, src/teleport.c, src/getpos.c, src/cmd.c, src/dogmove.c dog_goal(), src/objnam.c).
8. **The m29 docs** (stale ROADMAP rows struck with where they were done) and a slow giant soak.

## Out of scope

`ship_object()` and `impact_drop()` (objects falling down holes, trap doors and stairs); object migration other than to a random spot; burying objects in a filled pit (`bury_objs()`, m30); the pit's limited view; the general `m` move prefix; tunnelling hero forms chewing boulders; the hero's hurtle; the can of grease; trap detection of trapped doors and boxes; globs' bill fixup; shoplifting pets; shop types as defs. They stay in ROADMAP ("From m29").

## Exit criteria

- A hill giant met in the dungeon steps over boulders, picks them up and throws them at her; one on a rolling boulder's path may catch it.
- Gold picked up in a shop is owed, gold dropped there is credit; leaving with the shop's gold is robbery.
- Giants break through closed doors; shopkeepers and priests clear boulders from their way; a boulder can be pushed through a teleporter or level teleporter.
- Shop goods pushed, broken or scattered out of the shop are billed, and breaking them from outside angers the keeper.
- She can set bear traps and land mines; polymorphed into a giant she handles boulders as NetHack.
- `pnpm check` is green locally and in CI; replays and the golden test are deterministic, with any golden change explained (steps 1-3 check it).

## Testing

- Scenario tests, outcome-based with pinned monsters (speed 0 or asleep where needed) and searched seeds only for the draw under test: the giant's step, pickup, throw and snatch; each gold message and the credit/debit/loan totals; door crashing and unlocking; boulder breaking; boulders through both teleporters and their arrival on another level; each billing path and the once-per-move anger; setting, resuming and bungling a trap; the giant hero's pushes, steps, pickup and throw; each vibrating square line.
- The soak bot and its invariants stay green; a slow soak with giants around her.
- Phone check uses wizard mode: `wiz:genesis`, `wiz:wish` (boulders, traps), `wiz:polyself` hill giant, `wiz:levelport`.

## Status

(m29 in progress: the step agents fill this in.)

- Step 1 (giants and boulders: monsters): giants step onto boulders, pick them up (weightless, any number), throw them, snatch rolling ones 2 in 3, are let out of a pit a boulder fills; no giant on the first try in Sokoban. Golden unchanged.
- Step 2 (shop gold: credit and loans): his gold she picks up uses her credit then is a debt and a loan ("You owe Izchak 23 zorkmids."), gold she drops, puts in his box or kicks back in pays it off then is credit, `#pay` names the loan, leaving with it is robbery. Golden unchanged.
- Step 3 (monster doors and boulder breakers): giants smash locked doors down (a shop's is repaired for free), monsters with a key, the Wizard and the Riders unlock them; Riders, shopkeepers, priests and quest leaders break a boulder in their way ("Izchak mutters an incantation.", "The boulder falls apart."). Golden unchanged.
- Step 4 (boulders on traps and shop goods): a boulder pushed onto a teleporter lands elsewhere ("You push the boulder and suddenly it disappears!"), onto a level teleporter (or rolled through one) it waits for her on another level; a shop's boulder pushed out is billed then stolen, one she fractures is charged ("You fracture Izchak's boulder."), his goods she breaks from outside the shop anger him once per move, his gold blown out of the shop is her debt. Golden unchanged.
- Step 5 (setting traps): "Set" (#apply) on a carried beartrap or land mine sets it over 2-5 moves by Dexterity ("You begin setting your bear trap.", "You finish arming the bear trap."), a monster next to her interrupts it and the same apply resumes it, refused on stairs, furniture and traps; the trap is hers ("Your bear trap closes on your foot!", "That is a bear trap set by you."), a cursed one may go off under her, a monster caught in hers may get angry, an unskilled rider is asked first; a squeaky board is repaired with a potion of oil. Golden unchanged.
- Step 6 (the hero as a giant): polymorphed into a giant she pushes boulders "With little effort", maneuvers over one that won't move ("However, you maneuver over it and could pick it up."), is offered "Step over" next to one ("You step over a boulder here."), picks boulders up (weightless until she changes back), throws them (range 20; "It's too heavy." for anyone else), jumps onto them and is let out of a pit a boulder fills; a tiny form squeezes onto a boulder, a wall-walking form walks onto it. Golden unchanged.
