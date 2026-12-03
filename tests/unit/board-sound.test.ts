import { describe, expect, it } from 'vitest';
import { collectable, ringAt, rose } from '@/app/board/sound';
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
  it('counts what can be collected: plates given, and the whole order once ready', () => {
    const m = collectable([o('a', 'cooking', [0, 0]), o('b', 'cooking', [2, 0]), o('c', 'ready', [0, 0])]);
    expect(m.has('a')).toBe(false);
    expect(m.get('b')).toBe(2);
    expect(m.get('c')).toBe(4);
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
  it('each plate given is news: 1 of 2 dosas, then the second', () => {
    const one = collectable([o('a', 'cooking', [1, 0])]);
    const two = collectable([o('a', 'cooking', [2, 0])]);
    expect(rose(new Map(), one)).toBe(true);
    expect(rose(one, two)).toBe(true);
    expect(rose(two, one)).toBe(false); // a line taken back is not
    // the whole order ready always counts for more than any number of plates
    expect(rose(collectable([o('a', 'cooking', [2, 0])]), collectable([o('a', 'ready', [0, 0])]))).toBe(true);
  });
  it('rings at once, waits its turn behind one that is ringing, and never queues a third', () => {
    expect(ringAt(10, 0)).toBe(10); // quiet: now
    expect(ringAt(10, 11.2)).toBe(11.2); // one ringing: straight after it
    expect(ringAt(10, 12.9)).toBe(null); // one ringing and one waiting: that is enough
    expect(ringAt(13, 12.9)).toBe(13); // all faded
  });
});
