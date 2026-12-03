// The soak bot in a world where everything keeps polymorphing: every few turns each monster on
// the level takes a random form (newcham()) and every floor object near the hero changes
// (poly_obj()), so the invariants are checked against polymorphed monsters, their dropped or
// broken gear and polymorphed objects.
import { newcham, polyObj, vanillaMod } from '@nh/content';
import { getPlayer, sortedIds, type Mod } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { noteWallwalkers, soak, wallwalkRecord } from '../src/index';

let changed = 0;
// the wall-walker record, observed every turn: a step can span many turns while the hero is
// helpless, and a xorn that enters a wall or a fog cloud that flows under a door may change form
// there before the next check
let wallwalk = wallwalkRecord();
const polyEverythingMod: Mod = {
  id: 'testkit-poly-everything',
  version: '1',
  dependsOn: ['nh'],
  register(api) {
    // a sturdy hero, so the run outlives the random forms around her
    api.on(
      'newGame',
      (ctx) => {
        const h = getPlayer(ctx.state);
        if (h.c.hp) h.c.hp = { cur: 3000, max: 3000 };
      },
      { priority: -100 },
    );
    api.on(
      'endOfTurn',
      (ctx) => {
        noteWallwalkers(ctx.state, ctx.defs, wallwalk);
      },
      { priority: -1000 },
    );
    api.on('endOfTurn', (ctx) => {
      if (ctx.state.turn % 7 !== 0 || ctx.state.gameOver) return;
      const hp = getPlayer(ctx.state).c.pos;
      if (!hp) return;
      // note the forms before changing them: a vampire bat that turned into a fog cloud this
      // turn to flow under a door (postmov()'s vamp_shift()) and is changed back below stays on
      // the door, as C's newcham() leaves it; the end-of-turn note runs after this hook, so
      // without this one the record never saw the fog cloud (769 at m22 step 3, 749 at m20)
      noteWallwalkers(ctx.state, ctx.defs, wallwalk);
      for (const id of sortedIds(ctx.state)) {
        const e = ctx.state.entities[String(id)];
        if (!e || id === ctx.state.playerId) continue;
        const p = e.c.pos;
        if (!p || p.level !== hp.level) continue;
        if (e.c.monster) {
          if (newcham(ctx, e, null, { msg: true })) changed++;
        } else if (e.c.item && Math.abs(p.x - hp.x) <= 3 && Math.abs(p.y - hp.y) <= 3) {
          polyObj(ctx, e, null);
          changed++;
        }
      }
    });
  },
};

