// How much bought food is still in the store, worked out from what was bought (no counting).
// Each purchase is a lot that is used up evenly over a span of days: the days until the same item
// was bought again. Pure; tests/unit/stock.test.ts. Whole rupees, integer maths only.
import { daysBetween } from './orders';
import type { Spend } from './money';

export interface StockCount {
  day: string;
  amount: number;
}
export interface Lot {
  itemId: string;
  day: string;
  amount: number;
  span: number; // days it lasts, >= 1
}
export const DEFAULT_SPAN = 30;

// Food and gas bought by quantity; a line with no quantity is not stock.
export const isStock = (s: Pick<Spend, 'kind' | 'qty' | 'unit'>) =>
  (s.kind === 'food' || s.kind === 'gas') && s.qty !== null && s.qty > 0;

// Purchases dated before opening day count as bought on opening day, then same-day lines of one item
// are one lot. A lot lasts until the next purchase of its item; the newest takes the span before it.
export function lotsOf(spends: Spend[], openingDay: string | null): Lot[] {
  const pooled = new Map<string, Lot>();
  for (const s of spends) {
    if (!isStock(s)) continue;
    const day = openingDay && s.day < openingDay ? openingDay : s.day;
    const key = `${s.itemId}|${day}`;
    const lot = pooled.get(key);
    if (lot) lot.amount += s.amount;
    else pooled.set(key, { itemId: s.itemId, day, amount: s.amount, span: DEFAULT_SPAN });
  }
  const byItem = new Map<string, Lot[]>();
  for (const lot of pooled.values()) byItem.set(lot.itemId, [...(byItem.get(lot.itemId) ?? []), lot]);
  const out: Lot[] = [];
  for (const list of byItem.values()) {
    list.sort((a, b) => a.day.localeCompare(b.day));
    list.forEach((lot, i) => {
      const next = list[i + 1];
      if (next) lot.span = daysBetween(lot.day, next.day) - 1;
      else if (i > 0) lot.span = list[i - 1].span;
    });
    out.push(...list);
  }
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.itemId.localeCompare(b.itemId));
}

// Rupees of the lot unused at the end of `day` (the day it was bought counts as a day used).
export function leftOf(lot: Lot, day: string): number {
  const used = Math.min(Math.max(daysBetween(lot.day, day), 0), lot.span);
  return lot.amount - Math.floor((2 * lot.amount * used + lot.span) / (2 * lot.span));
}

export const estimate = (lots: Lot[], day: string) => lots.reduce((sum, lot) => sum + leftOf(lot, day), 0);
