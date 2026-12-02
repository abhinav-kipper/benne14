// How the discount codes did, for the owner's Offers tab: how often each was used, what it gave
// away, and whether orders grew once the kiosk's offer went up. Paid, unrefunded orders only (the
// same counts() rule as takings). "Order size" is the dishes before GST and before the discount,
// which is what a code's minimum is measured against. tests/unit/codestats.test.ts.
import type { DiscountCode } from './discounts';
import { counts, type Order } from './orders';
import { itemTotal } from './pricing';

export interface CodeUse {
  code: string;
  uses: number;
  given: number; // rupees taken off
  takings: number; // what those orders paid
  first: string; // IST day it was first used in the period
}
interface Side {
  orders: number;
  reached: number; // orders at the offer's minimum or more
  avgOrder: number;
}
export interface OfferEffect {
  code: string;
  minOrder: number | null;
  since: string; // the first day an order got it
  after: Side;
  before: Side | null; // the days of the period before `since`; null when there are none with orders
}
export interface CodeStats {
  from: string;
  to: string;
  orders: number;
  used: number; // orders with a discount
  given: number;
  avgWith: number; // order size with a discount, and without
  avgWithout: number;
  codes: CodeUse[]; // most used first; codes since deleted too (orders keep the name)
  offer: OfferEffect | null; // the kiosk's offer, once an order has had it
}

const avg = (os: Order[]) => (os.length ? Math.round(os.reduce((a, o) => a + itemTotal(o), 0) / os.length) : 0);

export function codeStats(all: Order[], codes: DiscountCode[], from: string, to: string): CodeStats {
  const kept = all.filter(counts);
  const withCode = kept.filter((o) => o.savings > 0 && o.discountCode);
  const by = new Map<string, CodeUse>();
  for (const o of withCode) {
    const u = by.get(o.discountCode!) ?? { code: o.discountCode!, uses: 0, given: 0, takings: 0, first: o.tokenDay };
    u.uses++;
    u.given += o.savings;
    u.takings += o.total;
    if (o.tokenDay < u.first) u.first = o.tokenDay;
    by.set(u.code, u);
  }
  const open = codes.find((c) => c.auto);
  const use = open && by.get(open.code);
  let offer: OfferEffect | null = null;
  if (open && use) {
    const min = open.minOrder ?? 0;
    const side = (os: Order[]): Side => ({
      orders: os.length,
      reached: os.filter((o) => itemTotal(o) >= min).length,
      avgOrder: avg(os),
    });
    const earlier = kept.filter((o) => o.tokenDay < use.first);
    offer = {
      code: open.code,
      minOrder: open.minOrder,
      since: use.first,
      after: side(kept.filter((o) => o.tokenDay >= use.first)),
      before: earlier.length ? side(earlier) : null,
    };
  }
  return {
    from,
    to,
    orders: kept.length,
    used: withCode.length,
    given: withCode.reduce((a, o) => a + o.savings, 0),
    avgWith: avg(withCode),
    avgWithout: avg(kept.filter((o) => !(o.savings > 0))),
    codes: [...by.values()].sort((a, b) => b.uses - a.uses || a.code.localeCompare(b.code)),
    offer,
  };
}

const pct = (n: number, of: number) => (of ? Math.round((n * 100) / of) : 0);
// The one line that says whether the kiosk's offer is doing its job. Honest about small numbers:
// with few orders on either side it only counts, it does not compare.
export function offerLine(e: OfferEffect): { text: string; accent: string } {
  const a = e.after;
  if (!e.minOrder) return { text: `${e.code} came off`, accent: `${a.reached} orders.` };
  const big = `₹${e.minOrder} or more`;
  if (!e.before || e.before.orders < 10 || a.orders < 10)
    return { text: `${a.reached} of ${a.orders} orders reached ${big}`, accent: `since ${e.code} went up.` };
  const now = pct(a.reached, a.orders);
  const was = pct(e.before.reached, e.before.orders);
  return {
    text: `Orders of ${big}: ${now}% since ${e.code} went up,`,
    accent: `${was}% before.`,
  };
}
