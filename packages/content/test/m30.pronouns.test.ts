// m30 step 5: monster pronouns. pronoun_gender(): "he"/"she" for a humanoid, unique or personally
// named kind by its own gender, "it" for a neuter or a lower animal and (unless PRONOUN_NO_IT) for
// a monster she can't spot, and while she hallucinates any of the four from one rn2(4).
// ref: src/mondata.c pronoun_gender(); include/you.h mhe(), mhim(), mhis(), noit_mhe() ...
import { readFileSync } from 'node:fs';
import type { DefId, Entity, GameState } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { mongets } from '../src/mongear';
import { setMonFemale } from '../src/gender';
import { messagesEn } from '../src/messages.en';
import { growUp } from '../src/mhitm';
import { setGenocided } from '../src/vanquished';
import { P, setIntrinsic, setItimeout } from '../src/props';
import {
  HE,
  HIM,
  HIS,
  SELF,
  mhe,
  mhim,
  mhis,
  noitMhe,
  noitMhim,
  noitMhis,
  pronounGender,
} from '../src/pronoun';
import { render } from './itemHelpers';
import { mon, room } from './m9helpers';

type S = ReturnType<typeof room>;
const words = (s: S, m: Entity): string[] =>
  [mhe(s.ctx, m), mhim(s.ctx, m), mhis(s.ctx, m)].map((k) => render(k));
const rngOf = (state: GameState): string => JSON.stringify(state.rng.core);

/** A monster of `kind` next to her, asleep and pinned, female or not. */
function pinned(s: S, kind: string, female: boolean, x = 3, y = 2): Entity {
  const m = mon(s.state, kind, x, y);
  m.c.monster!.asleep = true;
  m.c.actor!.speed = 0;
  setMonFemale(s.ctx, m.id, female);
  return m;
}

describe('pronoun_gender()', () => {
  test('every pronoun key has a text', () => {
    for (const k of [...HE, ...HIM, ...HIS, ...SELF])
      expect(messagesEn[k.slice(1)], k).toBeTruthy();
    expect([...HE, ...HIM, ...HIS].map((k) => render(k))).toEqual([
      ...['he', 'she', 'it', 'they'],
      ...['him', 'her', 'it', 'them'],
      ...['his', 'her', 'its', 'their'],
    ]);
  });

  test('a humanoid by its gender; an animal and a neuter "it"; a unique animal by its gender', () => {
    const s = room();
    expect(words(s, pinned(s, 'nh:gnome_lord', true))).toEqual(['she', 'her', 'her']);
    expect(words(s, pinned(s, 'nh:gnome_lord', false, 4, 2))).toEqual(['he', 'him', 'his']);
    expect(words(s, pinned(s, 'nh:jackal', true, 3, 3))).toEqual(['it', 'it', 'its']);
    // a neuter kind is "it" even when the table says female (sp_lev's override, as C)
    expect(words(s, pinned(s, 'nh:straw_golem', true, 4, 3))).toEqual(['it', 'it', 'its']);
    // G_UNIQ: the Chromatic Dragon is "she" though no humanoid
    expect(words(s, pinned(s, 'nh:chromatic_dragon', true, 3, 1))).toEqual(['she', 'her', 'her']);
  });

  test('unseen: "it", but the noit_ forms keep the gender', () => {
    const s = room();
    const m = pinned(s, 'nh:gnome_lord', true);
    setItimeout(s.state, s.hero, P.BLINDED, 50);
    s.step({ type: 'mod', action: 'nh:waitanyway' }); // blind now: she sees nothing
    expect(words(s, m)).toEqual(['it', 'it', 'its']);
    expect(
      [noitMhe(s.ctx, m), noitMhim(s.ctx, m), noitMhis(s.ctx, m)].map((k) => render(k)),
    ).toEqual(['she', 'her', 'her']);
  });

  test('hallucinating: each pronoun is one rn2(4) draw, any of the four; else no draw', () => {
    const s = room();
    const m = pinned(s, 'nh:jackal', false);
    const before = rngOf(s.state);
    expect(mhe(s.ctx, m)).toBe('@pronoun.it');
    expect(rngOf(s.state)).toBe(before);
    setIntrinsic(s.hero, P.HALLUC, true);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const at = rngOf(s.state);
      const g = pronounGender(s.ctx, m, { hallu: true });
      expect(rngOf(s.state)).not.toBe(at);
      seen.add(HE[g]);
      // without PRONOUN_HALLU: no draw, the plain rules
      const at2 = rngOf(s.state);
      expect(pronounGender(s.ctx, m)).toBe(2);
      expect(rngOf(s.state)).toBe(at2);
    }
    expect([...seen].sort()).toEqual([...HE].sort());
  });
});

