// m33: #turn, the Priest's and the Knight's turn undead (others cast the spell when they know
// it). ref: src/pray.c doturn(), maybe_turn_mon_iter(); src/mondata.c can_chant()
import {
  NORMAL_SPEED,
  getPlayer,
  sortedIds,
  type ActionDef,
  type Ctx,
  type DefId,
  type Entity,
  type MonsterDef,
} from '@nh/core';
import { A_CHAOTIC } from './aligntyp';
import { couldseeMon } from './apparxy';
import { killedByHero, resist } from './buzz';
import { spelleffects } from './cast';
import { isVampshifter } from './chamstate';
import { bumpConduct } from './conduct';
import { exercise } from './exercise';
import { haluGname } from './gods';
import { MAXULEV } from './hero';
import { inHell } from './levelflags';
import { hasHead, isDemon } from './mondata';
import { monflee, stopFleeing } from './monflee';
import { aggravate, unfreezeMonst } from './mstate';
import { nomul } from './nomul';
import { P, hasProp, isStrangled } from './props';
import { SPE_UNKNOWN, knownSpell } from './spell';
import { heroForm } from './upoly';
import { roleIs } from './urole';
import { uState } from './luck';
import { SPE } from './zap';

export const TURN_ID: DefId = 'nh:turn';

/** ref: include/hack.h BOLT_LIM */
const BOLT_LIM = 8;

const say = (ctx: Ctx, key: string, params?: Record<string, string | number>): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const ulevel = (ctx: Pick<Ctx, 'state'>): number => getPlayer(ctx.state).c.experience?.level ?? 1;

const isUndead = (def: MonsterDef): boolean => def.flags.includes('undead');

/** Turning is the Priest's and the Knight's (Role_if(PM_CLERIC), Role_if(PM_KNIGHT)). */
const turner = (ctx: Pick<Ctx, 'state'>): boolean =>
  roleIs(ctx.state, 'priest') || roleIs(ctx.state, 'knight');

/**
 * can_chant(&youmonst): not strangled, and her polymorphed form has a voice and a head and does
 * not buzz or burble. ref: src/mondata.c can_chant()
 */
function heroCanChant(ctx: Ctx): boolean {
  if (isStrangled(getPlayer(ctx.state))) return false;
  const form = heroForm(ctx);
  if (!form) return true;
  const sound = form.sound ?? 'silent';
  return sound !== 'silent' && hasHead(form) && sound !== 'buzz' && sound !== 'burble';
}

/** ref: src/pray.c maybe_turn_mon_iter() */
function maybeTurnMon(ctx: Ctx, mon: Entity, range: number, falter: { n: number }): void {
  const m = mon.c.monster;
  const p = mon.c.pos;
  const hp = getPlayer(ctx.state).c.pos;
  if (!m || !p || !hp) return;
  // 3.6.3: couldsee(), not cansee(): #turn does not work through walls, but needs no sight
  if (!couldseeMon(ctx, mon) || (p.x - hp.x) ** 2 + (p.y - hp.y) ** 2 > range) return;
  const def = ctx.defs.monster(mon.def);
  if (
    m.peaceful ||
    !(isUndead(def) || isVampshifter(ctx, mon) || (isDemon(def) && ulevel(ctx) > MAXULEV / 2))
  )
    return;
  m.asleep = false;
  if (hasProp(getPlayer(ctx.state), P.CONFUSION)) {
    if (!falter.n++) say(ctx, 'turn.falters');
    stopFleeing(ctx, mon.id);
    unfreezeMonst(ctx, mon.id);
    return;
  }
  if (resist(ctx, mon, 0, 'spell')) return;
  // lichs are tougher than zombies (intentional)
  const XLEV: Readonly<Record<string, number>> = { L: 16, ' ': 14, V: 12, W: 10, M: 8, Z: 6 };
  const xlev = XLEV[def.glyph.ch];
  if (xlev !== undefined && ulevel(ctx) >= xlev && !resist(ctx, mon, 0, 'spell')) {
    if (uState(ctx.state).alignType === A_CHAOTIC)
      m.peaceful = true; // set_malign() follows it
    else killedByHero(ctx, mon); // damn them
    return;
  }
  monflee(ctx, mon.id, 0, false, true);
}

/** #turn. Returns the time used. ref: src/pray.c doturn() */
export function doturn(ctx: Ctx): number {
  if (!turner(ctx)) {
    // try to use the "turn undead" spell
    if (knownSpell(ctx, SPE.turnUndead) !== SPE_UNKNOWN)
      return spelleffects(ctx, SPE.turnUndead, false);
    say(ctx, 'turn.unknown');
    return 0;
  }
  const first = bumpConduct(ctx, 'gnostic') === 0; // (livelog not ported)
  const h = getPlayer(ctx.state);
  const u = uState(ctx.state);
  const god = haluGname(ctx, u.alignType, hasProp(h, P.HALLUC));
  if (!heroCanChant(ctx)) {
    say(ctx, isStrangled(h) ? 'turn.cannot_call' : 'turn.incapable', { god });
    // the intent breaks agnosticism: the first time costs a move
    return first ? NORMAL_SPEED : 0;
  }
  const form = heroForm(ctx);
  if (
    (u.alignType !== A_CHAOTIC && form !== null && (isDemon(form) || isUndead(form))) ||
    u.ugangr > 6
  ) {
    // "Die, mortal!"
    say(ctx, 'turn.ignored', { god });
    aggravate(ctx);
    exercise(ctx, 'wis', false);
    return NORMAL_SPEED;
  }
  if (inHell(ctx.state)) {
    say(ctx, god === '@god.moloch' ? 'turn.gehennom_wont' : 'turn.gehennom', { god });
    aggravate(ctx);
    return NORMAL_SPEED;
  }
  say(ctx, 'turn.chant', { god });
  exercise(ctx, 'wis', true);
  // does not perform unturn_dead() on the victims' inventories
  const r = BOLT_LIM + Math.trunc(ulevel(ctx) / 5); // 8 to 14
  const falter = { n: 0 };
  const level = h.c.pos?.level;
  for (const id of sortedIds(ctx.state)) {
    if (id === ctx.state.playerId) continue;
    const mon = ctx.state.entities[String(id)];
    if (!mon?.c.monster || mon.c.pos?.level !== level) continue;
    maybeTurnMon(ctx, mon, r * r, falter);
  }
  // nomul(-(5 - ((u.ulevel - 1) / 6))): -5 .. -1; Free action does not help
  const turns = 5 - Math.trunc((ulevel(ctx) - 1) / 6);
  return NORMAL_SPEED + nomul(ctx, turns, 'helpless.turning', { key: 'turn.can_move_again' });
}

/**
 * `#turn` (M-t): offered to Priests and Knights, and to others who know the spell of turn undead
 * (C takes the command from anyone: "You don't know how to turn undead!"; the app's key still
 * runs it for anyone, plan m33 Q16).
 */
export const turnAction: ActionDef = {
  id: TURN_ID,
  labelKey: 'action.nh:turn',
  handles: 'mod',
  offer: (ctx, target) =>
    target.kind === 'self' && (turner(ctx) || knownSpell(ctx, SPE.turnUndead) !== SPE_UNKNOWN)
      ? [{ action: { type: 'mod', action: TURN_ID }, labelKey: 'action.nh:turn' }]
      : [],
  perform: (ctx) => doturn(ctx),
};
