import { describe, expect, it } from 'vitest';
import { collectable, news, rose } from '@/app/board/sound';
import { merge, words } from '@/app/board/voice';
import type { Order } from '@/lib/orders';

const o = (id: string, status: Order['status'], given: number[]) =>
  ({
    id,
    token: id === 'a' ? '23' : id === 'b' ? '24' : '25',
    status,
    given,
    lines: [
      { name: 'Masala Dosa', qty: 2 },
      { name: 'Filter Coffee', qty: 1 },
    ],
  }) as unknown as Order;

describe('when the TV chimes', () => {
  it('counts what can be collected: ticked dishes, and the whole order once ready', () => {
    const m = collectable([o('a', 'cooking', [0, 0]), o('b', 'cooking', [2, 0]), o('c', 'ready', [0, 0])]);
    expect(m.has('a')).toBe(false);
    expect(m.get('b')).toBe(1);
    expect(m.get('c')).toBe(3);
  });
  it('a dish ticked and the order turning ready are each news', () => {
    const none = collectable([o('a', 'cooking', [0, 0])]);
    const one = collectable([o('a', 'cooking', [2, 0])]);
    const ready = collectable([o('a', 'ready', [2, 0])]); // the Ready button, with a dish unticked
    expect(rose(none, one)).toBe(true);
    expect(rose(one, ready)).toBe(true);
  });
  it('nothing changing, a tick taken back, and an order handed over are not', () => {
    const one = collectable([o('a', 'cooking', [2, 0]), o('b', 'ready', [0, 0])]);
    expect(rose(one, one)).toBe(false);
    expect(rose(one, collectable([o('a', 'cooking', [0, 0]), o('b', 'ready', [0, 0])]))).toBe(false);
    expect(rose(one, collectable([o('a', 'cooking', [2, 0]), o('b', 'handed_over', [0, 0])]))).toBe(false);
  });
  it('every dish ticked and the order then turning ready is one piece of news, not two', () => {
    const ticked = collectable([o('a', 'cooking', [2, 1])]);
    expect(rose(collectable([o('a', 'cooking', [2, 0])]), ticked)).toBe(true);
    expect(rose(ticked, collectable([o('a', 'ready', [2, 1])]))).toBe(false);
  });
  it('a partly counted dish is not ready yet', () => {
    expect(rose(new Map(), collectable([o('a', 'cooking', [1, 0])]))).toBe(false);
  });
  it('calls out the number of an order wholly ready; a dish ready before the rest is a soft note', () => {
    const before = collectable([o('a', 'cooking', [0, 0]), o('b', 'cooking', [0, 0])]);
    expect(news(before, [o('a', 'ready', [0, 0]), o('b', 'cooking', [2, 0])])).toEqual({ whole: ['23'], part: true });
    expect(news(before, [o('a', 'cooking', [2, 1]), o('b', 'cooking', [0, 0])])).toEqual({
      whole: ['23'],
      part: false,
    });
    expect(news(before, [o('a', 'cooking', [0, 1])])).toEqual({ whole: [], part: true });
    const ready = collectable([o('a', 'ready', [0, 0])]);
    expect(news(ready, [o('a', 'ready', [0, 0])])).toEqual({ whole: [], part: false }); // said once, not again
  });
  it('says the number the short way, the owner’s pick', () => {
    expect(words('23')).toBe('Order 23, ready.');
  });
  it('in a rush, calls waiting their turn merge: each number once, the newest three', () => {
    expect(merge([], ['23'])).toEqual(['23']);
    expect(merge(['23'], ['24', '23'])).toEqual(['24', '23']);
    expect(merge(['21', '22', '23'], ['24', '25'])).toEqual(['23', '24', '25']);
  });
});
