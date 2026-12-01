# Kickoff: NetHack TypeScript port, milestone 28

Milestone 28 is **riding**: `#ride`, mounting and dismounting, saddles, the steed's speed and upkeep, jousting, kicking the steed, falling off, the steed in traps, water and combat, and the many `u.usteed` sites the port left as "no steeds" (DEVIATIONS mentions steeds about 40 times). Eight steps, one commit each, valuable first: mounting and dismounting, riding around, saddles, jousting and the riding bonuses, the steed in combat, falling off, the other steed sites, the last sites with the m28 docs. Read `CLAUDE.md`, `docs/ARCHITECTURE.md` and `DEVIATIONS.md` first, then the plan (`~/.claude/plans/m28.md`).

**Content only.** No core interface change and no `SAVE_VERSION` bump. The steed is what C's `u.usteed` is: a monster taken off the map while it is ridden. In the port that is an ordinary monster entity with no `pos`, its id in `modData.nh.steed` (with `u.urideturns` and `u.ugallop`); every monster-at-a-square lookup therefore misses it, as C's `m_at()` does, and the sites that need it ask for it by name, as C's `if (u.usteed)` branches do (plan Q1). It rides along on every level change and teleport because it has no square to leave behind. Its own turn (hunger, eating what lies on her square, Conflict, regeneration) runs from a content end-of-turn hook, since core only moves monsters that stand on the level (Q2). She is drawn as her steed, as 5.0's `display_self()` does (Q3). Old saves are wiped, not migrated, as before.

**Finishing half-done features.** The saddle object, the Knight's saddled pony (`modData.nh.saddled`, `wornSaddle()`), the riding skill (Knights start at Basic), lances (applied like polearms), the riding gloves and boots, the leash and the pets' code all exist; what is missing is everything that puts her on the steed. ROADMAP "Leash and saddle extras" (applying a saddle, riding, "saddled" in names, taking the saddle off, the saddle falling off a polymorphed steed), m22's "riding stays out", the steed.c exercise site of ROADMAP "From m25", "Genesis extras" ("saddled") and the polearm row's "jousting and steeds" are closed by this milestone.

## Scope

