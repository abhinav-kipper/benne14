import { describe, expect, it } from 'vitest';
import {
  allItems,
  isBaseItem,
  buyersOf,
  cleanCost,
  cleanCount,
  cleanItem,
  cleanTrip,
  monthlyFor,
  per100,
  periodFor,
  rangeFor,
  summarize,
  tilesFor,
  tripsOf,
  unitPrice,
  type MonthlyCost,
  type Spend,
} from '@/lib/money';
import type { Order } from '@/lib/orders';
import { foodUsed, MAX_COUNT } from '@/lib/stock';

let n = 0;
const order = (day: string, subtotal: number, o: Partial<Order> = {}): Order =>
  ({ id: `o${n++}`, tokenDay: day, status: 'handed_over', subtotal, refundedAt: null, ...o }) as unknown as Order;
const spend = (day: string, itemId: string, amount: number, o: Partial<Spend> = {}): Spend => ({
  trip: `t-${n++}-aaaa`,
  line: 0,
  day,
  itemId,
  name: itemId[0].toUpperCase() + itemId.slice(1),
  kind: 'food',
  qty: null,
  unit: null,
  amount,
  paidWith: 'upi',
  buyer: null,
  at: `${day}T05:00:00.000Z`,
  ...o,
});
const cost = (kind: MonthlyCost['kind'], amount: number): MonthlyCost => ({
  id: `m-${n++}`,
  name: kind,
  kind,
  amount,
  varies: false,
});
const TODAY = '2026-12-10';

describe('a trip as the owner app sends it', () => {
  const items = allItems([]);
  const ok = {
    key: 'abcd1234-ef',
    day: '2026-12-09',
    paidWith: 'upi',
    buyer: '  Ravi ',
    lines: [
      { itemId: 'butter', qty: 2.5, unit: 'kg', amount: 1400 },
      { itemId: 'vegetables', amount: 120 },
      { itemId: 'milk', qty: 500, unit: 'ml', amount: 30 },
    ],
  };
  it('becomes one line per item, named and kinded from the list, under one key', () => {
    const r = cleanTrip(ok, items, TODAY, 'now');
    expect('spends' in r && r.spends).toEqual([
      expect.objectContaining({
        trip: 'abcd1234-ef',
        line: 0,
        name: 'Butter',
        kind: 'food',
        qty: 2.5,
        unit: 'kg',
        amount: 1400,
        buyer: 'Ravi',
      }),
      expect.objectContaining({ line: 1, name: 'Vegetables & leaves', qty: null, unit: null, amount: 120 }),
      expect.objectContaining({ line: 2, qty: 500, unit: 'ml' }),
    ]);
  });
  it('is refused, with a reason, for anything that is not whole and sensible', () => {
    const bad = (patch: object, line?: object) =>
      'error' in
      cleanTrip({ ...ok, ...patch, ...(line ? { lines: [{ ...ok.lines[0], ...line }] } : {}) }, items, TODAY, 'now');
    for (const p of [{ key: 'x' }, { key: 'BAD KEY!!' }, { day: '2026-12-11' }, { day: '2025-12-09' }, { day: 'soon' }])
      expect(bad(p), JSON.stringify(p)).toBe(true);
    for (const p of [{ paidWith: 'cheque' }, { buyer: 'x'.repeat(25) }, { lines: [] }, { lines: 'butter' }])
      expect(bad(p), JSON.stringify(p)).toBe(true);
    expect(bad({ lines: Array(31).fill(ok.lines[1]) })).toBe(true);
    for (const l of [
      { itemId: 'gold' },
      { amount: 0 },
      { amount: 12.5 },
      { amount: 2_000_000 },
      { amount: '1400' },
      { qty: 0 },
      { qty: -1 },
      { qty: 1.2345 },
      { unit: 'litre' }, // butter is not counted in litres
      { unit: 'tons' },
    ])
      expect(bad({}, l), JSON.stringify(l)).toBe(true);
    expect(bad({ buyer: '' })).toBe(false);
  });
});

