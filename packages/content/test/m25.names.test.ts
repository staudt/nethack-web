// m25 step 6: monster names (priestname()'s minions, given names by #name, player monsters,
// ghosts) and #attributes (^X). Outcomes are checked on pinned monsters, never on lucky seeds.
import { getPlayer, type EntityId, type GameEvent, type Msg } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { setEmin } from '../src/emin';
import { christenMonst, mgivenname } from '../src/mname';
import { monNam } from '../src/perception';
import { P, setIntrinsic } from '../src/props';
import { A_CHAOTIC, A_LAWFUL } from '../src/aligntyp';
import { attributesLines } from '../src/attributes';
import { makemon } from '../src/generation';
import { messagesEn as MESSAGES } from '../src/index';
import { addMon } from './helpers';
import { engine, levelSetup, render } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;

const answer = (s: S, value: unknown) =>
  s.step({
    type: 'answer',
    promptId: s.state.pendingPrompt?.prompt.id ?? '',
    value: value as never,
  });

/** A pinned monster east of the hero (asleep, speed 0). */
function pinned(s: S, def: string, hp = 5): EntityId {
  const h = getPlayer(s.state).c.pos!;
  const id = addMon(s.state, def, h.x + 1, h.y, { asleep: true });
  const e = s.state.entities[String(id)]!;
  e.c.actor!.speed = 0;
  e.c.hp = { cur: hp, max: hp };
  return id;
}

const name = (s: S, id: EntityId, tpl = '{mon|the}'): string =>
  render(
    { key: 'x', params: { mon: monNam(s.ctx, s.state.entities[String(id)]!) } },
    {
      x: tpl,
      ...MESSAGES,
    },
  );

const lines = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));

describe('priestname(): minions are named for their god', () => {
  test('an Angel of a lawful god, a renegade one with "a", a tame one is a guardian', () => {
    const s = levelSetup();
    const id = pinned(s, 'nh:angel');
    setEmin(s.ctx, id, { minAlign: A_LAWFUL, renegade: false });
    expect(name(s, id, '{mon|The} hits!')).toBe('The Angel of Tyr hits!');
    expect(name(s, id, 'You see {mon|an}.')).toBe('You see an Angel of Tyr.');
    setEmin(s.ctx, id, { minAlign: A_CHAOTIC, renegade: true });
    expect(name(s, id, 'You see {mon|an}.')).toBe('You see a renegade Angel of Loki.');
    setEmin(s.ctx, id, { minAlign: A_LAWFUL, renegade: false });
    s.state.entities[String(id)]!.c.monster!.tame = 10;
    expect(name(s, id)).toBe('the guardian Angel of Tyr');
  });

  test('a minion in a real hit message; hallucination names a random god', () => {
    const s = levelSetup();
    const id = pinned(s, 'nh:couatl', 200);
    setEmin(s.ctx, id, { minAlign: A_LAWFUL, renegade: false });
    let hit = false;
    for (let i = 0; i < 40 && !hit; i++) {
      const t = lines(s.step({ type: 'move', dir: 'e' }).events);
      hit = t.includes('You hit the couatl of Tyr.') || t.includes('You hit the couatl of Tyr!');
    }
    expect(hit).toBe(true);
    setIntrinsic(getPlayer(s.state), P.HALLUC, true);
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) seen.add(name(s, id));
    expect([...seen].every((n) => / of /.test(n))).toBe(true);
    expect(seen.size).toBeGreaterThan(3);
  });
});

