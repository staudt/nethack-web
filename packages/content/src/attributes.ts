// #attributes (^X): the basic enlightenment, a text window of her background, basics,
// characteristics and status; in wizard mode also the magic enlightenment's attributes and the
// "running in debug mode" line. Takes no time.
// ref: src/insight.c doattributes(), enlightenment() with BASICENLIGHTENMENT and
// ENL_GAMEINPROGRESS, background_enlightenment(), basics_enlightenment(),
// characteristics_enlightenment(), one_characteristic(), attrval()
//
// Not ported: the clock's lines (midnight, night, the moon, Friday the 13th: no clock), the
// score (no showscore option), autopickup (a ui option content cannot see), the bones and the
// elapsed real time lines of "Miscellaneous" (no bones; the time is not deterministic), the
// sex change since the start ("You started out male": no initial gender is kept), the
// vampire's "in bat form" phrasing.
import {
  getLevel,
  getPlayer,
  type ActionDef,
  type Ctx,
  type DefId,
  type ModApi,
  type Msg,
} from '@nh/core';
import { A_CHAOTIC, A_LAWFUL, A_NEUTRAL } from './aligntyp';
import { alignStr } from './align';
import { uWieldArt } from './artistate';
import { attrMax, abase, amax, type Attr } from './attrstate';
import { xlevToRank } from './botl';
import { conductOf } from './conduct';
import { attributesEnlightenment, enlTitle, statusEnlightenment } from './enlightenment';
import { heroFemale } from './gender';
import { alignGname } from './gods';
import { newuexp } from './hero';
import { wizardMode } from './knoxstate';
import { PLANE_LEVELS, QUEST, inEndgame, isKnox, isRogueLevel } from './levelflags';
import { uState, ualignBase, ualignCur } from './luck';
import { isBigroom } from './mapseen';
import { humanoid } from './mondata';
import { moneyCnt } from './money';
import { zorkmids } from './objnam';
import { P, hasProp, wornIn } from './props';
import { STR18, ROLES_TAB, rankTitleKey, roleNameKey } from './roletab';
import { hiddenGold } from './shk';
import { findAc } from './stats';
import { heroForm, upolyOf } from './upoly';
import { pwOf } from './uenergy';
import { urace, urole } from './urole';

export const ATTRIBUTES_ID = 'nh:attributes';

/** ref: include/hack.h AC_MAX */
const AC_MAX = 99;

/** The roles whose rank title of that rank is the role's name ("a Knight, level 10 human"). */
const RANK_IS_ROLE: Partial<Record<string, number>> = { knight: 5, priest: 4, rogue: 3, wizard: 8 };

/** The vanilla dungeons whose names start with "The", which C lowercases here. */
const THE_DUNGEONS: readonly DefId[] = ['nh:main', 'nh:mines', 'nh:quest', 'nh:planes'];

/** "the Dungeons of Doom", "Sokoban": the dungeon's name with "The" lowercased. */
const dungeonName = (ctx: Ctx, id: DefId): string =>
  THE_DUNGEONS.includes(id) ? `@attrs.in.${id}` : `@${ctx.defs.dungeon(id).nameKey}`;

/**
 * Background: her form while polymorphed, rank, level, race and role, alignment and the
 * pantheon, a changed alignment, handedness, where she is, the turns since she entered, her
 * experience. ref: src/insight.c background_enlightenment()
 */