describe('items and monthly costs as the owner adds them', () => {
  it('a new item needs a name not already there, a kind and how it is counted (or none)', () => {
    const items = allItems([]);
    expect(cleanItem({ name: ' Paneer ', kind: 'food', unit: 'kg' }, 'i-abc12345', items)).toEqual({
      id: 'i-abc12345',
      name: 'Paneer',
      kind: 'food',
      unit: 'kg',
    });
    expect(cleanItem({ name: 'Flowers', kind: 'other' }, 'i-abc12345', items)).toMatchObject({ unit: null });
    for (const b of [
      { name: 'butter', kind: 'food' },
      { name: '', kind: 'food' },
      { name: 'X', kind: 'toys' },
      { name: 'X', kind: 'food', unit: 'g' },
    ])
      expect(cleanItem(b, 'i-abc12345', items)).toHaveProperty('error');
  });
  it('a monthly cost is a name, a kind, whole rupees and whether it changes', () => {
    expect(cleanCost({ name: 'Rent', kind: 'rent', amount: 32000, varies: false }, 'm-1')).toEqual({
      id: 'm-1',
      name: 'Rent',
      kind: 'rent',
      amount: 32000,
      varies: false,
    });
    for (const b of [
      { kind: 'rent', amount: 1, varies: false },
      { name: 'R', kind: 'tax', amount: 1, varies: false },
      { name: 'R', kind: 'rent', amount: 1.5, varies: false },
      { name: 'R', kind: 'rent', amount: -1, varies: false },
      { name: 'R', kind: 'rent', amount: 1 },
    ])
      expect(cleanCost(b, 'm-1')).toHaveProperty('error');
  });
});

describe('a count of the food left', () => {
  it('is a day up to today and whole rupees up to ₹1,00,00,000', () => {
    expect(cleanCount({ day: '2026-11-30', amount: 34000 }, TODAY)).toEqual({ day: '2026-11-30', amount: 34000 });
    expect(cleanCount({ day: TODAY, amount: 0 }, TODAY)).toEqual({ day: TODAY, amount: 0 });
    expect(cleanCount({ day: TODAY, amount: 1_00_00_000 }, TODAY)).toEqual({ day: TODAY, amount: 1_00_00_000 });
    // the count sheet's own cap is the same figure: a typo above it never reaches the server
    expect(MAX_COUNT).toBe(1_00_00_000);
    expect(cleanCount({ day: TODAY, amount: MAX_COUNT + 1 }, TODAY)).toEqual({ error: 'The amount is whole rupees' });
    for (const b of [{ day: '2026-12-11', amount: 1 }, { day: '2026-02-30', amount: 1 }, { amount: 1 }, null])
      expect(cleanCount(b, TODAY), JSON.stringify(b)).toEqual({ error: 'Pick a day up to today' });
    for (const amount of [-1, 12.5, '100', 1_00_00_001, null])
      expect(cleanCount({ day: TODAY, amount }, TODAY), String(amount)).toEqual({
        error: 'The amount is whole rupees',
      });
  });
});

describe('the list of items, as the owner changed it', () => {
  it('a stored row with a usual item’s id changes that item; others are the owner’s own; hidden ones drop off', () => {
    const stored = [
      { id: 'butter', name: 'Amul butter', kind: 'food' as const, unit: 'kg' as const },
      { id: 'cups', name: 'Cups', kind: 'packaging' as const, unit: 'piece' as const, hidden: true },
      { id: 'i-paneer01', name: 'Paneer', kind: 'food' as const, unit: 'kg' as const },
    ];
    const list = allItems(stored);
    expect(list.find((i) => i.id === 'butter')).toEqual({
      id: 'butter',
      name: 'Amul butter',
      kind: 'food',
      unit: 'kg',
    });
    expect(list.find((i) => i.id === 'cups')).toBeUndefined();
    expect(list[list.length - 1]).toEqual({ id: 'i-paneer01', name: 'Paneer', kind: 'food', unit: 'kg', custom: true });
    expect(allItems(stored, true).find((i) => i.id === 'cups')).toMatchObject({ hidden: true });
    expect(isBaseItem('butter')).toBe(true);
    expect(isBaseItem('i-paneer01')).toBe(false);
  });
  it('a rename keeps its own name free, but not another item’s, nor one taken off the list', () => {
    const every = allItems([{ id: 'cups', name: 'Cups', kind: 'packaging', unit: 'piece', hidden: true }], true);
    expect(cleanItem({ name: 'butter', kind: 'food', unit: 'kg' }, 'butter', every)).toMatchObject({ name: 'butter' });
    expect(cleanItem({ name: 'Milk', kind: 'food', unit: 'kg' }, 'butter', every)).toEqual({
      error: 'Milk is already there',
    });
    expect(cleanItem({ name: 'cups', kind: 'food', unit: null }, 'i-new00001', every)).toHaveProperty('error');
  });
});

