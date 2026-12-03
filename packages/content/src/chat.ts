// #chat: talking to a monster next to the hero. ref: src/sounds.c dotalk(), dochat(),
// domonnoise(); src/priest.c priest_talk() (in priest.ts); src/shk.c shk_chat(), price_quote()
// (in shk.ts); src/rumors.c doconsult() (in consult.ts)
//
// Riding, she can talk down to her steed (m28 step 7).
// Not ported: polymorph (silent forms), engulfing, water, statues, full moon and night (no
// clock), "remembered, unseen" markers, monster confusion and blindness, quest talk,
// and every sound no monster here makes. A hallucinating hero gets no funny currency or wall
// lines beyond the wall table.
import { heroForm, heroFormId } from './upoly';
import { novelIdx, noveltitle, setNovelIdx, uHaveNovel } from './noveltitle';
import { deathQuote, setTributeFlag, tributeFlag } from './tribute';
import { raceMonId, sameRace } from './race';
import { apAsThing } from './mimicstate';
import { isUndetected } from './hidestate';
import { uinwater } from './uinwater';
import {
  DIRS,
  DIR_LIST,
  NORMAL_SPEED,
  getLevel,
  getPlayer,
  inBounds,
  inventoryOf,
  type ActionDef,
  type ArmorSlot,
  type Ctx,
  type Dir,
  type EntityId,
  type Json,
  type Offer,
  type PromptOption,
} from '@nh/core';
import { monsterIdAt } from './combat';
import { edogOf, meating } from './dog';
import { DIRECTION_OPTIONS } from './dothrow';
import { epriOf } from './epri';
import { humanoid as isHumanoid, isMplayer } from './mondata';
import { deaf } from './deafstate';
import { inEndgame } from './levelflags';
import { mplayerTalk } from './mplayer';
import { eshkOf } from './eshk';
import { heroFemale, monFemale, polyGender } from './gender';
import { couldSeduce, isNymph } from './steal';
import { doseduce } from './seduce';
import { confdir, uMaybeImpaired } from './hackmove';
import { cuss } from './cuss';
import { isLminion } from './emin';
import { demonTalk } from './demontalk';
import { isFleeing } from './monflee';
import { moneyCnt } from './money';
import {
  aggravate,
  clearWaitMask,
  isCancelled,
  isFrozen,
  isMConfused,
  isMStunned,
  mcansee,
} from './mstate';
import { isWeptool } from './material';
import { whichArmor } from './mongear';
import { wakeNearto } from './noise';
import { nomul } from './nomul';
import { canSpotMon, monNam } from './perception';
import { priestDonate, priestTalk, type PriestOffer } from './priest';
import { P, heroHas, isStrangled } from './props';
import { priceQuote, shkChat, shopObject } from './shk';
import { T } from './terrain';
import { isMtrapped } from './trapstate';
import { uSteed, withSteedAt } from './steedstate';
import { roleIs } from './urole';
import { monSound } from './questmon';
import { questChat } from './quest';
import { CONSULT_ACTIONS, doconsult } from './consult';
import { mhis } from './pronoun';

export const CHAT_ID = 'nh:chat';

/** "Talk to whom? (in what direction)": the eight directions, yourself ('.'), up and down. */
const CHAT_DIRECTIONS: PromptOption[] = [
  ...DIRECTION_OPTIONS,
  { value: 'self', key: 'chat.dir.self' },
  { value: 'up', key: 'zap.dir.up' },
  { value: 'down', key: 'zap.dir.down' },
];

type ChatDir = Dir | 'self' | 'up' | 'down';

/** IS_WALL() or SDOOR: what "It's like talking to a wall." answers. */
const WALLS: ReadonlySet<string> = new Set([
  T.vwall,
  T.hwall,
  T.tlcorn,
  T.trcorn,
  T.blcorn,
  T.brcorn,
  T.tuwall,
  T.tdwall,
  T.tlwall,
  T.trwall,
  T.crwall,
  T.sdoor_v,
  T.sdoor_h,
  T.sdoor_locked_v,
  T.sdoor_locked_h,
  T.sdoor_tree_v, // m27: an arboreal secret door is still SDOOR
  T.sdoor_tree_h,
  T.sdoor_tree_locked_v,
  T.sdoor_tree_locked_h,
]);

