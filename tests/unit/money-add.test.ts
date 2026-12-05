import { describe, expect, it } from 'vitest';
import { addDays } from '@/lib/orders';
import { allItems, DEFAULT_ITEMS, tilesFor, type Spend, type SpendItem } from '@/lib/money';
import { repeatOf, similarTo, swapQty, usualOf } from '@/lib/money-add';

const TODAY = '2026-12-05';
const mk = (itemId: string, back: number, o: Partial<Spend> = {}): Spend => ({
  trip: `t-${itemId}-${back}-${o.line ?? 0}`,
  line: 0,
  day: addDays(TODAY, -back),
  itemId,
  name: itemId,
  kind: 'food',
  qty: null,
  unit: null,
  amount: 100,
  paidWith: 'cash',
  buyer: 'Papa',
  at: `${addDays(TODAY, -back)}T10:00:00Z`,
  ...o,
});
const item = (id: string, unit: SpendItem['unit'] = null): SpendItem => ({ id, name: id, kind: 'food', unit });

describe('usualOf', () => {
  const items = [item('ration'), item('daily', 'kg'), item('a'), item('b'), item('c')];
  it('picks items with no unit bought on 3 or more of the last 7 purchase days, most often first, at most 3', () => {
    const spends = [
      ...[0, 1, 2, 3].map((d) => mk('ration', d)), // 4 days
      ...[0, 1, 2, 3, 4, 5, 6].map((d) => mk('daily', d, { unit: 'kg', qty: 1 })), // has a unit
      ...[0, 1, 2].map((d) => mk('a', d)),
      ...[0, 1, 2, 5].map((d) => mk('b', d)),
      ...[0, 1, 2].map((d) => mk('c', d)),
    ];
    const u = usualOf(tilesFor(items, spends), spends);
    expect(u.map((x) => x.tile.id)).toEqual(['ration', 'b', 'a']); // 4, 4 (list order), 3; c is a fourth
    expect(u).toHaveLength(3);
    expect(u[0].tile.last).toMatchObject({ paidWith: 'cash', buyer: 'Papa' });
  });
  it('counts the last 7 days that had a purchase, not 7 calendar days', () => {
    const spends = [mk('ration', 20), mk('ration', 19), mk('ration', 18), mk('x', 10), mk('x', 9)];
    expect(usualOf(tilesFor(items, spends), spends)).toHaveLength(1);
    const more = [...spends, ...[8, 7, 6, 5, 4].map((d) => mk('x', d))]; // pushes the ration days out
    expect(usualOf(tilesFor(items, more), more)).toHaveLength(0);
  });
});

describe('repeatOf', () => {
  it('is the latest trip with 4 or more lines, skipping a later short one', () => {
    const big = (key: string, back: number) =>
      [0, 1, 2, 3].map((line) => mk('x', back, { trip: key, line, itemId: `i${line}` }));
    const spends = [...big('old-bill', 9), ...big('new-bill', 3), mk('y', 1, { trip: 'short' })];
    expect(repeatOf(spends)?.key).toBe('new-bill');
    expect(repeatOf([mk('y', 1, { trip: 'short' })])).toBeNull();
  });
});

describe('similarTo', () => {
  const items = allItems([{ id: 'besan', name: 'Besan', kind: 'food', unit: 'kg' }]);
  it('finds look-alikes by letters, by start, and never the same name', () => {
    expect(similarTo('Besann', items).map((i) => i.name)).toEqual(['Besan']);
    expect(similarTo('besan', items)).toEqual([]);
    expect(similarTo('rice', items).map((i) => i.name)).toEqual(['Rice (idli)']);
    expect(similarTo('Curd', DEFAULT_ITEMS)).toEqual([]);
    expect(similarTo('ri', items)).toEqual([]);
    expect(similarTo('Urad  daal', items).map((i) => i.name)).toEqual(['Urad dal']);
  });
  it('does not offer items taken off the list', () => {
    expect(similarTo('Besann', [{ ...items[0], name: 'Besan', hidden: true }])).toEqual([]);
  });
});

describe('swapQty', () => {
  it('moves between kg and g, litre and ml in whole grams or millilitres', () => {
    expect(swapQty(1.005, 'g')).toBe(1005);
    expect(swapQty(0.29, 'g')).toBe(290);
    expect(swapQty(0.29, 'ml')).toBe(290);
    expect(swapQty(1005, 'kg')).toBe(1.005);
    expect(swapQty(290, 'litre')).toBe(0.29);
    expect(swapQty(2.6, 'kg')).toBe(0.003);
  });
  it('leaves an empty quantity empty: only the unit changes', () => {
    expect(swapQty(null, 'g')).toBeNull();
    expect(swapQty(null, 'kg')).toBeNull();
    expect(swapQty(0, 'ml')).toBeNull();
  });
});
