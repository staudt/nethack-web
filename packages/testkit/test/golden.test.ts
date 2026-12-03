import { readFileSync } from 'node:fs';
import { vanillaMod } from '@nh/content';
import { describe, expect, test } from 'vitest';
import { recordGame, runReplay, soak, soakKitMod } from '../src/index';

interface Golden {
  seed: number;
  botSeed: number;
  turns: number;
  actions: number;
  hash: string;
}

const golden = JSON.parse(
  readFileSync(new URL('./fixtures/golden.json', import.meta.url), 'utf8'),
) as Golden;

const CHANGED_MESSAGE =
  'Golden replay changed. If this change in game behavior is intended, update packages/testkit/test/fixtures/golden.json in the same commit and explain why in the commit message.';

/** The kit mod gives the bot a bow, arrows and darts, so the pinned run fires and throws. */
// The bot seed is picked so the run lasts the full `turns` (golden.json has no comments): bot
// seed 7 died at turn 76 after m7f-c step 1, praying twice too soon (C's angrygods() with
// ugangr 2 and Luck -6 has maxanger 12, so 1 in 4 is god_zaps_you(): faithful); bot seed 13
// died at turn 254 after m7f-c step 2 from a tainted kitten corpse; bot seed 4 died at turn 363
// after m11 step 8 (the new potion, scroll and spellbook rows shift the stream); bot seed 2 died
// at turn 379 after m12 step 6 (the vault roll reshapes every level); bot seed 1 died at turn 206
// after m16 step 6 (the graffiti roll per room); bot seed 3 died at turn 99 after m16 step 7 (the
// grave roll per room). Bot seed 1 played all 400 turns again until m22 step 3, where it choked
// at turn 48 on the second of two starting food rations (mksobj()'s pair, now kept); bot seed 4
// died at turn 150 after m23 step 2 (the two new dungeons' draws at new game) and bot seed 1 at
// turn 86; bot seed 2 plays all 400 turns. Bot seed 2 died at turn 86 after m24 step 3 (the
// quest dungeon's draws at new game) and 1 at turn 41; bot seed 3 plays all 400 turns. Bot seed 3
// died at turn 158 after m25 step 2 (exercise()'s draws and exerchk(); it plays all 400 turns with
// exercise neutralised, with the old hash); of bot seeds 1..20 only 15 and 19 play all 400 turns,
// so 15. Bot seed 15 died at turn 117 after m26 step 2 (dosounds()'s draws each turn; it plays
// all 400 turns with the sounds hook unregistered, with the old hash); of bot seeds 1..20 only 4
// and 14 play all 400 turns, so 4. After m26 step 4 (randomize_gem_colors()'s draws at new game;
// the old hash with them off) all of bot seeds 1..20 play 400 turns, so 4 stays; it still plays
// all 400 after m26 step 5 (the seven new food rows and the kicked object's breaktest() roll; the
// old hash with both off) and after m26 step 7 (the niches' and mineralize()'s draws on every new
// level; the old hash with both off; of bot seeds 1..20 all but 1, 8, 12, 15 and 16 play 400
// turns); all of bot seeds 1..20 play 400 turns after m27 step 1 (the themed-room draw and the
// stairs made before the corridors on every Dungeons of Doom level; the old hash with both off),
// so 4 stays; it still plays all 400 after m27 step 2 (the fill rooms and ten fills; the old hash
// with their PORTED entries off) and after m27 step 4 (the eight subroom and terrain shapes; the
// old hash with them gated out) and after m27 step 5 (the nineteen map-shaped rooms; the old
// hash with them gated out of PORTED). It still plays all 400 after m29 step 8 (nohands() counting
// M1_NOLIMBS in can_open, so snakes and worms no longer open doors; the old hash with it off),
// and after m30 step 4 (makemon()'s gender draw for every kind, the statues', figurines' and
// corpses' genders, sp_lev's find_montype() draw, the 1 in 10 flip of a changing form; the old
// hash with all of them off). It still plays all 400 after m31 step 4 (getbones()'s rn2(3) for
// every level made, DL1 at new game first; the old hash with that draw gated off; of bot seeds
// 1..20 all but 19 play 400 turns). It still plays all 400 after m32 step 1 (the door rolls when
// opening, walking into or closing a door, travel no longer opening doors, the #close offer on
// herself, the burdened fall down the stairs and maybe_wail(); the old hash with all of them
// gated off), and after m32 step 5 (her trail in state each turn, monsters and pets following
// it, 5.0's m_balks_at_approaching(); the old hash with settrack()/gettrack() and the balk
// gated off and the pet's goal as before), and after m32 step 6 (the amulets of guarding and
// flying, the ice box and the bag of tricks: new object rows move mkobj()'s draws and the
// amulet shuffle; the old hash with the four rows removed), and after m32 step 8 (the can of
// grease's row moves mkobj()'s tool draws; the old hash with the row removed), and after m33
// step 6 (the per-item "Fire" readies the stack into the quiver first; the old hash with the
// readying gated off), and after m34 step 5 (mm_aggression(): a randomly made kobold zombie
// attacks a randomly made kobold on DL1 at turn 381, and the `mgenmklev` table of level-made
// monsters is in state; the old hash with mm_aggression(), confusion's ALLOW_M and the table
// gated off), and after m34 step 7 (pet_ranged_attk(): the little dog lines up with a newt at
// turn 63 and score_targ() draws its rnd(5), with no ranged attack to make; the old hash with
// petRangedAttk() returning before best_target()). Bot seed 4 died at turn 244 after m34 step 9
// (mhitm_knockback()'s rn2(3) and rn2(6) on every qualifying hit, hers with a wielded weapon and
// every monster's AD_PHYS blow on her or on a monster: the stream moved, no knockback happened;
// it plays all 400 turns with the knockback gated off, with the old hash); of bot seeds 1..20
// all but 4, 8, 9, 13, 19 and 20 play 400 turns, so 1. It still plays all 400 after m35 step 1
// (the boomerang, grappling hook, scroll of punishment and novel rows move mkobj()'s weapon, tool,
// scroll and spellbook draws, the scroll shuffle draws once more, golems drop iron chains,
// boomerangs and grappling hooks; the old hash with the four probabilities 0, the scroll out of
// the shuffle and the golem drops off). It still plays all 400 after m35 step 6 (u_init_misc()'s
// handedness `rn2(10)` at new game, and the `handed` record: seed 20261034's hero is right-handed;
// the same 690 actions; the old hash with the draw gated off).
// Re-pick it the same way if a stream shift ends the run early again.
const MODS = [vanillaMod, soakKitMod];

describe('golden replay', () => {
  test('a soak run reproduces the pinned action count and final hash', { timeout: 60000 }, () => {
    const soaked = soak(MODS, {
      seed: golden.seed,
      turns: golden.turns,
      botSeed: golden.botSeed,
      checkEvery: 50,
    });
    expect(soaked.violations).toBeNull();

    const recorded = recordGame(MODS, { seed: golden.seed, width: 80, height: 21 }, soaked.log);
    expect(soaked.actions, CHANGED_MESSAGE).toBe(golden.actions);
    expect(recorded.hash, CHANGED_MESSAGE).toBe(golden.hash);
    expect(soaked.finalHash, CHANGED_MESSAGE).toBe(golden.hash);

    const replayed = runReplay(MODS, recorded);
    expect(replayed.hash, CHANGED_MESSAGE).toBe(golden.hash);
  });
});
