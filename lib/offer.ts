// The open offer: one discount code the owner marks "show on the kiosk and apply by itself". It comes
// off an order with nothing typed once the order reaches the code's minimum; until then the kiosk
// says how much more it takes. Pure helpers, used by the server (which decides) and the kiosk (which
// shows what the server will charge) so the two can never disagree. tests/unit/offer.test.ts.
import { discountFor, usable, type DiscountCode, type DiscountRule } from './discounts';
import type { Catalog } from './menu';
import { hasDeal, priceOrder, type CartLine, type PricedOrder } from './pricing';

export const ruleOf = (c: DiscountCode): DiscountRule => ({
  code: c.code,
  kind: c.kind,
  value: c.value,
  minOrder: c.minOrder,
  maxDiscount: c.maxDiscount,
});

// The offer as a screen was told it. Anything that is not a whole rule is no offer: an answer from
// an older server, or a mangled one, must never put half a card on the kiosk.
export function asRule(v: unknown): DiscountRule | null {
  const r = v as Partial<DiscountRule> | null;
  const whole = (n: unknown) => n == null || (Number.isInteger(n) && (n as number) > 0);
  const ok =
    !!r &&
    typeof r === 'object' &&
    typeof r.code === 'string' &&
    (r.kind === 'percent' || r.kind === 'flat') &&
    Number.isInteger(r.value) &&
    r.value! > 0 &&
    whole(r.minOrder) &&
    whole(r.maxDiscount);
  return ok ? (r as DiscountRule) : null;
}

// Today's open offer, if there is one: the code marked for it, while it is switched on and not past its last day.
export function openOffer(codes: DiscountCode[], today: string): DiscountRule | null {
  const c = codes.find((x) => x.auto && usable(x, today));
  return c ? ruleOf(c) : null;
}

// Which rule an order gets, of a code the customer typed and the open offer: whichever takes more
// off this item total (whole rupees, before GST), and the typed one when they take the same. Never
// both. When neither takes anything off, the typed code is still the rule, so the bill can say how
// far the order is from its minimum.
export function pickRule(
  gross: number,
  typed: DiscountRule | null,
  open: DiscountRule | null,
): { rule: DiscountRule | null; from: 'typed' | 'open' | null; amount: number } {
  const t = typed ? discountFor(gross, typed).amount : 0;
  const o = open ? discountFor(gross, open).amount : 0;
  if (typed && t > 0 && t >= o) return { rule: typed, from: 'typed', amount: t };
  if (open && o > 0) return { rule: open, from: 'open', amount: o };
  return { rule: typed, from: null, amount: 0 };
}

// An order priced with whichever of the two rules it gets. `from` says which one gave the discount.
// `combos`: the order has a combo or deal in it, so it gets neither (lib/pricing.ts).
export function priceWithOffers(
  cart: CartLine[],
  cat: Catalog,
  typed: DiscountRule | null,
  open: DiscountRule | null,
  type?: 'dine_in' | 'takeaway' | null,
): { priced: PricedOrder; from: 'typed' | 'open' | null; gross: number; combos: boolean } {
  const plain = priceOrder(cart, cat, null, type);
  const gross = plain.lines.reduce((a, l) => a + l.lineTotal, 0);
  const combos = hasDeal(plain.lines, cat);
  if (combos) return { priced: plain, from: null, gross, combos };
  const pick = pickRule(gross, typed, open);
  return { priced: pick.rule ? priceOrder(cart, cat, pick.rule, type) : plain, from: pick.from, gross, combos };
}

// The popup the moment an order reaches the open offer (app/kiosk/screens/OfferCheer.tsx): the offer
// goes on by itself, and this tells the customer so, with what the order was and is now.
export function cheerWords(offer: DiscountRule, off: number) {
  return {
    head: `₹${off} off`,
    sub: 'applied to your dishes', // before GST: the bill drops a little more, as GST is on less
    why: offer.minOrder
      ? `Your order is over ₹${offer.minOrder}, so it is already on your bill.`
      : 'Today’s offer is already on your bill.',
  };
}

// What the offer's card says for this item total. `short`: rupees still to add (0 once reached).
// `off`: rupees it takes off now. The coupon carries the offer itself ("₹30 OFF", "10% OFF").
export function offerWords(gross: number, offer: DiscountRule) {
  const { amount, short } = discountFor(gross, offer);
  const gives = offer.kind === 'percent' ? `${offer.value}%` : `₹${offer.value}`;
  const won = short === 0 && amount > 0;
  return {
    short,
    off: amount,
    won,
    coupon: gives,
    amt: won ? `₹${amount} off` : `₹${short} more`,
    txt: won ? 'is off your bill. Nicely done.' : `and ${gives} comes off your bill`,
    // the menu's cart bar, in one short line: what is left to add, then that it is on the bill
    bar: won ? `₹${amount} off is on your bill` : `₹${short} more and ${gives} comes off`,
    // how far along the road the host stands: a little in from the start, and short of the coupon until it is reached
    at: won ? 1 : Math.max(0.08, Math.min(0.86, offer.minOrder ? gross / offer.minOrder : 0)),
  };
}