1. **Mounting and dismounting:** `#ride` (`doride()`), `mount_steed()` with every refusal and the slip ("You slip while trying to get on the saddled pony."), `dismount_steed()` with every reason (by choice, fell, thrown, poly, engulfed, generic; knocked is unreachable without knockback), `landing_spot()`, the steed dying or turning feral, the steed on level changes, the hero drawn as her steed, the "Ride" status (ref: src/steed.c doride(), mount_steed(), dismount_steed(), landing_spot(), maybewakesteed(), can_ride(); src/dog.c keepdogs(), mon_arrive(), wary_dog(); src/mon.c m_detach(); include/display.h display_self()).
2. **Riding around:** the hero's speed from the steed (`u_calc_moveamt()`), `stucksteed()`, riding skill training (`exercise_steed()`), the steed's own turn (hunger, eating, Conflict), Flying and Swimming from the steed, a rider who cannot reach the floor, carrying capacity, Stealth lost on the ground, Wounded_legs meaning the steed's legs, a grounded steed walking into water or lava (ref: src/allmain.c u_calc_moveamt(); src/steed.c stucksteed(), exercise_steed(); src/dogmove.c dog_move(); src/engrave.c can_reach_floor(); src/hack.c weight_cap(), pooleffects(); src/polyself.c steed_vs_stealth(); include/youprop.h).
3. **Saddles:** applying a saddle (`use_saddle()`, `can_saddle()`, the chance, riding gloves and boots), "saddled" in monster names, taking a saddle off (`#loot` next to a saddled monster), the saddle falling off a steed that changes shape (`poly_steed()`), the cursed saddle, wizard genesis "saddled" (ref: src/steed.c use_saddle(), put_saddle_on_mon(), poly_steed(); src/do_name.c x_monnam(); src/pickup.c loot_mon(); src/worn.c mon_break_armor(); src/wizcmds.c create_particular()).
4. **Jousting, the riding bonuses, kicking the steed:** `joust()` with a lance ("You joust the gnome lord!", the lance shattering, the hurtle), riding's to-hit penalty and damage bonus, a polearm or lance used at short range from a steed, `#kick` while riding ("Kick your steed?", `kick_steed()`, galloping) (ref: src/uhitm.c joust(), hmon_hitmon_jousting(), mhurtle_to_doom(); src/weapon.c weapon_hit_bonus(), weapon_dam_bonus(); src/dokick.c dokick(); src/steed.c kick_steed(); src/timeout.c nh_timeout()).
5. **The steed in combat:** monsters attacking the steed instead of her (orcs more often) and the steed hitting back, engulfers plucking her off, rays, downward zaps, thrown potions and explosions hitting the steed, her polymorph into a form that cannot ride (ref: src/mhitu.c mattacku(), gulpmu(); src/mhitm.c mattackm(); src/zap.c buzz(), zap_updown(); src/explode.c explode(); src/polyself.c polymon()).
6. **Falling off:** `steedintrap()` and the traps' steed branches (pits, bear traps, webs, holes, land mines, polymorph traps), falling down the stairs, slipping on ice or fumbling, `drown()`, levitating off a steed, teleporting with one (ref: src/trap.c steedintrap(), dotrap(), climb_pit(), float_up(), float_down(), drown(); src/do.c goto_level(); src/timeout.c slip_or_trip(); src/teleport.c rloc(), teleds()).
7. **The other steed sites:** shopkeepers turning a rider away, boulders pushed by the steed, doors, jumping, `#chat` and the stethoscope downward, naming the steed, detection, digging, setting and disarming traps from the saddle (ref: src/shk.c u_entered_shop(); src/hack.c moverock(); src/lock.c doclose(); src/apply.c jump(), use_stethoscope(), set_trap(); src/sounds.c dotalk(); src/do_name.c; src/detect.c; src/dig.c; src/trap.c try_disarm()).
8. **The last sites; the m28 docs:** enlightenment and farlook ("You are riding your pony.", ", mounted on your pony"), the "riding accident" death, the remaining `u.usteed` sites the earlier steps found, and the docs (DEVIATIONS rows, ROADMAP "From m28", TESTPLAN "28 riding", PORTMAP).

## Out of scope

Bones (`DISMOUNT_BONES`: m31), knockback (so `DISMOUNT_KNOCKED` never happens), the bullwhip's application (whipping the steed), grease (a greased saddle), pets' ranged attacks (a ridden dragon's breath by `#monster`), Deafness and Underwater variants beyond C's simple checks, riding while polymorphed into a form other than the ones C allows. They stay in ROADMAP.

## Exit criteria

- A Knight rides her pony: Tap the pony, Ride; she moves at the pony's speed, shows as the pony with "Ride" on the status line, trains riding, and dismounts by choice ("You've been through the dungeon on a pony with no name.").
- A saddle applied to a tame horse saddles it; the pony is "the saddled pony"; the saddle can be taken off with #loot.
- Mounted with a lance she jousts; kicking the steed makes it gallop or throws her off.
- Monsters sometimes hit the steed instead of her; walking into water, a pit or down the stairs while burdened has C's results; the steed comes along on level changes.
- `pnpm check` is green locally and in CI; replays and the golden test are deterministic (the golden is expected unchanged in every step; the role soaks' Knight seeds may be re-fitted, each passing both ways).

## Testing

- Unit tests: `can_saddle()` and `can_ride()` over the steed classes; the saddling chance per role, skill and gear; `landing_spot()`'s passes; the speed with and without moving; skill training every 100 moves.
- Scenario tests, outcome-based with pinned monsters and searched seeds: each mount refusal and the slip; each dismount reason; the steed dying under her; level change and teleport with the steed; each joust outcome; each kick_steed outcome; a monster attacking the steed and the steed's retaliation; each trap with a steed; water, lava, stairs and ice falls.
- The soak bot rides when offered (the Knight's pony), and a new riding soak starts mounted; invariants: the steed is off the map, tame, wears the saddle it carries, is never migrating, and is on no level.
- Phone check uses wizard mode: a Knight, `wiz:wish` a lance, a saddle and a potion of levitation, `wiz:genesis` a tame horse, terrain wishes for water and traps.

## Status

(not started)
