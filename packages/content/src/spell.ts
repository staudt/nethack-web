// Spellbooks: studying them and the spells the hero knows. Casting is in cast.ts.
// The Book of the Dead is read blind too, never too hard and never torn; its effect is
// deadbook.ts's.
// ref: src/spell.c study_book(), learn(), cursed_book(), confused_book(), age_spells(),
// dovspell(), spellsortmenu(), sortspells(), spellretention(); src/read.c doread() (the spellbook branch) (aggravate() is in
// mstate.ts); src/sit.c take_gold(); src/allmain.c stop_occupation()
import { NOVEL, novelIdx, noveltitle, setNovelIdx } from './noveltitle';
import { readTribute, readTributeDone, setReadTribute } from './tribute';
import { recordAchievement } from './achieve';
import { gainExperience } from './hero';
import { checkUnpaid } from './shk';
import { bumpConduct } from './conduct';
import {
  NORMAL_SPEED,
  getPlayer,
  rnl,
  inventoryOf,
  type ActionDef,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Json,
  type ModApi,
  type Msg,
  type ObjectDef,
  type PromptOption,
} from '@nh/core';
import { monsterNearby } from './eat';
import { erodeObj } from './erode';
import { losehp, losestr } from './hp';
import { nhData, removeFromInventory } from './items';
import { useup } from './magic';
import { luckOf } from './luck';
import { aggravate } from './mstate';
import { BOOK_OF_THE_DEAD, deadbook } from './deadbook';
import { nomul } from './nomul';
import { discover, isKnown } from './o_init';
import { trycall } from './trycall';
import { P, hasProp, makeBlinded, makeConfused, timeoutLeft, wornIn } from './props';
import { P_BASIC, P_EXPERT, P_SKILLED, P_UNSKILLED, skillLevel } from './skills';
import { percentSuccess, spellSchoolKey, spellSkill } from './spellcalc';
import { roleIs } from './urole';
import { exercise } from './exercise';

export const LEARN_ID: DefId = 'nh:learn';
export const SPELLS_ID: DefId = 'nh:spells';

/** Spell retention period, in turns. ref: src/spell.c KEEN */
export const KEEN = 20000;
/** How many times a book can be studied. ref: include/spell.h MAX_SPELL_STUDY */
export const MAX_SPELL_STUDY = 3;
export const BLANK_PAPER: DefId = 'nh:spellbook_of_blank_paper';

/** One entry of spl_book[]: the book type and the turns left before it is forgotten (sp_know). */
export interface KnownSpell {
  id: DefId;
  retention: number;
}

/** context.spbook: the book being studied and the study delay (negative, counting up to 0). */
interface Spbook {
  book: EntityId | null;
  delay: number;
}

interface SpellData {
  /** svs.spl_book[], in the order learned (spell letters a, b, ...). */
  spells?: KnownSpell[];
  spbook?: Spbook;
  /** obj->spestudied by item id: how many times each book has been studied. */
  spestudied?: Record<string, number>;
}

const spellData = (ctx: Pick<Ctx, 'state'>): SpellData => nhData(ctx) as unknown as SpellData;
const readData = (ctx: Pick<Ctx, 'state'>): SpellData | undefined =>
  ctx.state.modData['nh'] as unknown as SpellData | undefined;

/** The spells the hero knows, in spl_book order. */
export const knownSpells = (ctx: Pick<Ctx, 'state'>): readonly KnownSpell[] =>
  readData(ctx)?.spells ?? [];

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/**
 * Amnesia for spells: anywhere from none to all of the known spells (the worse of two rolls when
 * confused, maybe fewer with good luck) have their retention set to zero; each spell is as likely
 * to go, and they stay in the list. A book being studied is forgotten too.
 * ref: src/spell.c losespells()
 */
export function losespells(ctx: Ctx): void {
  // in case reading has been interrupted earlier, discard context
  const sp = spellData(ctx).spbook;
  if (sp) {
    sp.book = null;
    sp.delay = 0;
  }
  const spells = spellData(ctx).spells ?? [];
  const n = spells.length;
  let nzap = ctx.rng.rn2(n + 1);
  if (hasProp(getPlayer(ctx.state), P.CONFUSION)) {
    const i = ctx.rng.rn2(n + 1);
    if (i > nzap) nzap = i;
  }
  // good Luck might ameliorate spell loss
  if (nzap > 1 && !rnl(ctx.rng, 7, luckOf(ctx.state))) nzap = ctx.rng.rnd(nzap);
  for (let i = 0; nzap > 0; ++i) {
    // overall, exactly nzap entries are affected
    if (ctx.rng.rn2(n - i) < nzap) {
      const s = spells[i];
      if (s) s.retention = 0; // lose access to spell [i]
      exercise(ctx, 'wis', false); // and abuse wisdom
      --nzap;
    }
  }
}

