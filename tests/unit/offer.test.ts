import { describe, expect, it } from 'vitest';
import type { DiscountCode, DiscountRule } from '@/lib/discounts';
import { BASE_CATALOG, isDeal, mergeCatalog } from '@/lib/menu';
import { asRule, cheerWords, offerWords, openOffer, pickRule, priceWithOffers, ruleOf } from '@/lib/offer';
import { billFor, hasDeal, priceOrder, type CartLine } from '@/lib/pricing';

const rule = (o: Partial<DiscountRule> = {}): DiscountRule => ({
  code: 'OPEN30',
  kind: 'flat',
  value: 30,
  minOrder: 250,
  maxDiscount: null,
  ...o,
});
const OPEN = rule();
const TYPED10 = rule({ code: 'TEN', kind: 'percent', value: 10, minOrder: null });
const code = (o: Partial<DiscountCode> = {}): DiscountCode => ({
  ...rule(),
  expiresOn: null,
  active: true,
  auto: true,
  ...o,
});
const line = (itemId: string, qty = 1): CartLine => ({ itemId, qty, choices: {}, notes: [] });

describe('the open offer: which code is it today', () => {
  it('is the code marked for it, as a rule without the owner-only fields', () => {
    const codes = [code({ code: 'OTHER', auto: false }), code()];
    expect(openOffer(codes, '2026-12-01')).toEqual(OPEN);
    expect(ruleOf(codes[1])).toEqual(OPEN);
  });
  it('is nothing when no code is marked, or the marked one is switched off or past its last day', () => {
    expect(openOffer([], '2026-12-01')).toBeNull();
    expect(openOffer([code({ auto: false })], '2026-12-01')).toBeNull();
    expect(openOffer([code({ active: false })], '2026-12-01')).toBeNull();
    expect(openOffer([code({ expiresOn: '2026-11-30' })], '2026-12-01')).toBeNull();
    expect(openOffer([code({ expiresOn: '2026-12-01' })], '2026-12-01')).toEqual(OPEN); // its last day still counts
  });
});

