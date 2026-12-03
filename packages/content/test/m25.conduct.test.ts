// m25 step 3: conducts and achievements. ref: include/you.h struct u_conduct, enum achivements;
// src/insight.c show_conduct(), show_achievements(), record_achievement(); src/end.c disclose()
import { describe, expect, test } from 'vitest';
import {
  getPlayer,
  inventoryOf,
  type Ctx,
  type GameEvent,
  type GameState,
  type Msg,
} from '@nh/core';
import { heroWeapon, knownHitum } from '../src/combat';
import { bumpConduct, conductOf } from '../src/conduct';
import {
  achievements,
  addinvAchievements,
  recordAchievement,
  setPrize,
  sokobanInPlay,
} from '../src/achieve';
import { showConduct } from '../src/doconduct';
import { eatingConducts } from '../src/luck';
import { pluslvl } from '../src/hero';
import { doaltarobj } from '../src/align';
import { monsterDied } from '../src/mondeath';
import { addToInventory, mksobj } from '../src/index';
import { setGenocided } from '../src/vanquished';
import { addMon, setup } from './helpers';
import { ctxFor, render } from './itemHelpers';

const lines = (ctx: Ctx, final = false): string[] =>
  showConduct(ctx, final).map((m: Msg) => render(m));

const lists = (ev: GameEvent[]) => ev.flatMap((e) => (e.type === 'list' ? [e] : []));

/** A fresh Valkyrie game (her kitten counts as a pet) and a Ctx over it. */
function game(seed = 1) {
  const s = setup(['.@...'], seed);
  return { ...s, ctx: ctxFor(s.state) as unknown as Ctx };
}

const wizard = (state: GameState): void => {
  state.mods.push({ id: 'wiz', version: '1.0.0' });
};

