// Money out: what the shop buys, what it pays every month, and what it kept (the owner app's Money
// tab). Purchases are entered in the owner app as taps (lib/store: spends, migration 0021); takings
// come from the orders. Pure, so the server and tests share it. tests/unit/money-out.test.ts.
// Money is whole rupees in integer maths; only a unit price (₹ a kg) is a display figure.
import { counts, addDays, daysBetween, isDay, type Order } from './orders';
import { foodUsed, MAX_COUNT, type StockCount } from './stock';

export const SPEND_KINDS = ['food', 'gas', 'packaging', 'cleaning', 'repairs', 'other'] as const;
export type SpendKind = (typeof SPEND_KINDS)[number];
export const KIND_NAME: Record<SpendKind, string> = {
  food: 'Food',
  gas: 'Gas',
  packaging: 'Packaging',
  cleaning: 'Cleaning',
  repairs: 'Repairs',
  other: 'Other',
};
export const UNITS = ['kg', 'g', 'litre', 'ml', 'piece', 'packet'] as const;
export type Unit = (typeof UNITS)[number];
export const PAID_WITH = ['upi', 'cash', 'card', 'owes'] as const;
export type PaidWith = (typeof PAID_WITH)[number];
export const PAID_NAME: Record<PaidWith, string> = { upi: 'UPI', cash: 'Cash', card: 'Card', owes: 'Owes' };
export const COST_KINDS = ['rent', 'staff', 'bills', 'other'] as const;
export type CostKind = (typeof COST_KINDS)[number];
export const COST_NAME: Record<CostKind, string> = { rent: 'Rent', staff: 'Staff', bills: 'Bills', other: 'Other' };

// Something the shop buys: a tile in "Add what you bought". The usual ones come with the app; the
// owner adds others once (ids "i-…").
export interface SpendItem {
  id: string;
  name: string;
  kind: SpendKind;
  unit: Unit | null; // how it is counted; null = just an amount (a bag of vegetables)
  custom?: boolean;
  hidden?: boolean; // taken off the list (migration 0022); past purchases keep it. false = put back
}
export const DEFAULT_ITEMS: SpendItem[] = [
  { id: 'butter', name: 'Butter', kind: 'food', unit: 'kg' },
  { id: 'milk', name: 'Milk', kind: 'food', unit: 'litre' },
  { id: 'potatoes', name: 'Potatoes', kind: 'food', unit: 'kg' },
  { id: 'vegetables', name: 'Vegetables & leaves', kind: 'food', unit: null },
  { id: 'idli-rice', name: 'Rice (idli)', kind: 'food', unit: 'kg' },
  { id: 'urad-dal', name: 'Urad dal', kind: 'food', unit: 'kg' },
  { id: 'onions', name: 'Onions', kind: 'food', unit: 'kg' },
  { id: 'oil', name: 'Oil', kind: 'food', unit: 'litre' },
  { id: 'ghee', name: 'Ghee', kind: 'food', unit: 'kg' },
  { id: 'coffee-powder', name: 'Coffee powder', kind: 'food', unit: 'kg' },
  { id: 'tea-leaves', name: 'Tea leaves', kind: 'food', unit: 'kg' },
  { id: 'sugar', name: 'Sugar', kind: 'food', unit: 'kg' },
  { id: 'gas-cylinder', name: 'Gas cylinder', kind: 'gas', unit: 'piece' },
  { id: 'takeaway-boxes', name: 'Takeaway boxes', kind: 'packaging', unit: 'piece' },
  { id: 'cups', name: 'Cups', kind: 'packaging', unit: 'piece' },
  { id: 'cleaning', name: 'Cleaning supplies', kind: 'cleaning', unit: null },
];
// Every item: the usual ones as the owner changed them, then the owner's own. A stored row with a
// usual item's id is the owner's change to it (name, kind, unit, taken off the list). `all`: with
// those taken off too (to check a name is free); otherwise only what is on the list.
export function allItems(stored: SpendItem[], all = false): SpendItem[] {
  const own = new Map(stored.map((i) => [i.id, i]));
  const base = new Set(DEFAULT_ITEMS.map((i) => i.id));
  const out: SpendItem[] = [
    ...DEFAULT_ITEMS.map((d) => (own.has(d.id) ? { ...d, ...pick(own.get(d.id)!) } : d)),
    ...stored.filter((i) => !base.has(i.id)).map((i) => ({ ...pick(i), custom: true })),
  ];
  return all ? out : out.filter((i) => !i.hidden);
}
const pick = (i: SpendItem): SpendItem => ({
  id: i.id,
  name: i.name,
  kind: i.kind,
  unit: i.unit,
  ...(i.hidden ? { hidden: true } : {}),
});
export const isBaseItem = (id: string) => DEFAULT_ITEMS.some((i) => i.id === id);

