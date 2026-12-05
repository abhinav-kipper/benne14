// How much bought food is still in the store, worked out from what was bought, and corrected by the
// owner's counts. Each purchase is a lot that is used up evenly over a span of days: the days until
// the same item was bought again. Food used in a period is the stock at its start, plus what was
// bought, less the stock at its end. Pure; tests/unit/stock.test.ts. Whole rupees, integer maths only.
import { addDays, daysBetween } from './orders';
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

// Rupees left at the end of `day` of every lot bought by then.
export const estimate = (lots: Lot[], day: string) =>
  lots.reduce((sum, lot) => sum + (lot.day <= day ? leftOf(lot, day) : 0), 0);

// Shares of `total` in proportion to `parts`, adding up to exactly `total` (largest remainder).
function shareOut(parts: number[], total: number): number[] {
  const of = parts.reduce((a, b) => a + b, 0);
  const out = parts.map((p) => Math.floor((p * total) / of));
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = parts.map((p, i) => [(p * total) % of, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) if (left-- > 0) out[i]++;
  return out;
}

// The lots as the counts on or before `day` left them. After a count, every lot bought by then is
// replaced by its share of the count (scaled from what the lot had left), used evenly over what is
// left of its span. With nothing left by the estimate, the count is one lot of the default span.
function counted(lots: Lot[], counts: StockCount[], day: string): Lot[] {
  let now = lots;
  for (const c of [...counts].filter((c) => c.day <= day).sort((a, b) => a.day.localeCompare(b.day))) {
    const had = now.filter((l) => l.day <= c.day);
    const later = now.filter((l) => l.day > c.day);
    const left = had.map((l) => leftOf(l, c.day));
    const next = addDays(c.day, 1);
    const scaled: Lot[] = [];
    if (left.some((r) => r > 0)) {
      const shares = shareOut(left, c.amount);
      had.forEach((l, i) => {
        if (left[i] > 0) scaled.push({ ...l, day: next, amount: shares[i], span: l.span - daysBetween(l.day, c.day) });
      });
    } else if (c.amount > 0) scaled.push({ itemId: `count-${c.day}`, day: next, amount: c.amount, span: DEFAULT_SPAN });
    now = [...scaled, ...later];
  }
  return now;
}

// Food in the store at the end of `day`: the owner's count for that day, else the estimate as the
// counts before it left it.
export function stockOn(lots: Lot[], counts: StockCount[], day: string): { amount: number; counted: boolean } {
  const count = counts.find((c) => c.day === day);
  if (count) return { amount: count.amount, counted: true };
  return { amount: estimate(counted(lots, counts, day), day), counted: false };
}

// The most a count on `day` can be: the stock at the count before it (or 0) plus the stock bought
// since, so food used is never negative.
export function maxCount(lots: Lot[], counts: StockCount[], spends: Spend[], day: string): number {
  const before = counts.filter((c) => c.day < day).sort((a, b) => b.day.localeCompare(a.day))[0];
  const since = before ? before.day : '';
  const bought = spends.filter((s) => isStock(s) && s.day > since && s.day <= day).reduce((a, s) => a + s.amount, 0);
  return (before ? stockOn(lots, counts, before.day).amount : 0) + bought;
}

// Food (and gas) used from `from` to `to`: the stock the night before, plus what was bought, less the
// stock at the end. Food with no quantity is used on the day it was bought (opening day if earlier).
export function foodUsed(spends: Spend[], counts: StockCount[], openingDay: string | null, from: string, to: string) {
  const lots = lotsOf(spends, openingDay);
  const start = stockOn(lots, counts, addDays(from, -1));
  const end = stockOn(lots, counts, to);
  const stock = lots.filter((l) => l.day >= from && l.day <= to).reduce((a, l) => a + l.amount, 0);
  const loose = spends
    .filter((s) => (s.kind === 'food' || s.kind === 'gas') && !isStock(s))
    .map((s) => ({ day: openingDay && s.day < openingDay ? openingDay : s.day, amount: s.amount }))
    .filter((s) => s.day >= from && s.day <= to)
    .reduce((a, s) => a + s.amount, 0);
  const bought = stock + loose;
  return {
    used: start.amount + bought - end.amount,
    bought,
    start: start.amount,
    end: end.amount,
    startCounted: start.counted,
    endCounted: end.counted,
  };
}
