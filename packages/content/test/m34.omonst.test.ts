// m34 step 1: saved monster traits (omonst). A corpse keeps its monster's traits when C's
// KEEPTRAITS() says so (a pet, a shopkeeper, a unique, a troll or a Rider, her quest leader, a
// seducer) and always for a zombie's, mummy's or vampire's; every statue of a stoned monster
// keeps them. Undead turning, stone to flesh and statue traps bring the monster back as it was
// (montraits(): a pet tame unless wary_dog() turns it, named, with its records); a split stack
// copies them, a stack with them never merges, they go with their object, and a bones file
// carries them with the pet's owner dead. Seeds are searched for corpse_chance() and wary_dog();
// the outcomes are asserted.
// ref: src/mkobj.c save_mtraits(), mkcorpstat(), copy_oextra(); src/mon.c make_corpse()
// KEEPTRAITS(), monstone(); src/zap.c montraits(), revive(); src/trap.c animate_statue();
// src/invent.c mergable(); src/read.c cant_revive(); src/bones.c resetobjs();
// src/restore.c reset_oattached_mids(); src/do.c revive_mon(), zombify_mon()
import { itemsAt, type Ctx, type Entity, type EntityId, type Json } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { BONES_TABLES, type Remap } from '../src/bonestab';
import { edogOf, initedog } from '../src/dog';
import { mergable, mksobj, splitStack } from '../src/items';
import { mgivenname, christenMonst } from '../src/mname';
import { makeStatue, mondied } from '../src/mondeath';
import { isMrevived, setCancelled } from '../src/mstate';
import {
  cantRevive,
  getMtraits,
  hasOmonst,
  mtraitsOf,
  pruneOmonst,
  saveMtraits,
} from '../src/omonst';
import { revive, reviveCorpse } from '../src/revive';
import { animateStatue } from '../src/statue';
import { resetobjSave } from '../src/bones';
import { addMon } from './helpers';
import { defs, levelSetup, plainKit } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;

const ROOM = ['           ', ' ......... ', ' ..@...... ', ' ......... ', '           '];

function make(seed = 1): S {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  for (const k of Object.keys(s.state.entities))
    if (s.state.entities[k]?.c.monster) delete s.state.entities[k];
  s.step({ type: 'wait' });
  return s;
}
const cx = (s: S): Ctx => s.ctx as unknown as Ctx;
const ent = (s: S, id: EntityId): Entity | undefined => s.state.entities[String(id)];
const corpsesAt = (s: S, x: number, y: number): Entity[] =>
  itemsAt(defs, s.state, 'dlvl1', x, y).filter((e) => e.def === 'nh:corpse');

/** A pet `def` named `name` at (x, y). */
function pet(s: S, def: string, x: number, y: number, name: string): EntityId {
  const id = addMon(s.state, def, x, y);
  initedog(cx(s), id, true);
  christenMonst(cx(s), id, name);
  return id;
}

/** The first seed from `from` whose kill (of the monster `mk` makes) leaves a corpse. */
function killWithCorpse(
  mk: (s: S) => EntityId,
  x: number,
  y: number,
  from = 1,
): { s: S; corpse: Entity } {
  for (let seed = from; seed <= from + 40; seed++) {
    const s = make(seed);
    const id = mk(s);
    mondied(cx(s), id);
    const c = corpsesAt(s, x, y)[0];
    if (c) return { s, corpse: c };
  }
  throw new Error('no corpse in 40 seeds');
}

describe('saving traits', () => {
  test("a pet's corpse keeps it: tame, named, with its edog record", () => {
    const { s, corpse } = killWithCorpse((s) => pet(s, 'nh:kitten', 6, 2, 'Tibbles'), 6, 2);
    const t = getMtraits(s.state, corpse.id);
    expect(t?.def).toBe('nh:kitten');
    expect(t?.c.monster.tame).toBeGreaterThan(0);
    expect(t?.rows['mname']).toBe('Tibbles');
    expect(t?.rows['edog']).toBeDefined();
    // save_mtraits(): its maximum at least its kind's level + 1, its hit points no more than that
    expect(t?.c.hp?.max).toBeGreaterThanOrEqual(defs.monster('nh:kitten').level + 1);
    expect(t?.c.hp?.cur).toBeLessThanOrEqual(t?.c.hp?.max ?? 0);
  });

  test("a hostile jackal's corpse keeps none (KEEPTRAITS()); a troll's and a zombie's do", () => {
    const j = killWithCorpse((s) => addMon(s.state, 'nh:jackal', 6, 2), 6, 2);
    expect(hasOmonst(j.s.state, j.corpse.id)).toBe(false);
    const t = killWithCorpse((s) => addMon(s.state, 'nh:troll', 6, 2), 6, 2);
    expect(getMtraits(t.s.state, t.corpse.id)?.def).toBe('nh:troll');
    const z = killWithCorpse((s) => addMon(s.state, 'nh:kobold_zombie', 6, 2), 6, 2);
    expect(z.corpse.c.item?.corpseOf).toBe('nh:kobold');
    expect(getMtraits(z.s.state, z.corpse.id)?.def).toBe('nh:kobold_zombie');
  });

  test("a stoned monster's statue keeps its traits", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = make(seed);
      const id = pet(s, 'nh:kitten', 6, 2, 'Tibbles');
      const st = makeStatue(cx(s), ent(s, id)!, { level: 'dlvl1', x: 6, y: 2 });
      if (ent(s, st)?.def !== 'nh:statue') continue; // a tiny one may leave rocks
      expect(getMtraits(s.state, st)?.c.monster.tame).toBeGreaterThan(0);
      expect(getMtraits(s.state, st)?.rows['mname']).toBe('Tibbles');
      return;
    }
    throw new Error('no statue in 20 seeds');
  });
});