describe('#name a monster', () => {
  test('the menu entry, the position, the name; then "You kill Fred!"', () => {
    const s = levelSetup();
    const newt = pinned(s, 'nh:newt', 1);
    expect(s.mod('nh:call').prompt?.id).toBe('call-what');
    expect(answer(s, 'm').prompt?.kind).toBe('position');
    const h = getPlayer(s.state).c.pos!;
    const r = answer(s, { x: h.x + 1, y: h.y });
    expect(render({ key: r.prompt!.key, params: r.prompt!.params ?? {} })).toBe(
      'What do you want to call the newt?',
    );
    answer(s, 'Fred');
    expect(mgivenname(s.state, newt)).toBe('Fred');
    expect(name(s, newt, '{mon|The} bites!')).toBe('Fred bites!');
    let t: string[] = [];
    for (let i = 0; i < 40 && s.state.entities[String(newt)]; i++)
      t = lines(s.step({ type: 'move', dir: 'e' }).events);
    expect(t).toContain('You kill Fred!');
  });

  test('the "Name" offer on a monster she sees, and its refusals', () => {
    const s = levelSetup();
    const h = getPlayer(s.state).c.pos!;
    const newt = pinned(s, 'nh:newt');
    const q = engine.query(s.state);
    const offer = q
      .actionsFor({ kind: 'cell', pos: { x: h.x + 1, y: h.y } })
      .find((o) => o.action.type === 'mod' && o.action.action === 'nh:mname');
    expect(offer && render({ key: offer.labelKey, params: offer.params ?? {} })).toBe(
      'Name the newt',
    );
    s.step(offer!.action);
    answer(s, 'Fido');
    expect(mgivenname(s.state, newt)).toBe('Fido');
    // a unique monster refuses
    christenMonst(s.ctx, newt, null);
    s.state.entities[String(newt)]!.def = 'nh:medusa';
    s.mod('nh:mname', { x: h.x + 1, y: h.y });
    expect(lines(answer(s, 'Fred').events)).toEqual(["Medusa doesn't like being called names!"]);
    // a minion will not accept a name
    s.state.entities[String(newt)]!.def = 'nh:angel';
    setEmin(s.ctx, newt, { minAlign: A_LAWFUL, renegade: false });
    s.mod('nh:mname', { x: h.x + 1, y: h.y });
    expect(lines(answer(s, 'Fred').events)).toEqual([
      'The Angel of Tyr will not accept the name Fred.',
    ]);
    // nothing there; herself
    expect(lines(s.mod('nh:mname', { x: h.x - 1, y: h.y }).events)).toEqual([
      'I see no monster there.',
    ]);
    const self = lines(s.mod('nh:mname', { x: h.x, y: h.y }).events);
    expect(self[0]).toMatch(/^This \w+ creature is called Valkyrie and cannot be renamed\.$/);
  });
});

describe('given names elsewhere', () => {
  test('a ghost is "<name>\'s ghost"; a player monster of the Astral Plane is "Name the Rank"', () => {
    const s = levelSetup();
    const h = getPlayer(s.state).c.pos!;
    const g = makemon(s.ctx as never, s.ctx.defs.monster('nh:ghost'), { x: h.x + 1, y: h.y }, {});
    expect(g).not.toBeNull();
    const n = mgivenname(s.state, g!);
    expect(n).not.toBeNull();
    const ghostName = typeof n === 'string' ? n : render(n as Msg);
    // seen with see invisible
    setIntrinsic(getPlayer(s.state), P.SEE_INVIS, true);
    expect(name(s, g!, '{mon|The} touches you.')).toBe(
      `${ghostName}${ghostName.endsWith('s') ? "'" : "'s"} ghost touches you.`,
    );
    const pm = pinned(s, 'nh:valkyrie');
    s.state.entities[String(pm)]!.c.pos = { level: 'dlvl1', x: h.x, y: h.y + 1 };
    christenMonst(s.ctx, pm, {
      key: 'mplayer.name',
      params: { name: '=Janet', rank: '@rank.valkyrie.8' },
    });
    expect(name(s, pm, 'You kill {mon|the}!')).toBe('You kill Janet the Champion!');
  });
});

describe('#attributes (^X)', () => {
  test("a Valkyrie's first lines", () => {
    const s = levelSetup();
    const t = attributesLines(s.ctx as never).map((m) => render(m));
    expect(t.slice(0, 3)).toEqual(["Valkyrie the Valkyrie's attributes:", '', 'Background:']);
    expect(t[3]).toBe('You are a Stripling, a level 1 human Valkyrie.');
    expect(t[4]).toMatch(/^You are (neutral|lawful), on a mission for (Odin|Tyr)$/);
    expect(t[5]).toMatch(/^who is opposed by .* \(\w+\) and .* \(\w+\)\.$/);
    expect(t).toContain('You are right-handed.');
    expect(t).toContain('You are in the Dungeons of Doom, on level 1.');
    expect(t).toContain('Basics:');
    expect(t).toContain('You have all 500 hit points.');
    expect(t).toContain('Characteristics:');
    expect(t.some((l) => /^Your strength is \d/.test(l))).toBe(true);
    expect(t).toContain('Status:');
    // not wizard mode: no magic attributes
    expect(t).not.toContain('Attributes:');
  });

  test('offered on herself and shown as one list', () => {
    const s = levelSetup();
    const r = s.mod('nh:attributes');
    const list = r.events.find((e) => e.type === 'list');
    expect(list?.type === 'list' && list.titleKey).toBe('enl.title');
    expect(
      engine
        .query(s.state)
        .actionsFor({ kind: 'self' })
        .some((o) => o.action.type === 'mod' && o.action.action === 'nh:attributes'),
    ).toBe(true);
  });
});
