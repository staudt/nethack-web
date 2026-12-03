// m31 step 4: the bones soak. A hero dies on DL1 in wizard mode (the only mode that makes bones
// that high) killed by a jackal, a wraith or a kobold mummy, leaving her ghost on her grave, a
// risen wraith or a human mummy with her things; each file is handed to a fresh game (its mod
// list rewritten to the soak's: the payload is vanilla's alone), whose DL1 is made from it when
// getbones()'s one in three says so, and the bot plays 300 turns there with the invariants checked
// as it goes. The soak seeds are three of those of 1..12 whose DL1 finds the file (1, 4, 5, 10;
// re-fit them the same way if the stream moves). Death is an outcome.
import { makemon, mdamageu, mksobj, vanillaMod, wizardMod } from '@nh/content';
import {
  createEngine,
  getPlayer,
  type BonesFile,
  type BonesSource,
  type Ctx,
  type DefId,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { bonesSource, soak, soakKitMod } from '../src/index';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'bs',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'bs:run',
      labelKey: 'bs',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};

const wizEngine = createEngine([vanillaMod, wizardMod, probeMod]);
const SOAK_MODS = [vanillaMod, soakKitMod];

/** She dies on DL1 of game `seed` in wizard mode, killed by `killer`: the file. */
function deathOnDl1(seed: number, killer: DefId): BonesFile {
  const { state } = wizEngine.newGame({
    seed,
    character: { role: 'nh:role_valkyrie', race: 'nh:race_human', gender: 'female', name: 'Hild' },
  });
  probe.fn = (ctx) => {
    const hero = getPlayer(ctx.state);
    for (const def of ['nh:long_sword', 'nh:scroll_of_identify', 'nh:oil_lamp'] as DefId[])
      mksobj(ctx, ctx.defs.object(def), { carriedBy: hero.id, init: false });
    const p = hero.c.pos;
    if (!p) throw new Error('no hero');
    const k = makemon(ctx, ctx.defs.monster(killer), p, { adjacentOk: true, nogroup: true });
    const mon = k === null ? undefined : ctx.state.entities[String(k)];
    if (!mon) throw new Error('no killer');
    mdamageu(ctx, 10000, `@${killer}`, mon);
  };
  wizEngine.step(state, { type: 'mod', action: 'bs:run' as DefId });
  const r = wizEngine.step(state, { type: 'answer', promptId: 'die', value: true });
  const file = r.bones?.made[0]?.file;
  if (!file) throw new Error('no bones');
  expect(file.key).toBe('D0.1');
  // her ghost, or the wraith or mummy she rose as, named after her
  const names = (file.data as { tables: { mname?: Record<string, unknown> } }).tables.mname ?? {};
  expect(Object.values(names)).toContain('Hild');
  return { ...file, mods: SOAK_MODS.map((m) => ({ id: m.id, version: m.version })) };
}

/** The file as a source that remembers the keys it handed out. */
function counted(file: BonesFile): BonesSource & { handed: string[] } {
  const inner = bonesSource([file]);
  const handed: string[] = [];
  return {
    handed,
    get(key) {
      const f = inner.get(key);
      if (f) handed.push(key);
      return f;
    },
  };
}

// The soak seeds are ones whose new game asks for DL1's bones (getbones()'s rn2(3)): the kobold
// mummy's 5 became 10 in m32 step 6, whose new object rows move the new game's draws (5 no longer
// asks; of 6..24, 10, 12, 14, 21 and 22 do with the rows, and 10, 14 and 21 with them removed
// too). The wraith's 4 and the kobold mummy's 10 became 12 and 14 in m35 step 1, whose new
// object rows move the new game's draws (4 and 10 no longer ask; of 2..24, 2, 5, 11..14, 22 and
// 24 do with the rows, and of 2, 5 and 11..14, 2, 12 and 14 with them gated off too). The
// jackal's 1 and the kobold mummy's 14 became 5 in m35 step 6, whose handedness draw at new game
// moves them (1 and 14 no longer ask; 5 is the first of 2..24 to pass with the draw and with it
// gated off, for both).
const CASES: readonly { killer: DefId; dead: number; seed: number }[] = [
  { killer: 'nh:jackal', dead: 1, seed: 5 },
  { killer: 'nh:wraith', dead: 2, seed: 12 },
  { killer: 'nh:kobold_mummy', dead: 3, seed: 5 },
];

describe('the bones soak', () => {
  for (const c of CASES) {
    test(
      `killed by ${c.killer}: a new game's DL1 from her bones, 300 turns`,
      { timeout: 120000 },
      () => {
        const source = counted(deathOnDl1(c.dead, c.killer));
        const r = soak(SOAK_MODS, { seed: c.seed, turns: 300, checkEvery: 5, bones: source });
        console.log(
          `soak bones ${c.killer} seed=${c.seed}: outcome=${r.outcome} turns=${r.turns} ` +
            `deepest=${r.deepestLevel} kills=${r.kills}`,
        );
        expect(source.handed).toEqual(['D0.1']);
        expect(r.violations).toBeNull();
      },
    );
  }
});
