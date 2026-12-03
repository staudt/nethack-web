import { vanillaMod } from '@nh/content';
import { describe, expect, test } from 'vitest';
import { branchStartMod, soak } from '../src/index';

// The hero starts on the Mines staircase (branchStartMod); the bot takes branch stairs down 1
// time in 2, so every run enters the Mines and wanders there, with the stairs and branch
// invariants checked as it goes.
describe('soak in the Mines', () => {
  const deepest: number[] = [];
  // seeds re-picked when the game stream changes; 373 replaced 367 in m36 step 1, whose
  // breaktest() draw on every thrown object's landing moves the stream: with it none of the seven
  // goes below the top level (they all still enter the Mines), and with the old throw-site filter
  // 367 reaches level 2 again; of 368..385, 373 and 381 reach level 2 both ways (373 is the
  // first); 367 joined them in m32 step 8, whose can of
  // grease row moves the stream: with it none of the six goes below the top level; of 341..367
  // only 367 does (Mines level 3), and 340 still reaches level 2 with the row removed;
  // 340 joined them in m32 step 6, whose new
  // object rows (the amulets of guarding and flying, the ice box, the bag of tricks) and amulet
  // shuffle draws move the stream: with them none of the five goes below the top level (they all
  // still enter the Mines); of 301..340 only 340 does (Mines level 3), and it reaches level 2 with
  // the rows removed too; 274 replaced 275 in m30 step 6, whose
  // Hear_again() draws rn2(2) as a fainted hero comes to (275 stays on the top level with it and
  // reaches level 2 without; of 240..340 the same twelve seeds go below the top level both ways
  // but 275; 274 is the nearest); 300 replaced 288 in m29 step 1, whose
  // u_catch_thrown_obj() no longer rolls the catch while the missile would burden her past
  // Burdened (`calc_capacity(owt) <= SLT_ENCUMBER`): 275 stays on the top level with it and reaches
  // level 2 without; of 289..340 only 300, 311, 318, 321, 324 and 327 go below the top level with
  // it, and they all do without it too (300 is the first); 275 replaced 277 in m27 step 5, whose map-shaped
  // rooms join the themed-room draw (288 stays on the top level with them and reaches level 2
  // with the nineteen maps gated out of PORTED; of 270..300 only 272, 275 and 300 go below the
  // top level with them, none of those without them, so the pair covers both: 275 reaches level 2
  // with them, 288 without); 288 replaced 207 in m27 step 4, whose subroom
  // and terrain shapes join the themed-room draw (277 stays on the top level with them and reaches
  // level 2 with the eight shapes gated out; of 278..346 only 288, 292, 303, 315, 317 and 321 go
  // below the top level with them, none of those without them, so the pair covers both: 288
  // reaches level 2 with them, 277 without, and every seed enters the Mines either way); 277
  // replaced 212 in m27 step 1, whose
  // themed-room draw reshapes every Dungeons of Doom level (all five died on Mines level 1 with
  // it; of 213..390 only 238, 255, 263, 267, 274, 277, 282, 291, 294, 309, 345, 385 and 390 go
  // below the top level with it, and of those only 277 and 385 do with the step's level changes
  // off, where 120 does too; every one enters the Mines both ways); none in m26 step 8 (minefill's either/or monster
  // became one percent(50) draw: 120 now reaches Mines level 2 and 212 stays on the top level,
  // with the two old entries the other way round, so the set covers both); 207 and 212 replaced 204 in m26 step 7 (the
  // niches' and mineralize()'s draws on every new level: 204 died at turn 70 before entering the
  // Mines with them and reaches Mines level 2 with both off; of 205..240 none goes below the top
  // level both ways, so the pair covers both: 212 reaches level 2 with them, 207 without, and
  // both enter the Mines either way); 204 replaced 203 in m26 step 5 (the seven food
  // rows and kicked objects' breaktest() roll: 203 stays on the top level with them and reaches
  // Mines level 2 with both off; of 204..219 only 204, 207 and 211 go below the top level with
  // them, and 204 and 211 do without them); 203 replaced 178 in m26 step 2 (dosounds()'s
  // draws each turn: of 1, 77, 120, 178 and 179..200 only 187 goes below the top level with them,
  // and it does not without them; of 201..260 only 203, 218 and 219 do without them, and 203 and
  // 218 with them too); 178 replaced 136 in m25 step 2 (the exercise()
  // draws: of 1, 77, 120 and 130..185 only 140, 162, 178 and 180 go below the top level with them,
  // 136, 141, 142, 146, 157 and 178 without them; 132 stays on the top floor); 136
  // joined them in m24 step 3 (the quest
  // dungeon's draws at new game: of 1, 77 and 120..190 only 136, 141, 142, 146, 157, 178 and 187
  // go below the top level with them, none of those without them, where 120 still does); 120 replaced 105 in m22 step 2 (the eight kit
  // object rows: of 1, 77, 105, 116, 120, 128 and 130..138 only 120 (Mines level 3) and 133 and
  // 135 go below the top level with them, and 120 and 135 do without them); 105 replaced 97 in m21 step 5 (the Fort
  // Ludios portal's `rn2(3)` in every vault: of 98..129 only 105, 116, 120 and 128 go below the
  // top level, with and without it; 97 stays on it now); 97 replaced 32 in m21 step 1 (the Rogue level's
  // and Fort Ludios's layout draws: of 1, 32 and 77..98 only 86 and 97 go below the top level with
  // them, 77 without them, so the pair covers both); 77 replaced 71 in m19 step 2 (gnomes made with
  // the Mines' level carry a candle 1 time in 20: with that roll never succeeding 71 still
  // reaches level 3; with it, of 71..100 only 77, 94, 95 and 96 go below the top level); 71
  // replaced 26 in m19 step 1 (the 17 new object
  // rows moved the stream: of 1, 26 and 32..70 only 53 goes below the top level with them; 71
  // reaches Mines level 3 with the rows, 32 level 2 without them, so the pair covers both); 26 replaced 23 in m18 step 2 (the vampire rows
  // moved the stream: a dwarf dug the wall corner beside a Minetown door before the level's first
  // door check); 32 goes down to Mines level 2 (m16 step 4: the
  // turn's engraving scuff roll; seeds 2..31 stay on the top level now; 25 did before, since m12
  // step 6: the vault roll; 3 did before, since m12 step 5: the
  // sinks and altars of ordinary rooms; 44 did before, since m11 step 7: the new scrolls; seeds 2..43 stay on the top level now; 22 did before, since m11 step 6: the
  // new potions; 6 did before, since m11 step 5: the egg
  // and the bot's new "Sit" offer; 4 did before, since m11 step 4's gloves shuffle; 9 did before, since m11 step 1's new weapon rows shifted the weapon-class
  // picks; 5 did before, since m7f-d step 2's kicking
  // boots; 7 did before, since m7f-c step 2's new objects; 2 did before, since m7f-c step 1's room statue roll; 6 before, 11 before m7f-b step 2, 2 before
  // m7f-a step 3, 16 before m7f-a step 2, 5 before m7e step 6)
  for (const seed of [1, 77, 120, 274, 300, 340, 373]) {
    test(`seed ${seed}: 2000 turns from the Mines staircase`, { timeout: 120000 }, () => {
      const r = soak([vanillaMod, branchStartMod], { seed, turns: 2000, checkEvery: 5 });
      console.log(
        `soak mines seed=${seed}: outcome=${r.outcome} turns=${r.turns} dungeons=${JSON.stringify(r.dungeons)}`,
      );
      expect(r.violations).toBeNull();
      expect(r.dungeons['nh:mines']).toBeGreaterThanOrEqual(1);
      deepest.push(r.dungeons['nh:mines'] ?? 0);
    });
  }
  test('some run went below the Mines top level', () => {
    expect(Math.max(...deepest)).toBeGreaterThanOrEqual(2);
  });
});
