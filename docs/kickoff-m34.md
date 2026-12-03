# Kickoff: NetHack TypeScript port, milestone 34

Milestone 34 is **religion and monster AI**. Ten steps, one commit each: corpses and statues that remember their monster (`omonst`), so a pet's corpse prays back to life on an altar (`pray_revive()`), with prayer in an undead or demon form and talking artifacts; monster blindness at every site C has it and the mind flayer's psychic blast; monsters learning her resistances everywhere (`m_seenres`), wand-experienced monsters and new monsters kept off scary squares (`GP_CHECKSCARY`); hostiles fighting each other where C lets them (`mm_aggression()`) and the Riders displacing monsters; overcrowding (`deal_with_overcrowding()`, `elemental_clog()`); pets' breath, spit and missiles (`pet_ranged_attk()`); pets' full `postmov()` and monsters wielding cockatrice corpses; knockback and the hero's hurtling; then the m34 docs. Read `CLAUDE.md`, `docs/ARCHITECTURE.md` and `DEVIATIONS.md` first, then the plan (`~/.claude/plans/m34.md`), including m33's "Changes during work" (`~/.claude/plans/m33.md`) for the options, counts and safe_wait rules.

**Content only; no core change.** Saved monster traits are a content entity table (`modData.nh.omonst`: the monster's def, core components and every bones-`entity` table row, re-applied through the bones rules on revival; plan Q1, costly, taken and logged), pulled forward from m37 because `pray_revive()` needs it. **Every new `modData.nh` key and content timer kind is registered in `packages/content/src/bonestab.ts`** (m31's bones registry: a strict test fails otherwise): `omonst`, `mgenmklev`, `besieged`. No `SAVE_VERSION` bump: every new table is absent until written. Old saves are wiped, not migrated, as before. Tests that wait next to monsters use `nh:waitanyway`/`nh:searchanyway` (m33's safe_wait); a new zero-time self offer is left out of the soak bot's offers (`packages/testkit/src/soak.ts`).

**Checked against the code first.** Prayer's level drain is already ported (`angrygods()`'s `losexp()`, `pleased()`'s restored level); `buzzmu()` ray casters and AD_RBRE breath exist (mthrowu.ts); the water nymph comes from fountains and thieves teleport away; 5.0 has no monsters putting on rings. Those scope items are dropped and their stale ROADMAP rows struck in step 10. Prayer's punishment result waits for m35's ball and chain (Q2); the displacer beast row and the hero's `#monster` mind blast stay with m37 (Q3).

## Scope

1. **Saved monster traits:** every corpse and statue made from a live monster keeps its traits; undead turning, stone to flesh and the statue trap bring it back as it was (a pet tame, named, with its food memory and `wary_dog()`); traits copied on split, never merged, carried in bones (ref: src/mkobj.c save_mtraits(), get_mtraits(), mkcorpstat(), splitobj(); src/zap.c montraits(), revive(); src/trap.c animate_statue(); src/invent.c mergable(); src/pickup.c; src/do.c).
2. **Prayer and talking artifacts:** a successful prayer on a coaligned altar revives a pet's corpse or statue there; a demon form refused at a lawful or neutral altar ("The very idea of praying to a lawful god is repugnant to you."); an undead form's "Vile creature, thou durst call upon me?", "You feel like you are falling apart." and the residual undead turning; offering a former pet's corpse ("So this is how you repay loyalty?"); the Magic Mirror of Merlin and the Master Key of Thievery whispering rumors (ref: src/pray.c can_pray(), pray_revive(), prayer_done(), dosacrifice(); src/artifact.c arti_speak(); src/apply.c doapply(); src/wield.c ready_weapon()).
3. **Monster blindness; the mind blast:** every C site that blinds a monster, cures it or reads whether it can see (flashes, lightning, pets catching up, unicorn horns and carrots, mirrors, gazes, item use, probing, the watch, shopkeepers and guards); mind flayers' "A wave of psychic energy pours over you!" and its lock on her telepathy and on other monsters (ref: src/uhitm.c flash_hits_mon(); src/zap.c; src/dog.c; src/muse.c mcureblindness(); src/mhitu.c; src/monmove.c mind_blast(), dochug(); src/insight.c).
4. **Monsters' memory of her resistances; wand experience; scary squares:** `monstseesu()`/`monstunseesu()` at every C writer (her resisting a monster's fire, cold, shock, acid, sleep or poison, traps, explosions, fountains, scrolls, lost extrinsics, gods' bolts) and the gaze and spell readers; monsters made wand-experienced on the Castle, Ludios, Gehennom, Vlad's Tower, the Quest and the endgame; new monsters placed off scroll-of-scare-monster and Elbereth squares (ref: src/mondata.c cvt_adtyp_to_mseenres(), monstseesu(); src/uhitm.c; src/mhitu.c gazemu(), ranged_attk_assessed(); src/mcastu.c castmu(); src/trap.c; src/worn.c; src/makemon.c makemon(); src/teleport.c goodpos_onscary(), enexto_core()).
5. **Aggression and displacement:** purple worms attack shriekers and zombies attack the living (not two level-made monsters, not on the Castle, not uniques), confused monsters attack what is in their way, the Riders move smaller monsters out of their way, pets displace as C (ref: src/mon.c mon_allowflags(), mfndpos(), mm_aggression(), mm_displacement(); src/monmove.c m_move(), m_move_aggress(); src/mhitm.c mdisplacem(); src/dogmove.c dog_move(); src/makemon.c).
6. **Overcrowding:** a monster with no room goes into limbo and returns near its spot when she comes back; on the Planes an elemental or the weakest monster is obliterated ("You feel besieged.") (ref: src/mon.c deal_with_overcrowding(), elemental_clog(), m_into_limbo(), mnexto(), mnearto(); src/dog.c migrate_to_level(); src/steed.c; src/mkmaze.c).
7. **Pets' ranged attacks:** pets breathe, spit and shoot at the best target lined up within 7 squares, hungry ones seldom, and targets with eyes fire back; monsters breathe, spit and throw at monsters (ref: src/dogmove.c find_targ(), find_friends(), score_targ(), best_target(), pet_ranged_attk(), dog_move(); src/mhitm.c mattackm(); src/mthrowu.c thrwmm(), breamm(), spitmm()).
8. **Pets' postmov; cockatrice corpses:** pets that stepped eat metal or objects and pick things up as other monsters do; gloved monsters wield cockatrice corpses and stone what they hit; monsters touching their corpse when they fall or lose their gloves (ref: src/monmove.c postmov(); src/weapon.c select_hwep(); src/mhitu.c; src/mhitm.c; src/trap.c mselftouch(); src/muse.c mon_consume_unstone()).
9. **Knockback and hurtling:** big monsters (and a big hero) knock smaller ones back 1-2 squares, sometimes stunning, out of the saddle unless it is cursed, Ogresmasher 1 time in 2, steadfast ones "don't budge"; the hero hurtles when kicking or throwing while levitating or on the Plane of Air, slipping on ice and when knocked back (ref: src/uhitm.c mhitm_knockback(), m_is_steadfast(); src/dothrow.c hurtle(), hurtle_step(), will_hurtle(), mhurtle_step(); src/dokick.c; src/timeout.c; src/steed.c dismount_steed()).
10. **The m34 docs:** DEVIATIONS rows, ROADMAP "From m34" with the closed and stale rows struck, TESTPLAN "34 religion and monster AI", PORTMAP, this Status.

## Out of scope

Punishment (prayer's punishment result keeps the black glow until m35's ball and chain); the displacer beast, disenchanter, genetic engineer and woodchuck rows and the hero's `#monster` abilities (mind blast, the steed's breath: m37); the boomerang's and grappling hook's hurtles (m35, with those objects); monster pairings C does not have; monsters putting on rings (not in 5.0). They stay in ROADMAP.

