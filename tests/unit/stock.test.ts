import { describe, it, expect } from 'vitest';
import { lotsOf, leftOf, estimate, isStock, DEFAULT_SPAN } from '@/lib/stock';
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
});
