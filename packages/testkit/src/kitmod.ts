import { inventoryOf, type Mod } from '@nh/core';

/**
 * A game mod for soak runs: it adds darts, a bow and arrows to the hero's starting kit, so the
 * bot meets the fire and throw actions without waiting for a lucky find. Load it after the
 * vanilla mod: `soak([vanillaMod, soakKitMod], ...)`. It goes through the public mod API only
 * and, like any game mod, is recorded in saves and replays.
 */
export const soakKitMod: Mod = {
  id: 'testkit-soak-kit',
  version: '1',
  dependsOn: ['nh'],
  register(api) {
    api.on(
      'newGame',
      (ctx, heroId) => {
        const used = new Set(inventoryOf(ctx.state, heroId).map((e) => e.c.item?.letter));
        const nextLetter = (): string => {
          for (let i = 0; i < 52; i++) {
            const l = String.fromCharCode(i < 26 ? 97 + i : 65 + i - 26);
            if (!used.has(l)) {
              used.add(l);
              return l;
            }
          }
          throw new Error('soakKitMod: inventory full');
        };
        for (const [def, quantity] of [
          ['nh:dart', 12],
          ['nh:bow', 1],
          ['nh:arrow', 24],
        ] as const) {
          if (!ctx.defs.isObject(def)) continue;
          const id = ctx.state.nextEntityId++;
          ctx.state.entities[String(id)] = {
            id,
            def,
            c: {
              item: {
                quantity,
                buc: 'uncursed',
                spe: 0,
                known: { buc: true, spe: true },
                carriedBy: heroId,
                letter: nextLetter(),
                equipped: null,
                placed: ctx.state.seq++,
                age: 1,
              },
            },
          };
        }
      },
      { priority: -100 },
    );
  },
};

/**
 * A game mod for soak runs that should play in a branch: at new game it sends the hero to the
 * main dungeon's first branch staircase (the Mines staircase in vanilla; Gehennom's connection
 * has no stairs on the Castle and is skipped), where the bot takes it
 * soon. Load it after the vanilla mod. Without a branch it does nothing.
 */
export const branchStartMod: Mod = {
  id: 'testkit-branch-start',
  version: '1',
  dependsOn: ['nh'],
  register(api) {
    // on the first placement (after the pet is made), not at newGame: no level exists yet
    api.on(
      'levelChange',
      (ctx, change) => {
        if (change.from !== null) return;
        const main = ctx.state.dungeons[0];
        const b = main?.branches.find((x) => x.stairs !== 'child');
        if (main && b) ctx.goToLevel({ dungeon: main.id, dlevel: b.dlevel }, 'branch');
      },
      { priority: -100 },
    );
  },
};

/**
 * A game mod for soak runs on a special level: at new game it sends the hero to the up stairs of
 * the first special level of a branch dungeon with stairs both ways in the layout (Minetown in
 * vanilla), else of the main dungeon, so the bot plays there from the start. Load it after the vanilla mod. Without a special level it does nothing.
 */
export const specialStartMod: Mod = {
  id: 'testkit-special-start',
  version: '1',
  dependsOn: ['nh'],
  register(api) {
    // on the first placement (after the pet is made), not at newGame: no level exists yet
    api.on(
      'levelChange',
      (ctx, change) => {
        if (change.from !== null) return;
        // branch dungeons first: the main dungeon's Oracle comes before Minetown in the layout;
        // only those with stairs at both ends (m17: Gehennom's Valley, entered by falling, is not
        // a start)
        const [root, ...all] = ctx.state.dungeons;
        const branches = all.filter((d) => ctx.defs.dungeon(d.id).entry?.stairs !== 'child');
        for (const d of root ? [...branches, root] : branches) {
          const sp = d.special[0];
          if (!sp) continue;
          ctx.goToLevel({ dungeon: d.id, dlevel: sp.dlevel }, 'up');
          return;
        }
      },
      { priority: -100 },
    );
  },
};

const kitChoices = (...v: string[]): { value: string; labelKey: string }[] =>
  v.map((value) => ({ value, labelKey: `kit.opt.${value}` }));

/**
 * m33: a game mod for tests of the options channel: one option of each kind (bool, choice, set,
 * text, int) and a new-game-only one, through the public mod API. `kit:echo` (a self command)
 * reports the bool's value as a message (`kit.echo`, `{ on }`), so a test sees an option reach
 * game logic; changing the text option says `kit.renamed`.
 */
export const optionsKitMod: Mod = {
  id: 'kit',
  version: '1',
  register(api) {
    api.defineOption({
      id: 'kit:flag',
      labelKey: 'kit.opt.flag',
      kind: 'bool',
      default: false,
      when: 'game',
    });
    api.defineOption({
      id: 'kit:mode',
      labelKey: 'kit.opt.mode',
      section: 'kit.section',
      kind: 'choice',
      choices: kitChoices('a', 'b', 'c'),
      default: 'a',
      when: 'game',
    });
    api.defineOption({
      id: 'kit:bits',
      labelKey: 'kit.opt.bits',
      section: 'kit.section',
      kind: 'set',
      choices: kitChoices('x', 'y', 'z'),
      default: ['x'],
      when: 'game',
    });
    api.defineOption({
      id: 'kit:name',
      labelKey: 'kit.opt.name',
      kind: 'text',
      maxLength: 8,
      default: 'kit',
      when: 'game',
      changed: (ctx, value) =>
        ctx.emit({ type: 'msg', key: 'kit.renamed', params: { name: String(value) } }),
    });
    api.defineOption({
      id: 'kit:limit',
      labelKey: 'kit.opt.limit',
      kind: 'int',
      min: 0,
      max: 9,
      default: 5,
      when: 'game',
    });
    api.defineOption({
      id: 'kit:pet',
      labelKey: 'kit.opt.pet',
      kind: 'choice',
      choices: kitChoices('cat', 'dog'),
      default: 'cat',
      when: 'new',
    });
    api.defineAction({
      id: 'kit:echo',
      labelKey: 'kit.echo',
      handles: 'mod',
      offer: (_ctx, t) =>
        t.kind === 'self'
          ? [{ action: { type: 'mod', action: 'kit:echo' }, labelKey: 'kit.echo' }]
          : [],
      perform(ctx) {
        ctx.emit({
          type: 'msg',
          key: 'kit.echo',
          params: { on: ctx.option('kit:flag') === true ? 1 : 0 },
        });
        return 0;
      },
    });
  },
};
