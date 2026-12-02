// m25 step 5: the dungeon overview and level annotations. ref: src/dungeon.c init_mapseen(),
// recalc_mapseen(), recbranch_mapseen(), interest_mapseen(), print_mapseen(), show_overview(),
// donamelevel(), query_annotation(), print_level_annotation(); src/end.c disclose()
import { describe, expect, test } from 'vitest';
import {
  createEngine,
  getLevel,
  getPlayer,
  type Ctx,
  type DefId,
  type GameEvent,
  type GameState,
  type Level,
  type Mod,
  type Msg,
} from '@nh/core';
import { vanillaMod } from '../src/index';
import { mapseenOf } from '../src/mapseen';
import { discloseOverview, showOverview } from '../src/overview';
import { setEndHow } from '../src/endstate';
import { setQuest } from '../src/queststate';
import { questEntry } from '../src/levelflags';
import { uState } from '../src/luck';
import { T, setTerrain } from '../src/terrain';
import { altarOf, type Aligntyp } from '../src/aligntyp';
import { render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'ov',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'ov:run',
      labelKey: 'ov',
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
const run = (state: GameState, fn: (ctx: Ctx) => void): GameEvent[] => {
  probe.fn = fn;
  return engine.step(state, { type: 'mod', action: 'ov:run' as DefId }).events;
};
const overview = (state: GameState, why: 0 | 1 | 2 = 0): string[] => {
  let out: Msg[] = [];
  run(state, (ctx) => {
    out = showOverview(ctx, why);
  });
  return out.map((m) => render(m));
};
const levelOf = (state: GameState, dungeon: string, dlevel: number): Level => {
  const l = Object.values(state.levels).find((x) => x.dungeon === dungeon && x.dlevel === dlevel);
  if (!l) throw new Error(`no level ${dungeon} ${dlevel}`);
  return l;
};
/** She forgets the level's map (and the overview its rooms), so a test sets what she knows. */
const forget = (state: GameState, level: Level): void => {
  state.memory[level.id] = new Array<number>(level.width * level.height).fill(-1);
  const ms = mapseenOf(state, level.id) as { rooms?: unknown } | null;
  if (ms) delete ms.rooms;
};
/** A feature at the first floor cell of `level`, remembered or not; its cell index. */
function feature(state: GameState, level: Level, id: DefId, seen: boolean): number {
  const i = level.cells.findIndex((c) => level.palette[c] === T.floor);
  setTerrain(level, i % level.width, Math.floor(i / level.width), id);
  if (seen) remember(state, level, [i]);
  return i;
}
const remember = (state: GameState, level: Level, cells: readonly number[]): void => {
  for (const i of cells) (state.memory[level.id] ??= [])[i] = level.cells[i] ?? -1;
};

describe('#overview', () => {
  test('lists the levels she has seen with remembered features and the branch she took', () => {
    const { state } = engine.newGame({ seed: 7 });
    const main = state.dungeons.find((d) => d.id === 'nh:main')!;
    const mines = state.dungeons.find((d) => d.id === 'nh:mines')!;
    const br = main.branches.find((b) => b.to === 'nh:mines')!.dlevel;
    for (const dlevel of [2, 3, 4])
      run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel }, 'up'));
    run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel: br }, 'up'));
    // down the branch stairs into the Mines
    const lv = getLevel(state);
    const hero = getPlayer(state);
    hero.c.pos = { level: lv.id, x: lv.branch!.pos.x, y: lv.branch!.pos.y };
    engine.step(state, { type: 'mod', action: 'nh:down' });
    expect(getLevel(state).dungeon).toBe('nh:mines');
    for (let d = 1; d <= 4; d++) forget(state, levelOf(state, 'nh:main', d));
    // a fountain she saw on one level, one she never saw on another
    const [seenOn, unseenOn] = [2, 3, 4].filter((d) => d !== br) as [number, number];
    feature(state, levelOf(state, 'nh:main', seenOn), T.fountain, true);
    feature(state, levelOf(state, 'nh:main', unseenOn), T.fountain, false);
    forget(state, getLevel(state));
    const minesDepth = mines.depthStart;
    const lines = overview(state);
    const byLevel: Record<number, string[]> = {
      [seenOn]: ['   Level ' + String(seenOn) + ':', '      A fountain.'],
      [br]: ['   Level ' + String(br) + ':', '      Stairs down to The Gnomish Mines.'],
      [unseenOn]: unseenOn === 4 ? ['   Level 4:'] : [],
    };
    expect(lines).toEqual([
      'The Dungeons of Doom: levels 1 to 4',
      ...[2, 3, 4].flatMap((d) => byLevel[d] ?? []),
      'The Gnomish Mines:',
      `   Level ${String(minesDepth)}: <- You are here.`,
    ]);
  });

  test('the features line: her own god, counts, and the order of importance', () => {
    const { state } = engine.newGame({ seed: 3 });
    const level = getLevel(state);
    forget(state, level);
    const align = uState(state).alignType as Aligntyp;
    const cells = [
      feature(state, level, T.sink, true),
      feature(state, level, T.sink, true),
      feature(state, level, altarOf(align), true),
      feature(state, level, T.throne, true),
    ];
    const lines = overview(state);
    expect(lines[2]).toMatch(/^ {6}An altar to \S+, a throne, some sinks\.$/);
    // another god's altar too: no god is named (her map memory is set again: the step's vision
    // has added what she sees)
    cells.push(feature(state, level, altarOf(align === 1 ? -1 : 1), true));
    forget(state, level);
    remember(state, level, cells);
    expect(overview(state)[2]).toBe('      Some altars, a throne, some sinks.');
  });

  test('is offered on herself, shows a list and takes no time', () => {
    const { state } = engine.newGame({ seed: 3 });
    const offers = engine.query(state).actionsFor({ kind: 'self' });
    const labels = offers.flatMap((o) => (o.action.type === 'mod' ? [o.action.action] : []));
    expect(labels).toContain('nh:overview');
    expect(labels).toContain('nh:annotate');
    const turn = state.turn;
    const ev = engine.step(state, { type: 'mod', action: 'nh:overview' }).events;
    const list = ev.find((e) => e.type === 'list');
    expect(list?.type === 'list' && list.titleKey).toBe('overview.title');
    expect(state.turn).toBe(turn);
  });

  test('the quest leader’s call is noted on the portal level until the quest is over', () => {
    const { state } = engine.newGame({ seed: 5 });
    const entry = questEntry(state)!;
    run(state, (ctx) => ctx.goToLevel(entry, 'up'));
    setQuest({ state }, { qcalled: true });
    expect(overview(state)).toContain('      Summoned by the Norn.');
    setQuest({ state }, { qcompleted: true });
    expect(overview(state)).not.toContain('      Summoned by the Norn.');
  });
});

