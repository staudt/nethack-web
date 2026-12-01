// The Oracle's consultations: #chat with a peaceful Oracle asks for a minor consultation (50
// zorkmids: a true rumor) or, declined, a major one (500 + 50 per experience level: one of her
// twenty texts, each said once); less gold than a major one costs buys the special text and goes
// whole. The first consultation of each kind gives experience, a major one exercises Wisdom (a
// cheapskate's abuses it), and the first of all is the Oracle achievement. The questions are
// `yn` prompts answered through CONSULT_ID; the turn passes only once she has paid.
// ref: src/rumors.c doconsult(), outoracle(), outrumor() BY_ORACLE, init_oracles()
//
// State `modData.nh.oracle`: `minor`/`major` (u.uevent.minor_oracle, major_oracle) and `left`,
// C's oracle_loc[1..oracle_cnt-1] as ORACLE_TEXTS indices with its "move the last one into this
// slot" removal (absent: 1..20, as init_oracles() reads them). Not ported: SetVoice(), a missing
// oracles file.
import {
  NORMAL_SPEED,
  type ActionDef,
  type Ctx,
  type EntityId,
  type Json,
  type Msg,
} from '@nh/core';
import { recordAchievement } from './achieve';
import { exercise } from './exercise';
import { gainExperience } from './hero';
import { money2mon, moneyCnt } from './money';
import { zorkmids } from './objnam';
import { ORACLE_TEXTS } from './oracletxt';
import { monNam } from './perception';
import { getrumor } from './rumors';
import { deaf } from './deafstate';

export const CONSULT_ID = 'nh:consult';

/** u.uevent.minor_oracle / major_oracle and the normal texts not yet said. */
export interface OracleState {
  minor?: true;
  major?: true;
  left?: number[];
}

const MINOR_COST = 50;

interface ConsultData {
  step: 'minor' | 'major';
  oracle: EntityId;
}

const oracleState = (ctx: Pick<Ctx, 'state'>): OracleState =>
  (ctx.state.modData['nh'] as { oracle?: OracleState } | undefined)?.oracle ?? {};

const writeState = (ctx: Pick<Ctx, 'state'>, o: OracleState): void => {
  const nh = (ctx.state.modData['nh'] ??= {}) as { oracle?: OracleState };
  nh.oracle = o;
};

/** The normal texts left (C's oracle_loc[1..oracle_cnt-1]). */
const textsLeft = (o: OracleState): number[] =>
  o.left ? [...o.left] : ORACLE_TEXTS.map((_, i) => i).slice(1);

const majorCost = (ctx: Ctx): number =>
  500 + 50 * (ctx.state.entities[String(ctx.state.playerId)]?.c.experience?.level ?? 1);

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit(params ? { type: 'msg', key, params } : { type: 'msg', key });

/** Whether the Oracle can still be talked to: here, a monster, peaceful (else "no mood"). */
const oracleHere = (ctx: Ctx, id: EntityId): boolean =>
  !!ctx.state.entities[String(id)]?.c.monster?.peaceful;

/**
 * #chat with the Oracle: her refusals ("is in no mood for consultations", no gold) take no time;
 * else "Wilt thou settle for a minor consultation?" Returns the energy (0: asked or refused).
 * ref: src/rumors.c doconsult()
 */
export function doconsult(ctx: Ctx, oracle: EntityId): number {
  const mon = ctx.state.entities[String(oracle)];
  if (!mon) return 0;
  if (!oracleHere(ctx, oracle)) {
    say(ctx, 'chat.oracle.no_mood', { mon: monNam(ctx, mon) });
    return 0;
  }
  if (moneyCnt(ctx, ctx.state.playerId) === 0) {
    say(ctx, 'chat.oracle.no_gold');
    return 0;
  }
  ctx.ask(
    {
      id: 'oracle-minor',
      kind: 'yn',
      key: 'oracle.minor_prompt',
      params: { n: MINOR_COST, zm: zorkmids(MINOR_COST) },
      cancellable: true,
    },
    CONSULT_ID,
    { step: 'minor', oracle } satisfies ConsultData as unknown as Json,
  );
  return 0;
}

/**
 * The Oracle delivers a true rumor: "True to her word, the Oracle offhandedly says: " and the line
 * (getrumor() exercises Wisdom). ref: src/rumors.c outrumor() BY_ORACLE
 */
