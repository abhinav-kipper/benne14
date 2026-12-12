import { describe, expect, it } from 'vitest';
import type { Order } from '@/lib/orders';
import { isPartReady, parts } from '@/lib/orders';
import { wallId, wallOrder } from '@/lib/wall';

const order: Order = {
  id: 'dec615db-9dca-42b9-a2b9-402faed5b74f',
  token: '24',
  tokenDay: '2026-12-12',
  type: 'dine_in',
  customerName: 'Asha',
  payMethod: 'cash',
  status: 'cooking',
  lines: [
    {
      itemId: 'masala-dosa',
      name: 'Masala Dosa',
      qty: 2,
      unitPrice: 219,
      lineTotal: 438,
      mods: [{ id: 'extra-butter', label: 'Extra butter', price: 20 }] as unknown as Order['lines'][number]['mods'],
      notes: [{ id: 'less-spicy', label: 'Less spicy' }],
    },
    { itemId: 'filter-coffee', name: 'Filter Coffee', qty: 1, unitPrice: 49, lineTotal: 49, mods: [], notes: [] },
  ],
  itemCount: 3,
  subtotal: 463.81,
  cgst: 11.6,
  sgst: 11.6,
  roundOff: -0.01,
  total: 487,
  savings: 40,
  discountCode: 'BENNE400',
  payGateway: 'instacollect',
  payRef: 'E2612X',
  given: [1, 0],
  createdAt: '2026-12-12T12:08:27.222Z',
  updatedAt: '2026-12-12T12:15:09.683Z',
  paidAt: '2026-12-12T12:10:52.650Z',
  invoiceNo: 'B14/26-27/000239',
  readyAt: null,
  refundedAt: null,
  refundReason: null,
  refundAmount: null,
};

describe('what the TV on the wall is told about an order', () => {
  const w = wallOrder(order);

  it('never carries the real id, an amount, a payment detail or an invoice number', () => {
    const text = JSON.stringify(w);
    for (const secret of [order.id, '487', '463.81', '219', '438', 'BENNE400', 'instacollect', 'E2612X', 'B14/26-27'])
      expect(text, secret).not.toContain(secret);
    expect(text).not.toContain('Extra butter');
    expect(text).not.toContain('Less spicy');
    expect(text).not.toContain('"cash"');
    expect(w.total).toBe(0);
    expect(w.savings).toBe(0);
    expect(w.id).not.toBe(order.id);
  });

  it('keeps everything the wall shows: number, name, type, how far along, the dishes and what is ready', () => {
    expect(w).toMatchObject({
      token: '24',
      tokenDay: '2026-12-12',
      type: 'dine_in',
      customerName: 'Asha',
      status: 'cooking',
      itemCount: 3,
      paidAt: order.paidAt,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      readyAt: null,
    });
    expect(isPartReady(w)).toBe(isPartReady(order));
    expect(parts(w)).toEqual(parts(order));
  });

  it('gives the same order the same stand-in id every time, and different orders different ones', () => {
    expect(wallId(order.id)).toBe(wallId(order.id));
    expect(wallId(order.id)).toBe(w.id);
    expect(wallId('00000000-0000-4000-8000-000000000001')).not.toBe(w.id);
    expect(w.id).toMatch(/^w[a-f0-9]{20}$/);
  });

  it('marks a test run’s order, and leaves a real one unmarked', () => {
    expect('test' in w).toBe(false);
    expect(wallOrder({ ...order, test: true }).test).toBe(true);
  });
});
