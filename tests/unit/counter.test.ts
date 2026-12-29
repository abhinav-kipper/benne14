import { describe, expect, it } from 'vitest';
import { counterAsk, counterDoneNote, waitingAtCounter } from '@/lib/counter';
import type { Order } from '@/lib/orders';

const order = (o: Partial<Order>): Order =>
  ({
    id: 'id-' + (o.token ?? '1'),
    token: '1',
    tokenDay: '2026-12-28',
    type: 'takeaway',
    customerName: 'Harry',
    payMethod: 'cash',
    status: 'awaiting_cash',
    lines: [
      { itemId: 'masala-dosa', name: 'Masala Dosa', qty: 2, unitPrice: 150, lineTotal: 300, mods: [], notes: [] },
    ],
    itemCount: 2,
    subtotal: 300,
    cgst: 7.5,
    sgst: 7.5,
    roundOff: 0,
    total: 315,
    savings: 0,
    createdAt: '2026-12-28T08:00:00.000Z',
    updatedAt: '2026-12-28T08:00:00.000Z',
    paidAt: null,
    readyAt: null,
    ...o,
  }) as Order;

describe('the counter app sees only card and cash orders waiting at the counter', () => {
  it('lists them oldest first, with nothing about dishes, prices or tax', () => {
    const list = waitingAtCounter([
      order({ token: '3', payMethod: 'card', createdAt: '2026-12-28T08:05:00.000Z' }),
      order({ token: '2', createdAt: '2026-12-28T08:01:00.000Z' }),
      order({ token: '4', status: 'new' }), // already paid
      order({ token: '5', status: 'pending_payment', payMethod: 'upi' }), // UPI is Easebuzz's
      order({ token: '6', payMethod: 'upi' }), // a UPI customer who says they paid is not the counter's either
      order({ token: '7', status: 'cancelled' }),
      order({ token: 'T1', test: true }),
    ]);
    expect(list.map((o) => o.token)).toEqual(['2', '3']);
    expect(Object.keys(list[0]).sort()).toEqual(
      ['createdAt', 'customerName', 'id', 'itemCount', 'payMethod', 'token', 'total', 'type'].sort(),
    );
    expect(list[1]).toMatchObject({ payMethod: 'card', total: 315, itemCount: 2 });
  });
});

describe('what the counter app says', () => {
  it('asks with the amount and the way of paying', () => {
    expect(counterAsk({ payMethod: 'cash', total: 420 })).toEqual({
      button: 'Got ₹420 cash',
      sub: 'Tap to confirm and send to the kitchen',
      question: 'Got ₹420 in cash?',
      yes: 'Yes, ₹420 received',
    });
    expect(counterAsk({ payMethod: 'card', total: 180 })).toEqual({
      button: 'Card paid ₹180',
      sub: 'Tap when the machine says approved',
      question: 'Card payment of ₹180 approved?',
      yes: 'Yes, ₹180 approved',
    });
  });

  it("tells the owner's phone what staff did there", () => {
    expect(counterDoneNote(order({ token: '14', total: 420 }), 'paid')).toEqual({
      title: 'Order 14: ₹420 cash confirmed',
      body: 'On the counter app, by staff.',
      tag: 'counter-id-14',
    });
    expect(counterDoneNote(order({ token: '15', total: 180, payMethod: 'card' }), 'paid').title).toBe(
      'Order 15: ₹180 card confirmed',
    );
    expect(counterDoneNote(order({ token: '16', total: 260 }), 'left')).toEqual({
      title: 'Order 16 cancelled: customer left',
      body: '₹260 cash was not paid. On the counter app, by staff.',
      tag: 'counter-id-16',
    });
  });
});