function outrumorOracle(ctx: Ctx): void {
  const line = getrumor(ctx, 1, true, ctx) || 'NetHack rumors file closed for renovation.';
  const how = !ctx.rng.rn2(4)
    ? 'offhandedly'
    : !ctx.rng.rn2(3)
      ? 'casually'
      : ctx.rng.rn2(2)
        ? 'nonchalantly'
        : 'plain';
  // says(): "signs" to a deaf hero
  say(ctx, `oracle.says.${how}`, { says: deaf(ctx.state) ? '@oracle.signs' : '@oracle.says' });
  say(ctx, 'oracle.rumor', { line });
}

/**
 * A major consultation's text in a window: the special one (index 0, never used up) for a
 * cheapskate, else a random one of those left, which is then gone. ref: src/rumors.c outoracle()
 * (delphi)
 */
function outoracle(ctx: Ctx, o: OracleState, special: boolean): void {
  let idx = 0;
  if (!special) {
    const left = textsLeft(o);
    if (left.length === 0) return; // (shouldn't happen)
    const k = ctx.rng.rnd(left.length) - 1;
    idx = left[k] ?? 0;
    // move offset of very last one into this slot
    const last = left.pop() ?? idx;
    if (k < left.length) left[k] = last;
    o.left = left;
  }
  const items: Msg[] = [
    { key: special ? 'oracle.scornfully' : 'oracle.meditates' },
    { key: 'oracle.line', params: { line: '' } },
    ...(ORACLE_TEXTS[idx] ?? []).map((line) => ({ key: 'oracle.line', params: { line } })),
  ];
  ctx.emit({ type: 'list', titleKey: 'oracle.title', items });
}

/** She pays `uPay` and is consulted. ref: src/rumors.c doconsult() after the questions */
function consult(ctx: Ctx, oracle: EntityId, uPay: number): number {
  const o = oracleState(ctx);
  const cost = majorCost(ctx);
  money2mon(ctx, oracle, uPay);
  if (!o.major && !o.minor) recordAchievement(ctx, 'orcl');
  let addXpts = 0; // first oracle of each type gives experience points
  if (uPay === MINOR_COST) {
    outrumorOracle(ctx);
    // 5 pts if very 1st, or 2 pts if major already done
    if (!o.minor) addXpts = Math.trunc(uPay / (o.major ? 25 : 10));
    o.minor = true;
  } else {
    const cheapskate = uPay < cost;
    outoracle(ctx, o, cheapskate);
    // ~100 pts if very 1st, ~40 pts if minor already done
    if (!cheapskate && !o.major) addXpts = Math.trunc(uPay / (o.minor ? 25 : 10));
    o.major = true;
    exercise(ctx, 'wis', !cheapskate);
  }
  writeState(ctx, o);
  if (addXpts) gainExperience(ctx, ctx.state.playerId, addXpts, Math.trunc(uPay / 50));
  return NORMAL_SPEED;
}

/** The answers to "Wilt thou settle for a minor consultation?" and "Then dost thou desire a major one?" */
function answer(ctx: Ctx, value: Json, raw: Json): number {
  const data = raw as unknown as ConsultData;
  if (!oracleHere(ctx, data.oracle)) return 0;
  const umoney = moneyCnt(ctx, ctx.state.playerId);
  const cost = majorCost(ctx);
  if (data.step === 'major') {
    if (value !== true) return 0;
    return consult(ctx, data.oracle, Math.min(umoney, cost));
  }
  if (value === null) return 0; // 'q'
  if (value === true) {
    if (umoney < MINOR_COST) {
      say(ctx, 'oracle.not_enough');
      return 0;
    }
    return consult(ctx, data.oracle, MINOR_COST);
  }
  // don't even ask, nor when every normal text has been said
  if (umoney <= MINOR_COST || textsLeft(oracleState(ctx)).length === 0) return 0;
  ctx.ask(
    {
      id: 'oracle-major',
      kind: 'yn',
      key: 'oracle.major_prompt',
      params: { n: cost, zm: zorkmids(cost) },
      cancellable: true,
    },
    CONSULT_ID,
    { step: 'major', oracle: data.oracle } satisfies ConsultData as unknown as Json,
  );
  return 0;
}

/** Answers the consultation questions; never offered (the Oracle is reached by #chat, as C). */
const consultAction: ActionDef = {
  id: CONSULT_ID,
  labelKey: 'oracle.minor_prompt',
  handles: 'mod',
  offer: () => [],
  perform: () => 0,
  answer,
};

export const CONSULT_ACTIONS: readonly ActionDef[] = [consultAction];
