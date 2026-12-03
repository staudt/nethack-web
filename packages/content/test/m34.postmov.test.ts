// m34 step 8: pets' full postmov() and monsters wielding cockatrice corpses. A pet that moved
// (or is done) on objects picks one up as any monster does (mpickstuff()); a tame metallivore
// eats metal through dog_move()'s food rules (dogfood(), dog_eat()); a gloved monster wields a
// cockatrice corpse (select_hwep()), its hit starts her stoning and stones a monster, and a
// monster wielding one touches it when it falls into a pit, gloved or not (mselftouch()).
// Monsters are pinned (paralysed) unless the test needs them to act.
// ref: src/monmove.c postmov(); src/dog.c dogfood(); src/dogmove.c dog_eat(); src/weapon.c
// select_hwep(), oselect(); src/uhitm.c mhitm_ad_phys(), do_stone_u(), do_stone_mon();
// src/trap.c mselftouch()
import { type Ctx, type DefId, type Entity, type EntityId, type Trap } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { paralyzeMonst, isMStunned } from '../src/mstate';
import { dogfood, DOGFOOD, ACCFOOD, edogOf, initedog } from '../src/dog';
import { dogMove } from '../src/dogmove';
import { dochug } from '../src/monmove';
import { mksobj } from '../src/items';
import { monWep, monWieldItem, selectHwep } from '../src/mongear';
import { hitmu } from '../src/combat';
import { mattackm } from '../src/mhitm';
import { isStoned } from '../src/stonestate';
import { TRAP, maketrap, mintrap } from '../src/trap';
import { addMon } from './helpers';
import { levelSetup } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;
/** An open lit room; the hero in the far corner. */
const ROOM = ['...........', '...........', '...........', '...........', '.........@.'];
const make = (seed = 1): S => levelSetup(ROOM, seed);
const ent = (s: S, id: EntityId): Entity | undefined => s.state.entities[String(id)];
/** The test's context with the engine's interrupt() (nomul(0)) stubbed. */
const ctxOf = (s: S): Ctx =>
  Object.assign(s.ctx, {
    interrupt: () => undefined,
    // (the traps here go on empty cells, in order)
    placeTrap: (lid: string, t: Trap) => void s.state.levels[lid]!.traps.push({ ...t }),
  }) as unknown as Ctx;
const keys = (s: S): string[] =>
  (s.ctx.events as { type: string; key?: string }[]).flatMap((e) =>
    e.type === 'msg' && e.key ? [e.key] : [],
  );

function mon(
  s: S,
  def: string,
  x: number,
  y: number,
  o: { tame?: boolean; pinned?: boolean; peaceful?: boolean } = {},
): EntityId {
  const id = addMon(s.state, def, x, y, { peaceful: o.peaceful ?? false });
  const e = ent(s, id)!;
  e.c.monster!.level = s.ctx.defs.monster(def as DefId).level;
  e.c.hp = { cur: 300, max: 300 };
  if (o.pinned) paralyzeMonst(ctxOf(s), id, 1000);
  if (o.tame) {
    e.c.monster!.tame = 10;
    initedog(ctxOf(s), id, true);
    edogOf(ctxOf(s), id)!.hungrytime = 1000;
  }
  return id;
}
const item = (s: S, def: string, at: { x: number; y: number } | EntityId, o = {}): EntityId =>
  mksobj(ctxOf(s), s.ctx.defs.object(def as DefId), {
    init: false,
    ...(typeof at === 'number' ? { carriedBy: at } : { at: { level: 'dlvl1', x: at.x, y: at.y } }),
    ...o,
  });
const corpse = (s: S, at: { x: number; y: number } | EntityId): EntityId =>
  item(s, 'nh:corpse', at, { corpseOf: 'nh:cockatrice' as DefId });
const gloves = (s: S, monId: EntityId): EntityId => {
  const g = item(s, 'nh:leather_gloves', monId);
  ent(s, g)!.c.item!.equipped = 'gloves';
  return g;
};
const at = (s: S, x: number, y: number): Entity[] =>
  Object.values(s.state.entities).filter(
    (e) => e?.c.item && e.c.pos?.level === 'dlvl1' && e.c.pos.x === x && e.c.pos.y === y,
  ) as Entity[];