function background(ctx: Ctx, out: Msg[]): void {
  const { state } = ctx;
  const h = getPlayer(state);
  const line = (key: string, params?: Msg['params']): void => {
    out.push(params ? { key, params } : { key });
  };
  const u = upolyOf(state);
  const innate = u ? u.mfemale : heroFemale(state);
  const role = urole(state);
  const ulevel = h.c.experience?.level ?? 1;
  line('enl.blank');
  line('attrs.background');

  // if polymorphed, report current shape before underlying role
  const form = heroForm(ctx);
  if (u && form) {
    const gendered = ['male', 'female', 'neuter'].some((f) => form.flags.includes(f));
    line('attrs.form', {
      gender: gendered ? '' : heroFemale(state) ? '@attrs.gender.female' : '@attrs.gender.male',
      form: `@${form.id}`,
    });
  }

  // report role; omit gender if it's redundant (eg, "female priestess")
  const row = ROLES_TAB[role];
  const gender =
    !row.nameF && row.genders.length > 1 ? `@attrs.gender.${innate ? 'female' : 'male'}` : '';
  const rankN = xlevToRank(ulevel) + 1;
  const rank = `@${rankTitleKey(role, rankN, innate)}`;
  if (RANK_IS_ROLE[role] === rankN)
    line(u ? 'attrs.rank_actually_is_role' : 'attrs.rank_is_role', {
      rank,
      level: ulevel,
      gender,
      race: `@race.${urace(state)}`,
    });
  else
    line(u ? 'attrs.rank_actually' : 'attrs.rank', {
      rank,
      level: ulevel,
      gender,
      race: `@race.${urace(state)}.adj`,
      role: `@${roleNameKey(role, innate)}`,
    });

  // alignment: "currently" (helm of opposite alignment), "now" (converted), "nominally" (an
  // atheist past the early game)
  const us = uState(state);
  const cur = ualignCur(state);
  const orig = ualignBase(state);
  const how =
    us.alignType !== cur
      ? 'currently'
      : cur !== orig
        ? 'now'
        : conductOf(state, 'gnostic') === 0 && state.turn > 1000
          ? 'nominally'
          : 'plain';
  line(`attrs.align.${how}`, {
    align: alignStr(us.alignType),
    god: alignGname(state, us.alignType),
  });
  // the rest of the pantheon
  const others = [A_LAWFUL, A_NEUTRAL, A_CHAOTIC].filter((a) => a !== us.alignType);
  const [a1, a2] = others as [number, number];
  line('attrs.opposed', {
    god1: alignGname(state, a1),
    align1: alignStr(a1),
    god2: alignGname(state, a2),
    align2: alignStr(a2),
  });
  // a temporary alignment hides the permanent one; a conversion shows the original
  if (us.alignType !== cur)
    line('enl.you_are', { what: { key: 'attrs.actually', params: { align: alignStr(cur) } } });
  if (cur !== orig) line('attrs.started_out', { align: alignStr(orig) });

  // "You are right-handed." ("normally" in a form whose hands are no hands)
  line(form && u && !humanoid(form) ? 'attrs.handed_normally' : 'attrs.handed');

  // the dungeon level
  const level = getLevel(state);
  if (inEndgame(state, level)) {
    const plane = Object.entries(PLANE_LEVELS).find(([, id]) => id === level.def)?.[0] ?? 'dummy';
    line('attrs.where.endgame', { plane: `@attrs.plane.${plane}` });
  } else if (isKnox(level)) {
    line('attrs.where.knox', { dungeon: dungeonName(ctx, level.dungeon) });
  } else {
    const n = level.dungeon === QUEST ? level.dlevel : (level.depth ?? level.dlevel);
    const extra = isRogueLevel(level)
      ? 'rogue'
      : isBigroom(state, level) && !hasProp(h, P.BLINDED)
        ? 'bigroom'
        : 'plain';
    line(`attrs.where.${extra}`, { dungeon: dungeonName(ctx, level.dungeon), n });
  }

  // this is shown even if the 'time' option is off
  if (state.turn === 1) line('attrs.just_started');
  else line('attrs.entered', { n: state.turn, ps: state.turn === 1 ? '' : 's' });

  if (!u) {
    const uexp = h.c.experience?.points ?? 0;
    if (ulevel < 30 && wizardMode(state)) {
      const delta = newuexp(ulevel) - uexp;
      line(uexp > 0 ? 'attrs.exp_more' : 'attrs.exp_needed', {
        n: uexp,
        ps: uexp === 1 ? '' : 's',
        delta,
        next: ulevel + 1,
        verb: ulevel < 18 ? '@attrs.to_attain' : '@attrs.for',
      });
    } else line('attrs.exp', { n: uexp, ps: uexp === 1 ? '' : 's' });
  }
}

/**
 * Basics: hit points, energy, hit dice while polymorphed, armor class, gold.
 * ref: src/insight.c basics_enlightenment() (no autopickup line)
 */
function basics(ctx: Ctx, out: Msg[]): void {
  const { state } = ctx;
  const h = getPlayer(state);
  const line = (key: string, params?: Msg['params']): void => {
    out.push(params ? { key, params } : { key });
  };
  line('enl.blank');
  line('attrs.basics');
  const hp = Math.max(0, h.c.hp?.cur ?? 0);
  const hpmax = h.c.hp?.max ?? 0;
  // "1 out of 1" rather than "all" if max is only 1
  if (hp === hpmax && hpmax > 1) line('attrs.hp_all', { n: hpmax });
  else line('attrs.hp', { n: hp, max: hpmax, ps: hpmax === 1 ? '' : 's' });
  // low max energy is feasible, so handle couple of extra special cases
  const { uen: pw, uenmax: pwmax } = pwOf(state);
  if (pwmax === 0) line('attrs.pw_none');
  else if (pw === pwmax && pwmax === 2) line('attrs.pw_both');
  else if (pw === pwmax && pwmax > 2) line('attrs.pw_all', { n: pwmax });
  else line('attrs.pw', { n: pw, max: pwmax });
  const form = upolyOf(state) ? heroForm(ctx) : null;
  if (form) {
    const lvl = form.level;
    line(lvl === 0 ? 'attrs.hd_0' : lvl === 1 ? 'attrs.hd_1' : 'attrs.hd', { n: lvl });
  }
  const ac = Math.max(-AC_MAX, Math.min(AC_MAX, findAc(state, ctx.defs, h.id)));
  line(Math.abs(ac) === AC_MAX ? (ac < 0 ? 'attrs.ac_best' : 'attrs.ac_worst') : 'attrs.ac', {
    ac,
  });
  // gold; includes container contents, unlike status line
  const umoney = moneyCnt(ctx, h.id);
  const hmoney = hiddenGold(ctx);
  const tail = !hmoney ? 'end' : !umoney ? 'but' : 'and';
  if (!umoney) line(`attrs.wallet_empty.${tail}`);
  else line(`attrs.wallet.${tail}`, { n: umoney, zm: zorkmids(umoney) });
  if (hmoney)
    line(umoney ? 'attrs.stashed_more' : 'attrs.stashed', { n: hmoney, zm: zorkmids(hmoney) });
}

