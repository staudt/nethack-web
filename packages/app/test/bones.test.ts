// m31: the bones headstone's epitaph is a message worded by the reader's catalog, as the
// tombstone words the death (ref: src/end.c really_done() make_grave(); src/topten.c
// formatkiller()).
import { deathMsg, messagesEn } from '@nh/content';
import { translate } from '@nh/ui';
import { describe, expect, test } from 'vitest';

const t = (key: string, params?: Record<string, string>): string =>
  translate({ en: messagesEn }, 'en', key, params);

/** "You read: ..." for a headstone made as bones.ts makes it. */
const reading = (killer: string, how: Parameters<typeof deathMsg>[1]): string =>
  t('engr.you_read_msg', {
    text: JSON.stringify({
      key: 'bones.grave',
      params: { name: '=Brunhilde', killer: JSON.stringify(deathMsg(killer, how)) },
    }),
  });

describe('m31 bones epitaph', () => {
  test('the headstone reads her name and her death', () => {
    expect(reading('@nh:jackal', 'died')).toBe('You read: "Brunhilde, killed by a jackal".');
    expect(reading('@nh:cockatrice', 'stoning')).toBe(
      'You read: "Brunhilde, petrified by a cockatrice".',
    );
    expect(reading('=@nh:medusa', 'died')).toBe('You read: "Brunhilde, killed by Medusa".');
    expect(reading('@killer.touching_artifact|=Stormbringer', 'died')).toBe(
      'You read: "Brunhilde, killed by touching Stormbringer".',
    );
  });

  test('her ghost and her risen self as killers', () => {
    expect(reading('@killer.ghost_of|=Brunhilde', 'died')).toBe(
      'You read: "Brunhilde, killed by the ghost of Brunhilde".',
    );
    const risen = `@killer.ebones_of|${JSON.stringify({
      key: 'bones.mon_of',
      params: { mon: '@nh:human_zombie', name: '=Brunhilde' },
    })}`;
    expect(reading(risen, 'died')).toBe(
      'You read: "Brunhilde, killed by a human zombie of Brunhilde".',
    );
  });

  test('m32: a named monster as the killer: "killed by a newt called Fred"', () => {
    const called = `@killer.called|${JSON.stringify({
      key: 'bones.mon_called',
      params: { mon: '@nh:newt', name: '=Fred' },
    })}`;
    expect(reading(called, 'died')).toBe('You read: "Brunhilde, killed by a newt called Fred".');
  });

  test('the familiar level', () => {
    expect(t('bones.familiar.place', { looks: '@bones.familiar.looks' })).toBe(
      'This place looks familiar...',
    );
    expect(t('bones.familiar.halu_conan', { looks: '@bones.familiar.seems' })).toBe(
      "Gee, this seems like uncle Conan's place...",
    );
    expect(t('bones.familiar.deja_vu', { looks: '@bones.familiar.looks' })).toBe(
      'You have a sense of deja vu.',
    );
  });

  test('the rising message', () => {
    expect(t('bones.body_rises', { mon: '@nh:human_zombie' })).toBe(
      'Your body rises from the dead as a human zombie...',
    );
    expect(t('bones.revenant_persists', { mon: '@nh:green_slime' })).toBe(
      'Your revenant persists as a green slime...',
    );
  });

  test("the overview's resting places, a risen hero's victim included", () => {
    const line = (key: string, killer: string, who?: string): string =>
      translate({ en: messagesEn }, 'en', key, {
        ...(who !== undefined ? { who } : {}),
        how: deathMsg(killer, 'died'),
      });
    expect(t('overview.resting')).toBe('      Final resting place for');
    expect(line('overview.resting.you', '@nh:soldier_ant')).toBe(
      '         you, killed by a soldier ant,',
    );
    expect(
      line('overview.resting.who', '@killer.ghost_of|=Brunhilde', '=Sigrid-Val-Hum-Fem-Neu'),
    ).toBe('         Sigrid-Val-Hum-Fem-Neu, killed by the ghost of Brunhilde,');
    const risen = `@killer.ebones_of|${JSON.stringify({
      key: 'bones.mon_of',
      params: { mon: '@nh:human_zombie', name: '=Brunhilde' },
    })}`;
    expect(line('overview.resting.who_last', risen, '=Sigrid-Val-Hum-Fem-Neu')).toBe(
      '         Sigrid-Val-Hum-Fem-Neu, killed by a human zombie of Brunhilde.',
    );
  });

  test('a bow from bones picked up again', () => {
    expect(
      translate({ en: messagesEn }, 'en', 'bones.adjust', {
        item: { key: 'nh:bow' },
      }),
    ).toBe('You make adjustments to the bow to suit your right hand.');
  });
});