// One line of a purchase. A trip to the market is one or more lines under one key, paid one way.
export interface Spend {
  trip: string;
  line: number; // 0, 1, 2… within the trip
  day: string; // IST day it was bought
  itemId: string;
  name: string; // as the item was called then
  kind: SpendKind;
  qty: number | null;
  unit: Unit | null;
  amount: number; // whole rupees
  paidWith: PaidWith;
  buyer: string | null;
  at: string; // when it was entered
}

// Rent, a salary, a bill: paid every month. `varies`: a bill whose amount changes (electricity); the
// owner puts in the latest one.
export interface MonthlyCost {
  id: string;
  name: string;
  kind: CostKind;
  amount: number;
  varies: boolean;
}

// The units a thing can be counted in, and how a unit price is said: grams are priced a kg.
export const unitsFor = (u: Unit | null): Unit[] =>
  u === 'kg' || u === 'g' ? ['kg', 'g'] : u === 'litre' || u === 'ml' ? ['litre', 'ml'] : u ? [u] : [];
const base = (u: Unit) =>
  u === 'g' ? { unit: 'kg', per: 1000 } : u === 'ml' ? { unit: 'litre', per: 1000 } : { unit: u, per: 1 };
// ₹ a kg (a litre, a piece…) for a line that has a quantity; null when it has none.
export function unitPrice(s: Pick<Spend, 'qty' | 'unit' | 'amount'>): { price: number; unit: string } | null {
  if (!s.qty || !s.unit) return null;
  const b = base(s.unit);
  return { price: Math.round((s.amount * b.per) / s.qty), unit: b.unit };
}
export const qtyIn = (s: Pick<Spend, 'qty' | 'unit'>) => (s.qty && s.unit ? s.qty / base(s.unit).per : 0);
export const qtyLabel = (qty: number, unit: Unit) =>
  `${Number(qty.toFixed(3))} ${unit === 'litre' ? (qty === 1 ? 'litre' : 'litres') : unit === 'piece' ? (qty === 1 ? 'piece' : 'pieces') : unit === 'packet' ? (qty === 1 ? 'packet' : 'packets') : unit}`;

// ---- input from the owner app -------------------------------------------------------------------

export const MAX_LINES = 30;
export const MAX_DAYS_BACK = 365; // how far back a purchase can be dated: always within MAX_BACK months
export const MAX_AMOUNT = 10_00_000; // one line; anything bigger is a typo
const text = (v: unknown, max: number) =>
  typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim().replace(/\s+/g, ' ') : null;
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === 'string' && list.includes(v as T);
const isQty = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 100_000 && Math.round(v * 1000) === v * 1000;

// { key, day, paidWith, buyer?, lines: [{ itemId, qty?, unit?, amount }] } → the lines to store, or what is wrong.
export function cleanTrip(
  b: unknown,
  items: SpendItem[],
  today: string,
  at: string,
  anyUnit = false, // a correction: a line may keep a unit the item has since stopped using
): { spends: Spend[] } | { error: string } {
  const t = (b ?? {}) as Record<string, unknown>;
  if (typeof t.key !== 'string' || !/^[a-z0-9-]{8,40}$/.test(t.key)) return { error: 'Bad trip key' };
  if (!isDay(t.day) || t.day > today || t.day < addDays(today, -MAX_DAYS_BACK))
    return { error: 'Pick a day up to today' };
  if (!oneOf(PAID_WITH, t.paidWith)) return { error: 'Say how it was paid' };
  const buyer = t.buyer == null || t.buyer === '' ? null : text(t.buyer, 24);
  if (t.buyer != null && t.buyer !== '' && !buyer) return { error: 'A name is up to 24 letters' };
  if (!Array.isArray(t.lines) || !t.lines.length || t.lines.length > MAX_LINES)
    return { error: `Add between 1 and ${MAX_LINES} items` };
  const spends: Spend[] = [];
  for (const [line, raw] of t.lines.entries()) {
    const l = (raw ?? {}) as Record<string, unknown>;
    const item = items.find((i) => i.id === l.itemId);
    if (!item) return { error: 'Unknown item' };
    if (!Number.isSafeInteger(l.amount) || (l.amount as number) < 1 || (l.amount as number) > MAX_AMOUNT)
      return { error: `${item.name}: the amount is whole rupees, ₹1 to ₹10,00,000` };
    let qty: number | null = null;
    let unit: Unit | null = null;
    if (l.qty != null) {
      if (!isQty(l.qty) || !oneOf(UNITS, l.unit) || (!anyUnit && !unitsFor(item.unit).includes(l.unit)))
        return { error: `${item.name}: check how much` };
      qty = l.qty;
      unit = l.unit;
    }
    spends.push({
      trip: t.key,
      line,
      day: t.day,
      itemId: item.id,
      name: item.name,
      kind: item.kind,
      qty,
      unit,
      amount: l.amount as number,
      paidWith: t.paidWith,
      buyer,
      at,
    });
  }
  return { spends };
}

