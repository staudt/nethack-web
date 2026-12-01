// m26 step 1: the Oracle's consultations. #chat with a peaceful Oracle: the minor (50 zorkmids,
// a true rumor) and major (500 + 50 x XL, one of twenty texts, each once) consultations, the
// cheapskate's special text, the refusals, the experience for the first of each kind and the
// Oracle achievement. ref: src/rumors.c doconsult(), outoracle(), outrumor() BY_ORACLE
import { getPlayer, type EntityId, type GameEvent, type Json, type StepResult } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { achievements } from '../src/achieve';
import { mksobj, moneyCnt } from '../src/index';
import { ORACLE_TEXTS } from '../src/oracletxt';
import { P, setItimeout } from '../src/props';
import { addMon, setup } from './helpers';
import { ctxFor, obj, render } from './itemHelpers';

type S = ReturnType<typeof setup>;
type ListEv = Extract<GameEvent, { type: 'list' }>;

const keys = (r: StepResult): string[] =>
  r.events.flatMap((e) => (e.type === 'msg' && e.key ? [e.key] : []));
const lists = (r: StepResult): ListEv[] => r.events.filter((e): e is ListEv => e.type === 'list');

function setGold(s: S, id: EntityId, n: number): void {
  for (const k of Object.keys(s.state.entities)) {
    const it = s.state.entities[k]?.c.item;
    if (it?.carriedBy === id && s.state.entities[k]?.def === 'nh:gold_piece')
      delete s.state.entities[k];
  }
  if (n > 0)
    mksobj(ctxFor(s.state) as never, obj('nh:gold_piece'), {
      init: false,
      quantity: n,
      carriedBy: id,
    });
}

/** The hero at XL `xl` with `gold`, a pinned Oracle east of her. */
function delphi(gold: number, o: { peaceful?: boolean; xl?: number } = {}) {
  const s = setup(['.....', '..@..', '.....']);
  const oracle = addMon(s.state, 'nh:oracle', 3, 1, { peaceful: o.peaceful ?? true });
  const a = s.state.entities[String(oracle)]?.c.actor;
  if (a) a.speed = 0;
  const xp = getPlayer(s.state).c.experience;
  if (xp && o.xl) {
    xp.level = o.xl;
    xp.points = 0;
  }
  setGold(s, s.state.playerId, gold);
  return { s, oracle };
}

const gold = (s: S, id: EntityId = s.state.playerId): number =>
  moneyCnt(ctxFor(s.state) as never, id);
const xpOf = (s: S): number => getPlayer(s.state).c.experience?.points ?? 0;
const urexp = (s: S): number =>
  (s.state.modData['nh'] as { urexp?: number } | undefined)?.urexp ?? 0;
const oracleState = (s: S) =>
  (s.state.modData['nh'] as { oracle?: { minor?: true; major?: true; left?: number[] } })?.oracle;

const chat = (s: S): StepResult =>
  s.engine.step(s.state, { type: 'mod', action: 'nh:chat', args: { dir: 'e' } });
const answer = (s: S, promptId: string, value: Json): StepResult =>
  s.engine.step(s.state, { type: 'answer', promptId, value });

/** A whole consultation: 'minor', 'major', or declining both ('none'). */
function consult(s: S, kind: 'minor' | 'major' | 'none'): StepResult[] {
  const out = [chat(s)];
  const first = answer(s, 'oracle-minor', kind === 'minor');
  out.push(first);
  if (kind !== 'minor' && first.prompt?.id === 'oracle-major')
    out.push(answer(s, 'oracle-major', kind === 'major'));
  return out;
}

/** Which ORACLE_TEXTS entry a list event shows (by its text lines). */
function textIndex(ev: ListEv): number {
  const lines = ev.items.slice(2).map((m) => String(m.params?.['line'] ?? ''));
  return ORACLE_TEXTS.findIndex(
    (t) => t.length === lines.length && t.every((l, i) => l === lines[i]),
  );
}

