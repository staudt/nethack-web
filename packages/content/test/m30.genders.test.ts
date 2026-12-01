// m30 step 4: monster genders. makemon() draws every free kind's gender (MM_FEMALE/MM_MALE
// choose it), gendered names ("gnome lady", "dwarf queen", "gnome leader"), genesis and the wish
// with "female"/"male" and the female names, a shapechanger's 1 in 10 flip, growing up, and the
// genders of corpses, statues and figurines (their names, stacking, and the monster they become).
// Outcomes are found by burning RNG draws, never by a lucky seed.
// ref: src/makemon.c makemon(), grow_up(); src/mon.c mgender_from_permonst(), newcham(),
// make_corpse(); src/do_name.c pmname(), obj_pmname(); src/mkobj.c mksobj(); src/zap.c revive();
// src/dog.c make_familiar(); src/objnam.c readobjnam(); src/read.c create_particular_parse()
import type { DefId, Entity, EntityId } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { makemon } from '../src/index';
import { makeFamiliar } from '../src/dog';
import { monFemale, objGender, setMonFemale } from '../src/gender';
import { mergable, mksobj, placeObject } from '../src/items';
import { growUp } from '../src/mhitm';
import { mondied } from '../src/mondeath';
import { nameToMon } from '../src/mondata';
import { messagesEn } from '../src/messages.en';
import { newcham } from '../src/newcham';
import { readobjnam, wishNames } from '../src/objnam_read';
import { xnameOf } from '../src/objnam';
import { monNam } from '../src/perception';
import { revive } from '../src/revive';
import { mkWished } from '../src/wish';
import { createParticular, parseGenesis } from '../src/wizard/genesis';
import { defs, obj, render } from './itemHelpers';
import { mon, room } from './m9helpers';

type S = ReturnType<typeof room>;
const ent = (s: S, id: EntityId): Entity => s.state.entities[String(id)]!;
const female = (s: S, e: Entity): boolean => monFemale(s.ctx, e);
const name = (s: S, id: EntityId): string => render(xnameOf(s.state, defs, ent(s, id)));

/** A fresh room with `k` draws burnt first (to reach the other outcomes of a draw). */
function burnt(k: number): S {
  const s = room();
  for (let i = 0; i < k; i++) s.ctx.rng.rn2(2);
  return s;
}

describe('makemon() and the gendered names', () => {
  test('every free kind draws its gender; MM_FEMALE makes a "gnome lady", MM_MALE a "gnome lord"', () => {
    const seen = new Set<boolean>();
    for (let k = 0; k < 12; k++) {
      const s = burnt(k);
      const id = makemon(s.ctx, defs.monster('nh:gnome_lord' as DefId), { x: 5, y: 3 })!;
      seen.add(female(s, ent(s, id)));
    }
    expect([...seen].sort()).toEqual([false, true]);
    const s = room();
    const lady = makemon(
      s.ctx,
      defs.monster('nh:gnome_lord' as DefId),
      { x: 5, y: 3 },
      {
        female: true,
      },
    )!;
    const lord = makemon(
      s.ctx,
      defs.monster('nh:gnome_lord' as DefId),
      { x: 6, y: 3 },
      {
        female: false,
      },
    )!;
    expect(render(monNam(s.ctx, ent(s, lady)))).toBe('gnome lady');
    expect(render(monNam(s.ctx, ent(s, lord)))).toBe('gnome lord');
    // a kind fixed male (the Nazgul) ignores MM_FEMALE
    const naz = makemon(
      s.ctx,
      defs.monster('nh:nazgul' as DefId),
      { x: 7, y: 3 },
      {
        female: true,
      },
    )!;
    expect(female(s, ent(s, naz))).toBe(false);
  });

  test('genesis: "female dwarf king" and "dwarf queen" make queens, "male cavewoman" a caveman', () => {
    for (const [text, kind, fem, shown] of [
      ['female dwarf king', 'nh:dwarf_king', true, 'dwarf queen'],
      ['dwarf queen', 'nh:dwarf_king', true, 'dwarf queen'],
      ['male cavewoman', 'nh:caveman', false, 'caveman'],
      ['elf-lady', 'nh:elf_lord', true, 'elf-lady'],
    ] as const) {
      const s = room();
      const spec = parseGenesis(s.ctx, text)!;
      expect(spec.which?.id).toBe(kind);
      expect(spec.female).toBe(fem);
      createParticular(s.ctx, spec);
      const made = Object.values(s.state.entities).filter((e) => e.def === kind);
      expect(made.length).toBe(1);
      expect(render(monNam(s.ctx, made[0]!))).toBe(shown);
    }
    // the neutral name says nothing about the gender
    const s = room();
    expect(parseGenesis(s.ctx, 'gnome leader')?.which?.id).toBe('nh:gnome_lord');
    expect(parseGenesis(s.ctx, 'gnome leader')?.female).toBeUndefined();
  });

  test('genocide and the wish read all three names', () => {
    const s = room();
    const names = wishNames(s.state, defs, messagesEn).monsters;
    for (const n of ['gnome lord', 'gnome lady', 'gnome leader', 'priestess', 'cave dweller'])
      expect(nameToMon(names, n), n).not.toBeNull();
    expect(nameToMon(names, 'gnome lady')).toBe('nh:gnome_lord');
    expect(nameToMon(names, 'high priestess')).toBe('nh:high_priest');
    expect(nameToMon(names, 'succubi')).toBe('nh:incubus');
  });
});

