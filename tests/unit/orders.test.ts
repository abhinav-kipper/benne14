import { describe, expect, it } from 'vitest';
import {
  allGiven,
  cleanName,
  formatToken,
  givenOf,
  isPartReady,
  nextGiven,
  partLabel,
  tickAgainst,
  istDay,
  parts,
  billShare,
  counterNote,
  AUTO_COLLECT_MIN,
  dueForCollection,
  waitedMs,
  unticked,
  plainToken,
  readySince,
  tickProblem,
  type Order,
} from '@/lib/orders';

describe('kitchen ticks', () => {
  const order = (given: unknown, status: Order['status'] = 'cooking') =>
    ({ token: '7', status, lines: [{ qty: 3 }, { qty: 1 }], given }) as unknown as Order;
  it('reads one whole number per line, whatever was stored', () => {
    expect(givenOf(order(undefined))).toEqual([0, 0]);
    expect(givenOf(order([2]))).toEqual([2, 0]);
    expect(givenOf(order([9, -4, 5]))).toEqual([3, 0]); // never more than ordered, never below zero
    expect(givenOf(order(['x', 1.7]))).toEqual([0, 1]);
  });
  it('knows when the whole order has gone out', () => {
    expect(allGiven(order([3, 0]))).toBe(false);
    expect(allGiven(order([3, 1]))).toBe(true);
  });
  it('an order sent back from ready loses its ticks only when every dish was ticked', () => {
    const at = (given: number[], status: Order['status']) => ({ ...order(given), status }) as Order;
    expect(unticked(at([3, 1], 'ready'), 'cooking')).toBe(true);
    expect(unticked(at([3, 0], 'ready'), 'cooking')).toBe(false);
    expect(unticked(at([3, 1], 'ready'), 'handed_over')).toBe(false);
    expect(unticked(at([3, 1], 'cooking'), 'ready')).toBe(false);
  });
  it('picks the ready orders left on the counter too long, and nothing else', () => {
    const now = Date.parse('2026-11-28T10:20:00Z');
    const at = (status: Order['status'], readyAt: string | null) => ({ status, readyAt });
    const MIN15 = 15 * 60_000;
    const list = [
      at('ready', '2026-11-28T10:04:59Z'), // 15 min and a second
      at('ready', '2026-11-28T10:05:01Z'), // a second short
      at('cooking', '2026-11-28T09:00:00Z'), // part ready or not, still being made
      at('ready', null),
      at('handed_over', '2026-11-28T09:00:00Z'),
    ];
    expect(dueForCollection(list, now, MIN15)).toEqual([list[0]]);
    expect(AUTO_COLLECT_MIN).toBe(15);
  });
  it('knows how long a collected order sat ready', () => {
    expect(waitedMs({ readyAt: '2026-11-28T10:00:00Z', updatedAt: '2026-11-28T10:15:02Z' })).toBe(902_000);
    expect(waitedMs({ readyAt: null, updatedAt: '2026-11-28T10:15:02Z' })).toBe(0);
    expect(waitedMs({ readyAt: '2026-11-28T10:00:00Z', updatedAt: '2026-11-28T09:59:00Z' })).toBe(0);
  });
  it('tells the owner which payment is waiting for them', () => {
    const card = counterNote({ id: 'abc', payMethod: 'card', total: 313, itemCount: 2 });
    expect(card.title).toBe('Card ₹313 to confirm');
    expect(card.body).toContain('2 items waiting at the counter');
    expect(card.tag).toBe('pay-abc');
    expect(counterNote({ id: 'x', payMethod: 'cash', total: 89, itemCount: 1 }).body).toContain('1 item waiting');
    expect(counterNote({ id: 'x', payMethod: 'upi', total: 89, itemCount: 1 }).body).toContain('soundbox');
  });
  it('makes the bill link and a WhatsApp message carrying it, with no number chosen', () => {
    const b = billShare(
      { id: '14d27fd0-9e5f-4617-aacb-e2a0bea545e8', token: '28', total: 177 },
      'https://shop.example/',
    );
    expect(b.link).toBe('https://shop.example/r/14d27fd0-9e5f-4617-aacb-e2a0bea545e8');
    expect(b.text).toBe(`Your bill from Benne 14: order 28, ₹177. ${b.link}`);
    expect(b.whatsapp.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(b.whatsapp.split('text=')[1])).toBe(b.text);
  });
  it('splits an order into what can be collected and what is coming', () => {
    const o = (given: unknown, status: Order['status'] = 'cooking') =>
      ({
        status,
        lines: [
          { qty: 5, name: 'Masala Dosa' },
          { qty: 2, name: 'Medu Vada' },
        ],
        given,
        readyAt: '2026-11-28T10:05:00Z',
        updatedAt: '2026-11-28T10:07:00Z',
      }) as unknown as Order;
    expect(parts(o([5, 0]))).toEqual({
      ready: [{ qty: 5, name: 'Masala Dosa', given: 5 }],
      coming: [{ qty: 2, name: 'Medu Vada', given: 0 }],
      given: 5,
      total: 7,
    });
    // plates go out one at a time: 2 of 5 dosas given can be collected, and are counted exactly
    expect(parts(o([2, 0]))).toEqual({
      ready: [{ qty: 5, name: 'Masala Dosa', given: 2 }],
      coming: [{ qty: 2, name: 'Medu Vada', given: 0 }],
      given: 2,
      total: 7,
    });
    expect(parts(o([2, 1])).given).toBe(3);
    expect(parts(o([9, -1, 4]))).toMatchObject({ given: 5, total: 7 }); // never more than ordered, never less than none
    expect(parts(o(null))).toMatchObject({ ready: [], given: 0, total: 7 });
    expect(partLabel({ qty: 5, name: 'Masala Dosa', given: 2 })).toBe('2 of 5 Masala Dosa');
    expect(partLabel({ qty: 5, name: 'Masala Dosa', given: 5 })).toBe('5 × Masala Dosa');
    expect(partLabel({ qty: 5, name: 'Masala Dosa', given: 0 })).toBe('5 × Masala Dosa');
    // a tap gives one more plate; a tap on a finished line takes the whole line back
    expect([0, 1, 4, 5, 7].map((g) => nextGiven(g, 5))).toEqual([1, 2, 5, 0, 0]);
    expect(nextGiven(0, 1)).toBe(1);
    // a tap says what it started from: behind another screen is refused, a repeat changes nothing
    expect(tickAgainst(o([2, 0]), 0, 3, 2)).toBe('go');
    expect(tickAgainst(o([3, 0]), 0, 3, 2)).toBe('same');
    expect(tickAgainst(o([4, 0]), 0, 3, 2)).toBe('stale');
    expect(tickAgainst(o([4, 0]), 0, 3)).toBe('go'); // a screen that says nothing is taken at its word
    expect(isPartReady(o([5, 0]))).toBe(true);
    expect(isPartReady(o([5, 0], 'new'))).toBe(true);
    expect(isPartReady(o([0, 0]))).toBe(false);
    expect(isPartReady(o([4, 1]))).toBe(true);
    expect(isPartReady(o([1, 0]))).toBe(true);
    expect(isPartReady(o([5, 2], 'ready'))).toBe(false); // ready is ready, not part ready
    expect(isPartReady(o([5, 0], 'handed_over'))).toBe(false);
    // what the TV sorts by: when it became ready, or for a part-ready order its last tick
    expect(readySince(o([5, 2], 'ready'))).toBe('2026-11-28T10:05:00Z');
    expect(readySince(o([5, 0]))).toBe('2026-11-28T10:07:00Z');
  });
  it('refuses a tick that makes no sense', () => {
    expect(tickProblem(order([]), 0, 3)).toBeNull();
    expect(tickProblem(order([], 'new'), 1, 1)).toBeNull();
    expect(tickProblem(order([]), 0, 4)?.status).toBe(400);
    expect(tickProblem(order([]), 2, 1)?.status).toBe(400);
    expect(tickProblem(order([]), 0, 1.5)?.status).toBe(400);
    expect(tickProblem(order([], 'ready'), 0, 1)?.status).toBe(409);
    expect(tickProblem(order([], 'awaiting_cash'), 0, 1)?.status).toBe(409);
  });
});