const ATTR_ORDER: readonly Attr[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** "18/50" for Strength's percentiles, "19" above 18/100. ref: src/insight.c attrval() */
function attrval(which: Attr, v: number): string {
  if (which !== 'str' || v <= 18) return String(v);
  if (v > STR18(100)) return String(v - 100);
  return `18/${String(v - 18).padStart(2, '0')}`;
}

/**
 * Characteristics: each attribute, with its base, peak and limit when they tell something (not
 * while polymorphed or held by a cursed item, except in wizard mode).
 * ref: src/insight.c characteristics_enlightenment(), one_characteristic()
 */
function characteristics(ctx: Ctx, out: Msg[], magic: boolean): void {
  const { state } = ctx;
  const h = getPlayer(state);
  out.push({ key: 'enl.blank' }, { key: 'attrs.characteristics' });
  const cursedIn = (slot: string, def: string): boolean => {
    const o = wornIn(state, h.id, slot);
    return o?.def === def && o.c.item?.buc === 'cursed';
  };
  const upolyd = upolyOf(state) !== null;
  for (const which of ATTR_ORDER) {
    let hide = upolyd;
    if (!hide && hasProp(h, P.FIXED_ABIL))
      hide =
        cursedIn('ringL', 'nh:ring_of_sustain_ability') ||
        cursedIn('ringR', 'nh:ring_of_sustain_ability');
    if (which === 'str' && cursedIn('gloves', 'nh:gauntlets_of_power')) hide = true;
    if (
      which === 'con' &&
      uWieldArt(state, 'nh:ogresmasher') &&
      wornIn(state, h.id, 'weapon')?.c.item?.buc === 'cursed'
    )
      hide = true;
    if ((which === 'int' || which === 'wis') && cursedIn('helm', 'nh:dunce_cap')) hide = true;
    if (magic && !upolyd) hide = false;
    const acurrent = h.c.attributes?.[which] ?? 10;
    const parts: string[] = [];
    if (!hide) {
      const b = abase(state, which);
      const peak = amax(state, which);
      const limit = attrMax(state, which);
      if (acurrent !== b) parts.push(`base:${attrval(which, b)}`);
      if (b !== peak) parts.push(`peak:${attrval(which, peak)}`);
      if (limit !== (which !== 'str' ? 18 : STR18(100)))
        parts.push(`${acurrent > limit ? 'innate ' : ''}limit:${attrval(which, limit)}`);
    }
    out.push({
      key: parts.length ? 'attrs.char_more' : 'attrs.char',
      params: {
        attr: `@attrs.name.${which}`,
        v: attrval(which, acurrent),
        more: parts.join(', '),
      },
    });
  }
}

/**
 * The ^X window's lines: the title, Background, Basics, Characteristics, Status, and in wizard
 * mode the Attributes and "You are running in debug mode.". ref: src/insight.c doattributes()
 */
export function attributesLines(ctx: Ctx): Msg[] {
  const magic = wizardMode(ctx.state);
  const out: Msg[] = [enlTitle(ctx)];
  background(ctx, out);
  basics(ctx, out);
  characteristics(ctx, out, magic);
  out.push({ key: 'enl.blank' }, ...statusEnlightenment(ctx, magic));
  if (magic) out.push(...attributesEnlightenment(ctx));
  if (magic)
    out.push(
      { key: 'enl.blank' },
      { key: 'attrs.misc' },
      { key: 'enl.you_are', params: { what: '@attrs.debug_mode' } },
    );
  return out;
}

/** #attributes (^X), offered on herself; takes no time. ref: src/insight.c doattributes() */
const attributesAction: ActionDef = {
  id: ATTRIBUTES_ID,
  labelKey: `action.${ATTRIBUTES_ID}`,
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self'
      ? [{ action: { type: 'mod', action: ATTRIBUTES_ID }, labelKey: `action.${ATTRIBUTES_ID}` }]
      : [],
  perform(ctx) {
    ctx.emit({ type: 'list', titleKey: 'enl.title', items: attributesLines(ctx) });
    return 0;
  },
};

export function registerAttributes(api: ModApi): void {
  api.defineAction(attributesAction);
}
