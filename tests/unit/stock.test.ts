import { describe, it, expect } from 'vitest';
import { lotsOf, leftOf, estimate, isStock, DEFAULT_SPAN, stockOn, maxCount, foodUsed } from '@/lib/stock';
import type { Spend, SpendKind } from '@/lib/money';
import { addDays } from '@/lib/orders';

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
  it('below the estimate takes the difference out of the days before it, evenly', () => {
    // with no count before it, each lot goes from its full amount on 20 Nov to its share on 30 Nov:
    // 24,000 to 6,000 and 12,000 to 3,000, so every day from 21 to 30 Nov uses 1,800 + 900
    for (let d = 22; d <= 30; d++)
      expect(stockOn(lots, counts, `2026-11-${d - 1}`).amount - stockOn(lots, counts, `2026-11-${d}`).amount).toBe(
        2700,
      );
    expect(stockOn(lots, counts, '2026-11-21').amount).toBe(36000 - 2700);
  });
  it('after every lot has ended gives the lots back what the app thought had been used', () => {
    const old = [{ itemId: 'a', day: '2026-11-01', amount: 3000, span: 10 }];
    const c = [{ day: '2026-11-30', amount: 1500 }];
    // 3,000 down to 1,500 over 1 to 30 Nov, then to 0 over a whole span (10 days) again
    expect(stockOn(old, c, '2026-11-10').amount).toBe(2500);
    expect(stockOn(old, c, '2026-12-01').amount).toBe(1350);
    expect(stockOn(old, c, '2026-12-10').amount).toBe(0);
  });
  it('above all there was is taken as all there was', () => {
    const old = [{ itemId: 'a', day: '2026-11-01', amount: 3000, span: 10 }];
    expect(stockOn(old, [{ day: '2026-11-30', amount: 99999 }], '2026-11-30')).toEqual({
      amount: 3000,
      counted: true,
    });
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
  it('is 0 before opening day, as purchases before it count from opening day', () => {
    const spends = [buy('rice', '2026-11-20', 3000)];
    const lots = lotsOf(spends, '2026-11-28');
    expect(maxCount(lots, [{ day: '2026-11-25', amount: 3000 }], spends, '2026-11-25')).toBe(0);
    expect(
      foodUsed(spends, [{ day: '2026-11-25', amount: 3000 }], '2026-11-28', '2026-11-01', '2026-11-30'),
    ).toMatchObject({ start: 0, used: 3000 - leftOf(lots[0], '2026-11-30') });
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
    const rice = buy('rice', '2026-11-01', 3000);
    const ghee = buy('ghee', '2026-11-21', 900);
    const counts = [{ day: '2026-11-30', amount: 2000 }];
    const used = (list: Spend[], from: string, to: string) => foodUsed(list, counts, null, from, to).used;
    // with the ghee: the app had 0 rice and 600 ghee left; the extra 1,400 goes back 3,000 : 300
    expect(used([rice, ghee], '2026-11-01', '2026-11-30')).toBe(3900 - 2000);
    // without it, all 2,000 counted is rice
    expect(used([rice], '2026-11-01', '2026-11-30')).toBe(1000);
    expect(used([rice], '2026-12-01', '2026-12-31')).toBe(2000);
    expect(foodUsed([rice], counts, null, '2026-12-01', '2026-12-01')).toMatchObject({ start: 2000, end: 1933 });
  });
});

describe('food used is never negative', () => {
  it('rice of 6,000 for 30 days, counted at 5,000 on its last day, uses about 33 a day', () => {
    const spends = [buy('rice', '2026-11-01', 6000)];
    const counts = [{ day: '2026-11-30', amount: 5000 }];
    expect(foodUsed(spends, counts, null, '2026-11-01', '2026-11-30').used).toBe(1000);
    expect(foodUsed(spends, counts, null, '2026-11-24', '2026-11-30').used).toBeGreaterThanOrEqual(0);
    expect(foodUsed(spends, counts, null, '2026-11-30', '2026-11-30').used).toBeGreaterThanOrEqual(0);
    for (let d = 1; d <= 30; d++) {
      const day = `2026-11-${String(d).padStart(2, '0')}`;
      expect([33, 34]).toContain(foodUsed(spends, counts, null, day, day).used);
    }
  });
  const spends = [
    buy('rice', '2026-11-05', 3000),
    buy('rice', '2026-11-25', 3300),
    buy('dal', '2026-11-12', 1800),
    buy('ghee', '2026-11-29', 900),
    buy('veg', '2026-11-30', 250, null),
    buy('gas', '2026-12-03', 1780, 1, 'gas'),
    buy('rice', '2026-12-14', 2800),
    buy('oil', '2026-12-20', 1150),
  ];
  // above the app's estimate (1,860) on 20 Nov, below it on 10 Dec
  const counts = [
    { day: '2026-11-20', amount: 4000 },
    { day: '2026-12-10', amount: 1500 },
  ];
  it('the counts are one above and one below the estimate', () => {
    const lots = lotsOf(spends, null);
    expect(estimate(lots, '2026-11-20')).toBe(1860);
    expect(stockOn(lots, counts.slice(0, 1), '2026-12-10').amount).toBeGreaterThan(1500);
  });
  for (const openingDay of [null, '2026-11-15'])
    it(`on every day and every week, and the days add up (opening day ${openingDay})`, () => {
      const days = Array.from({ length: 61 }, (_, i) => addDays('2026-11-01', i));
      let sum = 0;
      for (const day of days) {
        const u = foodUsed(spends, counts, openingDay, day, day).used;
        expect(u, day).toBeGreaterThanOrEqual(0);
        sum += u;
      }
      expect(sum).toBe(foodUsed(spends, counts, openingDay, days[0], days[60]).used);
      for (let i = 0; i + 6 < days.length; i++)
        expect(foodUsed(spends, counts, openingDay, days[i], days[i + 6]).used, days[i]).toBeGreaterThanOrEqual(0);
    });
});
