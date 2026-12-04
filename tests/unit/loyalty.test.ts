import { describe, expect, it } from 'vitest';
import {
  agreedToOffers,
  stampsTickSince,
  stampsAvailable,
  cardFor,
  FRIENDS,
  hasReward,
  MIN_BILL,
  REWARD_ITEM,
  rewardLine,
  stampsOn,
  VISITS,
  withReward,
} from '@/lib/loyalty';
import { BASE_CATALOG, itemById, mergeCatalog, type Catalog } from '@/lib/menu';
import type { Order } from '@/lib/orders';
import { billFor, itemTotal, packagingOf, priceOrder } from '@/lib/pricing';

// The card is held back unless the server says otherwise (lib/loyalty.ts): these tests try it switched on.
process.env.STAMPS_CARD = '1';

// The stamp card is worked out from orders alone. These are orders as the card reads them.
type O = Parameters<typeof cardFor>[0][number];
let n = 0;
const order = (day: string, over: Partial<O> & { free?: boolean } = {}): O => {
  const { free, ...rest } = over;
  return {
    id: `o${++n}`,
    tokenDay: day,
    status: 'handed_over',
    refundedAt: null,
    total: 219,
    createdAt: `${day}T06:00:0${n % 10}.000Z`,
    lines: free ? ([{ reward: true }] as Order['lines']) : [],
    ...rest,
  };
};
const SINCE = '2026-12-01';
const day = (d: number) => `2026-12-${String(d).padStart(2, '0')}`;
const visits = (count: number) => Array.from({ length: count }, (_, i) => order(day(i + 1)));

describe('the stamp card: one friend a visit, the fifth visit free', () => {
  it('has the rules the owner set', () => {
    expect([VISITS, MIN_BILL, REWARD_ITEM]).toEqual([5, 150, 'ghee-podi-benne-dosa']);
    expect(FRIENDS).toHaveLength(VISITS - 1);
    expect(itemById(REWARD_ITEM)).toBeTruthy(); // the free dish is a dish on the menu
  });

  it('is on only while its switch and the number box are both on', () => {
    expect(stampsOn({ stamps: true, phone: true })).toBe(true);
    expect(stampsOn({ stamps: true, phone: false })).toBe(false);
    expect(stampsOn({ stamps: false, phone: true })).toBe(false);
  });

  it('counts 0 to 4 friends, one for each day visited', () => {
    for (let have = 0; have <= 4; have++) {
      const card = cardFor(visits(have), day(20), SINCE);
      expect(card).toMatchObject({ have, today: 'none', friend: null, by: null });
      expect(card.rewardDue).toBe(have === 4);
    }
  });

  it('says which friend today brought, and which order brought it', () => {
    const orders = visits(3);
    const card = cardFor(orders, day(3), SINCE);
    expect(card).toEqual({ have: 3, rewardDue: false, today: 'stamp', friend: 2, by: orders[2].id });
  });

  it('gives one stamp a day however many orders: the first that qualifies earns it', () => {
    const small = order(day(1), { total: MIN_BILL - 1, createdAt: `${day(1)}T05:00:00.000Z` });
    const first = order(day(1), { createdAt: `${day(1)}T06:00:00.000Z` });
    const second = order(day(1), { createdAt: `${day(1)}T07:00:00.000Z` });
    const card = cardFor([second, small, first], day(1), SINCE);
    expect(card).toMatchObject({ have: 1, today: 'stamp', friend: 0, by: first.id });
  });

  it('needs a bill of the minimum or more: one rupee under earns nothing, exactly on it does', () => {
    expect(cardFor([order(day(1), { total: MIN_BILL - 1 })], day(1), SINCE)).toMatchObject({ have: 0, today: 'none' });
    expect(cardFor([order(day(1), { total: MIN_BILL })], day(1), SINCE)).toMatchObject({ have: 1, today: 'stamp' });
  });

  it('ignores orders that are not takings: unpaid, at the counter, cancelled, refunded', () => {
    const not = [
      order(day(1), { status: 'pending_payment' }),
      order(day(2), { status: 'awaiting_cash' }),
      order(day(3), { status: 'cancelled' }),
      order(day(4), { refundedAt: `${day(4)}T09:00:00.000Z` }),
    ];
    expect(cardFor(not, day(4), SINCE)).toMatchObject({ have: 0, today: 'none', rewardDue: false });
    for (const status of ['new', 'cooking', 'ready', 'handed_over'] as const)
      expect(cardFor([order(day(1), { status })], day(1), SINCE).have).toBe(1);
  });

  it('ignores orders from before the card was switched on, and everything when it never was', () => {
    const orders = [order('2026-11-29'), order('2026-11-30'), order(day(1)), order(day(2))];
    expect(cardFor(orders, day(2), SINCE).have).toBe(2);
    expect(cardFor(orders, day(2), null)).toMatchObject({ have: 0, rewardDue: false, today: 'none' });
  });

  it('ignores an order dated after today (a clock that is wrong)', () => {
    expect(cardFor([order(day(9))], day(8), SINCE).have).toBe(0);
  });

  it('the fourth stamp today does not make the free dish due today: it is for the fifth visit', () => {
    const card = cardFor(visits(4), day(4), SINCE);
    expect(card).toMatchObject({ have: 4, today: 'stamp', friend: 3, rewardDue: false });
    expect(cardFor(visits(4), day(5), SINCE).rewardDue).toBe(true); // the next day it is
  });

  it('the free dish taken: today shows a full card, and the next visit starts a new one', () => {
    const free = order(day(5), { free: true });
    const taken = [...visits(4), free];
    expect(cardFor(taken, day(5), SINCE)).toEqual({
      have: 5,
      rewardDue: false,
      today: 'reward',
      friend: 4,
      by: free.id,
    });
    expect(cardFor(taken, day(6), SINCE)).toMatchObject({ have: 0, today: 'none', rewardDue: false });
    const next = order(day(7));
    expect(cardFor([...taken, next], day(7), SINCE)).toMatchObject({ have: 1, today: 'stamp', friend: 0, by: next.id });
    // a second order on the day the dish was taken does not start the new card early
    expect(cardFor([...taken, order(day(5), { createdAt: `${day(5)}T12:00:00.000Z` })], day(5), SINCE)).toMatchObject({
      have: 5,
      today: 'reward',
    });
  });

  it('the free dish owed but not taken stays owed, visit after visit', () => {
    // visits five and six went through without the dish (sold out, or a bill under the minimum)
    const orders = [...visits(4), order(day(5)), order(day(6), { total: MIN_BILL - 1 })];
    expect(cardFor(orders, day(5), SINCE)).toMatchObject({ have: 4, today: 'none', rewardDue: true });
    expect(cardFor(orders, day(6), SINCE)).toMatchObject({ have: 4, today: 'none', rewardDue: true });
    expect(cardFor(orders, day(9), SINCE)).toMatchObject({ have: 4, rewardDue: true });
  });

  it('a refunded free-dish order gives the dish back: it is owed again', () => {
    const orders = [...visits(4), order(day(5), { free: true, refundedAt: `${day(5)}T10:00:00.000Z` })];
    expect(cardFor(orders, day(6), SINCE)).toMatchObject({ have: 4, rewardDue: true });
  });

  it('goes round and round: ten visits with both free dishes taken is an empty card again', () => {
    const orders = Array.from({ length: 10 }, (_, i) => order(day(i + 1), { free: i % 5 === 4 }));
    expect(cardFor(orders, day(20), SINCE)).toMatchObject({ have: 0, rewardDue: false });
    expect(cardFor(orders.slice(0, 9), day(20), SINCE)).toMatchObject({ have: 4, rewardDue: true });
  });
});