describe('the offer as a screen was told it', () => {
  it('is taken only when it is a whole rule', () => {
    expect(asRule(OPEN)).toBe(OPEN);
    expect(asRule({ ...OPEN, minOrder: null, maxDiscount: 40, kind: 'percent' })).toBeTruthy();
    for (const bad of [
      undefined,
      null,
      'x',
      7,
      [],
      {},
      { ...OPEN, code: 5 },
      { ...OPEN, kind: 'bogus' },
      { ...OPEN, value: '30' },
      { ...OPEN, value: 0 },
      { ...OPEN, value: 1.5 },
      { ...OPEN, minOrder: 'lots' },
      { ...OPEN, maxDiscount: -1 },
    ])
      expect(asRule(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('pickRule: a typed code, the open offer, or neither; never both', () => {
  it('a typed code alone works as it always did', () => {
    expect(pickRule(300, TYPED10, null)).toEqual({ rule: TYPED10, from: 'typed', amount: 30 });
    expect(pickRule(300, null, null)).toEqual({ rule: null, from: null, amount: 0 });
  });
  it('the open offer alone comes off once the order reaches its minimum', () => {
    expect(pickRule(250, null, OPEN)).toEqual({ rule: OPEN, from: 'open', amount: 30 });
    expect(pickRule(249, null, OPEN)).toEqual({ rule: null, from: null, amount: 0 });
  });
  it('with both, the one that takes more off wins', () => {
    expect(pickRule(260, TYPED10, OPEN)).toEqual({ rule: OPEN, from: 'open', amount: 30 }); // 26 against 30
    expect(pickRule(400, TYPED10, OPEN)).toEqual({ rule: TYPED10, from: 'typed', amount: 40 }); // 40 against 30
  });
  it('a tie goes to the typed code', () => {
    expect(pickRule(300, TYPED10, OPEN)).toEqual({ rule: TYPED10, from: 'typed', amount: 30 });
    expect(pickRule(300, OPEN, OPEN)).toMatchObject({ from: 'typed', amount: 30 }); // the offer's own code, typed
  });
  it('a typed code short of its minimum gives way to the open offer when that applies', () => {
    const big = rule({ code: 'BIG', value: 100, minOrder: 500 });
    expect(pickRule(300, big, OPEN)).toEqual({ rule: OPEN, from: 'open', amount: 30 });
  });
  it('when neither takes anything off, the typed code stays the rule, so the bill can say how far it is', () => {
    const big = rule({ code: 'BIG', value: 100, minOrder: 500 });
    expect(pickRule(200, big, OPEN)).toEqual({ rule: big, from: null, amount: 0 });
  });
  it('a percentage offer is capped, and one with no minimum always applies', () => {
    const capped = rule({ kind: 'percent', value: 20, minOrder: 200, maxDiscount: 50 });
    expect(pickRule(1000, null, capped).amount).toBe(50);
    expect(pickRule(210, null, capped).amount).toBe(42);
    const always = rule({ kind: 'percent', value: 10, minOrder: null });
    expect(pickRule(49, null, always)).toEqual({ rule: always, from: 'open', amount: 5 });
  });
  it('never stacks: the amount is exactly one rule’s, for every total from ₹1 to ₹1,500', () => {
    for (let gross = 1; gross <= 1500; gross++) {
      const p = pickRule(gross, TYPED10, OPEN);
      const t = Math.min(Math.floor((gross * 10 + 50) / 100), gross - 1);
      const o = gross >= 250 ? 30 : 0;
      expect(p.amount, `₹${gross}`).toBe(Math.max(t, o));
      expect(Number.isInteger(p.amount)).toBe(true);
    }
  });
});

describe('an order priced with whichever rule it gets', () => {
  const cart = [line('masala-dosa'), line('masala-tea')]; // 209 + 49 = 258
  it('takes the open offer off before GST, and records its code', () => {
    const { priced, from, gross } = priceWithOffers(cart, BASE_CATALOG, null, OPEN);
    expect([gross, from]).toEqual([258, 'open']);
    expect(priced).toMatchObject({ savings: 30, discountCode: 'OPEN30', subtotal: 228, total: 239, discountShort: 0 });
    expect(priced.total).toBe(billFor(228).total);
    expect(priced).toEqual(priceOrder(cart, BASE_CATALOG, OPEN)); // exactly what the code would give if typed
  });
  it('charges full price below the minimum, with nothing said about a code nobody typed', () => {
    const { priced, from } = priceWithOffers([line('masala-dosa')], BASE_CATALOG, null, OPEN);
    expect(from).toBeNull();
    expect(priced).toEqual(priceOrder([line('masala-dosa')], BASE_CATALOG));
    expect(priced).toMatchObject({ savings: 0, discountCode: null, discountShort: 0 });
  });
  it('with no offer and no code it is the plain bill', () => {
    expect(priceWithOffers(cart, BASE_CATALOG, null, null).priced).toEqual(priceOrder(cart, BASE_CATALOG));
    expect(priceWithOffers(cart, BASE_CATALOG, TYPED10, null).priced).toEqual(priceOrder(cart, BASE_CATALOG, TYPED10));
  });
  it('a typed code short of its minimum still says so when the offer does not apply either', () => {
    const big = rule({ code: 'BIG', value: 100, minOrder: 500 });
    const { priced, from } = priceWithOffers([line('masala-dosa')], BASE_CATALOG, big, OPEN);
    expect(from).toBeNull();
    expect(priced).toMatchObject({ discountCode: null, savings: 0, discountShort: 291 });
  });
  it('packaging on a takeaway does not count towards the minimum, and the discount does not reduce it', () => {
    // ₹209 of food and ₹15 of packaging is ₹224 before tax, but an offer from ₹220 is not reached
    const from220 = rule({ minOrder: 220 });
    const g = priceWithOffers([line('masala-dosa')], BASE_CATALOG, null, from220, 'takeaway');
    expect([g.gross, g.from, g.priced.subtotal]).toEqual([209, null, 224]);
    const t = priceWithOffers(cart, BASE_CATALOG, null, OPEN, 'takeaway');
    expect(t.priced.subtotal).toBe(258 - 30 + 15 + 5);
  });
});

describe('the words on the offer’s card', () => {
  it('a flat offer, short: how much more, and what comes off', () => {
    const w = offerWords(209, OPEN);
    expect(w).toMatchObject({ short: 41, off: 0, won: false, coupon: '₹30', amt: '₹41 more' });
    expect(w.txt).toBe('and ₹30 comes off your bill');
    expect(w.bar).toBe('₹41 more and ₹30 comes off');
    expect(w.at).toBeGreaterThan(0.5);
    expect(w.at).toBeLessThan(1);
  });
  it('a flat offer, reached', () => {
    expect(offerWords(258, OPEN)).toMatchObject({ short: 0, off: 30, won: true, amt: '₹30 off', at: 1 });
    expect(offerWords(258, OPEN).bar).toBe('₹30 off is on your bill'); // the menu's bar, once reached
    expect(offerWords(258, OPEN).txt).toBe('is off your bill. Nicely done.');
  });
  it('a percentage offer: the coupon says the percent, the headline the real rupees', () => {
    const pct = rule({ kind: 'percent', value: 10, minOrder: 300, maxDiscount: 40 });
    expect(offerWords(209, pct)).toMatchObject({
      short: 91,
      coupon: '10%',
      amt: '₹91 more',
      txt: 'and 10% comes off your bill',
    });
    expect(offerWords(320, pct)).toMatchObject({ won: true, off: 32, coupon: '10%', amt: '₹32 off' });
    expect(offerWords(900, pct)).toMatchObject({ won: true, off: 40, amt: '₹40 off' }); // the cap
  });
  it('the popup on reaching the offer says it is on the bill, and why', () => {
    expect(cheerWords(OPEN, 30)).toEqual({
      head: '₹30 off',
      sub: 'applied to your order',
      why: 'Your order is over ₹250, so it is already on your bill. No code needed.',
    });
    const pct = rule({ kind: 'percent', value: 10, minOrder: null });
    expect(cheerWords(pct, 21).head).toBe('₹21 off'); // the rupees, not the percent
    expect(cheerWords(pct, 21).why).toBe('Today’s offer is already on your bill. No code needed.');
  });
  it('an offer with no minimum is simply reached', () => {
    const always = rule({ kind: 'percent', value: 10, minOrder: null });
    expect(offerWords(209, always)).toMatchObject({ won: true, short: 0, off: 21, amt: '₹21 off' });
  });
  it('the host starts a little way in and stops short of the coupon until it is reached', () => {
    expect(offerWords(1, OPEN).at).toBe(0.08);
    expect(offerWords(249, OPEN).at).toBe(0.86);
  });
});

describe('combos and deals: an order with one gets no discount at all', () => {
  const combo = {
    id: 'c-combo00001',
    cat: 's-combos01',
    name: 'Idli + Tea',
    desc: '',
    price: 129,
    groups: [],
    photo: null,
    live: true,
  };
  const layout = (sections: object) => mergeCatalog({ items: {}, options: {}, custom: [combo], sections });
  const cat = layout({ custom: [{ id: 's-combos01', name: 'Combo Deals' }] });
  const BIG = rule({ minOrder: 250 });
  const cart = [line('masala-dosa', 2), line(combo.id)];

  it('a section the owner named Combo… or …Deals is one, until they say otherwise', () => {
    expect(cat.cats.find((c) => c.id === 's-combos01')?.deal).toBe(true);
    expect(isDeal(combo.id, cat)).toBe(true);
    expect(isDeal('masala-dosa', cat)).toBe(false);
    const said = (deals: object, name = 'Combo Deals') =>
      layout({ custom: [{ id: 's-combos01', name }], deals }).cats.find((c) => c.id === 's-combos01')?.deal;
    expect(said({ 's-combos01': false })).toBeUndefined(); // the owner allowed discounts on it
    expect(said({}, 'Sweets')).toBeUndefined();
    expect(said({ 's-combos01': true }, 'Sweets')).toBe(true); // and marked one with another name
    expect(said({ dosa: true }, 'Sweets')).toBeUndefined();
    expect(layout({ deals: { dosa: true } }).cats.find((c) => c.id === 'dosa')?.deal).toBeUndefined(); // never a built-in section
  });
  it('neither the open offer nor a typed code comes off, however big the order', () => {
    const got = priceWithOffers(cart, cat, TYPED10, BIG);
    expect(got).toMatchObject({ from: null, combos: true });
    expect(got.priced).toMatchObject({ savings: 0, discountCode: null, discountShort: 0 });
    expect(got.priced.total).toBe(priceOrder(cart, cat).total);
    expect(priceOrder(cart, cat, BIG).savings).toBe(0); // the pricing itself refuses, whoever calls it
    expect(hasDeal(got.priced.lines, cat)).toBe(true);
  });
  it('the same order without the combo gets it, and so does one from a section the owner allowed', () => {
    const plain = priceWithOffers([line('masala-dosa', 2)], cat, null, BIG);
    expect(plain).toMatchObject({ from: 'open', combos: false });
    expect(plain.priced.savings).toBe(30);
    const allowed = layout({ custom: [{ id: 's-combos01', name: 'Combo Deals' }], deals: { 's-combos01': false } });
    expect(priceWithOffers(cart, allowed, null, BIG)).toMatchObject({ from: 'open', combos: false });
  });
});