describe('#conduct', () => {
  test('a new game: every conduct kept, in the present tense, no achievements', () => {
    const { ctx } = game();
    expect(lines(ctx)).toEqual([
      'You have gone without food.',
      'You have been an atheist.',
      'You have never hit with a wielded weapon.',
      'You have been a pacifist.',
      'You have been illiterate.',
      'You have never genocided any monsters.',
      'You have never polymorphed an object.',
      'You have never changed form.',
      'You have used no wishes.',
    ]);
  });

  test('the end-of-game disclosure uses the past tense', () => {
    const { ctx } = game();
    expect(lines(ctx, true)).toEqual([
      'You went without food.',
      'You were an atheist.',
      'You never hit with a wielded weapon.',
      'You were a pacifist.',
      'You were illiterate.',
      'You never genocided any monsters.',
      'You never polymorphed an object.',
      'You never changed form.',
      'You used no wishes.',
    ]);
  });

  test('is offered on herself, shows "Voluntary challenges:" and takes no time', () => {
    const { engine, state } = game();
    const offers = engine.query(state).actionsFor({ kind: 'self' });
    const offer = offers.find((o) => o.action.type === 'mod' && o.action.action === 'nh:conduct');
    expect(offer?.labelKey).toBe('action.nh:conduct');
    const turn = state.turn;
    const ev = engine.step(state, { type: 'mod', action: 'nh:conduct' }).events;
    expect(state.turn).toBe(turn);
    const [list] = lists(ev);
    expect(render({ key: list?.titleKey ?? '' })).toBe('Voluntary challenges:');
    expect(render(list?.items[0] ?? { key: '' })).toBe('You have gone without food.');
  });

  test('the diet lines: vegan after a food ration, vegetarian after milk, none after meat', () => {
    const { ctx } = game();
    bumpConduct(ctx, 'food');
    expect(lines(ctx)[0]).toBe('You have followed a strict vegan diet.');
    bumpConduct(ctx, 'unvegan');
    expect(lines(ctx)[0]).toBe('You have been vegetarian.');
    bumpConduct(ctx, 'unvegetarian');
    expect(lines(ctx)[0]).toBe('You have been an atheist.');
  });

  test('eating a newt breaks the foodless, vegan and vegetarian conducts at once', () => {
    const { ctx } = game();
    eatingConducts(ctx, ctx.defs.monster('nh:newt'));
    expect(
      ['food', 'unvegan', 'unvegetarian'].map((c) => conductOf(ctx.state, c as 'food')),
    ).toEqual([1, 1, 1]);
    // a lichen is vegan
    const b = game(2);
    eatingConducts(b.ctx, b.ctx.defs.monster('nh:lichen'));
    expect(conductOf(b.state, 'unvegan')).toBe(0);
    expect(conductOf(b.state, 'unvegetarian')).toBe(0);
  });

  test('wizard mode counts what she broke: "You have hit with a wielded weapon 3 times."', () => {
    const { ctx, state } = game();
    wizard(state);
    bumpConduct(ctx, 'weaphit', 3);
    bumpConduct(ctx, 'literate');
    bumpConduct(ctx, 'polypiles', 2);
    bumpConduct(ctx, 'polyselfs');
    const out = lines(ctx);
    expect(out).toContain('You have hit with a wielded weapon 3 times.');
    expect(out).toContain('You have read items or engraved 1 time.');
    expect(out).toContain('You have polymorphed 2 items.');
    expect(out).toContain('You have changed form 1 time.');
    // outside wizard mode the broken ones are simply not listed
    state.mods.pop();
    expect(lines(ctx).some((l) => l.includes('wielded weapon'))).toBe(false);
  });

  test('wishes and artifact wishes', () => {
    const wish = (wishes: number, arti: number): string[] => {
      const { ctx } = game();
      bumpConduct(ctx, 'wishes', wishes);
      if (arti) bumpConduct(ctx, 'wisharti', arti);
      return lines(ctx).filter((l) => l.includes('wish'));
    };
    expect(wish(1, 0)).toEqual(['You have used 1 wish.', "You haven't wished for any artifacts."]);
    expect(wish(1, 1)).toEqual(['You have used 1 wish (for an artifact).']);
    expect(wish(2, 2)).toEqual(['You have used 2 wishes (both for artifacts).']);
    expect(wish(3, 3)).toEqual(['You have used 3 wishes (all for artifacts).']);
    expect(wish(3, 1)).toEqual(['You have used 3 wishes (1 for an artifact).']);
    expect(wish(4, 2)).toEqual(['You have used 4 wishes (2 for artifacts).']);
  });

  test('Sokoban is reported once she has entered it', () => {
    const { ctx, state } = game();
    expect(lines(ctx).some((l) => l.includes('Sokoban'))).toBe(false);
    recordAchievement(ctx, 'soko');
    expect(sokobanInPlay(state)).toBe(true);
    expect(lines(ctx)).toContain("You haven't violated any of the special Sokoban rules.");
    bumpConduct(ctx, 'sokocheat', 2);
    expect(lines(ctx)).toContain('You have violated the special Sokoban rules twice.');
    expect(lines(ctx, true)).toContain('You violated the special Sokoban rules twice.');
  });

  test('genocides are listed by count', () => {
    const { ctx } = game();
    setGenocided(ctx, 'nh:newt');
    expect(lines(ctx)).toContain('You have genocided 1 type of monster.');
    setGenocided(ctx, 'nh:jackal');
    expect(lines(ctx, true)).toContain('You genocided 2 types of monsters.');
  });
});

describe('the counters at their sites', () => {
  test('a hero kill breaks pacifism, a kill she only caused (XKILL_NOCONDUCT) does not', () => {
    const { ctx, state } = game();
    const a = addMon(state, 'nh:newt', 3, 0);
    monsterDied(ctx as never, a, true, false, false, true);
    expect(conductOf(state, 'killer')).toBe(0);
    const b = addMon(state, 'nh:newt', 4, 0);
    monsterDied(ctx as never, b, true);
    expect(conductOf(state, 'killer')).toBe(1);
    const c = addMon(state, 'nh:newt', 4, 0);
    monsterDied(ctx as never, c, false); // a monster's kill
    expect(conductOf(state, 'killer')).toBe(1);
  });

  test('dropping a non-gold object on an altar breaks atheism, a monster dropping does not', () => {
    const { ctx, state } = game();
    const id = mksobj(ctx, ctx.defs.object('nh:dagger'), {});
    const dagger = state.entities[String(id)]!;
    doaltarobj(ctx, dagger, true);
    expect(conductOf(state, 'gnostic')).toBe(0);
    doaltarobj(ctx, dagger);
    expect(conductOf(state, 'gnostic')).toBe(1);
    expect(lines(ctx)).not.toContain('You have been an atheist.');
  });

  test('a hit with her wielded sword breaks weaponless conduct; a blow a shade ignores does not', () => {
    const { ctx, state } = game();
    for (const e of inventoryOf(state, state.playerId))
      if (e.c.item?.equipped === 'weapon') e.c.item.equipped = null;
    const swordId = addToInventory(
      ctx,
      state.playerId,
      mksobj(ctx, ctx.defs.object('nh:long_sword'), { init: false }),
    );
    const sword = state.entities[String(swordId)]!;
    sword.c.item!.equipped = 'weapon';
    const shade = state.entities[String(addMon(state, 'nh:shade', 2, 0))]!;
    shade.c.hp = { cur: 60, max: 60 };
    const fctx = ctx as unknown as Ctx;
    sword.c.item!.buc = 'uncursed'; // an iron long sword passes through a shade
    knownHitum(fctx, shade.id, heroWeapon(fctx, sword), true, null);
    expect(shade.c.hp.cur).toBe(60);
    expect(conductOf(state, 'weaphit')).toBe(0);
    const newt = state.entities[String(addMon(state, 'nh:newt', 0, 0))]!;
    newt.c.hp = { cur: 60, max: 60 };
    knownHitum(fctx, newt.id, heroWeapon(fctx, sword), true, null);
    expect(newt.c.hp.cur).toBeLessThan(60);
    expect(conductOf(state, 'weaphit')).toBe(1);
    expect(lines(ctx)).toContain('You have been a pacifist.');
  });

  test('the starting pet counts as a pet', () => {
    const { state } = game();
    expect(conductOf(state, 'pets')).toBeGreaterThan(0);
  });
});