describe('the sums', () => {
  it('a monthly cost is spread over the days of each month in the range, in whole rupees', () => {
    expect(monthlyFor(30000, '2026-11-01', '2026-11-30')).toBe(30000);
    expect(monthlyFor(30000, '2026-11-01', '2026-11-10')).toBe(10000);
    expect(monthlyFor(31000, '2026-12-01', '2026-12-31')).toBe(31000);
    expect(monthlyFor(30000, '2026-11-21', '2026-12-10')).toBe(10000 + 9677); // 10 of 30 days, then 10 of 31
    expect(monthlyFor(28000, '2027-02-01', '2027-02-28')).toBe(28000);
    expect(monthlyFor(0, '2026-11-01', '2026-11-30')).toBe(0);
  });
  it('shares of ₹100 always add up to 100', () => {
    expect(per100([1, 1, 1], 3)).toEqual([34, 33, 33]);
    expect(per100([64900, 42000, 38600, 6200, 34700], 186400)).toEqual([35, 22, 21, 3, 19]);
    expect(per100([5, 5], 0)).toEqual([0, 0]);
  });
  it('a unit price is a kg or a litre, whatever it was bought in', () => {
    expect(unitPrice({ qty: 500, unit: 'g', amount: 280 })).toEqual({ price: 560, unit: 'kg' });
    expect(unitPrice({ qty: 20, unit: 'litre', amount: 1140 })).toEqual({ price: 57, unit: 'litre' });
    expect(unitPrice({ qty: null, unit: null, amount: 120 })).toBeNull();
  });
});