/** ref: dochat() walltalk[] */
const WALLTALK = [
  'chat.wall.gripes',
  'chat.wall.joke',
  'chat.wall.insults',
  'chat.wall.chuckles',
  'chat.wall.guffaws',
  'chat.wall.deprecates',
  'chat.wall.rehab',
  'chat.wall.not_interested',
];

const SOLDIER_FOE = ['chat.soldier.useless', 'chat.soldier.dog_meat', 'chat.soldier.surrender'];
/** ref: domonnoise() MS_ARREST arrest_msg[] */
const ARREST_MSG = ['chat.arrest.anything', 'chat.arrest.under_arrest', 'chat.arrest.stop'];
const SOLDIER_PAX = ['chat.soldier.pay', 'chat.soldier.food', 'chat.soldier.feet'];

/** What chatting gives: energy spent, or the donation a priest asks for. */
type ChatResult = number | { priest: EntityId; offer: PriestOffer };

const say = (ctx: Ctx, key: string, params?: Record<string, string>): void =>
  ctx.emit(params ? { type: 'msg', key, params } : { type: 'msg', key });

/**
 * The monster's answer. Returns the energy: no time when it makes no sound.
 * ref: src/sounds.c domonnoise() for the sounds of this port's monsters
 */
export function domonnoise(ctx: Ctx, id: EntityId): ChatResult {
  const mon = ctx.state.entities[String(id)];
  const m = mon?.c.monster;
  if (!mon || !m) return 0;
  const def = ctx.defs.monster(mon.def);
  // the row as role_init() left it; her leader, even polymorphed, speaks as the leader while he
  // can talk, and another role's guardian as the player monster it stands for (questmon.ts)
  let msound = monSound(ctx, def, id);
  // presumably nearness and sleep checks have already been made
  if (deaf(ctx.state)) return 0;
  if (msound === 'silent') return 0;
  const halluc = heroHas(ctx.state, P.HALLUC);
  const tame = m.tame ?? 0;
  // some normally non-speaking types can/will speak if hero is similar: her current form (her own
  // is her role's, a human) or her unpolymorphed race
  const youData = heroForm(ctx) ?? ctx.defs.monster('nh:human');
  if (
    msound === 'orc' &&
    (sameRace(ctx.defs, def, youData) ||
      sameRace(ctx.defs, def, ctx.defs.monster(raceMonId(ctx.state))) ||
      halluc)
  )
    msound = 'humanoid';
  else if (msound === 'moo' && !tame) msound = 'bellow';
  else if (halluc && mon.def === 'nh:gecko') {
    // silliness: MS_SELL for a hallucinated gecko (only a real one here)
    say(ctx, 'chat.gecko');
    return NORMAL_SPEED;
  }
  const name = monNam(ctx, mon);
  const pline = (key: string): number => {
    say(ctx, key, { mon: name });
    return NORMAL_SPEED;
  };
  const turn = ctx.state.turn;
  const hungrytime = edogOf(ctx, id)?.hungrytime ?? turn;
  const upset = isMConfused(ctx, id) || isFleeing(ctx, id) || isMtrapped(ctx, id) || tame < 5;
  const hp = mon.c.hp;
  switch (msound) {
    case 'sell':
      // pitch, pay, total (a hallucinating hero may hear an insurance ad instead)
      if (!halluc || (eshkOf(ctx, id) !== null && !ctx.rng.rn2(2))) {
        shkChat(ctx, id);
        return NORMAL_SPEED;
      }
      say(ctx, 'chat.gecko');
      return NORMAL_SPEED;
    case 'priest': {
      const offer = priestTalk(ctx, id);
      return offer ? { priest: id, offer } : NORMAL_SPEED;
    }
    case 'bark':
      if (m.peaceful) {
        if (tame && (upset || turn > hungrytime)) return pline('chat.whines');
        if (tame && hungrytime > turn + 1000) return pline('chat.yips');
        return pline('chat.barks');
      }
      return pline('chat.growls_bark');
    case 'mew':
      if (tame) {
        if (upset) return pline('chat.yowls');
        if (turn > hungrytime) return pline('chat.meows');
        if (hungrytime > turn + 1000) return pline('chat.purrs');
        return pline('chat.mews');
      }
      return pline(m.peaceful ? 'chat.snarls' : 'chat.growls');
    case 'growl':
      return pline(m.peaceful ? 'chat.snarls' : 'chat.growls');
    case 'roar':
      return pline(m.peaceful ? 'chat.snarls' : 'chat.roars');
    case 'squeak':
      return pline('chat.squeaks');
    case 'sqawk':
      if (mon.def === 'nh:raven' && !m.peaceful) {
        say(ctx, 'chat.nevermore');
        return NORMAL_SPEED;
      }
      return pline('chat.squawks');
    case 'hiss':
      return m.peaceful ? 0 : pline('chat.hisses'); // a peaceful one makes no sound
    case 'buzz':
      return pline(m.peaceful ? 'chat.drones' : 'chat.buzzes');
    case 'grunt':
    case 'orc':
      return pline('chat.grunts');
    case 'neigh':
      if (tame < 5) return pline('chat.neighs');
      return pline(turn > hungrytime ? 'chat.whinnies' : 'chat.whickers');
    case 'moo':
      return pline('chat.moos');
    case 'bellow':
      return pline('chat.bellows');
    case 'chirp':
      return pline('chat.chirps');
    case 'groan':
      return ctx.rng.rn2(3) ? 0 : pline('chat.groans');
    case 'gurgle':
      return pline('chat.gurgles');
    case 'wail':
      return pline('chat.wails');
    case 'bones':
      // "You freeze for a moment." (nomovemsg 0: "You can move again.")
      say(ctx, 'chat.rattles', { mon: name });
      say(ctx, 'chat.freeze');
      return (
        NORMAL_SPEED + nomul(ctx, 2, 'helpless.scared_rattling', { key: 'eat.can_move_again' })
      );
    case 'burble':
      return pline('chat.burbles');
    case 'mumble': // nagas, liches
      return pline('chat.mumbles');
    case 'trumpet': {
      const p = mon.c.pos;
      if (p) wakeNearto(ctx, p.x, p.y, 11 * 11);
      return pline('chat.trumpets');
    }
    case 'shriek':
      aggravate(ctx);
      return pline('chat.shrieks');
    case 'imitate':
      return pline('chat.imitates');
    case 'vampire': {
      // vampire messages are varied by tameness, peacefulness, and time of night (no clock: it is
      // always day, see DEVIATIONS.md "No clock"); a vampire in its own form
      const form = heroFormId(ctx.state);
      const kindred = form === 'nh:vampire' || form === 'nh:vampire_lord';
      const nightchild =
        form === 'nh:wolf' || form === 'nh:winter_wolf' || form === 'nh:winter_wolf_cub';
      if (tame) {
        if (kindred) say(ctx, 'chat.vampire.master_day');
        else say(ctx, nightchild ? 'chat.vampire.weary_child' : 'chat.vampire.weary');
      } else if (m.peaceful) say(ctx, 'chat.vampire.potions');
      else if (kindred) say(ctx, 'chat.vampire.hunting_ground');
      else if (form === 'nh:silver_dragon' || form === 'nh:baby_silver_dragon')
        // Silver dragons are silver in color, not made of silver
        say(ctx, form === 'nh:silver_dragon' ? 'chat.vampire.sheen' : 'chat.vampire.sheen_young');
      else if (ctx.rng.rn2(2) === 0)
        say(ctx, 'chat.vampire.suck'); // (her blood: no body parts)
      else if (form) say(ctx, 'chat.vampire.come_after', { who: `@${form}` });
      else
        say(
          ctx,
          heroFemale(ctx.state) ? 'chat.vampire.come_after_woman' : 'chat.vampire.come_after_man',
        );
      return NORMAL_SPEED;
    }
    case 'were':
      // never a full moon (no clock): only the whisper
      return pline('chat.were_moon');
    case 'spell':
      // deliberately vague, since it's not actually casting any spell
      return pline('chat.cantrip');
    case 'bribe':
    case 'cuss':
      // a peaceful, untamed demon prince talks of a bribe (demon_talk()); else as MS_CUSS
      if (msound === 'bribe' && m.peaceful && !tame) {
        demonTalk(ctx, id);
        return NORMAL_SPEED;
      }
      if (!m.peaceful) {
        cuss(ctx, mon);
        return NORMAL_SPEED;
      }
      say(ctx, isLminion(ctx.state, id, def) ? 'chat.not_too_late' : 'chat.doomed');
      return NORMAL_SPEED;
    case 'djinni':
      // (no prisoner here; a tame djinni has no wishes left)
      if (tame) {
        say(ctx, 'chat.djinni.no_wishes');
        return NORMAL_SPEED;
      }
      if (m.peaceful) {
        if (mon.def === 'nh:water_demon') return pline('chat.gurgles');
        say(ctx, 'chat.djinni.free');
        return NORMAL_SPEED;
      }
      say(ctx, 'chat.djinni.teach');
      return NORMAL_SPEED;
    case 'seduce': {
      // SYSOPT_SEDUCE on: the amorous demon of her opposite gender seduces her (nymphs never)
      if (!isNymph(def) && couldSeduce(ctx, mon, getPlayer(ctx.state), null) === 1) {
        doseduce(ctx, mon);
        return NORMAL_SPEED;
      }
      const female = monFemale(ctx, mon) ? 1 : 0;
      const swval = polyGender(ctx.state) !== female ? ctx.rng.rn2(3) : 0;
      if (swval === 2) {
        say(ctx, 'chat.hello_sailor');
        return NORMAL_SPEED;
      }
      return pline(swval === 1 ? 'chat.comes_on' : 'chat.cajoles');
    }
    case 'laugh':
      return pline(
        ['chat.giggles', 'chat.chuckles', 'chat.snickers', 'chat.laughs'][ctx.rng.rn2(4)] ??
          'chat.laughs',
      );
    case 'oracle':
      // the consultation's questions, then her answer (consult.ts)
      return doconsult(ctx, id);
    case 'nurse': {
      if (isCancelled(ctx, id)) {
        say(ctx, 'chat.nurse.hate_job');
        return NORMAL_SPEED;
      }
      const hero = ctx.state.playerId;
      const uwep = inventoryOf(ctx.state, hero).find((o) => o.c.item?.equipped === 'weapon');
      const od = uwep ? ctx.defs.object(uwep.def) : null;
      const worn = (slot: ArmorSlot): boolean => whichArmor(ctx, hero, slot) !== null;
      let line = 'chat.nurse.relax';
      if (od && (od.class === 'weapon' || isWeptool(od))) line = 'chat.nurse.weapon';
      else if ((['cloak', 'body', 'helm', 'shield', 'gloves', 'boots'] as const).some(worn))
        line = roleIs(ctx.state, 'healer') ? 'nurse.doc' : 'chat.nurse.undress';
      else if (worn('shirt')) line = 'chat.nurse.shirt';
      say(ctx, line);
      return NORMAL_SPEED;
    }
    case 'leader':
    case 'nemesis':
    case 'guardian':
      // quest_chat(): the leader's, the nemesis's and the guardians' talk is the quest's own
      questChat(ctx, id);
      return NORMAL_SPEED;
    case 'guard': // vault guard
      say(ctx, moneyCnt(ctx, ctx.state.playerId) ? 'vault.please_drop' : 'vault.please_follow');
      return NORMAL_SPEED;
    case 'rider': {
      // Death talks in capital letters (and without quotation marks)
      const death = def.id === 'nh:death';
      // 3.6 tribute: the first time she chats with a novel in her pack, Death notices it
      const book = death && !tributeFlag(ctx, 'deathnotice') ? uHaveNovel(ctx.state) : null;
      if (book) {
        const { title, idx } = noveltitle(ctx.rng, novelIdx(ctx.state, book.id));
        if (idx !== novelIdx(ctx.state, book.id)) setNovelIdx(ctx, book.id, idx);
        // no Death featured in these two, so exclude them
        const featured = !['snuff', 'the wee free men'].includes(title.toLowerCase());
        say(ctx, featured ? 'chat.rider.novel_misquoted' : 'chat.rider.novel', {
          title: title.toUpperCase(),
        });
        setTributeFlag(ctx, 'deathnotice');
        return NORMAL_SPEED;
      }
      const quote = death && ctx.rng.rn2(3) ? deathQuote(ctx) : null;
      if (quote) say(ctx, 'chat.rider.quote', { quote: quote.toUpperCase() });
      else if (death && !ctx.rng.rn2(10)) return pline('chat.rider.sandman');
      else say(ctx, death ? 'chat.rider.war_death' : 'chat.rider.war');
      return NORMAL_SPEED;
    }
    case 'arrest': // Kops
      if (m.peaceful)
        say(ctx, heroFemale(ctx.state) ? 'chat.arrest.facts_maam' : 'chat.arrest.facts_sir');
      else say(ctx, ARREST_MSG[ctx.rng.rn2(3)] ?? 'chat.arrest.anything');
      return NORMAL_SPEED;
    case 'soldier': {
      const lines = m.peaceful ? SOLDIER_PAX : SOLDIER_FOE;
      say(ctx, lines[ctx.rng.rn2(3)] ?? 'chat.soldier.useless');
      return NORMAL_SPEED;
    }
    case 'boast': // giants; a peaceful one falls through to the humanoid lines
    case 'humanoid': {
      if (msound === 'boast' && !m.peaceful) {
        const r = ctx.rng.rn2(4);
        if (r === 0) {
          say(ctx, 'chat.boast.gems', { mon: name, his: mhis(ctx, mon) });
          return NORMAL_SPEED;
        }
        if (r === 1) return pline('chat.boast.mutton');
        const p = mon.c.pos;
        if (p) wakeNearto(ctx, p.x, p.y, 7 * 7);
        return pline('chat.boast.fee_fie');
      }
      if (!m.peaceful) {
        if (inEndgame(ctx.state) && isMplayer(def) && mplayerTalk(ctx, mon)) return NORMAL_SPEED;
        return pline('chat.threatens');
      }
      // generic peaceful humanoid behaviour
      const cur = hp?.cur ?? 1;
      const max = hp?.max ?? 1;
      if (isFleeing(ctx, id)) return pline('chat.nothing_to_do');
      if (cur < max / 4) return pline('chat.moans');
      if (isMConfused(ctx, id) || isMStunned(ctx, id)) {
        say(ctx, !ctx.rng.rn2(3) ? 'chat.huh' : ctx.rng.rn2(2) ? 'chat.what' : 'chat.eh');
        return NORMAL_SPEED;
      }
      if (!mcansee(ctx, id)) {
        say(ctx, 'chat.cant_see');
        return NORMAL_SPEED;
      }
      if (isMtrapped(ctx, id)) {
        const p = mon.c.pos;
        const t = p ? getLevel(ctx.state).traps.find((tr) => tr.x === p.x && tr.y === p.y) : null;
        if (t) t.seen = true;
        say(ctx, 'chat.trapped');
        return NORMAL_SPEED;
      }
      if (cur < max / 2) return pline('chat.potion');
      if (tame && turn > hungrytime) {
        say(ctx, 'chat.hungry');
        return NORMAL_SPEED;
      }
      // specific monsters' interests
      if (def.flags.includes('elf')) return pline('chat.curses_orcs');
      if (def.flags.includes('dwarf')) return pline('chat.mining');
      if (def.flags.includes('magic')) return pline('chat.spellcraft');
      if (def.flags.includes('gnome')) {
        // (gnomes are MS_ORC: reached by a gnomish hero or form, or hallucinating)
        const plan = halluc ? ctx.rng.rn2(4) : 0;
        say(
          ctx,
          plan % 2 ? (plan === 1 ? 'chat.gnome.phase1' : 'chat.gnome.phase3') : 'chat.gnome.few',
        );
        return NORMAL_SPEED;
      }
      if (mon.def === 'nh:hobbit')
        return pline(
          cur < max && (max <= 10 || cur <= max - 10)
            ? 'chat.hobbit.complains'
            : 'chat.hobbit.ring',
        );
      return pline('chat.exploration');
    }
  }
  return 0;
}

