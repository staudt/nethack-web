import { describe } from 'vitest';
import { shapeshiftSoaks } from './helpers/shapeshift';

// The soak bot among shapeshifters: every few turns a vampire, vampire lord, chameleon or
// doppelganger is made near the hero while fewer than four shapeshifters live on her level, so the
// invariants are checked while they change form on their own, shift back when hurt, rise again
// when killed in another form, slip under doors as fog and follow her between levels. Every turn
// each `cham` entry (a shapeshifter's true kind) must name a living monster and a shapeshifter
// kind.
describe('shapeshifter soak', () => {
  // seeds whose runs reach turn 2000 (searched over 31..50 in m18 step 3: the others die, mostly
  // of rotten corpses the bot eats or of a doppelganger's nasty forms, despite the healing; 47
  // replaced 36 in m18 step 6, whose four Kop rows shift the random forms: 36 died at turn 1339
  // and reaches 2000 with the Kop rows filtered and the cream pie's prob 0, as 47 does with and
  // without them; 69 replaced 32 in m19 step 1, whose 17 object rows shift the stream: 32 died at
  // turn 387 and reaches 2000 with the rows filtered, as 47 and 69 do with and without them; the m19 step 3 djinni row moved the random forms
  // again: 47 and 69 then hit the in-wall bug lead (newcham inside a wall), and both pass with the
  // row filtered; 74 and 156 reach 2000 turns both ways; that bug lead, and 88's and 90's (a
  // monster in a wall or a locked door) and 48's two objects on stone at m18 step 6, were the
  // invariant's: the hero fainted, so one step spanned dozens of turns in which a xorn-form
  // chameleon entered a wall, or an ochre jelly a door, and changed form there, which C's
  // newcham() allows (no relocation: maybe_set_terrain_effects() only handles liquids), and the
  // hero then killed the former xorn in the stone, its gold staying there as in C; the record is
  // now noted every turn below and keeps those cells for objects, and 47, 69 and 88 reach 2000;
  // m21 step 1's layout draws: 74 died at turn 77, of 157..170 only 157, 158 and 167 reach 2000
  // with them, and 157 and 156 do with and without them; 174 and 177 replaced 156 and 157 in m21
  // step 4, whose Croesus row shifts the random forms: 156 ended at turn 2011 with 19 shifts and
  // 157 died at turn 569, both reaching 2000 with the row filtered; of 158..188 only 174, 175,
  // 177 and 185 reach 2000 with the row, and 174 and 177 do with and without it; 190 replaced
  // 174 in m22 step 2, whose eight kit object rows shift the stream: 174 died at turn 786; of
  // 174..190 only 177, 183, 188 and 190 reach 2000 with the rows, and 190 does with and without;
  // 201 replaced 190 in m22 step 3, whose starting kit and pet rolls shift the stream: 190 died
  // at turn 532 with 18 shifts; of 191..204 only 200, 201 and 203 reach 2000 with it, and 201
  // does with and without it; 205 and 208 replaced 177 and 201 in m22 step 6, whose staggering
  // blow draws rnd(100) when the bare-handed Valkyrie (no suit, no shield) hits for more than 1:
  // 177 died at turn 229 and 201 at turn 1210, both reaching 2000 with the draw neutralised; of
  // 202..211 only 205, 206 and 208 reach 2000 with it, and 205 does with and without it; 214 and
  // 216 replaced 205 and 208 in m22 step 8, whose valkyrie row makes tt_doppel()'s valkyrie roll
  // a valkyrie form instead of no form: 205 died at turn 1032 and 208 at turn 1431, both reaching
  // 2000 with that roll neutralised; of 209..226 only 214, 216, 218, 220 and 222 reach 2000 with
  // it, and 214, 216 and 222 do with and without it; 227 and 238 replaced 214 and 216 in m20
  // step 2, whose "What do you want to name?" menu shifts the bot's picks: 214 died at turn 102 and
  // 216 at turn 39; of 214..256 only 227, 238, 239, 241, 244, 246, 250, 251, 253 and 254 reach
  // 2000 with the menu, and 227, 238, 239, 246, 251 and 254 do with and without it; 246 replaced
  // 227 in m23 step 1, whose five Angel rows shift the random forms: 227 died at turn 1768 and
  // reaches 2000 with the rows withheld; of 238, 239, 246, 251 and 254 only 238 and 246 reach
  // 2000 with the rows, and both do without them; 258 and 272 replaced 246 and 238 in m23 step 2,
  // whose two new dungeons' draws at new game shift the whole stream: 246 died at turn 1341 and
  // 238 at turn 551; of 238..280 only 258, 260, 271, 272, 275, 278 and 280 reach 2000 with the
  // dungeons, and 258 and 272 do without them; 271 and 275 replaced 258 and 272 in m23 step 3,
  // whose high priest row shifts the random forms: 258 died at turn 284 and 272 at turn 597, both
  // reaching 2000 with the row withheld; of 260, 271, 275, 278 and 280..287 only 271 and 275
  // reach 2000 with the row, and both do without it; 315 replaced 275 in m23 step 7, whose
  // salamander, fire vortex and steam vortex rows shift the random forms: 275 died at turn 1601,
  // reaching 2000 with the rows withheld; of 288..323 only 301, 307, 313 and 315 reach 2000 with
  // the rows, and 315 does without them; 316 replaced 315 in m24 step 1, whose 40 quest rows
  // shift the random forms and give the doppelganger's quest-guardian pick real rows: 315 made
  // only 11 shifts and passes with the rows withheld; of 316..331 only 316, 319, 325 and 329 reach
  // 2000 with the rows, and 316 and 319 do without them; 319 replaced 271 in m24 step 2, whose
  // mirror, crystal ball and lenses rows shift the random objects: 271 died at turn 671 and
  // reaches 2000 with the three objects withheld; 301, 313, 316, 319, 325 and 329 reach 2000 both
  // with and without them (307 dies at turn 432 without); 379 and 381 replaced 316 and 319 in
  // m24 step 3, whose quest dungeon draws at new game shift the stream: 316 died at turn 170 and
  // 319 at turn 1781; of 301, 313, 325, 329 and 330..420, 332, 343, 344, 352, 353, 367, 370, 379,
  // 381, 383, 388 and more above 390 reach 2000 with the quest, and of those checked only 379 and
  // 381 do without it); 432 and 434 replaced 379 and 381 in m25 step 2, whose exercise() draws
  // shift the stream: 379 died at turn 881 and 381 at turn 175, both reaching 2000 with exercise
  // neutralised; of 382..461 only 432, 434, 435, 439, 442, 444, 445 and 460 reach 2000 with it,
  // and 432 and 434 do without it too; 439 replaced 432 in m25 step 7, whose chain lightning row
  // shifts the stream: 432 died at turn 688 and reaches 2000 with the row withheld; of 435, 439,
  // 442, 444, 445 and 460 only 439 and 442 reach 2000 with the row, and both do without it;
  // 463 replaced 434 in m25 step 9, whose scroll of stinking cloud row shifts the stream: 434 died
  // at turn 597 and reaches 2000 with the row withheld; of 435, 442, 444, 445, 460 and 461..476
  // only 444, 460, 463, 465, 466, 470, 471 and 474..476 reach 2000 with the row, and only 463 and
  // 471 do without it; 444 replaced 439 in m25 step 10, whose cloud trails (the fog cloud a
  // vampire becomes leaves vapor each turn, a draw per puff) shift the stream: 439 died at turn
  // 699 and reaches 2000 with the trails and the steam vortex's death cloud off; of 444, 460,
  // 465, 466, 470 and 471 only 444, 466 and 470 reach 2000 with them, and all three do without;
  // 466 replaced 444 in m26 step 2, whose dosounds() draws each turn shift the stream: 444 died at
  // turn 235 and reaches 2000 with the sounds hook unregistered; of 460, 465, 466, 470, 471 and
  // 474..476 only 466 and 470 reach 2000 with the draws, and both do without them; 467 and 495
  // replaced 466 and 463 in m26 step 4, whose randomize_gem_colors() draws at new game shift the
  // whole stream: 466 died at turn 419 and 463 made only 5 shapeshifters, both passing with the
  // draws off; of 467..506 only 467, 469, 475, 478, 485, 489, 490, 492, 495, 496 and 499 reach
  // 2000 with the draws, and only 467 and 495 do without them; 475 replaced 495 in m26 step 5,
  // whose seven food rows and kicked objects' breaktest() roll shift the stream: 495 died at turn
  // 971 and reaches 2000 with both off; of 463, 466 and 468..475 only 471, 474 and 475 reach 2000
  // with them, and only 475 does without them (467 does both ways); 491 replaced 467 in m27 step
  // 1, whose themed-room draw reshapes every Dungeons of Doom level: 467 died at turn 970 and
  // reaches 2000 with the step's level changes off; of 476..523 only 491, 493, 507, 516 and 523
  // reach 2000 with them, and all five do without them (475 does both ways); 507 and 523 replaced
  // 491 and 475 in m27 step 2, whose fill rooms and fills reshape some Dungeons of Doom levels:
  // 491 died at turn 1221 and 475 at 1697; of 493, 507, 516 and 523, 507 and 523 pass with them
  // (493 with only 21 shifts, 516 died at turn 707), and both pass with the step's PORTED entries
  // off; 528 and 561 replaced 507 and 523 in m27 step 4, whose eight subroom and terrain shapes
  // join the themed-room draw: 507 died at turn 643 and 523 at 254, both reaching 2000 with the
  // shapes gated out of PORTED; of 524..574, 525, 528, 531, 540, 545, 549 and 561
  // reach 2000 with 20 shifts or more with them, and only 528 and 561 do without them too
  // 585 and 587 replaced 528 and 561 in m27 step 5, whose map-shaped rooms join the themed-room
  // draw: 528 died at turn 1592 and 561 at 1195; of 562..609, 563, 564, 567, 571, 573, 577, 582,
  // 585, 587, 593, 600 and 601 reach 2000 with them, and only 585, 587 and 600 do with the
  // nineteen maps gated out of PORTED; 590 replaced 587 in m29 step 8, whose nohands() fix (C
  // counts M1_NOLIMBS, so snakes, worms and eels open no doors) reshapes the monsters' moves: 587
  // died at turn 820 and reaches 2000 with the fix off; of 587..598 only 590, 592 and 593 reach
  // 2000 with it, and 590 and 593 do without it (585 does both ways); 593 replaced 585 in m30
  // step 2, whose graves, minerals and buried treasure keep what they bury (and the grave's
  // bell) on every level: 585 died at turn 1930 and reaches 2000 with the burial off; of
  // 591..614 only 592, 593, 594, 597, 600, 601, 612 and 613 reach 2000 with it, and 592, 593,
  // 600, 601, 612 and 613 do without it; 600 replaced 590 in m30 step 4, whose gender draws
  // (every monster made, statues, figurines, a changing form's 1 in 10 flip) shift the stream:
  // 590 made only 17 shifts and passes with the draws off; of 590, 592, 600, 601, 612 and 613
  // only 600 and 613 pass with them, and all six without them (593 passes with them); 613 and 621
  // replaced 593 and 600 in m31 step 4, whose getbones() rn2(3) on every level made shifts the
  // stream: 593 died at turn 265 and 600 made only 4 shapeshifters, both reaching 2000 with the
  // draw gated off; of 562..641, 562, 567, 570, 579, 581, 582, 589, 590, 604, 607, 611, 612,
  // 613, 615, 618, 621, 623, 624, 627, 634 and 635 reach 2000 with it, and only 589, 613, 621
  // and 623 do without it; 589 and 623 replaced 613 and 621 in m32 step 1, whose door rolls,
  // travel stopping at doors, #close offer and stairs fall move the bot: 613 died at turn 735
  // and 621 at 1405; of 562, 567, 570, 579, 581, 582, 589, 590, 604, 607, 611, 612, 615, 618,
  // 623, 624, 627, 634, 635 and 642, 567, 570, 581, 582, 589, 607, 615, 618, 623, 624 and 635
  // reach 2000 both ways; 570 replaced 589 in m32 step 3, whose "Call a ...:" prompts after an
  // unknown type's use take the bot's text answers: 589 died at turn 1602 and reaches 2000 with
  // trycall() gated off; of 567, 570, 581, 582, 607, 615, 618, 624 and 635, 570, 582, 607, 615
  // and 618 reach 2000 with it, and 570, 582 and 607 (those checked) do without it; 615 and 649
  // replaced 570 and 623 in m32 step 5, whose trail (monsters and pets follow her out of sight)
  // and keeping distance (5.0's m_balks_at_approaching()) reshape the monsters' moves: 570 died
  // at turn 706 and 623 at 727, both reaching 2000 with the trail and the balk gated off; of 567,
  // 581, 582, 607, 615, 618, 624, 635 and 642..693, 615, 649, 653, 658, 659, 675, 681, 684, 685,
  // 688 and 692 reach 2000 with them, and 615, 649, 653, 658, 681, 684, 685 and 688 do without
  // 697 and 746 replaced 615 and 649 in m32 step 6, whose new object rows (the amulets of
  // guarding and flying, the ice box, the bag of tricks) and amulet shuffle draws move the
  // stream: 615 died at turn 448 and 649 at 1554, both reaching 2000 with the rows removed (step
  // 5's runs); of 653, 658, 681, 684, 685, 688 and 694..757, 696, 697, 704, 706, 711, 713, 722,
  // 734, 736, 743, 745, 746, 751 and 752 reach 2000 with them, and 697, 704, 711, 746 and 752 do
  // without them too; 752 replaced 697 in m33 step 7, whose safe_wait refuses the bot's waits
  // next to a hostile: 697 died at turn 717 and reaches 2000 with safe_wait neutralised; of 697,
  // 704, 711 and 752 only 752 reaches 2000 with it (704 died at 940, 711 at 783), and 697, 704
  // and 752 do without it; 697 replaced 746 in m34 step 3, whose mind flayers' `!rn2(20)` blast
  // draw (a chameleon in mind flayer form) moves the stream: 746 died at turn 1116 (totally
  // digested by a purple worm) and reaches 2000 with the blast gated off; of 694..799, 697, 698,
  // 701, 706, 709, 714, 718, 721, 722, 731, 736, 739, 741, 743, 748, 751, 752, 756, 764, 767,
  // 769, 777, 779, 787, 791 and 793 reach 2000 with it, and 697, 698, 701, 706, 709 and 714 (those
  // checked) do without it; 698 and 739
  // replaced 752 and 697 in m34 step 7, whose pets' ranged attacks (score_targ()'s rnd(5) for
  // every lined-up target) move the stream: 752 died at turn 299 (a mind flayer form ate her
  // brain) and 697 at 253, both reaching 2000 with pet_ranged_attk() and dog_move()'s
  // best_target() gated off; of 698, 699..703, 706, 709, 714, 718, 721, 722, 731, 736, 739, 741,
  // 743, 748, 751, 756, 764, 767, 769, 777, 779, 787, 791 and 793, 698, 702, 706, 714, 739, 741,
  // 748 and 779 reach 2000 with them, and 698, 739, 741 and 748 do without them too
  // (480 s: the full parallel `pnpm check` can slow a 2000-turn run several-fold; m23 step 2's
  // seed 258 took about 70 s alone with coverage and over 240 s there)
  // (seed 739 runs in soak.shapeshift2.test.ts, on another worker); 805 replaced 698 in m34 step
  // 9, whose mhitm_knockback() draws rn2(3) and rn2(6) on every melee hit: 698 died at turn 919
  // (no knockback happened: the stream moved) and reaches 2000 with the knockback gated off; of
  // 699..703, 706, 709, 714, 718, 721, 722, 731, 736, 741, 743, 748, 751, 756, 764, 767, 769, 777,
  // 779, 787, 791, 793 and 801..820, 764, 801, 802, 805, 806 and 814 reach 2000 with it, and of
  // those only 805 and 806 do without it too; 822 (here) and 829 (soak.shapeshift2) replaced 805
  // and 739 in m35 step 1, whose new object rows, scroll shuffle draw and golem drops move the
  // stream: 805 died at turn 598 and 739 at 929, both reaching 2000 with them gated off; of 698,
  // 702, 706, 714, 741, 748, 764, 779, 801, 802, 806 and 814..850, 779, 822, 829, 830, 833, 839,
  // 841 and 848 reach 2000 with them, and 822, 829, 830 and 848 do without them too; 848 replaced
  // 829 (soak.shapeshift2) in m35 step 6, whose handedness draw at new game moves the stream: 829
  // died at turn 295 and reaches 2000 with the draw gated off; of the spares 830 and 848, 848
  // reaches 2000 both ways (830 does not with the draw); 822 still does; 857 (here) and 863
  // (soak.shapeshift2) replaced 822 and 848 in m36 step 1, whose breaktest() draw (`rn2(100)`)
  // on every thrown object's landing moves the stream: 822 died at turn 596 and 848 at 271, both
  // reaching 2000 with the old egg/pie/melon/potion filter at the throw sites; of 849..872, 857,
  // 863 and 868 reach 2000 with the draw, and 857 and 863 without it too
  shapeshiftSoaks([857]);
});