describe('#annotate', () => {
  test('names the level, recalls it on arrival, and a blank answer removes it', () => {
    const { state } = engine.newGame({ seed: 3 });
    const r = engine.step(state, { type: 'mod', action: 'nh:annotate' });
    expect(r.prompt?.key).toBe('overview.ask');
    engine.step(state, { type: 'answer', promptId: 'annotate', value: '  my   stash ' });
    expect(mapseenOf(state, state.currentLevel)?.custom).toBe('my stash');
    forget(state, getLevel(state));
    expect(overview(state)[1]).toBe('   Level 1: "my stash" <- You are here.');
    run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel: 2 }, 'up'));
    const back = run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel: 1 }, 'down'));
    expect(texts(back)).toContain('You remember this level as my stash.');
    // asked again, the question quotes it; an empty answer keeps it, blanks remove it
    const again = engine.step(state, { type: 'mod', action: 'nh:annotate' });
    expect(again.prompt?.key).toBe('overview.ask_replace');
    expect(again.prompt?.params).toEqual({ text: '=my stash' });
    engine.step(state, { type: 'answer', promptId: 'annotate', value: '' });
    expect(mapseenOf(state, state.currentLevel)?.custom).toBe('my stash');
    engine.step(state, { type: 'mod', action: 'nh:annotate' });
    engine.step(state, { type: 'answer', promptId: 'annotate', value: '   ' });
    expect(mapseenOf(state, state.currentLevel)?.custom).toBeUndefined();
  });
});

describe('the end-of-game disclosure', () => {
  test('asks about the overview and lists every level she visited', () => {
    const { state } = engine.newGame({ seed: 3 });
    run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel: 2 }, 'up'));
    run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel: 3 }, 'up'));
    for (const l of Object.values(state.levels)) forget(state, l);
    let ev = run(state, (ctx) => discloseOverview(ctx, '@nh:jackal'));
    const list = ev.find((e) => e.type === 'list');
    expect(list?.type === 'list' && list.ask).toBe('end.ask.overview');
    const lines = list?.type === 'list' ? list.items.map((m) => render(m)) : [];
    // she died here: her own final resting place (m31)
    expect(lines).toEqual([
      'The Dungeons of Doom: levels 1 to 3',
      '   Level 1:',
      '   Level 2:',
      '   Level 3: <- You were here.',
      '      Final resting place for',
      '         you, killed by a jackal.',
    ]);
    ev = run(state, (ctx) => {
      setEndHow(ctx, 'escaped');
      discloseOverview(ctx);
    });
    const esc = ev.find((e) => e.type === 'list');
    expect(esc?.type === 'list' && render(esc.items[3]!)).toBe(
      '   Level 3: <- You left from here.',
    );
  });
});
