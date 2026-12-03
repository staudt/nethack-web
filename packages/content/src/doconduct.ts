// #conduct: "Voluntary challenges:" (the conducts she has kept, and in wizard mode the counts of
// those she broke), then the achievements (shown only at the end of the game or in wizard mode:
// they would give away the Mines' End luckstone and the real Amulet). The end-of-game
// disclosure asks for the same list. ref: src/insight.c doconduct(), show_conduct(),
// show_achievements()
//
// The role-play options' lines: pauper and nudist (m33); not ported: rerolling, blind and deaf
// from birth and the blind achievement (no such options).
import { inventoryOf, specialLevelAt } from '@nh/core';
import type { ActionDef, Ctx, LevelChange, ModApi, Msg } from '@nh/core';
import { achievements, recordAchievement, removeAchievement, sokobanInPlay } from './achieve';
import type { AchievementEntry } from './achieve';
import { rankOf } from './botl';
import { conductOf } from './conduct';
import { endHow } from './endstate';
import { inEndgame, inHell, inQuest, isAstral } from './levelflags';
import { wizardMode } from './knoxstate';
import { OPT, optBool } from './opt';
import { isNudist } from './roleplay';
import { uHave } from './uhave';
import { goneCounts, nTimes } from './vanquished';

export const CONDUCT_ID = 'nh:conduct';

/** The big room's special level slot. ref: src/dungeon.c Is_bigroom() */
const BIGROOM = 'nh:bigroom';

/** ref: src/botl.c rank_to_xlev() (the low end of the rank's range) */
const rankToXlev = (rank: number): number =>
  rank < 1 ? 1 : rank < 2 ? 3 : rank < 8 ? rank * 4 - 2 : 30;

/**
 * The lines of show_conduct() and show_achievements(), in C's order; `final` gives the past
 * tense of the end-of-game disclosure. ref: src/insight.c show_conduct(), enl_msg()
 */
export function showConduct(ctx: Ctx, final: boolean): Msg[] {
  const { state } = ctx;
  const out: Msg[] = [];
  const wizard = wizardMode(state);
  const c = (k: Parameters<typeof conductOf>[1]): number => conductOf(state, k);
  // enl_msg(You_, present, past, suffix): one key per tense
  const enl = (key: string, params?: Msg['params']): void => {
    out.push({ key: `conduct.${key}${final ? '.final' : ''}`, ...(params ? { params } : {}) });
  };
  const have = (what: string, params?: Msg['params']): void =>
    enl('have_x', { what: { key: `conduct.p.${what}`, ...(params ? { params } : {}) } });
  const been = (what: string): void => enl('have_been', { what: `@conduct.p.${what}` });
  const never = (what: string): void => enl('have_never', { what: `@conduct.p.${what}` });
  const plural = (n: number): string => (n === 1 ? '1' : 'n');

  // note: we don't report "you are without possessions" unless the game started with the pauper
  // option set
  if (optBool(ctx, OPT.pauper)) {
    const invent = inventoryOf(state, state.playerId).length > 0;
    out.push({
      key: final ? 'conduct.pauper.final' : invent ? 'conduct.pauper' : 'conduct.pauper.none',
    });
  }
  // nudist is far more than a subset of possessionless, and a much more impressive
  // accomplishment, but showing "started out without possessions" before "faithfully nudist"
  // looks more logical
  if (isNudist(state)) been('nudist');

  if (!c('food')) enl('without_food');
  // but beverages are okay
  else if (!c('unvegan')) have('vegan');
  else if (!c('unvegetarian')) been('vegetarian');

  if (!c('gnostic')) been('atheist');

  const weaphit = c('weaphit');
  if (!weaphit) never('weaphit');
  else if (wizard) have(`weaphit_${plural(weaphit)}`, { n: weaphit });
  if (!c('killer')) been('pacifist');

  const literate = c('literate');
  if (!literate) been('illiterate');
  else if (wizard) have(`literate_${plural(literate)}`, { n: literate });

  if (!c('pets')) never('pets');

  const ngenocided = goneCounts(state, ctx.defs, false).genocided;
  if (ngenocided === 0) never('genocided');
  else have(`genocided_${plural(ngenocided)}`, { n: ngenocided });

  const polypiles = c('polypiles');
  if (!polypiles) never('polypiles');
  else if (wizard) have(`polypiles_${plural(polypiles)}`, { n: polypiles });

  const polyselfs = c('polyselfs');
  if (!polyselfs) never('polyselfs');
  else if (wizard) have(`polyselfs_${plural(polyselfs)}`, { n: polyselfs });

  const wishes = c('wishes');
  const wisharti = c('wisharti');
  if (!wishes) have('wishless');
  else {
    // N wishes (all/both/"" for an artifact/artifacts), else N wishes (M for artifact(s))
    const arti: Msg | '' = !wisharti
      ? ''
      : wisharti === wishes
        ? {
            key: `conduct.p.arti_${wisharti > 2 ? 'all' : wisharti === 2 ? 'both' : 'one'}`,
          }
        : { key: `conduct.p.arti_some_${plural(wisharti)}`, params: { n: wisharti } };
    have(`wishes_${plural(wishes)}`, { n: wishes, arti });
    if (!wisharti) enl('no_artiwish');
  }

  // only report Sokoban conduct if the Sokoban branch has been entered
  if (sokobanInPlay(state)) {
    const soko = c('sokocheat');
    if (!soko) enl('soko_clean');
    else enl('soko_cheat', { times: nTimes(soko) });
  }

  showAchievements(ctx, final, out);
  return out;
}

