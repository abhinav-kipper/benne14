import { describe, expect, it } from 'vitest';
import { hold, HOLD_MS, type Held } from '@/app/board/hold';
import type { Order } from '@/lib/orders';

const o = (given: number[], status: Order['status'] = 'cooking', id = 'a') =>
  ({
    id,
    status,
    given,
    lines: [
      { name: 'Masala Dosa', qty: 5 },
      { name: 'Filter Coffee', qty: 2 },
    ],
  }) as unknown as Order;
const shown = (m: Map<string, Held>, id = 'a') => `${m.get(id)!.shown.status}:${(m.get(id)!.shown.given ?? []).join()}`;

describe('the TV waits before it says there is more to collect', () => {
  it('shows what is already there when it starts, with no wait', () => {
    expect(shown(hold(null, [o([2, 0])], 0))).toBe('cooking:2,0');
    expect(shown(hold(null, [o([5, 2], 'ready')], 0))).toBe('ready:5,2');
  });
  it('holds a plate back for the wait, then shows it', () => {
    let m = hold(null, [o([0, 0])], 0);
    m = hold(m, [o([1, 0])], 1000);
    expect(shown(m)).toBe('cooking:0,0');
    m = hold(m, [o([1, 0])], 1000 + HOLD_MS - 1);
    expect(shown(m)).toBe('cooking:0,0');
    m = hold(m, [o([1, 0])], 1000 + HOLD_MS);
    expect(shown(m)).toBe('cooking:1,0');
    expect(m.get('a')!.since).toBeUndefined();
  });
  it('plates given one after another within the wait arrive together, counted from the first', () => {
    let m = hold(null, [o([0, 0])], 0);
    m = hold(m, [o([1, 0])], 1000);
    m = hold(m, [o([2, 0])], 3000);
    m = hold(m, [o([3, 1])], 6000);
    expect(shown(m)).toBe('cooking:0,0');
    m = hold(m, [o([3, 1])], 1000 + HOLD_MS);
    expect(shown(m)).toBe('cooking:3,1'); // exactly what the kitchen gave, never a count in between
    m = hold(m, [o([4, 1])], 9000);
    expect(shown(m)).toBe('cooking:3,1'); // the next plate starts a wait of its own
    m = hold(m, [o([4, 1])], 9000 + HOLD_MS);
    expect(shown(m)).toBe('cooking:4,1');
  });
  it('the whole order turning ready waits too', () => {
    let m = hold(null, [o([4, 2])], 0);
    m = hold(m, [o([5, 2], 'ready')], 1000);
    expect(shown(m)).toBe('cooking:4,2');
    m = hold(m, [o([5, 2], 'ready')], 1000 + HOLD_MS);
    expect(shown(m)).toBe('ready:5,2');
  });
  it('anything that takes away shows at once, and a mistake undone within the wait is never shown', () => {
    let m = hold(null, [o([2, 0])], 0);
    m = hold(m, [o([0, 0])], 1000); // the line taken back
    expect(shown(m)).toBe('cooking:0,0');
    m = hold(m, [o([0, 0], 'ready')], 2000); // Ready by mistake
    expect(shown(m)).toBe('cooking:0,0');
    m = hold(m, [o([0, 0])], 4000); // "marked ready by mistake"
    expect(shown(m)).toBe('cooking:0,0');
    m = hold(m, [o([0, 0])], 2000 + HOLD_MS); // the wait runs out: there is nothing to announce
    expect(shown(m)).toBe('cooking:0,0');
    m = hold(m, [o([0, 0], 'ready')], 20_000);
    m = hold(m, [o([0, 0], 'ready')], 20_000 + HOLD_MS);
    m = hold(m, [o([0, 0], 'handed_over')], 30_000); // collected: off the Ready side at once
    expect(shown(m)).toBe('handed_over:0,0');
  });
  it('an order it has not seen before, already with plates given, waits like any other news', () => {
    let m = hold(null, [], 0);
    m = hold(m, [o([2, 0])], 1000);
    expect(shown(m)).toBe('cooking:');
    m = hold(m, [o([2, 0], 'cooking'), o([0, 0], 'new', 'b')], 1000 + HOLD_MS);
    expect(shown(m)).toBe('cooking:2,0');
    expect(shown(m, 'b')).toBe('new:0,0');
    expect(hold(m, [], 99_000).size).toBe(0); // orders that left the list are forgotten
  });
});