describe('reviving with traits', () => {
  test('undead turning brings the pet back as it was: named, revived, healed, tame (a clean slate) or turned wary', () => {
    let tame = 0;
    for (let seed = 1; seed <= 400 && tame === 0; seed += 41) {
      const { s, corpse } = killWithCorpse((s) => pet(s, 'nh:kitten', 6, 2, 'Tibbles'), 6, 2, seed);
      const r = revive(cx(s), corpse, true);
      const m = r!.mon;
      expect(m.def).toBe('nh:kitten');
      expect(mgivenname(s.state, m.id)).toBe('Tibbles');
      expect(isMrevived(cx(s), m.id)).toBe(true);
      expect(m.c.hp?.cur).toBe(m.c.hp?.max); // montraits() heals it
      expect(ent(s, corpse.id)).toBeUndefined();
      if ((m.c.monster?.tame ?? 0) > 0) {
        tame++;
        // wary_dog(mtmp, TRUE): a clean slate
        expect(edogOf(cx(s), m.id)?.abuse).toBe(0);
        expect(edogOf(cx(s), m.id)?.hungrytime).toBe(s.state.turn + 500);
      }
    }
    expect(tame).toBe(1);
  });

  test("a named corpse without traits names its monster; a zombie's corpse rises as the zombie", () => {
    const j = killWithCorpse(
      (s) => {
        const id = addMon(s.state, 'nh:jackal', 6, 2);
        christenMonst(cx(s), id, 'Fido');
        return id;
      },
      6,
      2,
    );
    expect(j.corpse.c.item?.name).toBe('Fido');
    const rj = revive(cx(j.s), j.corpse, true);
    expect(mgivenname(j.s.state, rj!.mon.id)).toBe('Fido');
    const z = killWithCorpse((s) => addMon(s.state, 'nh:kobold_zombie', 6, 2), 6, 2);
    expect(revive(cx(z.s), z.corpse, true)?.mon.def).toBe('nh:kobold_zombie');
  });

  test("a cancelled troll's corpse twitches feebly when its timer comes; undead turning still works", () => {
    const t = killWithCorpse(
      (s) => {
        const id = addMon(s.state, 'nh:troll', 6, 2);
        setCancelled(cx(s), id);
        return id;
      },
      6,
      2,
    );
    const out: string[] = [];
    const ctx = cx(t.s);
    const emit = ctx.emit.bind(ctx);
    ctx.emit = (e) => {
      if (e.type === 'msg') out.push(e.key);
      emit(e);
    };
    expect(reviveCorpse(ctx, t.corpse)).toBe(false);
    expect(out).toContain('revive.twitches');
    expect(ent(t.s, t.corpse.id)).toBeDefined();
    expect(revive(ctx, t.corpse, true)).toBeNull(); // (a scroll or spell that does not override)
    const r = revive(ctx, t.corpse, true, true); // undead turning overrides it
    expect(r?.mon.def).toBe('nh:troll');
  });

  test('stone to flesh brings a stoned pet back tame (or wary) and named', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = make(seed);
      const id = pet(s, 'nh:kitten', 6, 2, 'Tibbles');
      const st = makeStatue(cx(s), ent(s, id)!, { level: 'dlvl1', x: 6, y: 2 });
      if (ent(s, st)?.def !== 'nh:statue') continue;
      delete s.state.entities[String(id)]; // (monstone() removes it)
      const a = animateStatue(cx(s), ent(s, st)!, 6, 2, 'spell');
      expect(a.mon?.def).toBe('nh:kitten');
      expect(mgivenname(s.state, a.mon!.id)).toBe('Tibbles');
      if ((a.mon?.c.monster?.tame ?? 0) > 0) return;
    }
    throw new Error('no tame revival in 20 seeds');
  });
});