## Exit criteria

- A pet's corpse carried onto a coaligned altar comes back tame and named after a successful prayer; a lawful vampire-form hero hears "Vile creature, thou durst call upon me?"; the Magic Mirror of Merlin whispers when applied.
- A flashed jackal wanders blind and recovers; a mind flayer's wave locks on to a telepathic hero.
- A monster that saw her resist fire stops breathing fire at her; a Castle soldier zaps wands without the first miss.
- A purple worm attacks a shrieker; Death moves a jackal out of its way.
- A tame winter wolf cub breathes frost at a hostile three squares away.
- A tame rock mole eats an iron item it walks over; a gloved gnome lord wields a cockatrice corpse.
- A hill giant's blow knocks her back; kicking while levitating sends her the other way.
- `pnpm check` is green locally and in CI; replays and the golden test are deterministic. The golden changes in steps 1 and 9 and likely in 5 and 7 (checked in 3, 4 and 8), each proven against the old hash with the change forced off.

## Testing

- Unit tests: the `omonst` snapshot round trip (save, split, apply to a fresh id, bones remap); `mm_aggression()`'s and `mm_displacement()`'s pairs; `score_targ()`'s rules; `hurtle_step()`'s stops (wall, door, boulder, monster, water).
- Scenario tests, outcome-based with pinned monsters and searched seeds, one per behaviour named in the scope; bones: `omonst` and `mgenmklev` carried by a bones file (the strict registry test).
- Phone check uses wizard mode: `wiz:genesis` "mind flayer", "purple worm" and "shrieker", "winter wolf cub", "rock mole", "gnome lord"; `wiz:wish` "Magic Mirror of Merlin", "expensive camera", "cockatrice corpse", "leather gloves", "potion of levitation"; `wiz:polyself` "vampire", "hill giant"; an altar for the revival.