describe('what the shop kept', () => {
  const orders = [
    order('2026-12-01', 5000),
    order('2026-12-02', 4000),
    order('2026-12-03', 7000),
    order('2026-12-03', 900, { refundedAt: '2026-12-03T10:00:00Z' }), // refunded: not takings
    order('2026-12-04', 800, { status: 'pending_payment' }), // never paid: not takings
    order('2026-11-30', 9999), // before the period
  ];
  const spends = [
    spend('2026-11-20', 'butter', 1040, { qty: 2, unit: 'kg' }), // before the period: only for the price
    spend('2026-12-01', 'butter', 2800, { qty: 5, unit: 'kg', buyer: 'Ravi' }),
    spend('2026-12-01', 'gas', 1780, { kind: 'gas', itemId: 'gas-cylinder', name: 'Gas cylinder', buyer: 'Ravi' }),
    spend('2026-12-03', 'boxes', 400, {
      kind: 'packaging',
      itemId: 'takeaway-boxes',
      name: 'Takeaway boxes',
      buyer: 'Anil',
    }),
  ];
  const costs = [cost('staff', 31000), cost('rent', 31000)];
  const s = summarize(orders, spends, costs, [], '2026-12-01', '2026-12-03', '2026-12-04');

  it('takings less GST, minus the food used and the monthly costs for those days', () => {
    expect(s.takings).toBe(16000);
    // butter bought 1 Dec lasts 11 days (as long as the lot before it): 3 of them used, ₹764;
    // the gas has no quantity, so it is all used on its day
    expect(s.out).toEqual({ food: 764 + 1780, staff: 3000, rent: 3000, other: 400 });
    expect(s.bought).toEqual({ food: 2800 + 1780 });
    expect(s.stock).toEqual({ start: 0, end: 2800 - 764, startCounted: false, endCounted: false });
    expect(s.spent).toBe(2800 + 1780 + 400);
    expect(s.kept).toBe(16000 - 2544 - 3000 - 3000 - 400);
    expect(s.per100).toEqual({ food: 16, staff: 19, rent: 19, other: 2, kept: 44 });
  });
  it('what a day needs: the monthly costs a day, grossed up for what food takes of each rupee', () => {
    // 6000 over 3 days = 2000 a day; food used and other take 2944 of 16000
    expect(s.needPerDay).toBe(Math.ceil((6000 * 16000) / (3 * (16000 - 2944))));
  });
  it('food used comes from lib/stock, counts and opening day included, and Kept follows it', () => {
    const stock = { counts: [{ day: '2026-12-03', amount: 1000 }], openingDay: '2026-11-28' };
    const c = summarize(orders, spends, costs, [], '2026-12-01', '2026-12-03', '2026-12-04', stock);
    const used = foodUsed(spends, stock.counts, stock.openingDay, '2026-12-01', '2026-12-03');
    expect(c.out.food).toBe(used.used);
    expect(c.kept).toBe(16000 - used.used - 3000 - 3000 - 400);
    // ₹1,000 of butter counted on 3 Dec, where the app had none: it goes back to both lots (the 20 Nov
    // one moved to opening day) 1,040 : 2,800, so 271 of the first is still there the night of 30 Nov
    // (655 by then, on its way from 1,040 on 27 Nov down to 271 on 3 Dec)
    expect(c.stock).toEqual({ start: 655, end: 1000, startCounted: false, endCounted: true });
    expect(used.used).toBe(655 + 2800 - 1000 + 1780);
    expect(c.spent).toBe(s.spent);
  });
  it('with no stock lines, food used is what was bought', () => {
    const plain = spends.map((x) => ({ ...x, qty: null, unit: null }));
    const p = summarize(orders, plain, costs, [], '2026-12-01', '2026-12-03', '2026-12-04');
    expect(p.out.food).toBe(2800 + 1780);
    expect(p.kept).toBe(16000 - 4580 - 3000 - 3000 - 400);
    expect(p.per100).toEqual({ food: 29, staff: 19, rent: 19, other: 2, kept: 31 });
    expect(p.needPerDay).toBe(Math.ceil((6000 * 16000) / (3 * (16000 - 4980))));
  });
  it('prices that moved, biggest spends and the days with nothing added', () => {
    expect(s.moved).toEqual([{ name: 'Butter', unit: 'kg', was: 520, now: 560, pct: 8, times: 1 }]);
    expect(s.top.map((t) => [t.name, t.amount])).toEqual([
      ['Butter', 2800],
      ['Gas cylinder', 1780],
      ['Takeaway boxes', 400],
    ]);
    expect(s.top[0]).toMatchObject({ qty: 5, unit: 'kg' });
    expect(s.gap).toBe('2026-12-02'); // orders that day and nothing bought; today is never asked about
    expect(summarize(orders, spends, costs, ['2026-12-02'], '2026-12-01', '2026-12-03', '2026-12-04').gap).toBeNull();
    expect(s.daily).toEqual([
      { day: '2026-12-01', takings: 5000 },
      { day: '2026-12-02', takings: 4000 },
      { day: '2026-12-03', takings: 7000 },
    ]);
  });
  it('prices that moved look back 60 days and no further, and never past the period', () => {
    const more = [
      spend('2026-09-01', 'oil', 1000, { itemId: 'oil', name: 'Oil', qty: 10, unit: 'litre' }), // over 60 days back
      spend('2026-12-02', 'oil', 1500, { itemId: 'oil', name: 'Oil', qty: 10, unit: 'litre' }),
      spend('2026-12-10', 'butter', 3500, { qty: 5, unit: 'kg' }), // after the period
    ];
    const m = summarize(orders, [...spends, ...more], costs, [], '2026-12-01', '2026-12-03', '2026-12-12');
    expect(m.moved).toEqual(s.moved);
  });
  it('a loss is said as one, and with nothing set up nothing is guessed', () => {
    const loss = summarize(
      orders,
      [spend('2026-12-01', 'butter', 20000)],
      costs,
      [],
      '2026-12-01',
      '2026-12-03',
      '2026-12-04',
    );
    expect(loss.kept).toBeLessThan(0);
    expect(loss.per100).toBeNull();
    const bare = summarize(orders, [], [], [], '2026-12-01', '2026-12-03', '2026-12-04');
    expect(bare).toMatchObject({ kept: 16000, needPerDay: null, costsSet: false, moved: [], top: [] });
    expect(summarize([], [], [], [], '2026-12-01', '2026-12-03', '2026-12-04')).toMatchObject({
      takings: 0,
      per100: null,
      gap: null,
    });
  });
  it('tiles, buyers and trips for the add sheet and the list', () => {
    const tiles = tilesFor(allItems([]), spends);
    expect(tiles[0]).toMatchObject({
      id: 'butter',
      times: 2,
      last: { day: '2026-12-01', per: { price: 560, unit: 'kg' } },
    });
    expect(tiles.find((t) => t.id === 'milk')).toMatchObject({ times: 0, last: null });
    expect(buyersOf(spends)).toEqual(['Ravi', 'Anil']);
    const trips = tripsOf([
      spend('2026-12-01', 'butter', 100, { trip: 'trip-1', line: 1 }),
      spend('2026-12-01', 'milk', 50, { trip: 'trip-1', line: 0 }),
      spend('2026-12-02', 'milk', 70, { trip: 'trip-2' }),
    ]);
    expect(trips.map((t) => [t.key, t.total, t.lines.map((l) => l.line)])).toEqual([
      ['trip-2', 70, [0]],
      ['trip-1', 150, [0, 1]],
    ]);
  });
});

