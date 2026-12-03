# Kickoff: NetHack TypeScript port, milestone 35

Milestone 35 is **punishment, falling objects and the missing objects**. Eight steps, one commit each: the six missing objects (the heavy iron ball, iron chain, scroll of punishment, boomerang, grappling hook and novel) with their object classes; punishment (the scroll, an angry god's ball and chain, remove curse and prayer freeing her, the ball and chain going with her between levels); dragging the ball (every move, teleports, stairs, trap doors, throwing the attached ball, hurtling); every other `Punished` site of C (theft, rust monsters, the buried ball, polymorph, wands, shops, engulfing, the Plane of Water, bones, far look); objects falling through holes, trap doors and down stairs (`ship_object()`, `impact_drop()`, `obj_delivery()`); the boomerang's curved flight and the grappling hook; the novel's Discworld passages and Death's quotes, and dragging a leashed pet; then the m35 docs. Read `CLAUDE.md`, `docs/ARCHITECTURE.md` and `DEVIATIONS.md` first, then the plan (`~/.claude/plans/m35.md`), including m34's "Changes during work" (`~/.claude/plans/m34.md`) for its golden, soak seeds and `hurtle.ts`.

**One core change: `ObjectClass` gains `'ball'` and `'chain'`** (step 1; C's BALL_CLASS and CHAIN_CLASS, read by a dozen class tests; plan Q2, costly, taken and logged). Everything else is content. The ball and chain are ordinary item entities named by a content record (`modData.nh.punish`, C's `uball`/`uchain`), unplaced as entities without a square (plan Q1, costly, taken and logged); migrating objects keep their entity (plan Q3, costly, taken and logged). **Every new `modData.nh` key and content timer kind is registered in `packages/content/src/bonestab.ts`** (m31's bones registry: a strict test fails otherwise): `punish`, `ballOwt`, `migrObj` (replacing `migrObjs`), `handed`, `novelidx`, `novel`, `readTribute`. No `SAVE_VERSION` bump: every new table is absent until written. Old saves are wiped, not migrated, as before. Tests that wait next to monsters use `nh:waitanyway`/`nh:searchanyway` (m33's safe_wait); a new zero-time self offer is left out of the soak bot's offers (`packages/testkit/src/soak.ts`); code that can send a monster into limbo checks `mon.c.pos` afterwards (m34's overcrowding).

**Checked against the code first.** None of the scope exists: the five object rows and the scroll are missing (golems draw their rolls and drop nothing), object migration serializes boulders only, nothing calls `next_to_u()`, and m34's `hurtle()` leaves `Punished` out. Prayer's punishment result, which m34 left as the black glow, is wired here (step 2).

## Scope