## Status

**Done** (steps 1-10 on branch `m34`, one commit each, content only, no core change). Golden at the start `108dc422e2c368146b649c2c6308` (792 actions, bot seed 4, 400 turns: the m33 tip); it moved in step 5 (`1944d19b3f2fc20143f5b5e07b11`, 786: a kobold zombie attacks a kobold), step 7 (`118933e23033fc01369bfcdd297a`, 728: the little dog's `score_targ()` draw) and step 9 (`11b071ad47e2c50f224f029d2de1`, 721, bot seed 4 -> 1: `mhitm_knockback()`'s draws), each proven against the old hash with the change forced off; steps 1-4, 6 and 8 left it unchanged (step 1: C keeps traits only for a few corpses and every statue, none in the golden run).

- Step 1 `0ca7311`: saved monster traits in corpses and statues.
- Step 2 `cbe826b`: prayer revival, undead/demon prayer, talking artifacts.
- Step 3 `cc2c2ee`: monster blindness at C's sites, the mind flayer's blast.
- Step 4 `c63cfcd`: `m_seenres` at every C site, wand-experienced levels, `GP_CHECKSCARY`.
- Step 5 `47753ff`: `mm_aggression()`, confused ALLOW_M, Rider displacement, `mgenmklev`.
- Step 6 `156b33c`: `deal_with_overcrowding()`, `elemental_clog()`, limbo.
- Step 7 `138ed84`: pets' ranged attacks, `thrwmm()`, breath and spit at monsters.
- Step 8 `a45c253`: pets' postmov pickup, monsters wielding cockatrice corpses, `mselftouch()`.
- Step 9 `cb853b7`: the hero's `hurtle()`/`hurtle_step()`, `mhitm_knockback()` at all four sites.
- Step 10: the docs (this commit): ROADMAP "From m34", DEVIATIONS consistency, TESTPLAN "34 religion and monster AI".

Soak seeds moved by RNG drift in steps 3, 4, 7 and 9 were replaced (history in the soak test files). What is left out is in ROADMAP "From m34".