const hero = (ctx: Pick<Ctx, 'state'>): Entity => getPlayer(ctx.state);
const levelOf = (def: ObjectDef): number => def.spellbook?.level ?? 0;
const spellName = (id: DefId): Msg => ({ key: `spell.name.${id}` });

/** ref: spell.c spellet(): a..z then A..Z */
export const spellet = (i: number): string =>
  i < 26 ? String.fromCharCode(97 + i) : String.fromCharCode(65 + i - 26);

/**
 * The spell of a starting spellbook, known from the start (sp_know = KEEN). Initial inventory
 * shouldn't contain duplicate spellbooks: a known one is left alone. ref: src/spell.c
 * initialspell() (incrnknow(i, 0); no MAXSPELL limit is reached by a kit)
 */
export function initialspell(ctx: Pick<Ctx, 'state'>, book: DefId): void {
  const spells = (spellData(ctx).spells ??= []);
  if (spells.some((s) => s.id === book)) return;
  spells.push({ id: book, retention: KEEN });
}

/** How well a spell is known. ref: include/spell.h enum spe_knowledge */
export const SPE_FORGOTTEN = -1;
export const SPE_UNKNOWN = 0;
export const SPE_FRESH = 1;
export const SPE_GOING_STALE = 2;

/**
 * How well she knows the spell of the book: unknown, forgotten (retention 0), going stale (a
 * tenth of KEEN or less) or fresh. ref: src/spell.c known_spell()
 */
export function knownSpell(ctx: Pick<Ctx, 'state'>, book: DefId): number {
  const s = knownSpells(ctx).find((k) => k.id === book);
  if (!s) return SPE_UNKNOWN;
  return s.retention > KEEN / 10 ? SPE_FRESH : s.retention > 0 ? SPE_GOING_STALE : SPE_FORGOTTEN;
}

/**
 * Learns or refreshes the spell of the book (retention KEEN) unless it is blank paper, the Book
 * of the Dead or already fresh; returns its casting letter, or '' when nothing was learned.
 * ref: src/spell.c force_learn_spell()
 */
export function forceLearnSpell(ctx: Pick<Ctx, 'state'>, book: DefId): string {
  if (book === BLANK_PAPER || book === BOOK_OF_THE_DEAD || knownSpell(ctx, book) === SPE_FRESH)
    return '';
  const spells = (spellData(ctx).spells ??= []);
  let i = spells.findIndex((s) => s.id === book);
  if (i < 0) i = spells.push({ id: book, retention: KEEN }) - 1;
  else (spells[i] as KnownSpell).retention = KEEN; // incrnknow(i, 0)
  return spellet(i);
}

/** obj->spestudied: how many times the book has been studied. */
export const studied = (ctx: Pick<Ctx, 'state'>, id: EntityId): number =>
  readData(ctx)?.spestudied?.[String(id)] ?? 0;

/** Sets obj->spestudied. */
export function setStudied(ctx: Pick<Ctx, 'state'>, id: EntityId, n: number): void {
  const d = spellData(ctx);
  (d.spestudied ??= {})[String(id)] = n;
}

/**
 * A book blanked by water keeps a random part of its study count: the re-init of an over-read
 * or polymorphed book. ref: src/trap.c water_damage() (obj->spestudied = rn2(obj->spestudied))
 */
export function blankStudied(ctx: Pick<Ctx, 'state' | 'rng'>, id: EntityId): void {
  const n = studied(ctx, id);
  if (n) setStudied(ctx, id, ctx.rng.rn2(n));
}

function spbookOf(ctx: Pick<Ctx, 'state'>): Spbook {
  const d = spellData(ctx);
  return (d.spbook ??= { book: null, delay: 0 });
}

const heroBook = (ctx: Pick<Ctx, 'state'>, id: unknown): Entity | null => {
  if (typeof id !== 'number') return null;
  const e = ctx.state.entities[String(id)];
  return e?.c.item?.carriedBy === ctx.state.playerId ? e : null;
};

// ---------------------------------------------------------------------------------------------
// failures

/** ref: src/sit.c take_gold() */
function takeGold(ctx: Ctx): void {
  let lost = false;
  for (const o of inventoryOf(ctx.state, ctx.state.playerId)) {
    if (ctx.defs.object(o.def).class !== 'coin') continue;
    lost = true;
    removeFromInventory(ctx, o.id);
    ctx.remove(o.id);
  }
  say(ctx, lost ? 'spell.no_gold' : 'spell.strange_sensation');
}

/**
 * The effect of a failed study. Returns true when the book is destroyed (the caller uses it up).
 * ref: src/spell.c cursed_book(): `switch (rn2(level))`. The teleport (case 0) is not ported:
 * only its message is given. Spell levels are at most 7, so the default case (rndcurse) never
 * happens.
 */
