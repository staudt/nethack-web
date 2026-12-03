import type { ViewCell } from '@nh/core';
import { expect, test } from 'vitest';
import { hideLayers, monsterLayer, objectLayer, type MapLayer } from '../src/index';

test('objectLayer returns the top object id, or null', () => {
  expect(objectLayer({ g: 'nh:floor', v: true, o: 'nh:dagger' })).toBe('nh:dagger');
  expect(objectLayer({ g: 'nh:floor', v: false })).toBeNull();
});

test('monsterLayer shows a remembered monster out of view and a marker on any cell', () => {
  expect(monsterLayer({ g: 'nh:floor', v: false, m: 'nh:newt' })).toBe('nh:newt');
  expect(monsterLayer({ g: 'nh:floor', v: false })).toBeNull();
  expect(monsterLayer({ g: 'nh:floor', v: true })).toBeNull();
  // core sets `m` on a cell in view only for a marker (the remembered-unseen `I`)
  expect(monsterLayer({ g: 'nh:floor', v: true, m: 'nh:remembered_unseen' })).toBe(
    'nh:remembered_unseen',
  );
});

test('objectLayer draws an object over a seen trap, and the trap over terrain', () => {
  expect(objectLayer({ g: 'nh:floor', v: true, o: 'nh:dagger', t: 'nh:bear_trap' })).toBe(
    'nh:dagger',
  );
  expect(objectLayer({ g: 'nh:floor', v: false, t: 'nh:bear_trap' })).toBe('nh:bear_trap');
});

test('objectLayer draws an overlay (a gas cloud) over objects, traps and terrain', () => {
  expect(
    objectLayer({ g: 'nh:floor', v: true, o: 'nh:dagger', t: 'nh:bear_trap', r: 'nh:gas_cloud' }),
  ).toBe('nh:gas_cloud');
  // an overlay on a cell she has never mapped
  expect(objectLayer({ g: null, v: true, r: 'nh:gas_cloud' })).toBe('nh:gas_cloud');
});

test('hideLayers (m33 #terrain): a hidden object shows the trap, a hidden trap the terrain', () => {
  const c: ViewCell = {
    g: 'nh:floor',
    v: true,
    m: 'nh:remembered_unseen',
    o: 'nh:dagger',
    t: 'nh:bear_trap',
    r: 'nh:gas_cloud',
  };
  const hide = (...l: MapLayer[]) => hideLayers(c, new Set(l));
  // known map without monsters, objects and traps: the bare terrain
  const bare = hide('entities', 'm', 'o', 't', 'r');
  expect(bare).toEqual({ g: 'nh:floor', v: true });
  expect(objectLayer(bare)).toBeNull();
  // without monsters and objects: the trap and the cloud stay
  const traps = hide('entities', 'm', 'o');
  expect(monsterLayer(traps)).toBeNull();
  expect(traps).toEqual({ g: 'nh:floor', v: true, t: 'nh:bear_trap', r: 'nh:gas_cloud' });
  expect(objectLayer(hide('entities', 'm', 'o', 'r'))).toBe('nh:bear_trap');
  // without monsters: the object again
  expect(objectLayer(hide('entities', 'm', 'r'))).toBe('nh:dagger');
  // nothing hidden: the same cell
  expect(hideLayers(c, new Set())).toBe(c);
});