describe('order numbers', () => {
  it('are plain numbers', () => {
    expect(formatToken(7)).toBe('7');
    expect(formatToken(142)).toBe('142');
  });

  it('show old "A-042" tokens as plain numbers', () => {
    expect(plainToken('A-042')).toBe('42');
    expect(plainToken('A-100')).toBe('100');
    expect(plainToken('A-000')).toBe('0');
    expect(plainToken('42')).toBe('42');
  });
});

describe('the shop day (IST)', () => {
  it('turns over at midnight in India, not UTC', () => {
    expect(istDay(new Date('2026-11-12T18:29:59Z'))).toBe('2026-11-12'); // 23:59:59 IST
    expect(istDay(new Date('2026-11-12T18:30:00Z'))).toBe('2026-11-13'); // 00:00 IST: numbers restart at 1
    expect(istDay(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
  });
});

describe('customer names', () => {
  it('keeps names short and printable', () => {
    expect(cleanName('  Rahul  ')).toBe('Rahul');
    expect(cleanName('Ra\u0000hul\u202e')).toBe('Rahul'); // control and direction-override characters
    expect(cleanName('Anna   Maria')).toBe('Anna Maria');
    expect(cleanName('x'.repeat(40))).toHaveLength(24);
    expect(cleanName('   ')).toBeNull();
    expect(cleanName(42)).toBeNull();
    expect(cleanName('राहुल')).toBe('राहुल'); // any script is fine
  });
});