function cursedBook(ctx: Ctx, book: Entity): boolean {
  const lev = levelOf(ctx.defs.object(book.def));
  const h = hero(ctx);
  switch (ctx.rng.rn2(Math.max(lev, 1))) {
    case 0:
      say(ctx, 'spell.wrenching'); // tele(): not ported
      break;
    case 1:
      say(ctx, 'spell.threatened');
      aggravate(ctx);
      break;
    case 2:
      makeBlinded(ctx, timeoutLeft(ctx.state, h, P.BLINDED) + ctx.rng.rn2(100) + 250, true);
      break;
    case 3:
      takeGold(ctx);
      break;
    case 4:
      say(ctx, 'spell.too_much');
      makeConfused(ctx, timeoutLeft(ctx.state, h, P.CONFUSION) + ctx.rng.rn2(7) + 16, false);
      break;
    case 5: {
      say(ctx, 'spell.contact_poison');
      const gloves = wornIn(ctx.state, h.id, 'gloves');
      if (gloves) {
        erodeObj(ctx, gloves, { key: 'kind.gloves' }, 'corrode', { verbose: true, grease: true });
        break;
      }
      // poison_strdmg()
      const res = hasProp(h, P.POISON_RES);
      const strloss = res ? ctx.rng.rn2(2) + 1 : ctx.rng.rn2(4) + 3;
      const dmg = ctx.rng.rnd(res ? 6 : 10);
      losestr(ctx, strloss, '@killer.contact_poisoned_spellbook');
      if (!ctx.state.gameOver) losehp(ctx, dmg, '@killer.contact_poisoned_spellbook');
      break;
    }
    case 6:
      if (hasProp(h, P.ANTIMAGIC)) say(ctx, 'spell.explodes_unharmed');
      else {
        say(ctx, 'spell.explodes');
        losehp(ctx, 2 * ctx.rng.rnd(10) + 5, '@killer.exploding_rune');
      }
      return true;
    default:
      break;
  }
  return false;
}

/** Study while confused: true if the book is destroyed. ref: src/spell.c confused_book() */
function confusedBook(ctx: Ctx, book: Entity): boolean {
  if (!ctx.rng.rn2(3) && book.def !== BOOK_OF_THE_DEAD) {
    say(ctx, 'spell.confused_tear');
    say(ctx, 'spell.tear');
    trycall(ctx, book);
    useup(ctx, book.id);
    return true;
  }
  say(ctx, spbookOf(ctx).book === book.id ? 'spell.over_and_over_next' : 'spell.over_and_over');
  return false;
}

// ---------------------------------------------------------------------------------------------
// study_book()

/** Starts (or keeps) the learn() occupation. */
function setLearning(ctx: Ctx, book: Entity): void {
  spbookOf(ctx).book = book.id;
  ctx.state.occupation = { action: { type: 'mod', action: LEARN_ID }, data: { study: true } };
}

/** The study delay of a book. ref: study_book() `switch (objects[booktype].oc_level)` */
function studyDelay(def: ObjectDef): number {
  const lev = levelOf(def);
  if (lev <= 2) return -def.delay;
  if (lev <= 4) return -(lev - 1) * def.delay;
  if (lev <= 6) return -lev * def.delay;
  return -8 * def.delay;
}

interface StudyAsk {
  stage: 'spell-refresh' | 'spell-difficult';
  book: EntityId;
}

/**
 * Reads a spellbook: the `nh:read` action's spellbook branch. Returns the energy used; it may
 * start the learn occupation or ask a question. ref: src/read.c doread(), src/spell.c study_book()
 */