/**
 * Talks in direction `want` (after getdir()'s confusion, which leaves up and down alone): down
 * from a steed to the steed ("The saddled pony seems not to notice you." while it is helpless,
 * taking the move), else up or down "They won't hear you down there.".
 * ref: src/sounds.c dochat() after getdir()
 */
function chatDir(ctx: Ctx, want: ChatDir): ChatResult {
  if (want === 'up' || want === 'down') {
    const steed = uSteed(ctx.state);
    if (steed?.c.monster && want === 'down') {
      if (steed.c.monster.asleep || isFrozen(ctx, steed.id)) {
        say(ctx, 'chat.not_notice', { mon: monNam(ctx, steed) });
        return NORMAL_SPEED;
      }
      return withSteedAt(ctx, () => domonnoise(ctx, steed.id));
    }
    say(ctx, want === 'up' ? 'chat.wont_hear_up' : 'chat.wont_hear_down');
    return 0;
  }
  const d = uMaybeImpaired(ctx) ? confdir(ctx) : want; // getdir() -> confdir(FALSE)
  if (d === 'self') {
    say(ctx, 'chat.self');
    return 0;
  }
  const hp = getPlayer(ctx.state).c.pos;
  if (!hp) return 0;
  const level = getLevel(ctx.state);
  const tx = hp.x + DIRS[d].x;
  const ty = hp.y + DIRS[d].y;
  if (!inBounds(level, tx, ty)) return 0;
  const id = monsterIdAt(ctx, { x: tx, y: ty }, level.id);
  const mon = id === null ? undefined : ctx.state.entities[String(id)];
  if (id === null || !mon?.c.monster) {
    const i = ty * level.width + tx;
    const here = level.palette[level.cells[i] ?? -1];
    if (!deaf(ctx.state) && here !== undefined && WALLS.has(here)) {
      // when blind, you can only talk to a wall if it has already been mapped as a wall
      const seen = level.palette[ctx.state.memory[level.id]?.[i] ?? -1];
      if (heroHas(ctx.state, P.BLINDED) && !(seen !== undefined && WALLS.has(seen))) return 0;
      if (!heroHas(ctx.state, P.HALLUC)) say(ctx, 'chat.wall');
      else say(ctx, WALLTALK[Math.min(ctx.rng.rn2(10), WALLTALK.length - 1)] ?? 'chat.wall');
    }
    return 0;
  }
  // a hiding monster, or a mimic posing as an object or furniture, does not answer
  if (isUndetected(ctx, id) || apAsThing(ctx, id)) return 0;
  const m = mon.c.monster;
  // sleeping monsters won't talk, except priests (who wake up); a blind one does not notice her
  // (5.0's responsive_mon_at(): `!mtmp->mcansee` "blind monst")
  if (((m.asleep || isFrozen(ctx, id)) && !epriOf(ctx, id)) || !mcansee(ctx, id)) {
    if (canSpotMon(ctx, mon)) say(ctx, 'chat.not_notice', { mon: monNam(ctx, mon) });
    return 0;
  }
  // if this monster is waiting for something, prod it into action
  clearWaitMask(ctx, id);
  if (!deaf(ctx.state) && (m.tame ?? 0) > 0 && meating(ctx, id) > 0) {
    say(ctx, 'chat.eating', { mon: monNam(ctx, mon) });
    return 0;
  }
  if (deaf(ctx.state)) {
    // "falls on deaf ears" for a humanoid form, else "is inaudible"
    const ears = isHumanoid(heroForm(ctx) ?? ctx.defs.monster('nh:human'));
    const seen = canSpotMon(ctx, mon);
    ctx.emit({
      type: 'msg',
      key: ears ? 'chat.deaf_ears' : 'chat.inaudible',
      params: {
        from: seen ? { key: 'chat.response_from', params: { mon: monNam(ctx, mon) } } : '',
      },
    });
    return 0;
  }
  return domonnoise(ctx, id);
}

