// Counting stock (cans of cold drink): the owner's changes to a dish's count, checked. The count
// itself lives with the menu (lib/menu.ts `left`); paid orders take it down (migration 0023).
import { LOW_STOCK, MAX_STOCK, type MenuItem } from './menu';

// What a request makes of the count the owner was looking at (`seen`, null = not counted):
// { stock } sets it (null = stop counting), { add } changes it by that many.
type Next = { seen: number | null; left: number | null } | { error: string };
export function nextStock(b: { seen?: unknown; stock?: unknown; add?: unknown }): Next {
  const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_STOCK;
  const seen = b.seen;
  if (seen !== null && !count(seen)) return { error: 'Say what the count was' };
  if (b.add !== undefined) {
    const n = b.add;
    if (typeof n !== 'number' || !Number.isInteger(n) || n === 0 || Math.abs(n) > MAX_STOCK)
      return { error: 'Add a whole number' };
    return { seen, left: Math.min(MAX_STOCK, Math.max(0, (seen ?? 0) + n)) };
  }
  if (b.stock === null) return { seen, left: null };
  if (!count(b.stock)) return { error: `Stock must be a whole number from 0 to ${MAX_STOCK}` };
  return { seen, left: b.stock };
}

// How many of each counted dish the order asks for beyond what is left: the first one short, if any.
export function shortOf(
  lines: ({ itemId?: unknown; qty?: unknown } | null)[],
  items: Pick<MenuItem, 'id' | 'name' | 'left'>[],
): { name: string; left: number } | null {
  const want = new Map<string, number>();
  // (a malformed line is left to the pricing, which refuses it)
  for (const l of lines)
    if (l && typeof l.itemId === 'string' && typeof l.qty === 'number')
      want.set(l.itemId, (want.get(l.itemId) ?? 0) + l.qty);
  for (const [id, n] of want) {
    const it = items.find((i) => i.id === id);
    if (it && it.left !== undefined && n > it.left) return { name: it.name, left: it.left };
  }
  return null;
}

// The words the kiosk and the owner app use.
export const lowStock = (i: Pick<MenuItem, 'left'>) => i.left !== undefined && i.left > 0 && i.left <= LOW_STOCK;
