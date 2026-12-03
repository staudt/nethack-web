// m35 step 1: the six missing objects (the heavy iron ball, iron chain, scroll of punishment,
// boomerang, grappling hook and novel) and their class rules: their C rows are convert.test.ts's;
// here the classes' symbols and names, the novel's Discworld title, pets leaving balls and
// chains alone, the ball's and chain's damage, wishing for an "iron ball", and the random
// spellbooks that are never novels (SPBOOK_no_NOVEL). Golems' drops: m13.golem.test.ts.
import { createRng, inventoryOf, seedRng, type DefId, type Entity, type GameState } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { messagesEn, mksobj, readobjnam, wishNames, initedog, UNDEF, APPORT } from '../src/index';
import { dogfood } from '../src/dog';
import { dmgval } from '../src/dmgval';
import { OC_SYM } from '../src/opt';
import { SPBOOK_NO_NOVEL, mkobj, pickObjectOfClass } from '../src/mkobj';
import { NOVEL, SIR_TERRY_NOVELS, novelIdx } from '../src/noveltitle';
import { addMon, setup } from './helpers';
import { ctxFor, defs, freshState, render } from './itemHelpers';

const name = (s: GameState, e: Entity): string => render(defs.itemName(s, e) as never);

describe('the six objects', () => {
  test('their classes, symbols and names', () => {
    const want: [string, string, string, string][] = [
      ['nh:heavy_iron_ball', 'ball', '0', 'heavy iron ball'],
      ['nh:iron_chain', 'chain', '_', 'iron chain'],
      ['nh:scroll_of_punishment', 'scroll', '?', 'scroll of punishment'],
      ['nh:boomerang', 'weapon', ')', 'boomerang'],
      ['nh:grappling_hook', 'tool', '(', 'grappling hook'],
      ['nh:novel', 'spellbook', '+', 'novel'],
    ];
    for (const [id, cls, ch, en] of want) {
      const d = defs.object(id as DefId);
      expect(d.class).toBe(cls);
      expect(d.glyph.ch).toBe(ch);
      expect(messagesEn[d.nameKey]).toBe(en);
    }
    // def_oc_syms[]: pickup_types names the new classes by these
    expect(OC_SYM.ball).toBe('0');
    expect(OC_SYM.chain).toBe('_');
    // the novel is never shuffled: "paperback book" until its type is known
    expect(messagesEn['nh:novel.desc']).toBe('paperback book');
  });

  test('a new novel is named with a Discworld title and keeps its index', () => {
    const titles = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const state = freshState(seed);
      const ctx = ctxFor(state);
      const id = mksobj(ctx, defs.object(NOVEL), { init: true });
      const e = state.entities[String(id)]!;
      const t = e.c.item!.name!;
      expect(SIR_TERRY_NOVELS).toContain(t);
      expect(SIR_TERRY_NOVELS[novelIdx(state, id)]).toBe(t);
      titles.add(t);
      state.discovered.push(NOVEL);
      expect(name(state, e)).toBe(`novel named ${t}`);
    }
    expect(titles.size).toBeGreaterThan(1);
  });

  test('wishing for an "iron ball" gives the heavy iron ball (spellings[])', () => {
    const names = wishNames(freshState(1), defs, messagesEn);
    expect(readobjnam('iron ball', names)).toMatchObject({
      what: { kind: 'type', type: 'nh:heavy_iron_ball' },
    });
    expect(readobjnam('heavy iron ball', names)).toMatchObject({
      what: { types: ['nh:heavy_iron_ball'] },
    });
    expect(readobjnam('iron chain', names)).toMatchObject({ what: { types: ['nh:iron_chain'] } });
  });
});

describe('class rules', () => {
  test('dmgval(): the ball does 1d25, the chain 1d4+1 (no enchantment)', () => {
    const state = freshState(1);
    const ctx = ctxFor(state);
    const rng = createRng(seedRng(7));
    const newt = defs.monster('nh:newt' as DefId);
    const giant = defs.monster('nh:hill_giant' as DefId);
    for (const [id, lo, hi] of [
      ['nh:heavy_iron_ball', 1, 25],
      ['nh:iron_chain', 2, 5],
    ] as const) {
      const def = defs.object(id);
      const e = state.entities[String(mksobj(ctx, def, { init: false }))]!;
      e.c.item!.spe = 5;
      const seen = new Set<number>();
      for (let i = 0; i < 600; i++)
        for (const mon of [newt, giant]) {
          const d = dmgval(rng, e, def, mon);
          expect(d).toBeGreaterThanOrEqual(lo);
          expect(d).toBeLessThanOrEqual(hi);
          seen.add(d);
        }
      expect(Math.min(...seen)).toBe(lo);
      expect(Math.max(...seen)).toBe(hi);
    }
  });

  test('pets never fetch a ball or chain (dogfood UNDEF, nofetch[]), but do a dagger', () => {
    // a two-square closet: the kitten on the item, the hero beside it, waiting (searched: the
    // dagger is taken within the turns, so the rule, not the luck, keeps the ball and chain)
    const ROOM = ['----', '|@.|', '----'];
    const taken = (item: string): boolean => {
      const s = setup(ROOM, 3);
      const ctx = Object.assign(ctxFor(s.state), { interrupt() {}, endGame() {} }) as never;
      const pet = addMon(s.state, 'nh:kitten', 2, 1);
      const m = s.state.entities[String(pet)]!;
      m.c.hp = { cur: 12, max: 12 };
      m.c.actor!.speed = 18;
      initedog(ctx, pet, true);
      const it = mksobj(ctxFor(s.state), defs.object(item as DefId), {
        init: false,
        at: { level: 'dlvl1', x: 2, y: 1 },
      });
      const k = s.state.entities[String(pet)]!;
      const o = s.state.entities[String(it)]!;
      expect(dogfood(ctxFor(s.state), k, o)).toBe(item === 'nh:dagger' ? APPORT : UNDEF);
      for (let t = 0; t < 300; t++) {
        s.wait();
        if (inventoryOf(s.state, pet).some((x) => x.id === it)) return true;
      }
      return false;
    };
    expect(taken('nh:dagger')).toBe(true);
    expect(taken('nh:heavy_iron_ball')).toBe(false);
    expect(taken('nh:iron_chain')).toBe(false);
  });
});

describe('SPBOOK_no_NOVEL', () => {
  test('a random spellbook may be a novel; the no-novel pick never is', () => {
    let novels = 0;
    for (let seed = 1; seed <= 3000 && novels === 0; seed++) {
      const ctx = { rng: createRng(seedRng(seed)), defs };
      if (pickObjectOfClass(ctx, 'spellbook')?.id === NOVEL) novels++;
    }
    expect(novels).toBe(1); // searched: prob 1 of the class's total
    for (let seed = 1; seed <= 3000; seed++) {
      const ctx = { rng: createRng(seedRng(seed)), defs };
      expect(pickObjectOfClass(ctx, SPBOOK_NO_NOVEL)?.id).not.toBe(NOVEL);
    }
    const state = freshState(2);
    const id = mkobj(ctxFor(state) as never, SPBOOK_NO_NOVEL);
    expect(defs.object(state.entities[String(id)]!.def).class).toBe('spellbook');
  });
});
