import { describe, it, expect } from 'vitest';
import { lotsOf, leftOf, estimate, isStock, DEFAULT_SPAN, stockOn, maxCount, foodUsed } from '@/lib/stock';
import type { Spend, SpendKind } from '@/lib/money';

let n = 0;
const buy = (itemId: string, day: string, amount: number, qty: number | null = 1, kind: SpendKind = 'food'): Spend => ({
  trip: `t${n++}`,
  line: 0,
  day,
  itemId,
  name: itemId,
  kind,
  qty,
  unit: qty === null ? null : 'kg',
  amount,
  paidWith: 'cash',
  buyer: null,
  at: `${day}T10:00:00Z`,
});

describe('lotsOf', () => {
  it('gives the newest lot the span of the one before it', () => {
    const lots = lotsOf([buy('rice', '2026-12-01', 3000), buy('rice', '2026-12-11', 3000)], null);
    expect(lots.map((l) => [l.day, l.span])).toEqual([
      ['2026-12-01', 10],
      ['2026-12-11', 10],
    ]);
  });
  it('gives a single lot the default span', () => {
    expect(lotsOf([buy('ghee', '2026-12-01', 900)], null)[0].span).toBe(DEFAULT_SPAN);
  });
  it('adds two lines of one item on one day into one lot', () => {
    const lots = lotsOf([buy('rice', '2026-12-01', 1000), buy('rice', '2026-12-01', 500)], null);
    expect(lots).toHaveLength(1);
    expect(lots[0].amount).toBe(1500);
  });
  it('moves lots before opening day to opening day and pools them', () => {
    const lots = lotsOf([buy('rice', '2026-11-13', 1000), buy('rice', '2026-11-22', 500)], '2026-11-28');
    expect(lots).toEqual([{ itemId: 'rice', day: '2026-11-28', amount: 1500, span: DEFAULT_SPAN }]);
  });
  it('moves nothing without an opening day', () => {
    const lots = lotsOf([buy('rice', '2026-11-13', 1000), buy('rice', '2026-11-22', 500)], null);
    expect(lots.map((l) => l.day)).toEqual(['2026-11-13', '2026-11-22']);
    expect(lots[1].span).toBe(9);
  });
  it('makes no lot for no quantity or packaging', () => {
    expect(lotsOf([buy('veg', '2026-12-01', 200, null)], null)).toEqual([]);
    expect(lotsOf([buy('cups', '2026-12-01', 200, 5, 'packaging')], null)).toEqual([]);
    expect(isStock({ kind: 'gas', qty: 1, unit: 'piece' })).toBe(true);
    expect(isStock({ kind: 'food', qty: null, unit: null })).toBe(false);
  });
});

describe('leftOf', () => {
  const lot = { itemId: 'rice', day: '2026-12-01', amount: 3000, span: 10 };
  it('is used at the end of its day', () => {
    expect(leftOf(lot, '2026-11-30')).toBe(3000);
    expect(leftOf(lot, '2026-12-01')).toBe(2700);
    expect(leftOf(lot, '2026-12-10')).toBe(0);
    expect(leftOf(lot, '2026-12-20')).toBe(0);
  });
  it('rounds half up: 100 over 3 days leaves 67, 33, 0', () => {
    const l = { itemId: 'x', day: '2026-12-01', amount: 100, span: 3 };
    expect([1, 2, 3].map((i) => leftOf(l, `2026-12-0${i}`))).toEqual([67, 33, 0]);
  });
});

describe('estimate', () => {
  it('adds what is left of every lot', () => {
    const lots = [
      { itemId: 'a', day: '2026-12-01', amount: 3000, span: 10 },
      { itemId: 'b', day: '2026-12-01', amount: 100, span: 1 },
    ];
    expect(estimate(lots, '2026-12-01')).toBe(2700);
  });
  it('leaves out lots bought after the day', () => {
    expect(estimate([{ itemId: 'a', day: '2026-12-02', amount: 3000, span: 10 }], '2026-12-01')).toBe(0);
  });
});

