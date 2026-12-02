// Ending the game, and the amulet of life saving that can stop it. ref: src/end.c done(), savelife()
//
// Every death of the hero goes through `done()`, so a worn amulet of life saving can intercept
// it, and so can a mod's `beforeGameOver` hook (wizard mode).
// Not ported: the high-score "while attempting to cheat Death" reason (no score list), lava
// traps, a polymorphed hero who sticks to a monster ("You release it.": no sticking forms yet).
import { getPlayer, inventoryOf, type Ctx, type DefId, type Entity, type Msg } from '@nh/core';
import { removeFromInventory } from './items';
import { nomul } from './nomul';
import { discover } from './o_init';
import { monNam } from './perception';
import { P, hasProp, setIntrinsic, updateWornProps } from './props';
import { adjattrib } from './attrstate';
import { ownHp, upolyd } from './upoly';
import { hungerData, initUhunger } from './uhunger';
import { setUstuck, ustuck } from './hackmove';
import { setEndHow, type How } from './endstate';
import { isSwallowed } from './engulfstate';
import { setUgraveArise } from './ugrave';

export type { How } from './endstate';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/**
 * The hero dies of `killer` (a death reason key), unless her amulet of life saving saves her
 * or a `beforeGameOver` hook (wizard mode's "Die?") keeps the game going; check
 * `ctx.state.gameOver` afterwards; life saving does not save a genocided hero ("Unfortunately you
 * are still genocided..."). ref: src/end.c done(): `if (Lifesaved && how <=
 * GENOCIDED)` ("But wait..."), then `(wizard || discover) && !paranoid_query("Die?")`, both
 * ending in savelife(how), else the game ends.
 */
export function done(ctx: Ctx, killer: string, how: How = 'died'): void {
  const hero = getPlayer(ctx.state);
  if (hasProp(hero, P.LIFESAVED)) {
    say(ctx, 'lifesave.wait');
    // assumes that only one type of item confers LifeSaved property
    discover(ctx, 'nh:amulet_of_life_saving');
    say(ctx, hasProp(hero, P.BLINDED) ? 'lifesave.warm' : 'lifesave.glow');
    if (how === 'choking') say(ctx, 'lifesave.vomit');
    say(ctx, 'lifesave.better');
    say(ctx, 'lifesave.crumbles');
    const uamul = inventoryOf(ctx.state, hero.id).find((o) => o.c.item?.equipped === 'amulet');
    if (uamul) {
      // useup(uamul): setnotworn() gives no Amulet_off() feedback
      removeFromInventory(ctx, uamul.id);
      ctx.remove(uamul.id);
      updateWornProps(ctx.state, ctx.defs, hero.id);
    }
    // adjattrib(A_CON, -1, TRUE): no message; Fixed_abil keeps it
    adjattrib(ctx, 'con', -1, false);
    savelife(ctx, how);
    if (how !== 'genocided') return;
    say(ctx, 'lifesave.still_genocided');
  }
  setEndHow(ctx, how);
  // a monster with a personal name is no "a Medusa": '=@nh:medusa' is bare ("killed by Medusa")
  // ref: src/end.c done_in_by() (type_is_pname(): KILLED_BY)
  const mkiller = killer.slice(1) as DefId;
  const pname =
    killer.startsWith('@') &&
    ctx.defs.isMonster(mkiller) &&
    ctx.defs.monster(mkiller).flags.includes('pname');
  ctx.endGame({
    kind: 'died',
    killer: pname ? `=${killer}` : killer,
    turn: ctx.state.turn,
    depth: ctx.state.levels[ctx.state.currentLevel]?.depth ?? 1,
    level: hero.c.experience?.level ?? 1,
  });
  // a mod kept the game going: the hero lives on, as after "OK, so you don't die." (her
  // u.ugrave_arise is kept for the death wizard mode's "Die?" may still confirm; its "no"
  // clears it)
  if (ctx.state.gameOver === null) savelife(ctx, how, false);
}

/** expels(u.ustuck, ..., TRUE): engulf.ts registers it (it sits above end.ts) */
let savelifeExpels: ((ctx: Ctx, mon: Entity) => void) | null = null;
export function setSavelifeExpels(fn: (ctx: Ctx, mon: Entity) => void): void {
  savelifeExpels = fn;
}

/** ref: src/end.c savelife() */
function savelife(ctx: Ctx, how: How, resetArise = true): void {
  const hero = getPlayer(ctx.state);
  const xp = hero.c.experience;
  if (xp && xp.level < 1) xp.level = 1;
  const con = hero.c.attributes?.con ?? 10;
  const givehp = 50 + 10 * Math.trunc(con / 2);
  // her own hit points (parked while polymorphed); a polymorphed hero (Unchanging, or a death
  // that bypasses losing hit points) also gets the form's back
  const hp = ownHp(ctx.state);
  if (hp) {
    const uhpmin = Math.max(xp?.level ?? 1, 10); // minuhpmax(10)
    if (hp.max < uhpmin) hp.max = uhpmin;
    hp.cur = Math.min(hp.max, givehp);
  }
  const mh = hero.c.hp;
  if (upolyd(ctx.state) && mh) mh.cur = Math.min(mh.max, givehp);
  if ((hero.c.hunger?.nutrition ?? 900) < 500 || how === 'choking') initUhunger(ctx);
  // cure impending doom of sickness hero won't have time to fix: the sickness that killed her
  // has run out (`(Sick & TIMEOUT) == 1`)
  const hd = hungerData(ctx);
  if (hd.sick && hd.sick.remaining <= 1) hd.sick = null;
  // multi = -1: she can't move again during the current turn
  // (as nomulNow(): from inside a monster's move the extra energy is taken at once)
  const extra = nomul(ctx, 1, 'helpless.cheat_death', { key: 'lifesave.survived' });
  if (hero.c.actor) hero.c.actor.energy -= extra;
  if (resetArise) setUgraveArise(ctx, 'none'); // u.ugrave_arise = NON_PM
  setIntrinsic(hero, P.UNCHANGING, false); // HUnchanging = 0L
  const stuck = ustuck(ctx);
  if (stuck !== null) {
    const mon = ctx.state.entities[String(stuck)];
    // might drop hero onto a trap that kills her all over again
    if (mon && isSwallowed(ctx) && savelifeExpels) savelifeExpels(ctx, mon);
    else {
      if (mon) say(ctx, 'lifesave.released', { mon: monNam(ctx, mon) });
      setUstuck(ctx, null); // unstuck()
    }
  }
}
