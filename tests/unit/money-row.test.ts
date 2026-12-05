import { describe, expect, it } from 'vitest';
import { newTile, rowFor, tileNote } from '@/app/admin/screens/MoneyAddParts';
import { tilesFor, type Spend, type SpendItem } from '@/lib/money';

// A tile tapped on the add sheet: what its row on the bill starts with.
const items: SpendItem[] = [
  { id: 'ghee', name: 'Ghee', kind: 'food', unit: 'kg' },
  { id: 'veg', name: 'Vegetables', kind: 'food', unit: null },
  { id: 'milk', name: 'Milk', kind: 'food', unit: 'litre' },
];
const spend = (itemId: string, qty: number | null, unit: Spend['unit'], amount: number): Spend =>
  ({
    trip: `t-${itemId}`,
    line: 0,
    day: '2026-12-04',
    at: '2026-12-04T10:00:00Z',
    itemId,
    name: itemId,
    kind: 'food',
    qty,
    unit,
    amount,
    paidWith: 'cash',
    buyer: 'Papa',
  }) as Spend;

describe('rowFor', () => {
  const tiles = tilesFor(items, [spend('ghee', 500, 'g', 400), spend('veg', null, null, 170)]);
  const tile = (id: string) => tiles.find((t) => t.id === id)!;
  it('starts with last time, grey', () => {
    expect(rowFor(tile('ghee'))).toMatchObject({ qty: 500, unit: 'g', amount: 400, fresh: false });
    expect(rowFor(tile('veg'))).toMatchObject({ qty: null, unit: null, amount: 170, fresh: false });
    expect(tileNote(tile('ghee'))).toBe('500 g · ₹400');
    expect(tileNote(tile('veg'))).toBe('₹170');
  });
  it('never bought: 1 of its first unit, the amount to type, black', () => {
    expect(rowFor(tile('milk'))).toMatchObject({ qty: 1, unit: 'litre', amount: 0, fresh: true });
    expect(tileNote(tile('milk'))).toBe('not bought yet');
  });
  it('a new name is food with just an amount, kept apart from the list by its id', () => {
    expect(rowFor(newTile('Curd'))).toMatchObject({ qty: null, unit: null, amount: 0, fresh: true });
    expect(newTile('Curd')).toMatchObject({ id: 'new:curd', name: 'Curd', kind: 'food', unit: null });
  });
});