// { name, kind, unit } → an item: a new one (`id` made by the caller) or a change to one already
// there (its own `id`). `existing`: every item, those taken off the list included.
export function cleanItem(b: unknown, id: string, existing: SpendItem[]): SpendItem | { error: string } {
  const i = (b ?? {}) as Record<string, unknown>;
  const name = text(i.name, 32);
  if (!name) return { error: 'Give it a name, up to 32 letters' };
  const same = existing.find((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase());
  if (same)
    return { error: same.hidden ? `${name} was taken off the list. Pick another name.` : `${name} is already there` };
  if (!oneOf(SPEND_KINDS, i.kind)) return { error: 'Pick what kind of thing it is' };
  if (i.unit != null && !(oneOf(UNITS, i.unit) && ['kg', 'litre', 'piece', 'packet'].includes(i.unit)))
    return { error: 'Pick how it is counted' };
  return { id, name, kind: i.kind, unit: (i.unit as Unit | null) ?? null };
}

// { id?, name, kind, amount, varies } → a monthly cost.
export function cleanCost(b: unknown, id: string): MonthlyCost | { error: string } {
  const c = (b ?? {}) as Record<string, unknown>;
  const name = text(c.name, 32);
  if (!name) return { error: 'Give it a name, up to 32 letters' };
  if (!oneOf(COST_KINDS, c.kind)) return { error: 'Pick rent, staff, bills or other' };
  if (!Number.isSafeInteger(c.amount) || (c.amount as number) < 0 || (c.amount as number) > 1_00_00_000)
    return { error: 'The amount is whole rupees a month' };
  if (typeof c.varies !== 'boolean') return { error: 'Bad varies' };
  return { id, name, kind: c.kind, amount: c.amount as number, varies: c.varies };
}

// { day, amount } → the owner's count of the food left in the store at the end of that day.
export function cleanCount(b: unknown, today: string): StockCount | { error: string } {
  const c = (b ?? {}) as Record<string, unknown>;
  if (!isDay(c.day) || c.day > today) return { error: 'Pick a day up to today' };
  if (!Number.isSafeInteger(c.amount) || (c.amount as number) < 0 || (c.amount as number) > MAX_COUNT)
    return { error: 'The amount is whole rupees' };
  return { day: c.day, amount: c.amount as number };
}

// ---- what the shop kept -------------------------------------------------------------------------

// What monthly costs come to over some days: each month's share for the days of it in the range,
// rounded half-up to the rupee (integers only).
export function monthlyFor(amount: number, from: string, to: string): number {
  let total = 0;
  for (let d = from; d <= to;) {
    const [y, m] = d.split('-').map(Number);
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const end = `${d.slice(0, 8)}${String(dim).padStart(2, '0')}`;
    const last = end < to ? end : to;
    const k = daysBetween(d, last);
    total += Math.floor((2 * amount * k + dim) / (2 * dim));
    d = addDays(last, 1);
  }
  return total;
}

// Shares of ₹100 that add up to exactly 100 (largest remainder).
export function per100(parts: number[], of: number): number[] {
  if (of <= 0) return parts.map(() => 0);
  const raw = parts.map((p) => (p * 100) / of);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) if (left-- > 0) out[i]++;
  return out;
}