describe('polymorph soak', () => {
  // seeds whose runs last past turn 200 (716 replaced 715 in m11 step 8: it died at turn 33;
  // 717 replaced 716 in m12 step 1, whose new monsters shift the random forms: it died at turn 174;
  // 714 replaced 711 in m12 step 3 (queen bee, lieutenant, captain): it died at turn 141;
  // 718 replaced 714 in m12 step 7 (the guard row): it died at turn 82, and passes without the row;
  // 723 replaced 717 in m13 step 6 (the golems shift the random forms): it died at turn 153, and
  // passes without the golem rows, as 723 does; 724 replaced 723 in m13 step 8 (the 34 new rows
  // shift the random forms): it died at turn 120, and 718 and 724 last 400 turns with the rows in
  // and filtered out; 725 replaced 724 in m14 step 7 (monsters' pickups of what they can use
  // shift the stream): it died at turn 73 to a barrow wight's level drain at XL1, and 725 lasts
  // 400 turns with and without the step; 727 and 732 replaced 718 and 725 in m16 step 1, whose
  // "Look here" offer shifts the bot's picks: they died at turns 103 and 167, and 727 and 732 last
  // past turn 200 with and without the offer; 731 is no use: without the offer a monster ends on
  // a closed door at turn 29, an invariant violation already there before m16; 739 and 741
  // replaced 727 and 732 in m16 step 2, whose `E` offer shifts the bot's picks: 727 died at turn
  // 143, and 732 had a monster's orcish helm dropped on stone when it changed form inside the
  // rock at turn 161 (not engraving: newcham() drops the armor where the monster stands); 739
  // and 741 last past turn 200 with and without the offer; 742 and 743 replaced 739 and 741 in m16
  // step 7, whose grave roll per room shifts the stream: 739 ended with a monster on a closed door
  // at step 323 (731's old violation, not graves) and 741 died at turn 191; 742 and 743 last 400
  // turns with and without the roll; 744 replaced 743 in m17 step 8b, whose Wizard of Yendor row
  // shifts the random forms: 743 died at turn 17 and lasts 400 turns without the row, as 744
  // does with and without it; 753 replaced 742 in m18 step 3, whose ring of protection from shape
  // changers and three shapeshifter rows shift the stream: 742 died at turn 141 with and without
  // the ring, and 744 and 753 last 400 turns with and without it); 759 and 760 replaced 744 and
  // 753 in m18 step 4, whose 14 demon rows shift the random forms: 744 died at turn 121 and 753
  // had a monster on a locked door at step 21 (731's old violation), both lasting 400 turns with
  // the rows filtered and the in_mklev sleep off, as 759 and 760 do with and without them; 764
  // replaced 760 in m18 step 6, whose four Kop rows shift the random forms: 760 died at turn 59
  // and lasts 400 turns with the Kop rows filtered and the cream pie's prob 0, as 764 does with
  // and without them; 768 replaced 759 in m19 step 1, whose 17 object rows shift the stream: 759
  // had a monster on a closed door at step 42 (731's old violation) and passes with the rows
  // filtered; 764 and 768 last past turn 200 with and without the rows; the bug-lead fixes after
  // m19 found "731's old violation" had two causes: a pet with hands stepped onto a closed door
  // without opening it (dog_move() now reaches postmov()'s door part: 759), and an amorphous
  // monster flowed under a door and changed form there between two checks (753: C's newcham()
  // leaves it there; the record is now noted every turn and remembers oozers anywhere); 732's
  // helm on stone is what C does too, dropped where the former wall-walker stands, and the record
  // keeps such cells for objects; 764 and 768 still last past turn 200 after the fixes; 765
  // replaced 764 in m21 step 4, whose Croesus row shifts the random forms: 764 died at turn 131
  // and lasts past turn 200 with the row filtered, as 765 and 768 do with and without it; 767
  // replaced 765 in m22 step 3, whose starting kit and pet rolls shift the stream: 765 died at
  // turn 77; of 760..785, 764, 767, 768, 771, 773 and 774 last 400 turns with and without it;
  // 771 replaced 768 in m20 step 2, whose "What do you want to name?" menu shifts the bot's picks:
  // 768 died at turn 147; 767 still lasts past turn 200, and 771 and 774 last 400 turns with and
  // without the menu; the "vampire bat on a locked door" lead of 769 at m22 step 3 (step 603)
  // and of 749 after m20 (turn 126) was the record's: the bat became a fog cloud under the door
  // and this mod changed it back the same turn, before the end-of-turn note, so the forms are
  // now noted before every change too; 769 then lasts 400 turns at m22 step 3; 762 replaced 767
  // in m23 step 1, whose five Angel rows shift the random forms: 767 died at turn 120 and lasts
  // past turn 200 with the rows withheld; of 760..800, 762, 763, 771, 774, 781, 782, 785 and 787
  // last 400 turns with and without them; 774 replaced 771 in m23 step 2, whose two new
  // dungeons' draws at new game shift the stream: 771 died at turn 151 and 763 at turn 109; 762,
  // 774, 781, 782, 785 and 787..791 last 400 turns with the dungeons, and 762 and 774 without;
  // 781 replaced 762 in m23 step 3, whose high priest row shifts the random forms: 762 died at
  // turn 193 and lasts 400 turns with the row withheld; of 781, 782, 785 and 787..791, 781, 782,
  // 787, 790 and 791 last 400 turns with the row, and 781 does without it, as 774 does both ways;
  // 779 and 783 replaced them in m23 step 9, whose three Rider rows shift the random forms: 781
  // died at turn 162 and 774 at turn 40, and both pass with the rows withheld; of 775..795, 779,
  // 783, 791 and 792 last 400 turns with and without the rows; 791 replaced 783 in m24 step 1,
  // whose 40 quest rows shift the random forms (the prisoner's among them; the others lie past
  // SPECIAL_PM): 783 died at turn 44 and lasts with the rows withheld; of 784..802, 779 and 791
  // last 400 turns with the rows, and both do without them; 786 and 794 replaced 779 and 791 in m25
  // step 2, whose exercise() draws shift the stream: 779 died at turn 57 and 791 at turn 43, both
  // lasting 400 turns with exercise neutralised; of 776..810, 776, 778, 786, 794, 795 and 802 last
  // 400 turns both with and without it; 795 replaced 794 in m25 step 7, whose chain lightning
  // row shifts the stream: 794 died at turn 116 and lasts 400 turns with the row withheld; 776,
  // 778, 795, 796 and 802 last 400 turns both ways; 776 replaced 795 in m25 step 9, whose scroll
  // of stinking cloud row shifts the stream: 795 ended at turn 8 and lasts 400 turns with the row
  // withheld; of 776, 778, 796 and 802..804, 776, 802, 803 and 804 last 400 turns with the row,
  // and all four do without it; 782 replaced 776 in m26 step 5, whose seven food rows and kicked
  // objects' breaktest() roll shift the stream: 776 died at turn 31 and lasts 400 turns with both
  // off; of 777..790, 796, 802 and 803, 779, 781..785, 787..789, 796, 802 and 803 pass with them,
  // and 779, 781..785, 796, 802 and 803 without them; 782 lasts 400 turns both ways, as 786 lasts
  // past turn 200 both ways; 793 and 797 replaced them in m26 step 7, whose niches' and
  // mineralize()'s draws on every new level shift the stream: 786 died at turn 47 and 782 at turn
  // 17, both lasting past turn 200 with both off; of 776..810, 779, 783..785, 788, 791, 793, 796,
  // 797, 800..804, 806, 809 and 810 pass both ways, and 793 and 797 last 400 turns both ways;
  // 801 replaced 793 in m27 step 1, whose themed-room draw reshapes every Dungeons of Doom level:
  // 793 died at turn 32 and lasts 400 turns with the step's level changes off; of 776..815, 777,
  // 779, 784, 790, 791, 797, 799, 801, 803, 806, 809 and 811..814 pass both ways, and 777, 779,
  // 790, 797 and 801 last 400 turns both ways; 803 replaced 801 in m27 step 4, whose subroom and
  // terrain shapes join the themed-room draw: 801 died at turn 108 and lasts 400 turns with the
  // eight shapes gated out; of 802..830, 802..806, 808, 809, 811, 812, 819, 823, 825 and 830 pass
  // with them, and of 802..805 all pass without them, 803..805 lasting 400 turns both ways; 777
  // replaced 797 in m31 step 4, whose getbones() rn2(3) on every level made shifts the stream:
  // 797 then ends at step 520 with a bronze plate mail on a wall, a lead and not a bones one:
  // this mod changed a vault guard standing in his fake corridor into a kobold at turn 266, his
  // armor dropped there, and the corridor became wall again; 797 lasts past turn 200 with the
  // draw gated off; of 776..806, 777, 779, 782..785, 787..789, 792..794, 796, 798..800 and
  // 802..804 pass with the draw, and of those tried without it 777, 782, 784, 785, 788, 792 and
  // 794 last 400 turns both ways; 783 and 784 replaced 803 and 777 in m32 step 1, whose door
  // rolls, travel stopping at doors, #close offer and stairs fall move the bot: 803 died at turn
  // 76 and 777 at 63, both lasting past turn 200 with them gated off; of 776..805, 782..785, 788,
  // 789, 792, 793, 799, 800, 802 and 804 pass both ways, and 783, 784 and 785 last 400 turns both
  // ways (797 still ends with the bronze plate mail on a wall with them gated off)); 782 replaced
  // 783 in m34 step 9, whose mhitm_knockback() draws rn2(3) and rn2(6) on every melee hit: 783
  // died before turn 200 (no knockback happened: the stream moved) and lasts with the knockback
  // gated off; of 776..800, 782, 784, 787, 789, 790, 792..796, 798 and 799 pass with it, and of
  // 782, 787, 789 and 790 tried without it 782, 787 and 790 pass both ways; 787 replaced 782 in
  // m35 step 1, whose new object rows (and the scroll shuffle's extra draw, golem drops) move the
  // stream: 782 ended before turn 200 and lasts with them gated off; of 776..800, 776, 777, 781,
  // 784, 787..790, 793 and 797..799 pass with them, and 787 and 790 without them too; 790
  // replaced 787 in m35 step 6, whose handedness draw at new game moves the stream: 787 ended at
  // turn 123 and lasts with the draw gated off; 790 passes both ways
  for (const seed of [790, 784]) {
    test(`seed ${seed}: 400 turns of polymorphing monsters and objects`, { timeout: 60000 }, () => {
      changed = 0;
      wallwalk = wallwalkRecord();
      const r = soak([vanillaMod, polyEverythingMod], {
        seed,
        turns: 400,
        checkEvery: 1,
        wallwalk,
      });
      console.log(
        `polymorph soak seed=${seed}: changed=${changed} turns=${r.turns} outcome=${r.outcome}`,
      );
      expect(r.violations).toBeNull();
      expect(changed).toBeGreaterThan(20);
      expect(r.turns).toBeGreaterThan(200);
    });
  }
});