describe('the free dish as an order line', () => {
  const cart = [{ itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] }];
  const without = (change: (c: Catalog) => Catalog) => change(structuredClone(BASE_CATALOG));

  it('adds one line at ₹0 and changes nothing that is charged', () => {
    const priced = priceOrder(cart);
    const out = withReward(priced, BASE_CATALOG);
    const line = out.lines.at(-1)!;
    expect(line).toMatchObject({ itemId: REWARD_ITEM, qty: 1, unitPrice: 0, lineTotal: 0, reward: true });
    expect(line.name).toBe(itemById(REWARD_ITEM)!.name);
    expect(line.pack).toBeUndefined();
    expect(out.lines.slice(0, -1)).toEqual(priced.lines);
    expect(out.itemCount).toBe(priced.itemCount + 1);
    const money = ({ subtotal, cgst, sgst, roundOff, total, savings, discountCode }: typeof priced) => ({
      subtotal,
      cgst,
      sgst,
      roundOff,
      total,
      savings,
      discountCode,
    });
    expect(money(out)).toEqual(money(priced));
    expect(itemTotal(out)).toBe(itemTotal(priced));
    expect(hasReward(out)).toBe(true);
    expect(hasReward(priced)).toBe(false); // the order it was given is not touched
  });

  it('keeps every amount a whole number and the bill adding up, with a code on a takeaway too', () => {
    const rule = { code: 'TEN', kind: 'percent' as const, value: 10, minOrder: null, maxDiscount: null };
    const priced = priceOrder(
      [{ itemId: 'masala-dosa', qty: 2, choices: {}, notes: [] }],
      BASE_CATALOG,
      rule,
      'takeaway',
    );
    const out = withReward(priced, BASE_CATALOG);
    expect(packagingOf(out.lines)).toBe(packagingOf(priced.lines)); // (no packaging is charged, with or without the free dish)
    expect(out.lines.reduce((a, l) => a + l.lineTotal, 0)).toBe(priced.lines.reduce((a, l) => a + l.lineTotal, 0));
    for (const l of out.lines) expect(Number.isInteger(l.unitPrice) && Number.isInteger(l.lineTotal)).toBe(true);
    expect(out.total).toBe(billFor(out.subtotal).total);
    expect(Math.round((out.subtotal + out.cgst + out.sgst + out.roundOff) * 100)).toBe(out.total * 100);
  });

  it('is not added under the minimum bill, and is at exactly the minimum', () => {
    const at = (total: number) => ({ ...priceOrder(cart), total });
    expect(hasReward(withReward(at(MIN_BILL - 1), BASE_CATALOG))).toBe(false);
    expect(hasReward(withReward(at(MIN_BILL), BASE_CATALOG))).toBe(true);
    const small = priceOrder([{ itemId: 'filter-coffee', qty: 1, choices: {}, notes: [] }]);
    expect(small.total).toBeLessThan(MIN_BILL);
    expect(withReward(small, BASE_CATALOG)).toBe(small);
  });

  it('is not added when the dish is sold out today or off the menu: it stays owed', () => {
    const priced = priceOrder(cart);
    const soldOut = mergeCatalog({ items: { [REWARD_ITEM]: { soldOut: true } }, options: {} });
    expect(itemById(REWARD_ITEM, soldOut)!.soldOut).toBe(true);
    expect(rewardLine(soldOut)).toBeNull();
    expect(withReward(priced, soldOut)).toBe(priced);
    const gone = without((c) => ({ ...c, items: c.items.filter((i) => i.id !== REWARD_ITEM) }));
    expect(rewardLine(gone)).toBeNull();
    expect(withReward(priced, gone)).toBe(priced);
  });

  it('is never added twice', () => {
    const once = withReward(priceOrder(cart), BASE_CATALOG);
    expect(withReward(once, BASE_CATALOG)).toBe(once);
  });

  it('follows the owner’s name for the dish, and stays ₹0 whatever its price becomes', () => {
    const cat = mergeCatalog({ items: { [REWARD_ITEM]: { name: 'Podi Special', price: 249 } }, options: {} });
    expect(rewardLine(cat)).toMatchObject({ name: 'Podi Special', unitPrice: 0, lineTotal: 0 });
  });
});