describe('the messages', () => {
  test('"The gnome lady swings her club." and "The gnome lord swings his club."', () => {
    for (const female of [true, false]) {
      const s = room();
      const g = pinned(s, 'nh:gnome_lord', female);
      g.c.monster!.asleep = false;
      g.c.actor!.speed = 12;
      g.c.monster!.peaceful = false;
      const club = mongets(s.ctx, g.id, 'nh:club')!;
      s.state.entities[String(club)]!.c.item!.buc = 'uncursed';
      const text: string[] = [];
      for (let i = 0; i < 40 && !text.some((t) => t.includes(' swings ')); i++)
        for (const e of s.step({ type: 'mod', action: 'nh:waitanyway' }).events)
          if (e.type === 'msg')
            text.push(render({ key: e.key, ...(e.params ? { params: e.params } : {}) }));
      expect(text).toContain(
        female ? 'The gnome lady swings her club.' : 'The gnome lord swings his club.',
      );
    }
  });

  test('"As the gnome lady grows up into a gnome queen, she dies!"', () => {
    const s = room();
    const g = pinned(s, 'nh:gnome_lord', true);
    setGenocided(s.ctx, 'nh:gnome_king' as DefId);
    let alive = true;
    for (let i = 0; i < 80 && alive; i++) alive = growUp(s.ctx, g.id, 6);
    expect(alive).toBe(false);
    expect(s.ctx.events.flatMap((e) => (e.type === 'msg' ? [render(e)] : []))).toContain(
      'As the gnome lady grows up into a gnome queen, she dies!',
    );
  });
});

// C's mhe()/mhim()/mhis()/noit_ sites whose functions the port has, and the module that ports
// each (for review: a module that stops calling the pronoun helper fails here). The others are
// not ported (ROADMAP): thitu()'s xorn line, return_from_mtoss(), mm_displacement(), the were
// and helmet #chat lines, wield.c's shopkeeper, kicked gold, the vault guard's and the
// watchman's Deaf lines (step 7), the shopkeepers' unported lines (shk.c l.803-836, 2034,
// 2620-2683, 3155, 4939, 5175-5189).
const SITES: readonly (readonly [string, string, string])[] = [
  ['src/apply.c m_unleash()', 'leash.ts', 'mhis'],
  ['src/apply.c use_mirror() (monverbself(), mhe(), mhis() x2)', 'mirror.ts', 'mhis'],
  ['src/dbridge.c do_entity()', 'dbridge.ts', 'mhe'],
  ['src/do_name.c alreadynamed()', 'call.ts', 'mhe'],
  ['src/dogmove.c dog_move()', 'dogmove.ts', 'mhis'],
  ['src/dothrow.c hurtle_step()', 'hurtle.ts', 'noitMhim'],
  ['src/fountain.c dowaterdemon()', 'fountain.ts', 'mhe'],
  ['src/makemon.c grow_up()', 'mhitm.ts', 'mhe'],
  ['src/mcastu.c mcast_death_touch()', 'mcastu.ts', 'mhe'],
  ['src/mhitm.c gazemm(), mswingsm()', 'mhitm.ts', 'mhis'],
  ['src/mhitu.c mswings()', 'combat.ts', 'mhis'],
  ['src/mhitu.c doseduce()', 'seduce.ts', 'noitMhim'],
  ['src/mkobj.c / src/weapon.c mon_wield_item()', 'mongear.ts', 'mhis'],
  ['src/muse.c mreadmsg(), use_misc(), mloot_container()', 'muse.ts', 'mhim'],
  ['src/priest.c priest_talk()', 'priest.ts', 'mhis'],
  ['src/read.c drop_boulder_on_monster()', 'read.ts', 'mhim'],
  ['src/shk.c dopay(), shk_chat(), home_shk callers', 'pay.ts', 'noitMhe'],
  ['src/shk.c shk_chat()', 'shk.ts', 'noitMhim'],
  ['src/shk.c pay_for_damage()', 'shkpay.ts', 'noitMhis'],
  ['src/sit.c dosit()', 'dosit.ts', 'mhis'],
  ['src/sounds.c domonnoise() MS_BOAST', 'chat.ts', 'mhis'],
  ['src/steed.c can_saddle()/mount_steed(), kick_steed()', 'steed.ts', 'mhe'],
  ['src/timeout.c sickness_dialogue()', 'hunger.ts', 'pronounGender'],
  ['src/uhitm.c steal_it()', 'hmonas.ts', 'mhe'],
  ['src/uhitm.c mhitm_ad_drin()', 'adtyping.ts', 'mhis'],
  ['src/worn.c mon_break_armor()', 'breakarm.ts', 'mhim'],
];

describe("C's pronoun sites", () => {
  test.each(SITES)('%s: %s calls %s()', (_site, file, fn) => {
    const src = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    expect(src).toContain(`${fn}(ctx, `);
    expect(src).toMatch(/from '\.\/pronoun'/);
  });
});
