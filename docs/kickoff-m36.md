# Kickoff: NetHack TypeScript port, milestone 36

Milestone 36 is **item behaviour leftovers**. Eight steps, one commit each: breaking as C (thrown glass, mirrors, crystal balls, lenses and cameras shatter, crackable armor cracks, the pyrolisk egg explodes); throwing up and down (`toss_up()`: what goes up comes down on her head); small item rules (hitval's blessed, trident and pick bonuses, the wood-golem hero and axes, Fire Brand burning engravings, the Master Key of Thievery finding and disarming lock traps); light (gold dragon armor shines and resists hallucination, light-emitting monsters and forms); the Archeologist deciphering scroll labels and the Tourist's photographs and dunce caps; shops, pets and pits (spellbook study fees, pets picking up and eating shop goods as C, water flowing into a pit dug sideways); map browsing after detections and the crystal ball (with the ui's autodescribe); then the m36 docs. Read `CLAUDE.md`, `docs/ARCHITECTURE.md` and `DEVIATIONS.md` first, then the plan (`~/.claude/plans/m36.md`), including m35's "Changes during work" (`~/.claude/plans/m35.md`) for its golden, soak seeds, `shipobj.ts` and `throwit()`.

**Content only, no core change, no save bump.** The ui gains a cursor autodescribe option (step 7; a client change). One new bones-registry key: `photo` (`game`) in `packages/content/src/bonestab.ts`; the Master Key's flag rides in the existing `xlock` record. Old saves are wiped, not migrated, as before. Tests that wait next to monsters use `nh:waitanyway`/`nh:searchanyway` (m33's safe_wait); a new zero-time self offer is left out of the soak bot's offers (`packages/testkit/src/soak.ts`; none planned); code that can send a monster into limbo checks `mon.c.pos` afterwards (the camera demon).

**Checked against the code first.** Five queue items already exist and are only struck in the docs: the scroll of fire's explosion through `explode()`, charging's `wand_explode()` (its half-physical damage is added in step 3), `retouch_object()` for silver-hating forms (m20 step 5), shopkeepers buying gems (m26 step 4) and dmgval's blessed and axe-against-wood bonuses (m13). Pet shoplifting has no code of its own in C: what is ported is C's pickup and eating bookkeeping.

## Scope

1. **Breaking as C:** one breakage module (`breaktest()`, `breakmsg()`, `breakobj()`, `hero_breaks()`, `breaks()`) replacing the local copies; thrown, kicked, dropped-from-height and shipped glass breaks ("Your mirror shatters into a thousand pieces!", -2 Luck for her mirror), the expensive camera may release "the picture-painting demon", crystal plate mail cracks, the pyrolisk egg explodes when it breaks, is eaten or hits; shops bill what she breaks (ref: src/dothrow.c hero_breaks(), breaks(), breakobj(), breaktest(), breakmsg(), release_camera_demon(), hitfloor(), throwit(); src/eat.c fprefx(); src/uhitm.c; src/dokick.c; src/zap.c bhito()).
2. **Throwing up and down:** the throw and fire prompts offer up and down; "The dagger hits the ceiling, then falls back on top of your head.", a hard helmet, potions and cream pies on her, harmless missiles, cockatrice eggs and corpses, Mjollnir returning from the ceiling, the sky of the Planes, holy water thrown down at her steed, gold thrown up and down (ref: src/dothrow.c throw_obj(), throwit(), toss_up(), harmless_missile(), throw_gold()).
3. **Small item rules:** blessed weapons +2 to hit undead and demons, tridents against swimmers, picks against xorns; axes against the hero as a wood golem; Fire Brand burns engravings; the Master Key of Thievery picked first, finding lock traps and disarming them for sure; an exploding wand's half physical damage (ref: src/weapon.c hitval(), dmgval(); src/engrave.c doengrave(); src/lock.c picklock(), pick_lock(), autokey(); src/read.c wand_explode()).
4. **Light:** worn gold dragon scales and scale mail shine (by BUC, the mail brighter) and resist hallucination; yellow and black lights, spheres, fire vortices, fire elementals and gold dragons light their surroundings, and so does her form (ref: src/artifact.c artifact_light(); src/light.c arti_light_radius(); src/do_wear.c Armor_on(), Armor_off(); include/mondata.h emits_light(); src/polyself.c).
5. **Archeologist and Tourist:** "You decipher the label on your scroll labeled ..." on picking up an unknown scroll (and when sight returns), the Tourist's experience for each new monster type photographed (not her starting pet), a Tourist reading a dunce cap or cornuthaum (ref: src/invent.c addinv_core2(), learn_unseen_invent(); src/mon.c see_monster_closeup(); src/apply.c do_blinding_ray(); src/dog.c makedog(); src/read.c doread()).
6. **Shops, pets and pits:** "This is no free library, cad!  You owe N zorkmids." for studying an unpaid spellbook; pets picking up shop goods take them off the bill and eating thrown unpaid food bills her, as C; pets leave the Mines' and Sokoban prizes; water and lava flow into a pit dug sideways and its conjoined pits ("Suddenly water flows in from the adjacent pit!"), and no pit is dug into a pool, lava or a drawbridge (ref: src/spell.c learn(); src/shk.c check_unpaid_usage(); src/dogmove.c dog_invent(), dog_eat(); src/steal.c mpickobj(); src/dig.c zap_dig(), pit_flow(), adj_pit_checks()).
7. **Map browsing:** after a detection that found something (gold, food, objects, monsters, traps, the crystal ball's furniture, the vicinity map), a cursor to look around the map; the ui describes the cell under the cursor as it moves, in look mode and every position prompt (5.0's `autodescribe`, on by default) (ref: src/detect.c browse_map() and its callers; src/getpos.c auto_describe()).
8. **The m36 docs:** DEVIATIONS rows, ROADMAP "From m36" with the closed and stale rows struck (including the five items that already existed), TESTPLAN "36 item behaviour leftovers", PORTMAP, this Status.

## Out of scope

Objects hitting iron bars (`hits_bars()`/`hit_bars()`; step 8 may take it if budget is left); throwing at herself (C only refuses it: plan Q2); the Tourist's lifesaving reason (score text); `seen_close` and the lifelist; dragon scales melding with a dragon form; the terrain view's own browse cursor (step 8 may take it). They stay in ROADMAP.

## Exit criteria

- A thrown mirror, crystal ball or camera breaks where it lands; a pyrolisk egg explodes; crystal plate mail cracks.
- A dagger thrown up falls on her head (a hard helmet helps); a potion thrown up breaks on her.
- A blessed weapon hits undead more easily; Fire Brand burns an engraving; a Rogue's Master Key finds and disarms a box trap.
- Worn gold dragon scale mail lights a dark room and stops hallucination; a yellow light glows.
- An Archeologist deciphers a scroll label on pickup; a Tourist gains experience from a first photograph of a type.
- Studying an unpaid spellbook adds a fee; water flows into a pit dug sideways next to a pool.
- A detection that found something offers a browse cursor whose cell description follows it.
- `pnpm check` is green locally and in CI; replays and the golden test are deterministic. The golden likely changes in steps 1, 2 and 7 (checked in 3-6), each proven against the old hash with the change forced off.

## Testing

- Unit tests: `breaktest()` by object (glass, gems, glass armor's resistance, cameras, venoms); `harmless_missile()`; `hitval()`'s bonuses; `emits_light()` and the gold armor's radius by BUC; the ui cursor's autodescribe with a fake query.
- Scenario tests, outcome-based with pinned monsters and searched seeds, one per behaviour named in the scope; invariants unchanged (no new object places).
- Phone check uses wizard mode: `wiz:wish` "mirror", "expensive camera", "pyrolisk egg", "cream pie", "Master Key of Thievery", "gold dragon scale mail", "wand of digging", "scroll of gold detection"; `wiz:genesis` "yellow light"; an Archeologist and a Tourist game; a shop with spellbooks.

## Status

(the orchestrator and step 8 fill this in)