describe('refusals', () => {
  test('a hostile Oracle is in no mood; no gold: no question and no time', () => {
    const h = delphi(100, { peaceful: false });
    const t = h.s.state.turn;
    const r = chat(h.s);
    expect(keys(r)).toEqual(['chat.oracle.no_mood']);
    expect(r.prompt ?? null).toBeNull();
    expect(render(r.events[0] as never)).toBe('The Oracle is in no mood for consultations.');
    const p = delphi(0);
    const r2 = chat(p.s);
    expect(keys(r2)).toEqual(['chat.oracle.no_gold']);
    expect(r2.prompt ?? null).toBeNull();
    expect(h.s.state.turn).toBe(t);
  });

  test('the minor question; q, or too little gold, or declining with 50 or less: nothing', () => {
    const { s } = delphi(30);
    const t = s.state.turn;
    const r = chat(s);
    expect(r.prompt).toMatchObject({ id: 'oracle-minor', kind: 'yn', cancellable: true });
    expect(render({ key: r.prompt?.key ?? '', params: r.prompt?.params ?? {} })).toBe(
      '"Wilt thou settle for a minor consultation?" (50 zorkmids)',
    );
    expect(keys(answer(s, 'oracle-minor', null))).toEqual([]);
    chat(s);
    expect(keys(answer(s, 'oracle-minor', true))).toEqual(['oracle.not_enough']);
    chat(s);
    const n = answer(s, 'oracle-minor', false);
    expect(keys(n)).toEqual([]);
    expect(n.prompt ?? null).toBeNull();
    expect(s.state.turn).toBe(t);
    expect(gold(s)).toBe(30);
    expect(oracleState(s)).toBeUndefined();
  });
});

describe('the minor consultation', () => {
  test('a true rumor for 50; 5 XP the first time, none after; the achievement once', () => {
    const { s, oracle } = delphi(120);
    const t = s.state.turn;
    const x0 = xpOf(s);
    const r = consult(s, 'minor')[1]!;
    const ks = keys(r);
    expect(ks[0]).toMatch(/^oracle\.says\./);
    expect(ks[1]).toBe('oracle.rumor');
    expect(render(r.events.find((e) => e.type === 'msg' && e.key === ks[0]) as never)).toMatch(
      /^True to her word, the Oracle (offhandedly |casually |nonchalantly )?says: $/,
    );
    expect(s.state.turn).toBeGreaterThan(t); // she paid: the turn is used
    expect(gold(s)).toBe(70);
    expect(gold(s, oracle)).toBe(50);
    expect(xpOf(s) - x0).toBe(5);
    expect(oracleState(s)).toEqual({ minor: true });
    expect(achievements(s.state).filter((a) => a === 'orcl')).toHaveLength(1);
    const x1 = xpOf(s);
    consult(s, 'minor');
    expect(gold(s)).toBe(20);
    expect(xpOf(s)).toBe(x1);
    expect(achievements(s.state).filter((a) => a === 'orcl')).toHaveLength(1);
  });

  test('after a major one, the first minor one gives 2 XP', () => {
    const { s } = delphi(1000, { xl: 1 });
    consult(s, 'major');
    const x = xpOf(s);
    consult(s, 'minor');
    expect(xpOf(s) - x).toBe(2);
  });
});