describe("pets' postmov()", () => {
  test('a tame gnome that moved picks up a dagger it likes; a kitten does not', () => {
    const s = make();
    const c = ctxOf(s);
    const gnome = mon(s, 'nh:gnome', 2, 2, { tame: true });
    const dagger = item(s, 'nh:dagger', { x: 2, y: 2 });
    dochug(c, gnome, () => 'moved');
    expect(ent(s, dagger)?.c.item?.carriedBy).toBe(gnome);
    expect(keys(s)).toContain('mon.picks_up');
    // an animal wants nothing of it
    const kitten = mon(s, 'nh:kitten', 5, 2, { tame: true });
    const knife = item(s, 'nh:dagger', { x: 5, y: 2 });
    dochug(c, kitten, () => 'moved');
    expect(ent(s, knife)?.c.item?.carriedBy ?? null).toBeNull();
  });

  test('a pet that did nothing picks nothing up (postmov() only after MMOVE_MOVED/DONE)', () => {
    const s = make();
    const gnome = mon(s, 'nh:gnome', 2, 2, { tame: true });
    const dagger = item(s, 'nh:dagger', { x: 2, y: 2 });
    dochug(ctxOf(s), gnome, () => 'nothing');
    expect(ent(s, dagger)?.c.item?.carriedBy ?? null).toBeNull();
  });

  test('a tame rock mole eats the iron item it stands on ("digs in"); rust monsters spit', () => {
    const s = make();
    const c = ctxOf(s);
    const mole = mon(s, 'nh:rock_mole', 2, 2, { tame: true });
    const iron = item(s, 'nh:dagger', { x: 2, y: 2 });
    expect(dogfood(c, ent(s, mole)!, ent(s, iron)!)).toBe(DOGFOOD);
    dogMove(c, mole);
    expect(ent(s, iron)).toBeUndefined();
    expect(keys(s)).toContain('dog.digs_in');
    // a rustproofed one is still eaten as accepted food; a rust monster only spits it out
    const rust = mon(s, 'nh:rust_monster', 6, 2, { tame: true });
    const proof = item(s, 'nh:dagger', { x: 6, y: 2 });
    ent(s, proof)!.c.item!.erodeproof = true;
    expect(dogfood(c, ent(s, rust)!, ent(s, proof)!)).toBe(ACCFOOD);
    edogOf(c, rust)!.mhpmaxPenalty = 1; // starving: ACCFOOD is eaten
    dogMove(c, rust);
    expect(ent(s, proof)).toBeDefined();
    expect(ent(s, proof)!.c.item!.erodeproof).toBeUndefined();
    expect(isMStunned(c, rust)).toBe(true);
    expect(keys(s)).toContain('meat.spits');
  });
});

describe('monsters and cockatrice corpses', () => {
  test('a gloved gnome lord wields a cockatrice corpse first; without gloves it does not', () => {
    const s = make();
    const c = ctxOf(s);
    const lord = mon(s, 'nh:gnome_lord', 2, 2, { pinned: true });
    item(s, 'nh:dagger', lord);
    const cc = corpse(s, lord);
    expect(selectHwep(c, lord)?.def).toBe('nh:dagger');
    const g = gloves(s, lord);
    expect(selectHwep(c, lord)?.id).toBe(cc);
    expect(monWieldItem(c, lord)).toBe(true);
    expect(monWep(c, lord)?.id).toBe(cc);
    // a non-cockatrice corpse is never chosen
    ent(s, cc)!.c.item!.corpseOf = 'nh:jackal' as DefId;
    ent(s, cc)!.c.item!.equipped = null;
    expect(selectHwep(c, lord)?.def).toBe('nh:dagger');
    expect(g).toBeGreaterThan(0);
  });

  test("its hit starts her stoning: 'hits you with the cockatrice corpse'", () => {
    const s = make();
    const c = ctxOf(s);
    const lord = mon(s, 'nh:gnome_lord', 8, 4);
    gloves(s, lord);
    const cc = corpse(s, lord);
    ent(s, cc)!.c.item!.equipped = 'weapon';
    const atk = s.ctx.defs.monster('nh:gnome_lord' as DefId).attacks[0]!;
    expect(isStoned(s.state)).toBe(false);
    hitmu(c, ent(s, lord)!, atk, ent(s, cc)!, false, 10);
    expect(keys(s)).toContain('combat.mon_hits_you_with_corpse');
    expect(isStoned(s.state)).toBe(true);
  });

  test('its hit turns a monster to stone', () => {
    const s = make();
    const c = ctxOf(s);
    const lord = mon(s, 'nh:gnome_lord', 2, 2);
    gloves(s, lord);
    const cc = corpse(s, lord);
    ent(s, cc)!.c.item!.equipped = 'weapon';
    const jackal = mon(s, 'nh:jackal', 3, 2, { pinned: true });
    for (let i = 0; i < 50 && ent(s, jackal)?.c.monster; i++) mattackm(c, lord, jackal);
    expect(ent(s, jackal)?.c.monster).toBeUndefined();
    expect(at(s, 3, 2).some((o) => o.def === 'nh:statue')).toBe(true);
    expect(keys(s)).toContain('stone.mon_turns_x');
  });

  test('falling into a pit, it touches the corpse (gloves or not) and turns to stone', () => {
    const s = make();
    const c = ctxOf(s);
    const lord = mon(s, 'nh:gnome_lord', 2, 2, { pinned: true });
    gloves(s, lord);
    const cc = corpse(s, lord);
    ent(s, cc)!.c.item!.equipped = 'weapon';
    maketrap(c, 'dlvl1', 2, 2, TRAP.pit);
    expect(mintrap(c, lord)).toBe('killed');
    expect(ent(s, lord)?.c.monster).toBeUndefined();
    expect(keys(s)).toContain('stone.mon_self_touch.falling');
    expect(at(s, 2, 2).some((o) => o.def === 'nh:statue')).toBe(true);
    // one that wields something else falls in and lives
    const other = mon(s, 'nh:gnome_lord', 5, 2, { pinned: true });
    const d = item(s, 'nh:dagger', other);
    ent(s, d)!.c.item!.equipped = 'weapon';
    maketrap(c, 'dlvl1', 5, 2, TRAP.pit);
    expect(mintrap(c, other)).not.toBe('killed');
    expect(ent(s, other)?.c.monster).toBeDefined();
  });
});
