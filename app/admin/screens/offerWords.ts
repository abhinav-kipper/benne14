// The Offers page's sentences about a code, in the owner's words. (The kiosk's own wording for a
// code is describeCode in lib/discounts.ts; this is only what the owner reads.)
import type { OfferEffect } from '@/lib/codestats';
import type { DiscountCode } from '@/lib/discounts';
import type { Headline } from '@/lib/reports';

// What a code does: "₹40 off when dishes reach ₹400 before GST", "10% off, up to ₹50".
export function codeWords(c: Pick<DiscountCode, 'kind' | 'value' | 'minOrder' | 'maxDiscount'>): string {
  const off = c.kind === 'percent' ? `${c.value}% off` : `₹${c.value} off`;
  const cap = c.kind === 'percent' && c.maxDiscount ? `, up to ₹${c.maxDiscount}` : '';
  // the minimum counts dishes before GST: a bill a little over it (GST, packaging) can still be under
  const min = c.minOrder ? ` when dishes reach ₹${c.minOrder} before GST` : '';
  return off + cap + min;
}

const pct = (n: number, of: number) => (of ? Math.round((n * 100) / of) : 0);
// Whether the kiosk's offer is pulling orders up to its minimum. "Since" is the first day (in the
// 30 days) an order got the code: the page does not know the day it went on the kiosk. With few orders on either side it
// only counts; it compares once both have ten.
export function offerWords(e: OfferEffect): Headline {
  const a = e.after;
  if (!e.minOrder) return { text: `${e.code} came off`, accent: `${a.reached} orders.` };
  if (!e.before || e.before.orders < 10 || a.orders < 10)
    return {
      text: `${a.reached} of ${a.orders} orders reached ₹${e.minOrder}`,
      accent: `since the first order with ${e.code}.`,
    };
  return {
    text: `${pct(a.reached, a.orders)}% of orders reach ₹${e.minOrder} since the first order with ${e.code}.`,
    accent: `Before, ${pct(e.before.reached, e.before.orders)}% did.`,
  };
}