export interface Moved {
  name: string;
  unit: string;
  was: number;
  now: number;
  pct: number; // whole percent, + up / − down
  times: number; // bought this many times in the period
}
export interface MoneySummary {
  from: string;
  to: string;
  days: number;
  takings: number; // what customers paid, less GST (taxable value), paid and not refunded
  out: { food: number; staff: number; rent: number; other: number }; // food: food and gas used (lib/stock.ts)
  bought: { food: number }; // food and gas bought in the period (before opening day: on opening day)
  stock: { start: number; end: number; startCounted: boolean; endCounted: boolean }; // the night before, the last night
  spent: number; // purchases only (food + other)
  kept: number; // takings − everything out; negative when costs were more
  per100: { food: number; staff: number; rent: number; other: number; kept: number } | null; // null with no takings or a loss
  needPerDay: number | null; // takings a day needs to cover everything; null when it can't be known
  daily: { day: string; takings: number }[]; // the last (up to) 7 days of the period
  moved: Moved[]; // prices that changed by 5% or more against the time before, biggest first
  top: { itemId: string; name: string; amount: number; qty: number; unit: string | null; times: number }[];
  gap: string | null; // the latest past day in the period with orders but nothing added and not marked "nothing bought"
  costsSet: boolean; // at least one monthly cost is entered
}

// `spends` may reach back before `from` (for prices that moved, and for the food still in the store)
// and past `to` (a lot lasts until its item is bought again); only those in the period count as bought.
export const LOOK_BACK = 60; // days of purchases behind the tiles' last prices and "prices that moved"
export function summarize(
  orders: Order[],
  spends: Spend[],
  costs: MonthlyCost[],
  quiet: string[],
  from: string,
  to: string,
  today: string,
  stock: { counts: StockCount[]; openingDay: string | null } = { counts: [], openingDay: null },
): MoneySummary {
  const kept = orders.filter((o) => counts(o) && o.tokenDay >= from && o.tokenDay <= to);
  // (the raw subtotals added, then rounded once: the same figure Reports shows)
  const takings = Math.round(kept.reduce((a, o) => a + o.subtotal, 0));
  const inRange = spends.filter((s) => s.day >= from && s.day <= to);
  const sum = (list: Spend[]) => list.reduce((a, s) => a + s.amount, 0);
  const used = foodUsed(spends, stock.counts, stock.openingDay, from, to);
  const food = used.used;
  const other = sum(inRange.filter((s) => s.kind !== 'food' && s.kind !== 'gas'));
  const monthly = (k: (c: MonthlyCost) => boolean) =>
    costs.filter(k).reduce((a, c) => a + monthlyFor(c.amount, from, to), 0);
  const staff = monthly((c) => c.kind === 'staff');
  const rent = monthly((c) => c.kind !== 'staff');
  const keptRs = takings - food - staff - rent - other;
  const days = daysBetween(from, to);
  const shares = takings > 0 && keptRs >= 0 ? per100([food, staff, rent, other, keptRs], takings) : null;
  const variable = food + other;
  const fixed = staff + rent;
  const needPerDay =
    costs.length && takings > variable && fixed > 0
      ? Math.ceil((fixed * takings) / (days * (takings - variable)))
      : null;

  const byDay = new Map<string, number>();
  for (const o of kept) byDay.set(o.tokenDay, (byDay.get(o.tokenDay) ?? 0) + o.subtotal);
  for (const [d, v] of byDay) byDay.set(d, Math.round(v));
  const first = addDays(to, -6) > from ? addDays(to, -6) : from;
  const daily = Array.from({ length: daysBetween(first, to) }, (_, i) => {
    const day = addDays(first, i);
    return { day, takings: byDay.get(day) ?? 0 };
  });

  // a price that moved: the latest purchase in the period against the one before it
  const moved: Moved[] = [];
  const back = addDays(from < today ? from : today, -LOOK_BACK);
  const priced = spends
    .filter((s) => s.day >= back && s.day <= to && unitPrice(s))
    .sort((a, b) => a.day.localeCompare(b.day) || a.at.localeCompare(b.at));
  for (const id of new Set(inRange.filter((s) => unitPrice(s)).map((s) => s.itemId))) {
    const all = priced.filter((s) => s.itemId === id);
    const now = all[all.length - 1];
    const was = all[all.length - 2];
    if (!was || now.day < from) continue;
    const a = unitPrice(was)!;
    const b = unitPrice(now)!;
    if (a.unit !== b.unit || !a.price) continue;
    const pct = Math.round(((b.price - a.price) * 100) / a.price);
    if (Math.abs(pct) >= 5)
      moved.push({
        name: now.name,
        unit: b.unit,
        was: a.price,
        now: b.price,
        pct,
        times: all.filter((s) => s.day >= from).length,
      });
  }
  moved.sort((x, y) => Math.abs(y.pct) - Math.abs(x.pct));

  const tops = new Map<string, MoneySummary['top'][number]>();
  for (const s of inRange) {
    const t = tops.get(s.itemId) ?? { itemId: s.itemId, name: s.name, amount: 0, qty: 0, unit: null, times: 0 };
    t.amount += s.amount;
    t.times++;
    if (s.qty && s.unit) {
      t.qty += qtyIn(s);
      t.unit = base(s.unit).unit;
    }
    tops.set(s.itemId, t);
  }

  const spentDays = new Set(inRange.map((s) => s.day));
  const quietDays = new Set(quiet);
  const openDays = [...byDay.keys()].filter((d) => d < today && !spentDays.has(d) && !quietDays.has(d)).sort();

  return {
    from,
    to,
    days,
    takings,
    out: { food, staff, rent, other },
    bought: { food: used.bought },
    stock: { start: used.start, end: used.end, startCounted: used.startCounted, endCounted: used.endCounted },
    spent: sum(inRange.filter((s) => s.kind === 'food' || s.kind === 'gas')) + other,
    kept: keptRs,
    per100: shares ? { food: shares[0], staff: shares[1], rent: shares[2], other: shares[3], kept: shares[4] } : null,
    needPerDay,
    daily,
    moved: moved.slice(0, 3),
    top: [...tops.values()].sort((a, b) => b.amount - a.amount).slice(0, 5),
    gap: openDays[openDays.length - 1] ?? null,
    costsSet: costs.length > 0,
  };
}