describe('the major consultation', () => {
  test('500 + 50 x XL: a text in a window, XP u_pay/10 and rexp u_pay/50', () => {
    const { s, oracle } = delphi(1000, { xl: 3 });
    chat(s);
    const q = answer(s, 'oracle-minor', false);
    expect(q.prompt).toMatchObject({ id: 'oracle-major', kind: 'yn' });
    expect(render({ key: q.prompt?.key ?? '', params: q.prompt?.params ?? {} })).toBe(
      '"Then dost thou desire a major one?" (650 zorkmids)',
    );
    const x0 = xpOf(s);
    const r0 = urexp(s);
    const t = s.state.turn;
    const r = answer(s, 'oracle-major', true);
    const [ev] = lists(r);
    expect(ev?.items[0]?.key).toBe('oracle.meditates');
    expect(render(ev!.items[0]!)).toBe('The Oracle meditates for a moment and then intones:');
    const idx = textIndex(ev!);
    expect(idx).toBeGreaterThan(0);
    expect(s.state.turn).toBeGreaterThan(t);
    expect(gold(s)).toBe(350);
    expect(gold(s, oracle)).toBe(650);
    expect(xpOf(s) - x0).toBe(65);
    expect(urexp(s) - r0).toBe(4 * 65 + 13);
    expect(oracleState(s)?.major).toBe(true);
    expect(oracleState(s)?.left).toHaveLength(19);
    expect(oracleState(s)?.left).not.toContain(idx);
    expect(achievements(s.state)).toContain('orcl');
  });

  test('declining the major question: nothing, no time', () => {
    const { s } = delphi(1000);
    const t = s.state.turn;
    const r = consult(s, 'none');
    expect(r.flatMap(keys)).toEqual([]);
    expect(s.state.turn).toBe(t);
    expect(gold(s)).toBe(1000);
  });

  test('a cheapskate: all her gold, the special text, no XP, and no XP from a later major one', () => {
    const { s, oracle } = delphi(200, { xl: 1 });
    const x0 = xpOf(s);
    const r = consult(s, 'major')[2]!;
    const [ev] = lists(r);
    expect(render(ev!.items[0]!)).toBe('The Oracle scornfully takes all your gold and says:');
    expect(textIndex(ev!)).toBe(0);
    expect(gold(s)).toBe(0);
    expect(gold(s, oracle)).toBe(200);
    expect(xpOf(s)).toBe(x0);
    expect(oracleState(s)).toEqual({ major: true }); // the special text is never used up
    expect(achievements(s.state)).toContain('orcl');
    setGold(s, s.state.playerId, 1000);
    consult(s, 'major');
    expect(xpOf(s)).toBe(x0);
  });

  test('twenty major consultations say every text once; then none is offered', () => {
    const { s } = delphi(0, { xl: 1 });
    const seen: number[] = [];
    for (let i = 0; i < 20; i++) {
      setGold(s, s.state.playerId, 100000);
      const r = consult(s, 'major');
      const [ev] = lists(r[2]!);
      seen.push(textIndex(ev!));
    }
    expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(oracleState(s)?.left).toEqual([]);
    setGold(s, s.state.playerId, 1000);
    chat(s);
    const n = answer(s, 'oracle-minor', false);
    expect(n.prompt ?? null).toBeNull();
    expect(gold(s)).toBe(1000);
  });
});

describe('discoverable', () => {
  test('Chat is offered on the Oracle next to her', () => {
    const { s } = delphi(100);
    const offers = s.engine.query(s.state).actionsFor({ kind: 'cell', pos: { x: 3, y: 1 } });
    expect(offers.find((o) => o.labelKey === 'action.nh:chat_with')?.action).toEqual({
      type: 'mod',
      action: 'nh:chat',
      args: { dir: 'e' },
    });
  });
});

// m30 step 7: Deafness. A deaf hero's #chat goes unheard ("Any response from the Oracle falls on
// deaf ears.", no time, no consultation); deafened while she is asked, the Oracle "signs" her
// rumor (C's says()). ref: src/sounds.c dochat(); src/shk.c says(); src/rumors.c outrumor()
describe('a deaf hero', () => {
  test('#chat: any response falls on deaf ears', () => {
    const { s } = delphi(120);
    setItimeout(s.state, getPlayer(s.state), P.DEAF, 50);
    const t = s.state.turn;
    const r = chat(s);
    expect(r.prompt ?? null).toBeNull();
    expect(r.events.flatMap((e) => (e.type === 'msg' ? [render(e as never)] : []))).toEqual([
      'Any response from the Oracle falls on deaf ears.',
    ]);
    expect(s.state.turn).toBe(t);
    expect(gold(s)).toBe(120);
  });

  test('the Oracle signs her rumor', () => {
    const { s } = delphi(120);
    expect(chat(s).prompt?.id).toBe('oracle-minor');
    setItimeout(s.state, getPlayer(s.state), P.DEAF, 50);
    const r = answer(s, 'oracle-minor', true);
    const ks = keys(r);
    expect(ks[0]).toMatch(/^oracle\.says\./);
    expect(render(r.events.find((e) => e.type === 'msg' && e.key === ks[0]) as never)).toMatch(
      /^True to her word, the Oracle (offhandedly |casually |nonchalantly )?signs: $/,
    );
  });
});
