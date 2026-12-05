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
export const MAX_COUNT = 1_00_00_000; // the most a count can be, in rupees; more is a typo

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

// `base` plus `extra` shared out in proportion to `weights`, in whole rupees that add up exactly to
// the sum of `base` and `extra` (largest remainder).
function shareOut(base: number[], weights: number[], extra: number): number[] {
  const of = weights.reduce((a, b) => a + b, 0);
  if (!of) return [...base];
  const out = base.map((b, i) => b + Math.floor((weights[i] * extra) / of));
  let left = extra - out.reduce((a, b, i) => a + b - base[i], 0);
  const order = weights.map((w, i) => [(w * extra) % of, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) if (left-- > 0) out[i]++;
  return out;
}

// A lot's worth over time: points [day, rupees left at the end of it], going down evenly between
// them (half-up to the rupee) and staying at the last one after it. The first point is the night
// before it was bought, at its full amount; untouched by counts, it is `leftOf`.
type Path = { lot: Lot; pts: [string, number][] };
const fresh = (lot: Lot): Path => {
  const eve = addDays(lot.day, -1);
  return {
    lot,
    pts: [
      [eve, lot.amount],
      [addDays(eve, lot.span), 0],
    ],
  };
};
function worth({ pts }: Path, day: string): number {
  if (day <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [p, vp] = pts[i - 1];
    const [q, vq] = pts[i];
    if (day > q) continue;
    const n = daysBetween(p, q) - 1;
    const k = daysBetween(p, day) - 1;
    return vp - Math.floor((2 * (vp - vq) * k + n) / (2 * n));
  }
  return pts[pts.length - 1][1];
}

// Every lot's path, with the counts applied oldest first. A count C on day c, after the count on day
// a (or the beginning), takes each lot bought by c from v, its worth at a (in full if bought later),
// down to its share of C at c: r × C ÷ E when C is at most the estimate E (r, what the app had left),
// else r + (v − r) × (C − E) ÷ (V − E), so the lots the app thought most used get the extra back.
// After c a lot goes to 0 over what is left of its span, or its whole span again if that had ended.
// A count above V (all there was at a plus all bought since) is taken as V: a lot never goes up.
function paths(lots: Lot[], counts: StockCount[]): Path[] {
  const all = lots.map(fresh);
  let a = '';
  for (const c of [...counts].sort((x, y) => x.day.localeCompare(y.day))) {
    const had = all.filter((p) => p.lot.day <= c.day);
    const v = had.map((p) => (p.lot.day > a ? p.lot.amount : worth(p, a)));
    const r = had.map((p) => worth(p, c.day));
    const E = r.reduce((x, y) => x + y, 0);
    const V = v.reduce((x, y) => x + y, 0);
    const C = Math.min(Math.max(c.amount, 0), V);
    const shares =
      C <= E
        ? shareOut(
            r.map(() => 0),
            r,
            C,
          )
        : shareOut(
            r,
            v.map((x, i) => x - r[i]),
            C - E,
          );
    had.forEach((p, i) => {
      const eve = addDays(p.lot.day, -1);
      const from = a > eve ? a : eve;
      const zero = p.pts[p.pts.length - 1][0];
      const tail = zero > c.day ? daysBetween(c.day, zero) - 1 : p.lot.span;
      p.pts = [...p.pts.filter(([d]) => d < from), [from, v[i]], [c.day, shares[i]], [addDays(c.day, tail), 0]];
    });
    a = c.day;
  }
  return all;
}
const stockIn = (all: Path[], day: string) => all.reduce((sum, p) => sum + (p.lot.day <= day ? worth(p, day) : 0), 0);

// Food in the store at the end of `day`: the owner's count for that day (as the maths took it),
// else the estimate as the counts shaped it.
export function stockOn(lots: Lot[], counts: StockCount[], day: string): { amount: number; counted: boolean } {
  return { amount: stockIn(paths(lots, counts), day), counted: counts.some((c) => c.day === day) };
}

// The most a count on `day` can be: the stock at the count before it (or 0) plus the stock bought
// since, on the days as moved to opening day, so food used is never negative.
export function maxCount(lots: Lot[], counts: StockCount[], day: string): number {
  const before = counts.filter((c) => c.day < day).sort((a, b) => b.day.localeCompare(a.day))[0];
  const since = before ? before.day : '';
  const bought = lots.filter((l) => l.day > since && l.day <= day).reduce((a, l) => a + l.amount, 0);
  return (before ? stockOn(lots, counts, before.day).amount : 0) + bought;
}

// Food (and gas) used from `from` to `to`: the stock the night before, plus what was bought, less the
// stock at the end. Food with no quantity is used on the day it was bought (opening day if earlier).
export function foodUsed(spends: Spend[], counts: StockCount[], openingDay: string | null, from: string, to: string) {
  const lots = lotsOf(spends, openingDay);
  const all = paths(lots, counts);
  const on = (day: string) => ({ amount: stockIn(all, day), counted: counts.some((c) => c.day === day) });
  const start = on(addDays(from, -1));
  const end = on(to);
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
