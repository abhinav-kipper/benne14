import { describe, expect, it } from 'vitest';
import { collectable, rose } from '@/app/board/sound';
import type { Order } from '@/lib/orders';

const o = (id: string, status: Order['status'], given: number[]) =>
  ({
    id,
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
});
