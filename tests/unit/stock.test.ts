// Counting stock (cans of cold drink): the count, the kiosk's limits, packaging and the owner's alerts.
import { describe, expect, it } from 'vitest';
import { mergeCatalog, roomFor, type Overrides } from '@/lib/menu';
import { priceOrder } from '@/lib/pricing';
import { lowStock, nextStock, shortOf } from '@/lib/stock';
import { problems, worthAPush } from '@/lib/system';

const with_ = (items: Overrides['items']): Overrides => ({ items, options: {} });
const coffee = 'filter-coffee';

describe('stock', () => {
  it('a counted dish carries how many are left, and is sold out at 0 whatever the switch says', () => {
    const at = (stock: number | null) =>
      mergeCatalog(with_({ [coffee]: { stock } })).items.find((i) => i.id === coffee)!;
    expect(at(null)).toMatchObject({ soldOut: false });
    expect(at(null).left).toBeUndefined();
    expect(at(5)).toMatchObject({ left: 5, soldOut: false });
    expect(at(0)).toMatchObject({ left: 0, soldOut: true });
  });

  it('the kiosk stops at what is left, and says so from 3 down', () => {
    expect(roomFor({ left: 3 }, 1)).toBe(2);
    expect(roomFor({ left: 3 }, 3)).toBe(0);
    expect(roomFor({ left: 3 }, 5)).toBe(0);
    expect(roomFor({}, 50)).toBe(Infinity);
    expect([4, 3, 1, 0].map((left) => lowStock({ left }))).toEqual([false, true, true, false]);
    expect(lowStock({})).toBe(false);
  });

  it('an order asking for more than is left is refused, counting every line of that dish', () => {
    const items = [{ id: coffee, name: 'Filter Coffee', left: 3 }];
    expect(shortOf([{ itemId: coffee, qty: 3 }], items)).toBeNull();
    expect(
      shortOf(
        [
          { itemId: coffee, qty: 2 },
          { itemId: coffee, qty: 2 },
        ],
        items,
      ),
    ).toEqual({ name: 'Filter Coffee', left: 3 });
    expect(shortOf([{ itemId: 'masala-dosa', qty: 20 }], items)).toBeNull(); // not counted
    expect(shortOf([null, { itemId: 7, qty: 'x' }], items)).toBeNull(); // left for the pricing to refuse
  });

  it("the owner's changes: set, stop counting, add a delivery, one less (never below 0), from the count seen", () => {
    expect(nextStock({ seen: null, stock: 24 })).toEqual({ seen: null, left: 24 });
    expect(nextStock({ seen: 5, stock: null })).toEqual({ seen: 5, left: null });
    expect(nextStock({ seen: 3, add: 48 })).toEqual({ seen: 3, left: 51 });
    expect(nextStock({ seen: null, add: 24 })).toEqual({ seen: null, left: 24 }); // starts counting
    expect(nextStock({ seen: 0, add: -1 })).toEqual({ seen: 0, left: 0 });
    expect(nextStock({ seen: 9990, add: 48 })).toEqual({ seen: 9990, left: 9999 });
    for (const b of [
      { seen: 3 },
      { seen: 3, stock: -1 },
      { seen: 3, stock: 1.5 },
      { seen: 3, stock: '4' },
      { seen: 3, stock: 10000 },
      { seen: 3, add: 0 },
      { seen: 3, add: 2.5 },
      { stock: 4 }, // what the count was is not said
      { seen: -1, stock: 4 },
      { seen: '3', add: 1 },
    ])
      expect(nextStock(b)).toHaveProperty('error');
  });

  it('a counted dish has no packaging on takeaway; other dishes keep theirs', () => {
    const cat = mergeCatalog(with_({ [coffee]: { stock: 10 } }));
    const p = priceOrder(
      [
        { itemId: coffee, qty: 2, choices: { sugar: ['regular'] }, notes: [] },
        { itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] },
      ],
      cat,
      null,
      'takeaway',
    );
    expect(p.lines.map((l) => l.pack)).toEqual([0, 15]);
    expect(
      priceOrder(
        [{ itemId: coffee, qty: 1, choices: { sugar: ['regular'] }, notes: [] }],
        mergeCatalog(with_({})),
        null,
        'takeaway',
      ).lines[0].pack,
    ).toBe(5);
  });

  it("tells the owner's phone once at 3 left and once when sold out", () => {
    const base = {
      now: 0,
      open: true,
      build: 'v',
      devices: [],
      errors: [],
      missingMigrations: [],
      testMode: false,
      payments: [],
    };
    const at = (left: number) => problems({ ...base, stock: [{ id: 'c-redbull01', name: 'Red Bull', left }] });
    expect(at(4)).toEqual([]);
    expect(at(3)).toEqual([expect.objectContaining({ key: 'stock-low:c-redbull01', text: 'Red Bull: only 3 left' })]);
    expect(at(0)).toEqual([expect.objectContaining({ key: 'stock-out:c-redbull01', text: 'Red Bull is sold out' })]);
    expect(at(0).every(worthAPush) && at(1).every(worthAPush)).toBe(true);
  });
});