export function studyBook(ctx: Ctx, book: Entity): number {
  const h = hero(ctx);
  const def = ctx.defs.object(book.def);
  // ref: doread(): "Being blind, you cannot read the mystic runes." (the Book of the Dead can be
  // read blind)
  if (hasProp(h, P.BLINDED) && def.id !== BOOK_OF_THE_DEAD) {
    // unseen novels are already distinguishable from unseen spellbooks: "words"
    say(ctx, def.id === NOVEL ? 'spell.blind_novel' : 'spell.blind');
    return 0;
  }
  // actions required to win the game aren't counted towards conduct; the novel's is
  // read_tribute()'s (ref: src/read.c doread())
  if (def.id !== BOOK_OF_THE_DEAD && def.id !== BLANK_PAPER && def.id !== NOVEL)
    bumpConduct(ctx, 'literate');
  const confused = hasProp(h, P.CONFUSION);
  const sp = spbookOf(ctx);
  // attempting to read a dull book may make the hero fall asleep
  if (
    !confused &&
    !hasProp(h, P.SLEEP_RES) &&
    ctx.state.appearances[def.id] === 'nh:dull_spellbook'
  ) {
    let dullbook = ctx.rng.rnd(25) - (h.c.attributes?.wis ?? 10);
    // adjust chance if hero stayed awake, got interrupted, retries
    if (sp.delay && sp.book === book.id) dullbook -= ctx.rng.rnd(levelOf(def));
    if (dullbook > 0) {
      say(ctx, 'spell.dull');
      dullbook += ctx.rng.rnd(2 * levelOf(def));
      // fall_asleep(-dullbook, TRUE)
      return NORMAL_SPEED + nomul(ctx, dullbook, 'helpless.asleep', { key: 'eat.wake_up' });
    }
  }

  if (sp.delay && !confused && sp.book === book.id && def.id !== BLANK_PAPER) {
    say(ctx, def.id === NOVEL ? 'spell.continue_novel' : 'spell.continue');
    setLearning(ctx, book);
    return NORMAL_SPEED;
  }
  if (def.id === BLANK_PAPER) {
    say(ctx, 'spell.blank');
    discover(ctx, def);
    return NORMAL_SPEED;
  }
  // 3.6 tribute: a passage of the current Terry Pratchett book title
  if (def.id === NOVEL) {
    readNovel(ctx, book);
    return NORMAL_SPEED;
  }
  sp.delay = studyDelay(def);

  // check to see if we already know it and want to refresh our memory
  const known = knownSpells(ctx).find((s) => s.id === def.id);
  if (known && known.retention > KEEN / 10) {
    say(ctx, 'spell.know_well', { spell: spellName(def.id) });
    discover(ctx, def);
    const data: StudyAsk = { stage: 'spell-refresh', book: book.id };
    ctx.ask(
      { id: 'spell-refresh', kind: 'yn', key: 'spell.refresh_q' },
      'nh:read',
      data as unknown as Json,
    );
    return 0;
  }
  return studyChecks(ctx, book);
}

/**
 * Reads the novel: a passage of its title; having read one she is literate (C's livelog line is
 * not kept), an unpaid novel is billed for its use, the novel is known, and the first novel she
 * ever reads records the achievement and gives 20 experience points.
 * ref: src/spell.c study_book() (SPE_NOVEL)
 */
function readNovel(ctx: Ctx, book: Entity): void {
  // obtain current Terry Pratchett book title
  const t = noveltitle(ctx.rng, novelIdx(ctx.state, book.id));
  if (t.idx !== novelIdx(ctx.state, book.id)) setNovelIdx(ctx, book.id, t.idx);
  if (!readTribute(ctx, 'books', t.title, book.id)) return;
  bumpConduct(ctx, 'literate');
  checkUnpaid(ctx, book);
  discover(ctx, NOVEL);
  if (!readTributeDone(ctx)) {
    recordAchievement(ctx, 'novl');
    // give bonus of 20 xp and 4*20+0 pts
    gainExperience(ctx, ctx.state.playerId, 20, 0);
    setReadTribute(ctx); // only once
  }
}

/** Lenses are worn (ublindf). */
const wearingLenses = (ctx: Ctx): boolean =>
  wornIn(ctx.state, ctx.state.playerId, 'blindfold')?.def === 'nh:lenses';

/** The read ability for an uncursed book: lenses add 2. ref: study_book() */
function readAbility(ctx: Ctx, def: ObjectDef): number {
  const h = hero(ctx);
  const int = h.c.attributes?.int ?? 10;
  const ulevel = h.c.experience?.level ?? 1;
  return int + 4 + Math.trunc(ulevel / 2) - 2 * levelOf(def) + (wearingLenses(ctx) ? 2 : 0);
}

/** "Books are often wiser than their readers": the difficulty check. ref: study_book() */
function studyChecks(ctx: Ctx, book: Entity): number {
  const it = book.c.item;
  if (!it) return 0;
  if (it.buc === 'uncursed' && book.def !== BOOK_OF_THE_DEAD) {
    const def = ctx.defs.object(book.def);
    const ability = readAbility(ctx, def);
    const confused = hasProp(hero(ctx), P.CONFUSION);
    // only wizards know if a spell is too difficult
    if (roleIs(ctx.state, 'wizard') && ability < 20 && !confused) {
      const data: StudyAsk = { stage: 'spell-difficult', book: book.id };
      ctx.ask(
        {
          id: 'spell-difficult',
          kind: 'yn',
          key: ability < 12 ? 'spell.very_difficult_q' : 'spell.difficult_q',
        },
        'nh:read',
        data as unknown as Json,
      );
      return 0;
    }
  }
  return studyRoll(ctx, book);
}

