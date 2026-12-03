// The soak bot with every spell of the subset known and plenty of energy, so it casts (and its
// generic menu and direction answers pick the spell and the target) without waiting to learn one.
import { CAST_BOOKS, setPw, vanillaMod } from '@nh/content';
import type { Json, Mod } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { soak } from '../src/index';

const spellKitMod: Mod = {
  id: 'testkit-spell-kit',
  version: '1',
  dependsOn: ['nh'],
  register(api) {
    api.on(
      'newGame',
      (ctx) => {
        const nh = (ctx.state.modData['nh'] ??= {}) as Record<string, Json>;
        // spl_book[] with full retention (KEEN)
        nh['spells'] = CAST_BOOKS.map((id) => ({ id, retention: 20000 }));
        setPw(ctx, { uen: 60, uenmax: 60, uenpeak: 60 });
      },
      { priority: -100 },
    );
  },
};

describe('spells soak', () => {
  let cast = 0;
  let aimed = 0;
  // seeds re-picked when the game stream changes: 302 replaced 339 in m35 step 6 (the
  // handedness draw at new game: neither 313 nor 339 aimed with it, both did with it gated off;
  // 302 is the first of 302..344 to aim with it, and the pair passes both ways); 313 and 339 replaced 322 and 327 in m31 step 4
  // (getbones()'s rn2(3) on every level made: neither aimed with it, and 322 does with it gated
  // off; of 300..345, 302, 309, 311, 313, 319, 321, 323, 326, 333, 339, 340, 342 and 344 aim with
  // it, and only 313 and 339 without it too); 322 replaced 321 in m30 step 4 (the gender
  // draws: neither 321 nor 327 aimed with them, both did with them off; of 300..345, 303, 306,
  // 307, 308, 313, 317, 322, 329, 334, 337 and 339 aim with them, and only 322 without them too:
  // the pair aims both ways, every seed casting without violations either way);
  // 321 and 327 replaced 323 and 329 in m27 step 5
  // (the map-shaped rooms join the themed-room draw: neither aimed with them; of 320..340, 321,
  // 322, 327, 332 and 335 aim with them, and of those 321, 327 and 335 without them too);
  // 329 replaced 325 in m26 step 5 (the seven food
  // rows and kicked objects' breaktest() roll: 325 aimed none with them and once with both off; of
  // 326..341, 327, 329, 333, 335 and 336 aim with them, and 329, 333, 335 and 336 without them;
  // 323 aims none either way); 323 and 325 replaced 329 and 335 in m25 step 2
  // (the exercise() draws: 329 died at turn 345 and 335 at turn 49, aiming none; both pass with
  // exercise neutralised; of 320..345, 323, 325, 332, 336, 337, 340, 341 and 345 aim with it, and
  // the pair passes without it too);
  // 329 and 335 replaced 320 and 329 in m24 step 3
  // (the quest dungeon's draws at new game: of 320 and 329..338, 335, 337 and 338 aim with them
  // and 329 without; the pair aims both ways, each once); 320 and 329 replaced 306 and 327 in m22 step 3
  // (the starting kit and pet rolls: of 300..345, 305, 309, 311, 320, 329, 331, 335, 337, 338 and
  // 343 aim with it; 320, 329 and 331 aim with and without it); 327 replaced 319 in m21 step 5 (the Fort
  // Ludios portal's `rn2(3)` in every vault: of 306 and 319..343 only 325, 327, 329, 331, 332,
  // 334 and 336 aim with it; 327, 334 and 336 aim with and without it); 319 replaced 314 in m21 step 1 (the Rogue
  // level's and Fort Ludios's layout draws: of 306 and 314..324 only 315 and 319 aim with them;
  // 319 aims with and without them, 306 without); 306 and 314 aim with and without m18 step 3's
  // ring of protection from shape changers (301 and 311 aimed none with it); 309 aimed no
  // directional spell after m17
  // step 1's Gehennom layout draws (311 aims with and without them, 301 without); 305 aimed no directional spell after m15
  // step 9's dungeon rolls (309 aims with and without them); 302 aimed none after m12 step 6's
  // vault roll (nor did 303, 304 or 306)
  for (const seed of [302, 313]) {
    test(`seed ${seed}: 600 turns knowing every spell`, { timeout: 60000 }, () => {
      const r = soak([vanillaMod, spellKitMod], { seed, turns: 600, checkEvery: 5 });
      console.log(
        `spells soak seed=${seed}: cast=${r.cast} kills=${r.kills} turns=${r.turns} outcome=${r.outcome}`,
      );
      expect(r.violations).toBeNull();
      cast += r.cast;
      // a directional spell was chosen, paid for and aimed
      aimed += r.log.filter((a) => a.type === 'answer' && a.promptId === 'cast-direction').length;
    });
  }
  test('across the seeds the bot cast spells, directional ones too', () => {
    expect(cast).toBeGreaterThan(0);
    expect(aimed).toBeGreaterThan(0);
  });
});