describe('a count', () => {
  // 12,000 and 6,000 left on 30 Nov, each with 10 days of its span to go
  const lots = [
    { itemId: 'a', day: '2026-11-21', amount: 24000, span: 20 },
    { itemId: 'b', day: '2026-11-21', amount: 12000, span: 20 },
  ];
  const counts = [{ day: '2026-11-30', amount: 9000 }];
  it('is the stock on its day, and scales each lot after it', () => {
    expect(estimate(lots, '2026-11-30')).toBe(18000);
    expect(stockOn(lots, counts, '2026-11-30')).toEqual({ amount: 9000, counted: true });
    expect(stockOn(lots, [], '2026-11-30')).toEqual({ amount: 18000, counted: false });
    // the plain estimate a day later is 10,800 + 5,400; the count halves each lot
    expect(leftOf(lots[0], '2026-12-01') + leftOf(lots[1], '2026-12-01')).toBe(16200);
    expect(stockOn(lots, counts, '2026-12-01')).toEqual({ amount: 5400 + 2700, counted: false });
    expect(stockOn(lots, counts, '2026-12-05')).toEqual({ amount: 3000 + 1500, counted: false });
    expect(stockOn(lots, counts, '2026-12-10').amount).toBe(0);
  });
  it('shares an odd count out so the lots add up to it exactly', () => {
    const odd = [{ day: '2026-11-30', amount: 9001 }];
    // 6,000.67 and 3,000.33: the larger remainder takes the rupee
    expect(stockOn(lots, odd, '2026-12-01').amount).toBe(6001 - 600 + (3000 - 300));
    expect(stockOn(lots, odd, '2026-12-10').amount).toBe(0);
  });
  it('leaves lots bought after it alone', () => {
    const more = [...lots, { itemId: 'c', day: '2026-12-01', amount: 1000, span: 10 }];
    expect(stockOn(more, counts, '2026-12-01').amount).toBe(8100 + 900);
  });
  it('after every lot has ended is one lot of 30 days from the next day', () => {
    const old = [{ itemId: 'a', day: '2026-11-01', amount: 3000, span: 10 }];
    const c = [{ day: '2026-11-30', amount: 3000 }];
    expect(stockOn(old, c, '2026-12-01').amount).toBe(2900);
    expect(stockOn(old, c, '2026-12-30').amount).toBe(0);
    expect(stockOn(old, c, '2026-12-29').amount).toBe(100);
  });
  it('a second count scales what the first left', () => {
    const two = [...counts, { day: '2026-12-05', amount: 2250 }];
    // after the first, 3,000 + 1,500 left on 5 Dec; the second halves each again
    expect(stockOn(lots, two, '2026-12-06')).toEqual({ amount: 1500 - 300 + (750 - 150), counted: false });
    expect(stockOn(lots, two, '2026-12-05')).toEqual({ amount: 2250, counted: true });
  });
});

describe('the most a count can be', () => {
  it('is the stock at the count before it, or 0, plus stock bought since', () => {
    const spends = [
      buy('rice', '2026-11-10', 3000),
      buy('veg', '2026-11-20', 500, null),
      buy('dal', '2026-12-02', 1200),
      buy('cups', '2026-12-03', 400, 10, 'packaging'),
    ];
    const lots = lotsOf(spends, null);
    expect(maxCount(lots, [], spends, '2026-12-05')).toBe(4200);
    expect(maxCount(lots, [{ day: '2026-11-30', amount: 800 }], spends, '2026-12-05')).toBe(800 + 1200);
    expect(maxCount(lots, [{ day: '2026-12-05', amount: 99 }], spends, '2026-12-05')).toBe(4200);
  });
});

describe('food used', () => {
  const spends = [
    buy('rice', '2026-11-05', 3000),
    buy('rice', '2026-11-25', 3300),
    buy('dal', '2026-11-12', 1800),
    buy('ghee', '2026-11-29', 900),
    buy('veg', '2026-11-30', 250, null),
    buy('gas', '2026-12-03', 1780, 1, 'gas'),
    buy('rice', '2026-12-14', 2800),
    buy('veg', '2026-12-15', 300, null),
    buy('cups', '2026-12-02', 400, 10, 'packaging'),
  ];
  for (const counts of [[], [{ day: '2026-11-30', amount: 5000 }]]) {
    it(`over November and December adds up to both (${counts.length} counts)`, () => {
      const nov = foodUsed(spends, counts, null, '2026-11-01', '2026-11-30');
      const dec = foodUsed(spends, counts, null, '2026-12-01', '2026-12-31');
      const both = foodUsed(spends, counts, null, '2026-11-01', '2026-12-31');
      expect(nov.used + dec.used).toBe(both.used);
      expect(nov.end).toBe(dec.start);
      expect(nov.bought + dec.bought).toBe(both.bought);
      expect(both.bought).toBe(3000 + 3300 + 1800 + 900 + 250 + 1780 + 2800 + 300);
      expect(nov.used).toBe(nov.start + nov.bought - nov.end);
      expect(nov.start).toBe(0);
      expect(nov.used).toBeGreaterThanOrEqual(0);
      expect(dec.used).toBeGreaterThanOrEqual(0);
      if (counts.length) expect(nov).toMatchObject({ end: 5000, endCounted: true, startCounted: false });
    });
  }
  it('food with no quantity is used on its day, or on opening day when bought before it', () => {
    const veg = [buy('veg', '2026-11-20', 250, null), buy('veg', '2026-11-30', 300, null)];
    expect(foodUsed(veg, [], null, '2026-11-30', '2026-11-30')).toMatchObject({ used: 300, start: 0, end: 0 });
    expect(foodUsed(veg, [], null, '2026-11-28', '2026-11-29').used).toBe(0);
    expect(foodUsed(veg, [], '2026-11-28', '2026-11-28', '2026-11-28').used).toBe(250);
    expect(foodUsed(veg, [], '2026-11-28', '2026-11-01', '2026-11-27').used).toBe(0);
  });
  it('removing a purchase gives the figures of data that never had it', () => {
    const without = spends.filter((s) => s.itemId !== 'ghee');
    const fresh = structuredClone(without);
    const counts = [{ day: '2026-11-30', amount: 5000 }];
    foodUsed(spends, counts, null, '2026-11-01', '2026-12-31');
    for (const [from, to] of [
      ['2026-11-01', '2026-11-30'],
      ['2026-12-01', '2026-12-31'],
    ])
      expect(foodUsed(without, counts, null, from, to)).toEqual(foodUsed(fresh, counts, null, from, to));
    expect(spends).toHaveLength(9);
  });
});