1. **The missing objects:** the heavy iron ball (`0`), iron chain (`_`), scroll of punishment, boomerang, grappling hook and novel (titled from the Discworld list), the ball and chain classes and their class rules (pets don't fetch them, metallivores eat them, engraving, prices, names), golems leaving iron chains, grappling hooks and boomerangs (ref: include/objects.h; src/objnam.c; src/dogmove.c; src/mkobj.c mksobj_init(); src/do_name.c noveltitle(); src/mon.c make_corpse()).
2. **Punishment:** "You are being punished for your misbehavior!", "Your iron ball gets heavier.", amorphous forms dropping the ball; an angry god's ball and chain; prayer and remove curse freeing her; the ball and chain going with her to another level; no mounting while punished; enlightenment and far look (ref: src/read.c punish(), unpunish(), seffect_punishment(); src/ball.c placebc(), unplacebc(), ballrelease(); src/pray.c in_trouble(), fix_worst_trouble(), angrygods(); src/do.c goto_level(); src/bones.c savebones(); src/steed.c).
3. **Dragging:** the chain follows her and the ball is dragged; a too heavy load "cannot drag the heavy iron ball"; teleports drag the chain; "The iron ball drags you downstairs!"; "The iron ball falls on your head." through a trap door; throwing the attached ball pulls her after it; "You feel a tug from the iron ball." when she would hurtle; pits, pools and lava under the ball (ref: src/ball.c drag_ball(), move_bc(), drop_ball(), drag_down(), ballfall(), litter(); src/hack.c domove_core(); src/teleport.c teleds(); src/trap.c fall_through(), float_down(); src/dothrow.c hurtle(), hurtle_step(), throwit()).
4. **The Punished sites:** nymphs stealing the ball, rust monsters and metallivores eating it, the buried ball tethering her, polymorphing out of the chain, wands on the ball and chain, shops pricing them, engulfers and the Plane of Water carrying them, bones, the vault guard's corridor, the Bell (ref: src/steal.c; src/mon.c m_consume_obj(); src/dig.c buried_ball(), bury_an_obj(); src/hack.c; src/polyself.c polymon(); src/zap.c bhito(); src/shk.c; src/mhitu.c gulpmu(); src/mkmaze.c movebubbles(); src/vault.c; src/apply.c use_bell()).
5. **Falling objects:** objects dropped, thrown or kicked onto the down stairs, a ladder, a seen hole or trap door fall to the level below ("The dagger falls down the stairs.", "From the impact, the other objects fall."), fragile ones break ("You hear a muffled crash."), shop goods are billed, objects at her feet fall with her through a trap door, and they wait on the stairs or at a random spot until she arrives; not on the quest's home level before the leader allows it (ref: src/dokick.c ship_object(), impact_drop(), down_gate(), drop_to(), obj_delivery(), otransit_msg(); src/mkobj.c add_to_migration(); src/do.c dropz(), goto_level(); src/dothrow.c; src/mthrowu.c; src/trap.c; src/dig.c).
6. **Boomerang and grappling hook:** the boomerang's curve (by her handedness, now drawn as 5.0), hitting monsters on the way, "You skillfully catch the boomerang." or hitting her, "Klonk!" on a sink, the levitating hurtle; the grappling hook snagging objects, pulling in small monsters, yanking her toward a square, hooking herself, and the shopkeeper's remote burglary (ref: src/zap.c boomhit(); src/dothrow.c throwit(); src/u_init.c u_init_misc(); src/apply.c use_grapple(); src/shk.c remote_burglary()).
7. **The novel; the leash:** reading a novel shows a Discworld passage (no repeats until all are read), makes her literate, records the achievement; Death quotes Pratchett; bookstores stock a novel; titled wishes, blanking and writing; a leashed pet left behind is pulled next to her, follows her down stairs and through trap doors, and a cursed leash holds her back (ref: src/files.c read_tribute(), choose_passage(), Death_quote(); src/spell.c study_book(); src/sounds.c; src/shknam.c stock_room(); src/do_name.c lookup_novel(); src/zap.c blank_novel(); src/apply.c next_to_u(); src/dogmove.c dog_move()).
8. **The m35 docs:** DEVIATIONS rows (a new "Punishment" row), ROADMAP "From m35" with the closed and stale rows struck, TESTPLAN "35 punishment, falling objects and the missing objects", PORTMAP, this Status.

## Out of scope

Feeling the ball and chain while blind (C's remembered glyphs under them; plan Q5: core's map memory stands in); the aklys tether (plan Q12); `toss_up()` and throwing up (m36); the wizkit's `obj_delivery()`. They stay in ROADMAP.

## Exit criteria

- Reading a scroll of punishment chains her; walking drags the ball; going downstairs with the ball on the floor drags her down; prayer or remove curse frees her; an angry god can punish her.
- A rust monster eating the chain or polymorphing into a fog cloud frees her; an engulfer's victim gets the ball and chain back at her feet.
- A dagger dropped on the down stairs can fall and waits by the up stairs below; objects at her feet fall with her through a trap door.
- A thrown boomerang curves back and is caught or hits her; the grappling hook yanks her toward a far square.
- Reading a novel shows a passage and records the achievement; a leashed pet left behind is pulled along.
- `pnpm check` is green locally and in CI; replays and the golden test are deterministic. The golden changes in steps 1 and 6 and likely in 5 (checked in 2, 3, 4 and 7), each proven against the old hash with the change forced off.

## Testing

- Unit tests: `bc_order()`; `drag_ball()`'s cases (nothing moves, chain only, ball dragged, refused); `down_gate()` and `drop_to()`; `boomhit()`'s path for both hands; `choose_passage()` never repeats; the converter for the tribute file.
- Scenario tests, outcome-based with pinned monsters and searched seeds, one per behaviour named in the scope; bones: a punished hero's bones have no ball record; invariants: the unplaced ball and chain and migrating objects are each in exactly one place.
- Phone check uses wizard mode: `wiz:wish` "scroll of punishment", "scroll of remove curse", "boomerang", "grappling hook", "novel", "leash"; `wiz:genesis` "rust monster"; the down stairs for dropping.

## Status

**Done** (steps 1-8, branch `m35` off the m34 tip 840a414; `pnpm check` green each step).

- Step 1: 300a9dc feat: the six missing objects, the ball and chain classes
- Step 2: 89670d8 feat(content): punishment: the ball and chain, the scroll, prayer, remove curse
- Step 3: 90b37c7 feat(content): dragging the ball and chain
- Step 4: 4fbda43 feat(content): the other Punished sites and the buried ball
- Step 5: 35b6e2e feat(content): objects falling through holes, trap doors and down stairs
- Step 6: 901debf feat(content): boomerang, grappling hook and handedness
- Step 7: 3397b44 feat(content): the novel's passages, Death's quotes and dragging a leashed pet
- Step 8: this docs commit (ROADMAP "From m35", DEVIATIONS fixes, TESTPLAN "35", soak timeouts raised to 90 s)

Golden history (bot seed 1): m34 end `11b071ad47e2c50f224f029d2de1`/721 actions; step 1 `14f7c324e939600b4812d873bce9`/690 (the six rows move mkobj() picks and the scroll shuffle; each proven against the old hash with them off); steps 2-5 unchanged; step 6 `1373c3196c1cce02bb4f023fbc54`/690 (handedness's `rn2(10)` in u_init); step 7 unchanged (the bot makes no shop). Left out: ROADMAP "From m35".