describe('stampsTickSince', () => {
  it('the card held back: the day a trial left behind does not turn customers into "no offers"', () => {
    const was = process.env.STAMPS_CARD;
    delete process.env.STAMPS_CARD;
    expect(stampsTickSince('2026-12-01')).toBeNull();
    expect(agreedToOffers({ firstOrderAt: '2026-12-03T08:00:00.000Z' }, undefined, stampsTickSince('2026-12-01'))).toBe(
      true,
    );
    process.env.STAMPS_CARD = '1';
    expect(stampsTickSince('2026-12-01')).toBe('2026-12-01');
    if (was === undefined) delete process.env.STAMPS_CARD;
    else process.env.STAMPS_CARD = was;
  });
});

describe('agreedToOffers', () => {
  const c = { firstOrderAt: '2026-11-20T08:00:00.000Z' };
  it('a kept yes is a yes; no answer is a yes only for a number from before the card', () => {
    expect(agreedToOffers(c, true, '2026-12-01')).toBe(true);
    expect(agreedToOffers(c, false, null)).toBe(false);
    expect(agreedToOffers(c, undefined, null)).toBe(true); // the card was never on: the box said "for offers"
    expect(agreedToOffers(c, undefined, '2026-12-01')).toBe(true); // first seen before the card
    expect(agreedToOffers({ firstOrderAt: '2026-12-02T08:00:00.000Z' }, undefined, '2026-12-01')).toBe(false);
    // the day is the shop's (IST): 20:00 UTC on 30 Nov is already 1 Dec there
    expect(agreedToOffers({ firstOrderAt: '2026-11-30T20:00:00.000Z' }, undefined, '2026-12-01')).toBe(false);
  });
});

describe('the stamp card held back', () => {
  it('is off whatever the switches say, unless the server is started with STAMPS_CARD=1', () => {
    const on = { stamps: true, phone: true };
    expect(stampsOn(on)).toBe(true); // this file runs with it available
    process.env.STAMPS_CARD = '';
    expect(stampsAvailable()).toBe(false);
    expect(stampsOn(on)).toBe(false);
    delete process.env.STAMPS_CARD;
    expect(stampsOn(on)).toBe(false);
    process.env.STAMPS_CARD = '1';
    expect(stampsOn({ stamps: true, phone: false })).toBe(false);
  });
});