/** The roll and its outcome: failure, confusion or the start of the study. ref: study_book() */
function studyRoll(ctx: Ctx, book: Entity): number {
  const it = book.c.item;
  if (!it) return 0;
  const def = ctx.defs.object(book.def);
  let tooHard = false;
  // (the Book of the Dead is never too hard)
  if (book.def === BOOK_OF_THE_DEAD) tooHard = false;
  else if (it.buc === 'cursed') tooHard = true;
  else if (it.buc === 'uncursed' && ctx.rng.rnd(20) > readAbility(ctx, def)) tooHard = true;

  if (tooHard) {
    const gone = cursedBook(ctx, book);
    const extra = studyTime(ctx);
    if (gone || !ctx.rng.rn2(3)) {
      if (!gone) say(ctx, 'spell.crumbles');
      trycall(ctx, book);
      useup(ctx, book.id);
    }
    return NORMAL_SPEED + extra;
  }
  if (hasProp(hero(ctx), P.CONFUSION)) {
    confusedBook(ctx, book);
    return NORMAL_SPEED + studyTime(ctx);
  }
  say(ctx, book.def === BOOK_OF_THE_DEAD ? 'spell.begin_recite' : 'spell.begin');
  setLearning(ctx, book);
  return NORMAL_SPEED;
}

/** `nomul(context.spbook.delay)` "reading a book", then the delay is cleared. */
function studyTime(ctx: Ctx): number {
  const sp = spbookOf(ctx);
  const turns = -sp.delay;
  sp.delay = 0;
  return nomul(ctx, turns, 'helpless.reading_book', { key: 'eat.can_move_again' });
}

/** Answers to the refresh and difficulty questions (routed through `nh:read`). */
export function answerStudy(ctx: Ctx, value: Json, raw: Json): number {
  const data = raw as unknown as StudyAsk;
  const book = heroBook(ctx, data.book);
  if (!book) return 0;
  if (data.stage === 'spell-refresh') return value === true ? studyChecks(ctx, book) : 0;
  // "This spellbook is difficult to comprehend. Continue?" 'n' still takes the move
  return value === true ? studyRoll(ctx, book) : NORMAL_SPEED;
}

export const isStudyAsk = (raw: Json): boolean => {
  const s = (raw as { stage?: unknown } | null)?.stage;
  return s === 'spell-refresh' || s === 'spell-difficult';
};

// ---------------------------------------------------------------------------------------------
// learn()

/** The study occupation's next turn. Returns whether it goes on, and extra energy used. */
function learn(ctx: Ctx): { busy: boolean; extra: number } {
  const sp = spbookOf(ctx);
  const book = heroBook(ctx, sp.book);
  if (!book) {
    sp.book = null;
    return { busy: false, extra: 0 };
  }
  // JDS: lenses give 50% faster reading; 33% smaller read time
  if (sp.delay && wearingLenses(ctx) && ctx.rng.rn2(2)) sp.delay++;
  if (hasProp(hero(ctx), P.CONFUSION)) {
    // became confused while learning
    confusedBook(ctx, book);
    sp.book = null; // no longer studying
    return { busy: false, extra: studyTime(ctx) }; // remaining delay is uninterrupted
  }
  if (sp.delay) {
    sp.delay++; // not if (delay++), so at end delay == 0
    return { busy: true, extra: 0 };
  }
  exercise(ctx, 'wis', true); // you're studying.
  if (book.def === BOOK_OF_THE_DEAD) {
    deadbook(ctx, book);
    sp.book = null;
    return { busy: false, extra: 0 };
  }
  let def = ctx.defs.object(book.def);
  const quoted: Msg = {
    key: isKnown(ctx.state, ctx.defs, def) ? 'spell.quoted' : 'spell.the_spell',
    params: { name: spellName(def.id) },
  };
  const d = spellData(ctx);
  const spells = (d.spells ??= []);
  const i = spells.findIndex((s) => s.id === def.id);
  let faded = false;
  if (i >= 0) {
    const s = spells[i];
    // a normal book can be read and re-read a total of 4 times
    if (studied(ctx, book.id) > MAX_SPELL_STUDY) {
      say(ctx, 'spell.too_faint');
      faded = true;
    } else if (s) {
      say(ctx, s.retention ? 'spell.keener' : 'spell.restored', { spell: quoted });
      s.retention = KEEN + 1; // incrnknow(i, 1)
      setStudied(ctx, book.id, studied(ctx, book.id) + 1);
      exercise(ctx, 'wis', true); // extra study
    }
  } else if (studied(ctx, book.id) >= MAX_SPELL_STUDY) {
    say(ctx, 'spell.too_faint_once');
    faded = true;
  } else {
    spells.push({ id: def.id, retention: KEEN + 1 });
    setStudied(ctx, book.id, studied(ctx, book.id) + 1);
    if (spells.length === 1) say(ctx, 'spell.learn', { spell: quoted });
    else say(ctx, 'spell.add', { spell: quoted, letter: spellet(spells.length - 1) });
  }
  if (faded) {
    book.def = BLANK_PAPER;
    def = ctx.defs.object(BLANK_PAPER);
    // reset spestudied as if polymorph had taken place
    setStudied(ctx, book.id, ctx.rng.rn2(studied(ctx, book.id)));
  }
  discover(ctx, def); // makeknown()

  if (book.c.item?.buc === 'cursed' && cursedBook(ctx, book)) {
    // maybe a demon cursed it
    useup(ctx, book.id);
  }
  sp.book = null;
  return { busy: false, extra: 0 };
}