describe('the traits and their object', () => {
  test('a split stack copies them, a stack with them never merges, they go with the object', () => {
    // searched: both troll corpses get the same gender, so they merge (1 until m35 step 6)
    const s = make(3);
    const c = mksobj(cx(s), defs.object('nh:corpse'), {
      init: false,
      corpseOf: 'nh:troll',
      quantity: 2,
      at: { level: 'dlvl1', x: 6, y: 2 },
    });
    const plain = mksobj(cx(s), defs.object('nh:corpse'), {
      init: false,
      corpseOf: 'nh:troll',
      at: { level: 'dlvl1', x: 7, y: 2 },
    });
    expect(mergable(defs, ent(s, c)!, ent(s, plain)!, s.state)).toBe(true);
    const troll = addMon(s.state, 'nh:troll', 8, 2);
    saveMtraits(cx(s), c, mtraitsOf(cx(s), ent(s, troll)!));
    expect(mergable(defs, ent(s, c)!, ent(s, plain)!, s.state)).toBe(false);
    expect(mergable(defs, ent(s, plain)!, ent(s, c)!, s.state)).toBe(false);
    const half = splitStack(cx(s), c, 1);
    expect(getMtraits(s.state, half)).toEqual(getMtraits(s.state, c));
    expect(mergable(defs, ent(s, c)!, ent(s, half)!, s.state)).toBe(false);
    delete s.state.entities[String(c)];
    pruneOmonst(cx(s));
    expect(hasOmonst(s.state, c)).toBe(false);
    expect(hasOmonst(s.state, half)).toBe(true);
  });

  test('cant_revive(): guards, priests and Angels rise as human zombies, uniques without traits as doppelgangers', () => {
    const m = (id: string) => defs.monster(id as never);
    expect(cantRevive(m('nh:guard'), true, true)).toBe('nh:human_zombie');
    expect(cantRevive(m('nh:shopkeeper'), true, true)).toBeNull();
    expect(cantRevive(m('nh:shopkeeper'), false, true)).toBe('nh:human_zombie');
    expect(cantRevive(m('nh:medusa'), true, false)).toBe('nh:doppelganger');
    expect(cantRevive(m('nh:medusa'), true, true)).toBeNull();
    expect(cantRevive(m('nh:jackal'), true, false)).toBeNull();
  });
});

describe('bones', () => {
  const remap: Remap = {
    id: (old) => (old === 50 ? 7 : null),
    level: (old) => (old === 'dlvl3' ? 'dlvl9' : null),
    turn: (t) => t + 100,
    from: 'dlvl3',
    to: 'dlvl9',
  };
  test("a carried corpse's traits: the pet's owner died, its edog stays behind, rows go by their rules", () => {
    const rule = BONES_TABLES['omonst'];
    if (typeof rule !== 'object' || !('entity' in rule)) throw new Error('omonst rule');
    const v = {
      def: 'nh:kitten',
      c: { monster: { level: 1, peaceful: true, asleep: false, lastHero: null, tame: 10 } },
      rows: {
        edog: { abuse: 0 },
        mname: 'Tibbles',
        eshk: { shoplevel: 'dlvl3', bill: [{ oid: 50 }, { oid: 51 }] },
      },
    } as unknown as Json;
    const out = rule.entity(v, remap) as unknown as {
      c: { monster: { tame?: number; peaceful: boolean } };
      rows: Record<string, Json>;
    };
    expect(out.c.monster.tame).toBeUndefined();
    expect(out.c.monster.peaceful).toBe(false);
    expect(out.rows['edog']).toBeUndefined();
    expect(out.rows['mname']).toBe('Tibbles');
    expect(out.rows['eshk']).toEqual({ shoplevel: 'dlvl9', bill: [{ oid: 7 }] });
  });

  test("savebones() discards a unique monster's or a shopkeeper's traits (resetobjs())", () => {
    const s = make();
    const mk = (of: string): EntityId => {
      const c = mksobj(cx(s), defs.object('nh:corpse'), {
        init: false,
        corpseOf: of as never,
        at: { level: 'dlvl1', x: 6, y: 2 },
      });
      const m = addMon(s.state, of, 8, 2);
      saveMtraits(cx(s), c, mtraitsOf(cx(s), ent(s, m)!));
      return c;
    };
    const medusa = mk('nh:medusa');
    const shk = mk('nh:shopkeeper');
    const troll = mk('nh:troll');
    for (const id of [medusa, shk, troll]) resetobjSave(cx(s), ent(s, id)!);
    expect(hasOmonst(s.state, medusa)).toBe(false);
    expect(hasOmonst(s.state, shk)).toBe(false);
    expect(hasOmonst(s.state, troll)).toBe(true);
  });
});