const dirArg = (raw: unknown): ChatDir | null =>
  raw === 'self' || raw === 'up' || raw === 'down'
    ? raw
    : (DIR_LIST.find((d) => d === raw) ?? null);

/** Asks for the donation a priest wants, or returns the energy spent. */
function finish(ctx: Ctx, r: ChatResult): number {
  if (typeof r === 'number') return r;
  ctx.ask(
    {
      id: 'priest-offer',
      kind: 'text',
      key: 'priest.offer_prompt',
      params: { a: r.offer.suggested * r.offer.quan, b: r.offer.suggested * r.offer.quan * 2 },
      maxLength: 15,
      numeric: true,
    },
    CHAT_ID,
    { step: 'offer', priest: r.priest, ...r.offer },
  );
  return 0;
}

// ref: src/sounds.c dotalk() / dochat(), the #chat command (M-c)
const chat: ActionDef = {
  id: CHAT_ID,
  labelKey: 'action.nh:chat',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    if (target.kind === 'self')
      return [{ action: { type: 'mod', action: CHAT_ID }, labelKey: 'action.nh:chat' }];
    if (target.kind !== 'cell') return [];
    const pos = getPlayer(ctx.state).c.pos;
    if (!pos) return [];
    const dx = target.pos.x - pos.x;
    const dy = target.pos.y - pos.y;
    const dir = DIR_LIST.find((k) => DIRS[k].x === dx && DIRS[k].y === dy);
    if (!dir) return [];
    const seen = ctx.query.describe(target.pos).entities.find((e) => ctx.defs.isMonster(e.def));
    if (!seen) return [];
    return [
      {
        action: { type: 'mod', action: CHAT_ID, args: { dir } },
        labelKey: 'action.nh:chat_with',
        params: { target: `@${seen.def}` },
      },
    ];
  },
  perform(ctx, action) {
    if (isStrangled(getPlayer(ctx.state))) {
      say(ctx, 'chat.choking');
      return 0;
    }
    if (uinwater(ctx)) {
      say(ctx, 'chat.underwater');
      return 0;
    }
    // standing on something in a shop and chatting causes the shopkeeper to describe the
    // price(s)
    const hp = getPlayer(ctx.state).c.pos;
    const otmp =
      hp && !deaf(ctx.state) && !heroHas(ctx.state, P.BLINDED) ? shopObject(ctx, hp.x, hp.y) : null;
    if (otmp) {
      priceQuote(ctx, otmp);
      return NORMAL_SPEED;
    }
    const dir = action.type === 'mod' ? dirArg((action.args as { dir?: unknown })?.dir) : null;
    if (dir) return finish(ctx, chatDir(ctx, dir));
    ctx.ask(
      { id: 'chat-direction', kind: 'direction', key: 'chat.direction', options: CHAT_DIRECTIONS },
      CHAT_ID,
      { step: 'dir' },
    );
    return 0;
  },
  answer(ctx, value: Json, raw: Json) {
    const data = raw as { step?: unknown; priest?: unknown; suggested?: unknown; quan?: unknown };
    if (data?.step === 'offer') {
      if (typeof data.priest !== 'number') return 0;
      priestDonate(ctx, data.priest, value, {
        suggested: Number(data.suggested),
        quan: Number(data.quan),
      });
      return NORMAL_SPEED;
    }
    const dir = dirArg(value);
    if (!dir) return 0; // decided not to chat (ECMD_CANCEL)
    return finish(ctx, chatDir(ctx, dir));
  },
};

export const CHAT_ACTIONS: readonly ActionDef[] = [chat, ...CONSULT_ACTIONS];
