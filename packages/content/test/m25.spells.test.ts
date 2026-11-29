// m25 step 7: chain lightning and the timed monster detection (the blessed potion, the spell at
// Skilled). The spell menu's sort and reorder are in spell.test.ts.
import {
  buildSnapshot,
  getPlayer,
  type DefId,
  type EntityId,
  type Json,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { CAST_BOOKS } from '../src/cast';
import { nhData } from '../src/items';
import { isKnown } from '../src/o_init';
import { canSpotMon } from '../src/perception';
import { P, hasProp, setItimeout, timeoutLeft } from '../src/props';
import { P_SKILLED } from '../src/skills';
import { KEEN } from '../src/spell';
import { SPELL_INFO } from '../src/spellcalc';
import { pwOf, setPw } from '../src/uenergy';
import { REMEMBERED_UNSEEN } from '../src/invis';
import { addMon } from './helpers';
import { defs, engine, levelSetup } from './itemHelpers';

type Setup = ReturnType<typeof levelSetup>;

const CHAIN = 'nh:spellbook_of_chain_lightning';
const DETECT = 'nh:spellbook_of_detect_monsters';
const ROOM = [
  '...............',
  '...............',
  '.......@.......',
  '...............',
  '...............',
];

function know(s: Setup, ids: string[]): void {
  (s.state.modData['nh'] as Record<string, Json>)['spells'] = ids.map((id) => ({
    id,
    retention: KEEN,
  }));
}

/** A hero who never fails a level 1-3 spell (Wis 25, a robe), with 100 Pw. */
function caster(rows = ROOM, seed = 1): Setup {
  const s = levelSetup(rows, seed);
  const h = getPlayer(s.state);
  if (h.c.attributes) h.c.attributes.wis = 25;
  const robe = s.carry('nh:robe');
  s.state.entities[String(robe)]!.c.item!.equipped = 'cloak';
  setPw(s.ctx, { uen: 100, uenmax: 100, uenpeak: 100 });
  return s;
}

/** `Z` and the first spell. */
function cast(s: Setup): StepResult {
  s.mod('nh:cast');
  return engine.step(s.state, { type: 'answer', promptId: 'cast-menu', value: 0 });
}

/** A monster that stays put: speed 0, `hp` hit points, awake unless `asleep`. */
function pinned(s: Setup, def: string, x: number, y: number, hp = 100, asleep = false): EntityId {
  const m = addMon(s.state, def, x, y, { asleep });
  const e = s.state.entities[String(m)]!;
  e.c.hp = { cur: hp, max: hp };
  e.c.actor!.speed = 0;
  return m;
}
const POTION = 'nh:potion_of_monster_detection' as DefId;
function blessedPotion(s: Setup): EntityId {
  const id = s.carry(POTION);
  s.state.entities[String(id)]!.c.item!.buc = 'blessed';
  return id;
}
const hpOf = (s: Setup, id: EntityId): number => s.state.entities[String(id)]?.c.hp?.cur ?? -1;

describe('the spellbook of chain lightning', () => {
  test('its row: a level 2 attack spell with no direction, castable', () => {
    const d = defs.object(CHAIN as DefId);
    expect(d.class).toBe('spellbook');
    expect(d.spellbook?.level).toBe(2);
    expect(d.prob).toBe(25);
    expect(d.descKey).toBeUndefined(); // "checkered" is shuffled
    expect(SPELL_INFO[CHAIN as DefId]).toEqual({ skill: 'attack_spell', dir: 'nodir' });
    expect(CAST_BOOKS).toContain(CHAIN);
  });
});

describe('casting chain lightning', () => {
  test('reaches three squares out, chains on from each monster it shocks, costs 1 Pw per link', () => {
    const s = caster();
    know(s, [CHAIN]);
    // the hero at (7, 2): east a jackal 3 out, another 3 past it; west one 4 out (too far)
    const near = pinned(s, 'nh:jackal', 10, 2);
    const chained = pinned(s, 'nh:jackal', 13, 2);
    const far = pinned(s, 'nh:jackal', 3, 2);
    const text = s.text(cast(s));
    expect(hpOf(s, near)).toBeLessThan(100);
    expect(hpOf(s, chained)).toBeLessThan(100);
    expect(hpOf(s, far)).toBe(100);
    expect(text.filter((t) => /^You shock the jackal[.!]$/.test(t))).toHaveLength(2);
    // 10 for the spell, 1 for each monster the zap chained past
    expect(pwOf(s.state).uen).toBe(88);
  });

  test('passes around peaceful monsters; a shock-resistant one stops the chain', () => {
    const s = caster();
    know(s, [CHAIN]);
    const peaceful = addMon(s.state, 'nh:jackal', 8, 2, { peaceful: true });
    s.state.entities[String(peaceful)]!.c.actor!.speed = 0;
    // west: a baby blue dragon 3 out stops the zap; a jackal 2 past it would be chained to
    const dragon = pinned(s, 'nh:baby_blue_dragon', 4, 2);
    const behind = pinned(s, 'nh:jackal', 2, 2);
    const text = s.text(cast(s));
    expect(hpOf(s, peaceful)).toBe(5);
    expect(s.state.entities[String(peaceful)]!.c.monster!.peaceful).toBe(true);
    expect(hpOf(s, dragon)).toBe(100);
    expect(hpOf(s, behind)).toBe(100);
    expect(text).toContain('The baby blue dragon resists.');
    expect(pwOf(s.state).uen).toBe(90);
  });

  test('kills a weak monster ("You kill the newt!") and wakes a sleeping one calmly', () => {
    const s = caster();
    know(s, [CHAIN]);
    const newt = pinned(s, 'nh:newt', 9, 2, 1);
    const sleeper = pinned(s, 'nh:jackal', 5, 2, 100, true);
    const text = s.text(cast(s));
    expect(s.state.entities[String(newt)]).toBeUndefined();
    expect(text).toContain('You kill the newt!');
    expect(text).toContain('The jackal wakes up.');
    expect(s.state.entities[String(sleeper)]!.c.monster!.asleep).toBe(false);
  });

  test('covers only open squares: not through a wall', () => {
    const s = caster(['.........', '...@-....', '.........']);
    know(s, [CHAIN]);
    // a wall at (4, 1): the jackal right behind it is not reached (the diagonal zaps round the
    // wall are spent)
    const lv = s.state.levels['dlvl1']!;
    lv.palette.push('nh:hwall' as DefId);
    lv.cells[1 * lv.width + 4] = lv.palette.length - 1;
    const behind = pinned(s, 'nh:jackal', 5, 1);
    cast(s);
    expect(hpOf(s, behind)).toBe(100);
    // the drawn path is the squares she sees it cross
    const s2 = caster();
    know(s2, [CHAIN]);
    const r = cast(s2);
    const ray = r.events.find((e) => e.type === 'ray');
    if (ray?.type !== 'ray') throw new Error('no ray');
    expect(ray.kind).toBe('lightning');
    // no monster: the eight first squares and the eight second ones straight on
    expect(ray.path).toHaveLength(16);
  });
});

describe('timed monster detection', () => {
  /** A dark room with a sleeping jackal far from her. */
  function dark(s: Setup): EntityId {
    const lv = s.state.levels['dlvl1']!;
    lv.lit = lv.lit.map(() => 0);
    s.state.monsterMemory['dlvl1'] = {};
    const j = pinned(s, 'nh:jackal', 14, 0, 100, true);
    s.step({ type: 'wait' }); // the view, dark now
    return j;
  }

  test('the spell at Skilled: monsters sensed for 21..60 turns, then no longer', () => {
    const s = caster();
    know(s, [DETECT]);
    nhData(s.ctx).skills!['divination_spell'] = P_SKILLED;
    const j = dark(s);
    // an `I` she remembers is forgotten
    s.state.monsterMemory['dlvl1']![String(3 * 15 + 1)] = REMEMBERED_UNSEEN;
    const jackal = () => s.state.entities[String(j)]!;
    expect(canSpotMon(s.ctx, jackal())).toBe(false);
    const text = s.text(cast(s));
    expect(text).toEqual([]); // no one-shot "You sense the presence of monsters."
    const h = getPlayer(s.state);
    const left = timeoutLeft(s.state, h, P.DETECT_MONSTERS);
    expect(left).toBeGreaterThanOrEqual(20);
    expect(left).toBeLessThanOrEqual(60);
    expect(canSpotMon(s.ctx, jackal())).toBe(true);
    expect(s.state.monsterMemory['dlvl1']).toEqual({});
    // in the view: the jackal shows where it is
    const shown = () => buildSnapshot(defs, s.state).entities.some((v) => v.id === j);
    expect(shown()).toBe(true);
    setItimeout(s.state, h, P.DETECT_MONSTERS, 1);
    s.step({ type: 'wait' });
    expect(hasProp(h, P.DETECT_MONSTERS)).toBe(false);
    expect(canSpotMon(s.ctx, jackal())).toBe(false);
    expect(shown()).toBe(false);
  });

  test('the blessed potion: 100..199 turns, 1 more once 300 are left; "You feel lonely." alone', () => {
    const s = caster();
    dark(s);
    const quaff = (): string[] => s.text(s.mod('nh:quaff', { item: blessedPotion(s) }));
    expect(quaff()).toEqual([]);
    const h = getPlayer(s.state);
    const left = timeoutLeft(s.state, h, P.DETECT_MONSTERS);
    expect(left).toBeGreaterThanOrEqual(99);
    expect(left).toBeLessThanOrEqual(199);
    expect(isKnown(s.state, defs, defs.object(POTION))).toBe(true);
    // already detecting: "a peculiar feeling"
    setItimeout(s.state, h, P.DETECT_MONSTERS, 300);
    expect(quaff()).toEqual(['You have a peculiar feeling for a moment, then it passes.']);
    expect(timeoutLeft(s.state, h, P.DETECT_MONSTERS)).toBe(300); // 1 more, and a turn gone
    // no monster on the level
    const t = caster();
    expect(t.text(t.mod('nh:quaff', { item: blessedPotion(t) }))).toEqual(['You feel lonely.']);
    expect(isKnown(t.state, defs, defs.object(POTION))).toBe(false);
  });
});