/** The study occupation ('continue'). ref: src/spell.c learn() as set_occupation(learn, "studying") */
const learnAction: ActionDef = {
  id: LEARN_ID,
  labelKey: 'action.nh:learn',
  handles: 'mod',
  offer: () => [],
  perform(ctx) {
    if (heroBook(ctx, readData(ctx)?.spbook?.book) === null) {
      ctx.state.occupation = null;
      return 0; // nothing to study (the book is gone)
    }
    const r = learn(ctx);
    if (!r.busy) ctx.state.occupation = null;
    return NORMAL_SPEED + r.extra;
  },
  continues: (ctx) => continuesStudy(ctx, true),
};

/**
 * Whether the study goes on. After each move of the occupation a hostile monster next to the
 * hero stops it ("You stop studying."); the book and delay are kept, so reading it again resumes.
 * ref: src/allmain.c moveloop_core() `if (monster_nearby()) stop_occupation()`
 */
export function continuesStudy(ctx: Ctx, checkMonsters: boolean): boolean {
  const occ = ctx.state.occupation?.action;
  if (occ?.type !== 'mod' || occ.action !== LEARN_ID) return false;
  if (checkMonsters && monsterNearby(ctx)) {
    say(ctx, 'spell.stop');
    ctx.interrupt();
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// dovspell()

/**
 * The retention column: "100%", "(gone)" or a range whose width depends on the skill.
 * ref: src/spell.c spellretention()
 */
export function spellRetention(ctx: Pick<Ctx, 'state'>, s: KnownSpell): Msg {
  const turnsleft = s.retention;
  if (turnsleft < 1) return { key: 'spell.gone' };
  if (turnsleft >= KEEN) return { key: 'spell.percent', params: { n: 100 } };
  const skill = Math.max(skillLevel(ctx, spellSkill(s.id, ctx.state)), P_UNSKILLED);
  let percent = Math.trunc((turnsleft - 1) / (KEEN / 100)) + 1;
  const accuracy = skill === P_EXPERT ? 2 : skill === P_SKILLED ? 5 : skill === P_BASIC ? 10 : 25;
  percent = accuracy * (Math.trunc((percent - 1) / accuracy) + 1);
  return { key: 'spell.range', params: { lo: percent - accuracy + 1, hi: percent } };
}

/**
 * One row of the spell menus: letter, name, level, school, fail rate and retention.
 * ref: src/spell.c dospellmenu() (SPELLMENU_VIEW and SPELLMENU_CAST rows)
 */
export function spellEntry(ctx: Ctx, s: KnownSpell, i: number): Msg {
  return {
    key: 'spell.entry',
    params: {
      letter: spellet(i),
      spell: spellName(s.id),
      level: levelOf(ctx.defs.object(s.id)),
      school: { key: spellSchoolKey(s.id, ctx.state) },
      fail: 100 - percentSuccess(ctx.state, ctx.defs, s.id),
      retention: spellRetention(ctx, s),
    },
  };
}

/**
 * The sort choices of the `+` menu, in C's order; the last one is a menu choice rather than a
 * sort: it makes the current display order the casting order. ref: src/spell.c spl_sort_types,
 * spl_sortchoices[]
 */
const SORTBY_LETTER = 0;
const SORTBY_ALPHA = 1;
const SORTBY_LVL_LO = 2;
const SORTBY_LVL_HI = 3;
const SORTBY_SKL_AL = 4;
const SORTBY_SKL_LO = 5;
const SORTBY_SKL_HI = 6;
const SORTBY_CURRENT = 7;
const SORTRETAINORDER = 8;
const NUM_SPELL_SORTBY = 9;

/** The spell schools in skills.h order (P_ATTACK_SPELL .. P_MATTER_SPELL), for the sorts. */
const SCHOOL_ORDER: readonly string[] = [
  'attack_spell',
  'healing_spell',
  'divination_spell',
  'enchantment_spell',
  'cleric_spell',
  'escape_spell',
  'matter_spell',
];

/** The `+` menu's state between its questions (C's gs.spl_sortmode and gs.spl_orderindx). */
interface SpellView {
  mode: number;
  /** spl_orderindx[]: display position -> spl_book index; null while in casting order. */
  order: number[] | null;
  /** Which question is asked: the list, the sort choices or the reorder. */
  step?: 'view' | 'sort' | 'swap';
  /** The spl_book index being swapped (the reorder question). */
  swap?: number;
}

/** OBJ_NAME(): the book's internal spell name, from its id ("nh:spellbook_of_cone_of_cold"). */
const objName = (id: DefId): string => id.replace(/^.*?:(spellbook_of_)?/, '').replace(/_/g, ' ');

/** ref: src/spell.c spell_cmp() (C's strcmpi tie-breaker on the internal names) */
function spellCmp(
  ctx: Ctx,
  mode: number,
  spells: readonly KnownSpell[],
  i1: number,
  i2: number,
): number {
  const s1 = spells[i1];
  const s2 = spells[i2];
  if (!s1 || !s2) return i1 - i2;
  const levl1 = levelOf(ctx.defs.object(s1.id));
  const levl2 = levelOf(ctx.defs.object(s2.id));
  const skil1 = SCHOOL_ORDER.indexOf(spellSkill(s1.id, ctx.state));
  const skil2 = SCHOOL_ORDER.indexOf(spellSkill(s2.id, ctx.state));
  switch (mode) {
    case SORTBY_LETTER:
      return i1 - i2;
    case SORTBY_ALPHA:
      break;
    case SORTBY_LVL_LO:
      if (levl1 !== levl2) return levl1 - levl2;
      break;
    case SORTBY_LVL_HI:
      if (levl1 !== levl2) return levl2 - levl1;
      break;
    case SORTBY_SKL_AL:
      if (skil1 !== skil2) return skil1 - skil2;
      break;
    case SORTBY_SKL_LO:
      if (skil1 !== skil2) return skil1 - skil2;
      if (levl1 !== levl2) return levl1 - levl2;
      break;
    case SORTBY_SKL_HI:
      if (skil1 !== skil2) return skil1 - skil2;
      if (levl1 !== levl2) return levl2 - levl1;
      break;
    default:
      return 0; // keep current order
  }
  // tie-breaker for most sorts--alphabetical by spell name
  const n1 = objName(s1.id);
  const n2 = objName(s2.id);
  return n1 < n2 ? -1 : n1 > n2 ? 1 : 0;
}

/**
 * Sorts the display order of the `+` list by the chosen mode, or (SORTRETAINORDER) sorts the
 * spells themselves so that the current display order becomes the casting letters.
 * ref: src/spell.c sortspells()
 */
function sortspells(ctx: Ctx, view: SpellView): void {
  if (view.mode === SORTBY_CURRENT) return;
  const spells = spellData(ctx).spells ?? [];
  const n = spells.length;
  if (n < 2) return; // not enough entries to need sorting
  if (!view.order) {
    // we haven't done any sorting yet; list is in casting order
    if (view.mode === SORTBY_LETTER || view.mode === SORTRETAINORDER) return;
    view.order = spells.map((_s, i) => i);
  }
  if (view.mode === SORTRETAINORDER) {
    const order = view.order;
    const book = order.map((i) => spells[i]).filter((x): x is KnownSpell => x !== undefined);
    spells.splice(0, n, ...book);
    view.order = spells.map((_s, i) => i);
    view.mode = SORTBY_LETTER; // reset
    return;
  }
  // usual case, sort the index rather than the spells themselves
  const mode = view.mode;
  view.order = [...view.order].sort((a, b) => spellCmp(ctx, mode, spells, a, b));
}

/** The rows of the spell list in display order, each with its spl_book index as its value. */
function spellRows(ctx: Ctx, view: SpellView): PromptOption[] {
  const spells = knownSpells(ctx);
  const order = view.order ?? spells.map((_s, i) => i);
  return order.flatMap((splnum) => {
    const sp = spells[splnum];
    if (!sp) return [];
    const row = spellEntry(ctx, sp, splnum);
    return [{ value: splnum, key: row.key, params: row.params ?? {}, letter: spellet(splnum) }];
  });
}

const SPELL_VIEW = 'spells-view';
const SPELL_SORT = 'spells-sort';
const SPELL_SWAP = 'spells-swap';

/**
 * The view menu: the known spells and "[sort spells]"; picking a spell starts a swap.
 * ref: src/spell.c dospellmenu(SPELLMENU_VIEW)
 */
function askSpellView(ctx: Ctx, view: SpellView): void {
  ctx.ask(
    {
      id: SPELL_VIEW,
      kind: 'menu',
      key: 'spell.known_title',
      cancellable: true,
      options: [...spellRows(ctx, view), { value: 'sort', key: 'spell.sort_entry', letter: '+' }],
    },
    SPELLS_ID,
    { step: 'view', mode: view.mode, order: view.order } as unknown as Json,
  );
}

/**
 * `+`: the known spells with their level, school, failure rate and retention. With two or more,
 * a menu: "[sort spells]" asks how to sort the list (by casting letter, alphabetically, by level,
 * by school, or "reassign casting letters to retain current order"), and a spell picked asks which
 * spell to swap its letter with (picking it again ends; dismissing goes back to the list). The
 * sort lasts until the menu is closed. With one spell, a plain list. Takes no time.
 * ref: src/spell.c dovspell(), dospellmenu(SPELLMENU_VIEW), spellsortmenu(), sortspells()
 */
const spellsAction: ActionDef = {
  id: SPELLS_ID,
  labelKey: 'action.nh:spells',
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self'
      ? [{ action: { type: 'mod', action: SPELLS_ID }, labelKey: 'action.nh:spells' }]
      : [],
  perform(ctx) {
    const spells = knownSpells(ctx);
    if (spells.length === 0) {
      say(ctx, 'spell.none');
      return 0;
    }
    if (spells.length === 1) {
      // only one spell => nothing to swap with (PICK_NONE)
      const items: Msg[] = [{ key: 'spell.header' }];
      spells.forEach((s, i) => items.push(spellEntry(ctx, s, i)));
      ctx.emit({ type: 'list', titleKey: 'spell.known_title', items });
      return 0;
    }
    askSpellView(ctx, { mode: SORTBY_LETTER, order: null });
    return 0;
  },
  answer(ctx, value, data) {
    const d = (data ?? {}) as unknown as SpellView;
    const view: SpellView = { mode: d.mode ?? SORTBY_LETTER, order: d.order ?? null };
    const n = knownSpells(ctx).length;
    if (d.step === 'sort') {
      // spellsortmenu(): a choice sorts, a dismissal leaves the order as it was
      if (typeof value === 'number' && value >= 0 && value < NUM_SPELL_SORTBY) {
        view.mode = value;
        sortspells(ctx, view);
      }
      askSpellView(ctx, view);
      return 0;
    }
    if (d.step === 'swap') {
      const splnum = d.swap ?? -1;
      // the preselected spell again: she chose not to swap it (the menu closes)
      if (value === splnum) return 0;
      if (typeof value === 'number' && value >= 0 && value < n && splnum >= 0 && splnum < n) {
        const spells = spellData(ctx).spells ?? [];
        const a = spells[splnum];
        const b = spells[value];
        if (a && b) {
          spells[splnum] = b;
          spells[value] = a;
        }
      }
      // (a dismissal: still swapping, but not this spell)
      askSpellView(ctx, view);
      return 0;
    }
    // the view menu
    if (value === 'sort') {
      ctx.ask(
        {
          id: SPELL_SORT,
          kind: 'menu',
          key: 'spell.sort_title',
          cancellable: true,
          options: Array.from({ length: NUM_SPELL_SORTBY }, (_x, i) => ({
            value: i,
            key: `spell.sort.${i}`,
            // (assumes fewer than 26 sort choices)
            letter: i === SORTRETAINORDER ? 'z' : String.fromCharCode(97 + i),
          })),
        },
        SPELLS_ID,
        { step: 'sort', mode: view.mode, order: view.order } as unknown as Json,
      );
      return 0;
    }
    if (typeof value === 'number' && value >= 0 && value < n) {
      ctx.ask(
        {
          id: SPELL_SWAP,
          kind: 'menu',
          key: 'spell.swap_title',
          params: { letter: spellet(value) },
          cancellable: true,
          options: spellRows(ctx, view),
        },
        SPELLS_ID,
        { step: 'swap', mode: view.mode, order: view.order, swap: value } as unknown as Json,
      );
    }
    return 0; // dismissed: the sort is forgotten (gs.spl_sortmode = SORTBY_LETTER)
  },
};

export const SPELL_ACTIONS: readonly ActionDef[] = [learnAction, spellsAction];

export function registerSpells(api: ModApi): void {
  for (const a of SPELL_ACTIONS) api.defineAction(a);
  api.on('endOfTurn', (ctx) => {
    const d = readData(ctx);
    if (!d) return;
    // ref: src/allmain.c moveloop_core() age_spells(): once per turn
    for (const s of d.spells ?? []) if (s.retention > 0) s.retention--;
    // ref: src/spell.c book_disappears(); obj->spestudied goes with its object
    if (d.spbook?.book != null && !ctx.state.entities[String(d.spbook.book)]) d.spbook.book = null;
    if (d.spestudied) {
      for (const k of Object.keys(d.spestudied).sort())
        if (!ctx.state.entities[k]) delete d.spestudied[k];
      if (Object.keys(d.spestudied).length === 0) delete d.spestudied;
    }
  });
}
