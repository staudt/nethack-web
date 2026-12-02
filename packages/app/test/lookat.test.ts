// m32 step 2: the far look's message, as content's lookat.ts builds it, worded by the ui's
// translate() within its nesting limit. ref: src/pager.c look_at_monster()
import { messagesEn } from '@nh/content';
import { translate } from '@nh/ui';
import { describe, expect, test } from 'vitest';

describe('m32 far look wording', () => {
  test("the far look's deepest line renders through the ui's translate (MAX_DEPTH)", () => {
    const m = {
      key: 'look.mon',
      params: {
        what: {
          key: 'look.tail',
          params: {
            mon: {
              key: 'look.tame',
              params: {
                mon: {
                  key: 'look.invisible',
                  params: {
                    mon: {
                      key: 'mon.saddled',
                      params: {
                        mon: { key: 'look.called', params: { mon: '@nh:pony', name: '=Fred' } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        hold: '',
        move: { key: 'look.asleep' },
        leash: { key: 'look.leashed' },
        trap: { key: 'look.trapped', params: { trap: '@nh:bear_trap' } },
        hidden: '',
        region: { key: 'look.in_poison' },
        seen: {
          key: 'look.seen',
          params: {
            s0: '@look.how.normal',
            s1: { key: 'look.seen_more', params: { how: '@look.how.telepathy' } },
            s2: '',
            s3: '',
            s4: '',
            s5: '',
            s6: '',
          },
        },
      },
    };
    expect(translate({ en: messagesEn }, 'en', m.key, m.params)).toBe(
      'tail of a tame invisible saddled pony called Fred, asleep, leashed to you, trapped in a ' +
        'bear trap, in a cloud of poison gas [seen: normal vision, telepathy]',
    );
  });
});
