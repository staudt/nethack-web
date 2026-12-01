// m30 step 6: Deafness and You_hear(). The magic trap's roar deafens her for rn1(20, 30) turns
// (already deaf: "You feel rankled." and rn1(5, 15) more), "Deaf" shows on the status line, the
// level's sounds and every "You hear" line go quiet, and "You can hear again." when it ends;
// asleep or fainted she "dreams that she hears", under water she "barely hears"; prayer fixes
// deafness as a minor trouble, healing magic cures it; fainting deafens her while she is out.
// Every "You hear" text of the catalogs is a You_hear() fragment unless C prints it with pline().
// ref: src/potion.c make_deaf(); src/pline.c You_hear(); src/trap.c domagictrap(); src/sounds.c
// dosounds(); src/pray.c in_trouble(), fix_worst_trouble(); src/potion.c healup(); src/eat.c
// newuhs(), Hear_again(); src/timeout.c nh_timeout(); src/botl.c
import {
  buildSnapshot,
  createEngine,
  getPlayer,
  type Ctx,
  type DefId,
  type GameEvent,
  type GameState,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { setU, vanillaMod } from '../src/index';
import { deaf, deafTimeout, makeDeaf } from '../src/deaf';
import { youFeel, youHear, youSee } from '../src/hear';
import { mcastSpell } from '../src/mcastu';
import { monYells } from '../src/watch';
import { inTrouble } from '../src/pray';
import { magicTrapFate } from '../src/magictrap';
import { dosounds } from '../src/sounds';
import { healup } from '../src/potion';
import { newuhs } from '../src/hunger';
import { setFeatureTerrain } from '../src/levelfeat';
import { P, setItimeout } from '../src/props';
import { T } from '../src/terrain';
import { setUinwater } from '../src/uwater';
import { messagesEn } from '../src/messages.en';
import { addMon, setup } from './helpers';
import { render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'df',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'df:run',
      labelKey: 'df',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const engine = createEngine([vanillaMod, probeMod]);
const texts = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
/** Runs `fn` with a step's ctx (a probe step costs no time); the rendered messages. */
function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(engine.step(state, { type: 'mod', action: 'df:run' as DefId }).events);
}
const wait = (state: GameState): string[] => texts(engine.step(state, { type: 'wait' }).events);
const status = (state: GameState) => buildSnapshot(engine.registry, state).status;

const ROOM = ['---------', '|.......|', '|.@.....|', '|.......|', '---------'];

describe('the magic trap deafens her', () => {
  test('the roar: rn1(20, 30) turns of deafness, Deaf on the status line; deaf, "rankled"', () => {
    const t = setup(ROOM, 1);
    expect(status(t.state)['deaf']).toBeUndefined();
    const out = run(t.state, (ctx) => magicTrapFate(ctx, 1));
    expect(out).toContain('You hear a deafening roar!');
    expect(deaf(t.state)).toBe(true);
    const left = deafTimeout(t.state);
    expect(left).toBeGreaterThanOrEqual(30);
    expect(left).toBeLessThanOrEqual(49);
    expect(status(t.state)['deaf']).toBe(1);
    // already deaf: the magic vibrations still hit her, rn1(5, 15) turns more
    const again = run(t.state, (ctx) => magicTrapFate(ctx, 1));
    expect(again).toContain('You feel rankled.');
    expect(again.some((l) => l.includes('roar'))).toBe(false);
    const more = deafTimeout(t.state) - left;
    expect(more).toBeGreaterThanOrEqual(15);
    expect(more).toBeLessThanOrEqual(19);
  });

  test('"You hear" lines go quiet while she is deaf; "You can hear again." at the end', () => {
    const t = setup(ROOM, 1);
    expect(run(t.state, (ctx) => youHear(ctx, 'sound.fountain.0'))).toEqual([
      'You hear bubbling water.',
    ]);
    const on = run(t.state, (ctx) => makeDeaf(ctx, 3, true));
    expect(on).toEqual(['You are unable to hear anything.']);
    expect(run(t.state, (ctx) => youHear(ctx, 'sound.fountain.0'))).toEqual([]);
    const heard: string[] = [];
    for (let i = 0; i < 5 && deaf(t.state); i++) heard.push(...wait(t.state));
    expect(heard).toContain('You can hear again.');
    expect(deaf(t.state)).toBe(false);
    expect(status(t.state)['deaf']).toBeUndefined();
  });

  test("the level's sounds: a fountain is heard now and then, never while she is deaf", () => {
    const t = setup(ROOM, 1);
    run(t.state, (ctx) => setFeatureTerrain(ctx, t.level, 6, 2, T.fountain));
    const FOUNTAIN =
      /^You hear (bubbling water|water falling on coins|the splashing of a naiad)\.$/;
    const sounds = (s: GameState): string[] =>
      run(s, (ctx) => {
        for (let i = 0; i < 2000; i++) dosounds(ctx);
      });
    expect(sounds(t.state).some((l) => FOUNTAIN.test(l))).toBe(true);
    run(t.state, (ctx) => makeDeaf(ctx, 100, false));
    expect(sounds(t.state)).toEqual([]);
  });
});

describe('You_hear() while unaware or under water', () => {
  test('a fainted hero dreams that she hears, deaf or not; under water she barely hears', () => {
    const t = setup(ROOM, 1);
    const hero = getPlayer(t.state);
    hero.c.helpless = { until: t.state.turn + 50, reasonKey: 'helpless.fainted' };
    expect(run(t.state, (ctx) => youHear(ctx, 'sound.fountain.0'))).toEqual([
      'You dream that you hear bubbling water.',
    ]);
    // make_deaf() is silent while she is Unaware
    expect(run(t.state, (ctx) => makeDeaf(ctx, 20, true))).toEqual([]);
    expect(run(t.state, (ctx) => youHear(ctx, 'magictrap.low_hum'))).toEqual([
      'You dream that you hear a low hum.',
    ]);
    delete hero.c.helpless;
    run(t.state, (ctx) => makeDeaf(ctx, 0, false));
    run(t.state, (ctx) => setUinwater(ctx, true));
    expect(run(t.state, (ctx) => youHear(ctx, 'dbridge.hear_splash'))).toEqual([
      'You barely hear a splash.',
    ]);
  });

  test('fainting from hunger deafens her while she is out', () => {
    const t = setup(ROOM, 1);
    const h = getPlayer(t.state).c.hunger!;
    h.nutrition = -20;
    h.state = 'weak';
    let left = 0;
    const out = run(t.state, (ctx) => {
      newuhs(ctx, false);
      left = deafTimeout(ctx.state);
      youHear(ctx, 'sound.fountain.0');
    });
    expect(out).toContain('You faint from lack of food.');
    // incr_itimeout(&HDeaf, duration): as long as she stays out (10 - uhunger / 10)
    expect(left).toBe(12);
    // deaf but Unaware: she dreams that she hears
    expect(out).toContain('You dream that you hear bubbling water.');
    // the deafness runs out while she is still out, silently (make_deaf() while Unaware), and
    // she comes to hearing
    const after: string[] = [];
    for (let i = 0; i < 20 && getPlayer(t.state).c.helpless; i++) after.push(...wait(t.state));
    expect(getPlayer(t.state).c.helpless).toBeUndefined();
    expect(deaf(t.state)).toBe(false);
    expect(after).toContain('You regain consciousness.');
    expect(after).not.toContain('You can hear again.');
  });
});

describe('the cures', () => {
  test('deafness alone is a minor trouble (TROUBLE_BLIND); a good prayer fixes it', () => {
    let fixed = 0;
    for (let seed = 1; seed <= 20 && !fixed; seed++) {
      const t = setup(ROOM, seed);
      setItimeout(t.state, getPlayer(t.state), P.DEAF, 200);
      run(t.state, (ctx) => expect(inTrouble(ctx)).toBe(-5));
      setU(t, { ublesscnt: 0, alignRecord: 20, luck: 10 });
      const ask = engine.step(t.state, { type: 'mod', action: 'nh:pray' as DefId });
      const r = engine.step(t.state, { type: 'answer', promptId: ask.prompt!.id, value: true });
      const out = texts(r.events);
      const all = [...out];
      for (let i = 0; i < 5; i++) all.push(...wait(t.state));
      if (all.includes('You can hear again.')) {
        expect(deaf(t.state)).toBe(false);
        expect(all).not.toContain('Your eyes feel better.');
        fixed = seed;
      }
    }
    expect(fixed).toBeGreaterThan(0);
  });

  test('healing magic that cures blindness cures deafness too', () => {
    const t = setup(ROOM, 1);
    run(t.state, (ctx) => makeDeaf(ctx, 100, false));
    const out = run(t.state, (ctx) => healup(ctx, 0, 0, false, true));
    expect(out).toContain('You can hear again.');
    expect(deaf(t.state)).toBe(false);
  });
});

/**
 * The texts that keep their "You hear": C prints them with pline()/You()/Norep(), not
 * You_hear(), so they ignore Unaware and Underwater and test Deaf at their sites.
 */
const PLINE_YOU_HEAR: Record<string, string> = {
  'music.rattle': 'music.c awaken_soldiers(): Norep("%s the rattle ...", "You hear") under !Deaf',
  'engr.post.drilling': 'engrave.c: post_engr_text "You hear drilling!" (Blind && !Deaf)',
  'engr.post.crackling': 'engrave.c: post_engr_text "You hear crackling!" (!Deaf)',
  'gascloud.whoosh': 'mkmaze.c movebubbles(): Norep("You hear a %swhoosh!") under !Deaf',
  'gascloud.whoosh_loud': 'mkmaze.c movebubbles(): the same, loud',
  'steth.nothing': 'apply.c use_stethoscope(): You("hear nothing special.") /* not You_hear() */',
  'mcastu.mumbled_curse': 'mcastu.c cursetxt(): Norep("You hear a mumbled curse.") under !Deaf',
  'zap.hissing_gas': 'zap.c zap_over_floor(): msgtxt "You hear hissing gas." (!Deaf)',
  'pray.diabolical': 'pray.c prayer_done(): You("%s diabolical laughter ...", "hear"/"intuit")',
  'sound.swamp.0': 'sounds.c dosounds(): You1("hear mosquitoes!")',
  'sound.swamp.2': 'sounds.c dosounds(): You1("hear Donald Duck!")',
  'shk.thief_scream': 'shk.c stolen_value(): Norep("You hear a scream, \\"Thief!\\"") under !Deaf',
  'sink.flupp_blind': 'fountain.c sink_backs_up(): pline("Flupp!  You hear a sloshing sound.")',
  'trap.landmine.hear':
    'trap.c trapeffect_landmine(): pline("Kaablamm!  You hear ...") under !Deaf',
  'open.hear_explosion': 'detect.c openone(): Norep("You %s an explosion!", "hear")',
  'force.hear_shatter': 'lock.c forcelock(): You("%s %s shatter!", "hear")',
  'hear.you': "pline.c You_hear(): the wrapper's own text",
};

describe('the catalogs', () => {
  test('every text that says "You hear" is a You_hear() fragment or an allowed pline()', () => {
    const left = Object.keys(messagesEn)
      .filter((k) => messagesEn[k]?.includes('You hear'))
      .filter((k) => PLINE_YOU_HEAR[k] === undefined)
      .sort();
    expect(left).toEqual([]);
    // the allow-list has no stale entries
    for (const k of Object.keys(PLINE_YOU_HEAR)) expect(messagesEn[k]).toContain('You hear');
  });
});

// m30 step 7: Deafness at its sites; You_feel()/You_see() while Unaware (plan Q4: the sites a
// helpless hero can meet, here a monster's spell). ref: src/pline.c You_feel(), You_see();
// src/mcastu.c mcast_confuse_you(); src/monmove.c mon_yells()
describe('Unaware: You_feel() and You_see()', () => {
  test('awake she feels and sees; asleep she dreams that she does', () => {
    const t = setup(ROOM, 1);
    expect(run(t.state, (ctx) => youFeel(ctx, 'were.hemmed_in'))).toEqual(['You feel hemmed in.']);
    expect(run(t.state, (ctx) => youSee(ctx, 'roll.see_start'))).toEqual([
      'You see a boulder start to roll.',
    ]);
    getPlayer(t.state).c.helpless = { until: t.state.turn + 50, reasonKey: 'helpless.asleep' };
    expect(run(t.state, (ctx) => youFeel(ctx, 'were.hemmed_in'))).toEqual([
      'You dream that you feel hemmed in.',
    ]);
    expect(run(t.state, (ctx) => youSee(ctx, 'roll.see_start'))).toEqual([
      'You dream that you see a boulder start to roll.',
    ]);
  });

  test('a sleeping hero hit by a confusion spell dreams that she feels confused', () => {
    const t = setup(ROOM, 1);
    const shaman = addMon(t.state, 'nh:kobold_shaman', 4, 2);
    const mon = t.state.entities[String(shaman)]!;
    mon.c.monster!.level = 2; // confusion for m_lev turns
    const ap = { x: 2, y: 2 };
    getPlayer(t.state).c.helpless = { until: t.state.turn + 50, reasonKey: 'helpless.asleep' };
    expect(run(t.state, (ctx) => mcastSpell(ctx, mon, 1, 'confuse_you', ap))).toEqual([
      'You dream that you feel confused!',
    ]);
    delete getPlayer(t.state).c.helpless;
    expect(run(t.state, (ctx) => mcastSpell(ctx, mon, 1, 'confuse_you', ap))).toEqual([
      'You feel more confused!',
    ]);
  });
});

describe('Deafness at its sites', () => {
  test('a watchman yelling: a deaf hero sees him wave his arms, and nothing is said', () => {
    const t = setup(ROOM, 1);
    const id = addMon(t.state, 'nh:watchman', 4, 2, { peaceful: true });
    const w = t.state.entities[String(id)]!;
    expect(run(t.state, (ctx) => monYells(ctx, w, 'watch.halt_thief'))).toEqual([
      'A watchman yells:',
      '"Halt, thief!  You\'re under arrest!"',
    ]);
    setItimeout(t.state, getPlayer(t.state), P.DEAF, 20);
    expect(run(t.state, (ctx) => monYells(ctx, w, 'watch.halt_thief'))).toEqual([
      expect.stringMatching(/^A watchman angrily waves (his|her) arms!$/),
    ]);
  });
});