describe('which days the tab shows', () => {
  const today = '2027-01-06'; // a Wednesday, early in a new year
  it('this week from Monday, this month so far, and whole months before it, across a new year', () => {
    expect(rangeFor({ week: true }, today)).toEqual({ from: '2027-01-04', to: today });
    expect(rangeFor({ back: 0 }, today)).toEqual({ from: '2027-01-01', to: today });
    expect(rangeFor({ back: 1 }, today)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(rangeFor({ back: 2 }, today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(rangeFor({ back: 12 }, today)).toEqual({ from: '2026-01-01', to: '2026-01-31' });
    expect(rangeFor({ back: 13 }, today)).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(rangeFor({ back: 11 }, '2027-03-10')).toEqual({ from: '2026-04-01', to: '2026-04-30' });
    expect(rangeFor({ back: 1 }, '2028-03-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' }); // a leap year
  });
  it('a purchase just saved is shown in its own month; the view stays when it already has it', () => {
    expect(periodFor('2026-11-06', { back: 0 }, '2026-12-02')).toEqual({ back: 1 });
    expect(periodFor('2026-10-20', { back: 0 }, '2026-12-02')).toEqual({ back: 2 });
    expect(periodFor('2026-12-01', { back: 0 }, '2026-12-02')).toEqual({ back: 0 });
    expect(periodFor('2026-12-01', { week: true }, '2026-12-02')).toEqual({ week: true }); // Tue 1 Dec is in this week
    expect(periodFor('2026-11-28', { week: true }, '2026-12-02')).toEqual({ back: 1 });
    expect(periodFor('2025-12-27', { back: 0 }, '2027-01-31')).toEqual({ back: 13 }); // a year and a month back still opens
    expect(periodFor('2024-01-01', { back: 0 }, '2026-12-02')).toEqual({ back: 13 }); // never further than the tab goes
  });
});
