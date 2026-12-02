import { describe, expect, it } from 'vitest';
import { codeStats, offerLine } from '@/lib/codestats';
import type { DiscountCode } from '@/lib/discounts';
import type { Order } from '@/lib/orders';

// An order of `items` rupees of dishes; `off` rupees came off with `code`.
let n = 0;
const order = (day: string, items: number, code: string | null = null, off = 0, o: Partial<Order> = {}): Order =>
  ({
    id: `o${n++}`,
    tokenDay: day,
    status: 'handed_over',
    lines: [{ itemId: 'x', name: 'X', qty: 1, unitPrice: items, lineTotal: items, mods: [], notes: [] }],
    subtotal: items - off,
    savings: off,
    discountCode: code,
    total: items - off,
    refundedAt: null,
    ...o,
  }) as unknown as Order;
const code = (c: Partial<DiscountCode> = {}): DiscountCode => ({
  code: 'OPEN40',
  kind: 'flat',
  value: 40,
  minOrder: 400,
  maxDiscount: null,
  expiresOn: null,
  active: true,
  auto: true,
  ...c,
});

describe('how the discount codes did', () => {
  const orders = [
    order('2026-11-28', 200),
    order('2026-11-28', 420),
    order('2026-11-29', 300),
    order('2026-12-01', 440, 'OPEN40', 40),
    order('2026-12-01', 250),
    order('2026-12-02', 500, 'OPEN40', 40),
    order('2026-12-02', 300, 'TEN', 30),
    order('2026-12-02', 900, 'OPEN40', 40, { refundedAt: '2026-12-02T10:00:00Z' }), // refunded: not counted
    order('2026-12-02', 900, 'OPEN40', 40, { status: 'pending_payment' }), // never paid: not counted
  ];
  const s = codeStats(orders, [code(), code({ code: 'TEN', auto: false })], '2026-11-03', '2026-12-02');

  it('counts paid, unrefunded orders: uses, rupees given, what those orders paid', () => {
    expect(s).toMatchObject({ orders: 7, used: 3, given: 110 });
    expect(s.codes).toEqual([
      { code: 'OPEN40', uses: 2, given: 80, takings: 860, first: '2026-12-01' },
      { code: 'TEN', uses: 1, given: 30, takings: 270, first: '2026-12-02' },
    ]);
  });
  it('compares order size with and without a code, before the discount', () => {
    expect(s.avgWith).toBe(Math.round((440 + 500 + 300) / 3));
    expect(s.avgWithout).toBe(Math.round((200 + 420 + 300 + 250) / 4));
  });
  it('for the kiosk’s offer: orders at its minimum since it was first used, and before', () => {
    expect(s.offer).toEqual({
      code: 'OPEN40',
      minOrder: 400,
      since: '2026-12-01',
      after: { orders: 4, reached: 2, avgOrder: Math.round((440 + 250 + 500 + 300) / 4) },
      before: { orders: 3, reached: 1, avgOrder: Math.round((200 + 420 + 300) / 3) },
    });
  });
  it('says nothing about the offer until an order has had it, and nothing at all with no orders', () => {
    expect(codeStats(orders.slice(0, 3), [code()], 'a', 'b').offer).toBeNull();
    expect(codeStats(orders, [code({ auto: false })], 'a', 'b').offer).toBeNull();
    expect(codeStats([], [code()], 'a', 'b')).toMatchObject({ orders: 0, used: 0, given: 0, avgWith: 0, codes: [] });
  });
  it('the line only compares when both sides have enough orders to mean something', () => {
    expect(offerLine(s.offer!)).toEqual({
      text: '2 of 4 orders reached ₹400 or more',
      accent: 'since OPEN40 went up.',
    });
    const many = {
      ...s.offer!,
      after: { orders: 20, reached: 8, avgOrder: 0 },
      before: { orders: 40, reached: 4, avgOrder: 0 },
    };
    expect(offerLine(many)).toEqual({
      text: 'Orders of ₹400 or more: 40% since OPEN40 went up,',
      accent: '10% before.',
    });
    expect(offerLine({ ...many, minOrder: null }).text).toBe('OPEN40 came off');
  });
});