describe('achievements', () => {
  test('shown only at the end or in wizard mode, in the order reached', () => {
    const { ctx, state } = game();
    recordAchievement(ctx, 'mine');
    recordAchievement(ctx, 'shop');
    recordAchievement(ctx, 'mine'); // no repeat
    expect(achievements(state)).toEqual(['mine', 'shop']);
    expect(lines(ctx).some((l) => l.includes('Gnomish'))).toBe(false);
    const fin = lines(ctx, true);
    expect(fin.slice(-4)).toEqual([
      '',
      'Achievements:',
      'You entered the Gnomish Mines.',
      'You entered a shop.',
    ]);
    wizard(state);
    expect(lines(ctx).slice(-2)).toEqual([
      'You have entered the Gnomish Mines.',
      'You have entered a shop.',
    ]);
  });

  test('a new rank, with the gender she had then', () => {
    const { ctx, state } = game();
    const xp = getPlayer(state).c.experience!;
    xp.level = 2;
    pluslvl(ctx as never, state.playerId, false);
    expect(xp.level).toBe(3);
    expect(achievements(state)).toEqual(['rnk1:f']);
    // Xp 4 and 5 are the same rank
    pluslvl(ctx as never, state.playerId, false);
    expect(achievements(state)).toEqual(['rnk1:f']);
    expect(lines(ctx, true).slice(-2)).toEqual([
      'Achievement:',
      'You attained the rank of Skirmisher.',
    ]);
  });

  test('the Bell and the prizes when she picks them up; "handled" once she lost the Bell', () => {
    const { ctx, state } = game();
    const bell = mksobj(ctx, ctx.defs.object('nh:bell_of_opening'), {});
    addToInventory(ctx, state.playerId, bell);
    const stone = mksobj(ctx, ctx.defs.object('nh:luckstone'), {});
    setPrize(ctx, 'mines', stone);
    addinvAchievements(ctx, 'nh:luckstone', stone);
    expect(achievements(state)).toEqual(['bell', 'mine_prize']);
    expect(lines(ctx, true).slice(-2)).toEqual([
      'You had the Bell of Opening.',
      'You completed the Gnomish Mines.',
    ]);
    ctx.remove(bell);
    expect(lines(ctx, true)).toContain('You handled the Bell of Opening.');
  });

  test('the disclosure asks about conduct "and achievements" when there are any', () => {
    const { engine, state } = game();
    recordAchievement({ state }, 'tmpl');
    getPlayer(state).c.hp!.cur = 1;
    const ev: GameEvent[] = [];
    addMon(state, 'nh:soldier_ant', 2, 0, { energy: 100 });
    for (let i = 0; i < 300 && !state.gameOver; i++)
      ev.push(...engine.step(state, { type: 'mod', action: 'nh:waitanyway' }).events);
    const conduct = lists(ev).find((l) => l.titleKey === 'conduct.title');
    expect(conduct?.ask).toBe('end.ask.conduct_ach');
    expect(render({ key: 'end.ask.conduct_ach' })).toBe(
      'Do you want to see your conduct and achievements?',
    );
    expect(conduct?.items.map((m) => render(m))).toContain('You entered a temple.');
  });
});