// The tiles: every item with when and at what it was last bought, most bought (last 60 days) first.
export function tilesFor(items: SpendItem[], spends: Spend[]) {
  return items
    .map((i) => {
      const mine = spends
        .filter((s) => s.itemId === i.id)
        .sort((a, b) => b.day.localeCompare(a.day) || b.at.localeCompare(a.at));
      const last = mine[0];
      return {
        ...i,
        times: mine.length,
        last: last
          ? {
              day: last.day,
              amount: last.amount,
              qty: last.qty,
              unit: last.unit,
              per: unitPrice(last),
              paidWith: last.paidWith,
              buyer: last.buyer,
            }
          : null,
      };
    })
    .sort((a, b) => b.times - a.times);
}
export type Tile = ReturnType<typeof tilesFor>[number];

// People who bought things, most often first.
export function buyersOf(spends: Spend[]): string[] {
  const n = new Map<string, number>();
  for (const s of spends) if (s.buyer) n.set(s.buyer, (n.get(s.buyer) ?? 0) + 1);
  return [...n.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([b]) => b)
    .slice(0, 6);
}

// Purchases grouped by trip, newest first.
export function tripsOf(spends: Spend[]) {
  const by = new Map<string, Spend[]>();
  for (const s of spends) by.set(s.trip, [...(by.get(s.trip) ?? []), s]);
  return [...by.values()]
    .map((lines) => {
      lines.sort((a, b) => a.line - b.line);
      const f = lines[0];
      return {
        key: f.trip,
        day: f.day,
        at: f.at,
        paidWith: f.paidWith,
        buyer: f.buyer,
        lines,
        total: lines.reduce((a, s) => a + s.amount, 0),
      };
    })
    .sort((a, b) => b.day.localeCompare(a.day) || b.at.localeCompare(a.at));
}
export type Trip = ReturnType<typeof tripsOf>[number];

// ---- which days the Money tab shows ------------------------------------------------------------

// This week, or a month: `back` 0 is this month so far, 1 last month, 2 the one before, and so on.
export type Period = { week: true } | { back: number };
export const MAX_BACK = 13; // a year of months, as far as purchases are kept to be entered
const monthOf = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1;
export function rangeFor(p: Period, today: string) {
  if ('week' in p) {
    const dow = new Date(today + 'T00:00:00Z').getUTCDay();
    return { from: addDays(today, -((dow + 6) % 7)), to: today };
  }
  const m = monthOf(today) - p.back;
  const from = `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`;
  if (p.back === 0) return { from, to: today };
  const next = m + 1;
  const to = addDays(`${Math.floor(next / 12)}-${String((next % 12) + 1).padStart(2, '0')}-01`, -1);
  return { from, to };
}
// The period a day falls in, for showing a purchase just saved: this week's view stays if it has it.
export function periodFor(day: string, now: Period, today: string): Period {
  const r = rangeFor(now, today);
  if (day >= r.from && day <= r.to) return now;
  return { back: Math.min(MAX_BACK, Math.max(0, monthOf(today) - monthOf(day))) };
}
