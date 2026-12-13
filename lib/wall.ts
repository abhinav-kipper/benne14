// What the TV on the wall is told about an order: only what it shows. The TV has no keyboard for a
// PIN, so its list is open to anyone, and an order's id is what lets a customer's phone open the
// bill, cancel an unpaid order or put a number on it. So the wall's list carries no real id, no
// prices and no payment details: the number, the name, how far along it is, and the dishes' names
// (which the TV reads out for a part-ready order).
import { createHash } from 'node:crypto';
import type { Order } from './orders';

// A stand-in for the id: the same order always gets the same one (the TV keys its tickets and its
// animations on it), and the real id cannot be worked back from it.
export const wallId = (id: string) => 'w' + createHash('sha256').update(`wall|${id}`).digest('hex').slice(0, 20);

export function wallOrder(o: Order): Order {
  return {
    id: wallId(o.id),
    token: o.token,
    tokenDay: o.tokenDay,
    type: o.type,
    customerName: o.customerName,
    payMethod: 'upi', // not shown, and not the wall's to know
    status: o.status,
    lines: o.lines.map((l) => ({
      itemId: l.itemId,
      name: l.name,
      qty: l.qty,
      unitPrice: 0,
      lineTotal: 0,
      mods: [],
      notes: [],
    })),
    itemCount: o.itemCount,
    subtotal: 0,
    cgst: 0,
    sgst: 0,
    roundOff: 0,
    total: 0,
    savings: 0,
    given: o.given,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    paidAt: o.paidAt,
    readyAt: o.readyAt,
    ...(o.test ? { test: true } : {}),
  };
}