describe('changing form', () => {
  test("a shapechanger's form keeps its gender, flips it 1 time in 10, never for a vampire form", () => {
    const outcomes = new Set<boolean>();
    let flips = 0;
    for (let k = 0; k < 40; k++) {
      const s = burnt(k);
      const m = mon(s.state, 'nh:gnome');
      setMonFemale(s.ctx, m.id, true);
      newcham(s.ctx, m, defs.monster('nh:dwarf' as DefId));
      outcomes.add(female(s, m));
      if (!female(s, m)) flips++;
    }
    expect([...outcomes].sort()).toEqual([false, true]);
    expect(flips).toBeLessThan(15);
    // a form fixed male makes it male; a vampire form never flips
    for (let k = 0; k < 20; k++) {
      const s = burnt(k);
      const m = mon(s.state, 'nh:gnome');
      setMonFemale(s.ctx, m.id, true);
      newcham(s.ctx, m, defs.monster('nh:vampire' as DefId));
      expect(female(s, m)).toBe(true);
    }
  });

  test('a female gnome lord grows up into a gnome queen', () => {
    const s = room();
    const m = mon(s.state, 'nh:gnome_lord');
    setMonFemale(s.ctx, m.id, true);
    const said: string[] = [];
    for (let i = 0; i < 10 && m.def === 'nh:gnome_lord'; i++) {
      s.ctx.events.length = 0;
      growUp(s.ctx, m.id, null);
      said.push(...s.ctx.events.flatMap((e) => (e.type === 'msg' ? [render(e)] : [])));
    }
    expect(m.def).toBe('nh:gnome_king');
    expect(said).toContain('The gnome lady becomes a gnome queen.');
    expect(female(s, m)).toBe(true);
  });
});

describe('corpses, statues and figurines', () => {
  test("a corpse keeps its monster's gender: named by it, stacked only with its own, revived as it", () => {
    const s = room();
    const kill = (fem: boolean): EntityId => {
      const m = mon(s.state, 'nh:gnome_lord', 5, 3);
      setMonFemale(s.ctx, m.id, fem);
      mondied(s.ctx, m.id);
      return 0;
    };
    // pin the corpse chance: retry until one is left each time
    const corpses = (): Entity[] =>
      Object.values(s.state.entities).filter((e) => e.def === 'nh:corpse');
    for (let i = 0; i < 40 && corpses().length === 0; i++) kill(true);
    const lady = corpses()[0]!;
    expect(objGender(s.state, lady.id)).toBe(1);
    expect(name(s, lady.id)).toBe('gnome lady corpse');
    // a male one stays apart
    const male = mksobj(s.ctx, obj('nh:corpse'), {
      init: false,
      corpseOf: 'nh:gnome_lord' as DefId,
      gender: 0,
    });
    expect(name(s, male)).toBe('gnome lord corpse');
    expect(mergable(defs, lady, ent(s, male), s.state)).toBe(false);
    // revive() makes a female one (MM_FEMALE from the corpse)
    const r = revive(s.ctx, lady, true);
    expect(r).not.toBeNull();
    const risen = Object.values(s.state.entities).find(
      (e) => e.def === 'nh:gnome_lord' && e.c.monster,
    )!;
    expect(female(s, risen)).toBe(true);
  });

  test('statues and figurines draw a gender at creation (none for a neuter kind)', () => {
    const seen = new Set<number>();
    for (let k = 0; k < 12; k++) {
      const s = burnt(k);
      const st = mksobj(s.ctx, obj('nh:statue'), {
        init: false,
        corpseOf: 'nh:gnome_lord' as DefId,
      });
      seen.add(objGender(s.state, st));
      const fig = mksobj(s.ctx, obj('nh:figurine'), {
        init: false,
        corpseOf: 'nh:air_elemental' as DefId,
      });
      expect(objGender(s.state, fig)).toBe(2);
    }
    expect([...seen].sort()).toEqual([0, 1]);
  });

  test('a female figurine comes to life female', () => {
    const s = room();
    const fig = mksobj(s.ctx, obj('nh:figurine'), {
      init: false,
      corpseOf: 'nh:gnome_lord' as DefId,
      gender: 1,
    });
    expect(name(s, fig)).toBe('figurine of a gnome lady');
    placeObject(s.ctx, fig, s.state.currentLevel, 4, 3);
    const id = makeFamiliar(s.ctx, 4, 3, { obj: ent(s, fig), quietly: true })!;
    expect(ent(s, id).def).toBe('nh:gnome_lord');
    expect(female(s, ent(s, id))).toBe(true);
  });

  test('the wish: "female gnome leader corpse", "corpse of a gnome lady", "female newt corpse"', () => {
    const s = room();
    const names = wishNames(s.state, defs, messagesEn);
    const wished = (text: string): EntityId => {
      const spec = readobjnam(text, names, { wizard: true });
      if (spec === null || spec === 'nothing') throw new Error(text);
      return mkWished(s.ctx, spec, { wizard: true })!;
    };
    expect(name(s, wished('female gnome leader corpse'))).toBe('gnome lady corpse');
    expect(name(s, wished('corpse of a gnome lady'))).toBe('gnome lady corpse');
    expect(name(s, wished('statue of a female gnome ruler'))).toBe('statue of a gnome queen');
    expect(objGender(s.state, wished('female newt corpse'))).toBe(1);
    expect(objGender(s.state, wished('male newt corpse'))).toBe(0);
    // a gendered name's gender wins over the word (name_to_monplus()'s gender_name_var)
    expect(name(s, wished('statue of a male elf-lady'))).toBe('statue of an elf-lady');
    expect(name(s, wished('female gnome lord corpse'))).toBe('gnome lord corpse');
    // a kind fixed female keeps it
    expect(objGender(s.state, wished('male wood nymph corpse'))).toBe(1);
  });
});