/**
 * The achievements in the order recorded, after a blank line and "Achievement(s):"; nothing
 * when there are none, or while the game goes on outside wizard mode. Ascending moves the Amulet
 * and the ascension to the end. ref: src/insight.c show_achievements()
 */
function showAchievements(ctx: Ctx, final: boolean, out: Msg[]): void {
  const { state } = ctx;
  if (!final && !wizardMode(state)) return;
  if (achievements(state).length === 0) return;
  if (removeAchievement(ctx, 'uwin')) {
    // for ascension, force it to be last and the Amulet next to last
    if (removeAchievement(ctx, 'amul')) recordAchievement(ctx, 'amul');
    recordAchievement(ctx, 'uwin');
  }
  const list = achievements(state);
  out.push({ key: 'conduct.blank' });
  out.push({ key: list.length === 1 ? 'ach.title_1' : 'ach.title_n' });
  const tense = final ? '.final' : '';
  const have = (what: Msg): Msg => ({ key: `conduct.have_x${tense}`, params: { what } });
  for (const e of list) out.push(achievementLine(ctx, e, final, tense, have));
}

function achievementLine(
  ctx: Ctx,
  e: AchievementEntry,
  final: boolean,
  tense: string,
  have: (what: Msg) => Msg,
): Msg {
  const { state } = ctx;
  // possessing the item vs once having held it
  const held = (k: 'bell' | 'menorah' | 'book'): Msg => ({
    key: `ach.${k}${uHave(state, k) ? '' : '.handled'}${tense}`,
  });
  switch (e) {
    case 'bell':
      return held('bell');
    case 'cndl':
      return held('menorah');
    case 'book':
      return held('book');
    case 'amul':
      // the alternate wording for ascended (always past tense): she had it until she offered it
      return {
        key: final
          ? endHow(state) === 'ascended'
            ? 'ach.amulet.delivered'
            : uHave(state, 'amulet')
              ? 'ach.amulet.final'
              : 'ach.amulet.obtained.final'
          : uHave(state, 'amulet')
            ? 'ach.amulet'
            : 'ach.amulet.obtained',
      };
    case 'uwin':
      return { key: 'ach.uwin' };
    case 'nude':
      return { key: `ach.nude${tense}` };
    default: {
      const m = /^rnk(\d)(:f)?$/.exec(e);
      if (m) {
        const rank = Number(m[1]);
        return have({
          key: 'ach.p.rank',
          params: { rank: `@${rankOf(state, rankToXlev(rank), m[2] !== undefined)}` },
        });
      }
      return have({ key: `ach.p.${e}` });
    }
  }
}

/** #conduct (M-C), offered on herself; takes no time. ref: src/insight.c doconduct() */
const conductAction: ActionDef = {
  id: CONDUCT_ID,
  labelKey: `action.${CONDUCT_ID}`,
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self'
      ? [{ action: { type: 'mod', action: CONDUCT_ID }, labelKey: `action.${CONDUCT_ID}` }]
      : [],
  perform(ctx) {
    ctx.emit({ type: 'list', titleKey: 'conduct.title', items: showConduct(ctx, false) });
    return 0;
  },
};

/**
 * The end-of-game question: "Do you want to see your conduct?" (" and achievements" when there
 * are any), asked after the genocides. ref: src/end.c disclose()
 */
export function discloseConduct(ctx: Ctx): void {
  const ach = achievements(ctx.state).length > 0;
  ctx.emit({
    type: 'list',
    ask: ach ? 'end.ask.conduct_ach' : 'end.ask.conduct',
    titleKey: 'conduct.title',
    items: showConduct(ctx, true),
  });
}

/**
 * The arrival achievements: Gehennom, the Planes and the Astral Plane, the Gnomish Mines,
 * Sokoban and the big room. C asks for a new dungeon or a new level; an achievement is recorded
 * once, so the first arrival is the one that counts either way. ref: src/do.c goto_level()
 */
function arrivalAchievements(ctx: Ctx, change: LevelChange): void {
  const { state } = ctx;
  const from = change.from === null ? undefined : state.levels[change.from];
  const to = state.levels[change.to];
  if (!from || !to) return;
  // check whether we just entered Gehennom
  if (!inHell(state, from) && inHell(state, to)) recordAchievement(ctx, 'hell');
  const newdungeon = from.dungeon !== to.dungeon;
  if (inEndgame(state, to)) {
    if (newdungeon) recordAchievement(ctx, 'endg');
    if (isAstral(state, to)) recordAchievement(ctx, 'astr');
  } else if (inQuest(state, to)) return;
  else if (to.dungeon === 'nh:mines') {
    if (newdungeon) recordAchievement(ctx, 'mine');
  } else if (to.dungeon === 'nh:sokoban') {
    if (newdungeon) recordAchievement(ctx, 'soko');
  } else if (specialLevelAt(state, { dungeon: to.dungeon, dlevel: to.dlevel })?.id === BIGROOM)
    recordAchievement(ctx, 'bgrm');
}

export function registerConduct(api: ModApi): void {
  api.defineAction(conductAction);
  api.on('levelChange', arrivalAchievements);
}
