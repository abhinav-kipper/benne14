// Owner dashboard numbers, computed from order snapshots (so later price changes never change past
// reports). Pure functions: the API passes in the orders for a range of IST days.
import type { Customer } from './discounts';
import { packagingOf } from './pricing';
import {
  type Confirmer,
  addDays,
  counts,
  daysBetween,
  isPaid,
  istDay,
  istHour,
  type Order,
  type OrderType,
  type PayMethod,
} from './orders';

export { counts }; // the one rule for what counts as takings lives in lib/orders.ts
import { closeOn, SHOP } from './shop';

export interface DishRow {
  itemId: string;
  name: string;
  qty: number;
  amount: number;
}

// One bill in an hour's list on the busy-hours chart: just enough to recognise the order.
export interface HourBill {
  token: string;
  day: string;
  at: string;
  total: number;
  type: OrderType;
}
export const HOUR_BILLS = 20; // an hour lists its latest bills up to this many; `orders` is the full count

export interface Summary {
  takings: number; // paid, not refunded, whole rupees (bills are whole rupees)
  orders: number;
  avgBill: number;
  refunds: { count: number; amount: number };
  discounts: { count: number; amount: number }; // given through codes, already taken off the takings
  split: Record<PayMethod, number>;
  // Card and cash takings by who confirmed them (migration 0032): the staff's counter app or the owner
  // app. Orders from before it, and UPI, are in neither.
  confirmed: Record<Confirmer, { cash: number; card: number; orders: number }>;
  types: Record<OrderType, { orders: number; takings: number }>; // dine-in and takeaway; they add up to the totals
  dishes: DishRow[]; // by quantity, then amount
  extras: { qty: number; amount: number };
  packaging: { qty: number; amount: number }; // takeaway packaging charged: items packed, rupees before GST
  // shop hours, stretched to any order outside them; takings and bills follow the same counts() rule
  hours: { hour: number; orders: number; takings: number; bills: HourBill[] }[];
  days: { day: string; takings: number; orders: number }[]; // every day in the range, empty ones too
  gst: { taxable: number; cgst: number; sgst: number; roundOff: number; total: number }; // the four add up to total
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function summarize(all: Order[], fromDay: string, toDay: string): Summary {
  const kept = all.filter(counts);
  const refunded = all.filter((o) => isPaid(o) && o.refundedAt);
  const takings = kept.reduce((a, o) => a + o.total, 0);

  const split: Record<PayMethod, number> = { upi: 0, card: 0, cash: 0 };
  for (const o of kept) split[o.payMethod] += o.total;
  const confirmed: Summary['confirmed'] = {
    counter: { cash: 0, card: 0, orders: 0 },
    owner: { cash: 0, card: 0, orders: 0 },
  };
  for (const o of kept)
    if (o.confirmedBy && (o.payMethod === 'cash' || o.payMethod === 'card')) {
      confirmed[o.confirmedBy][o.payMethod] += o.total;
      confirmed[o.confirmedBy].orders += 1;
    }

  const dishes = new Map<string, DishRow>();
  const extras = { qty: 0, amount: 0 };
  const packaging = { qty: 0, amount: 0 };
  for (const o of kept)
    for (const l of o.lines) {
      if (l.pack) {
        packaging.qty += l.qty;
        packaging.amount += l.pack * l.qty;
      }
      const extra = l.mods.reduce((a, m) => a + m.price, 0);
      const d = dishes.get(l.itemId) ?? { itemId: l.itemId, name: l.name, qty: 0, amount: 0 };
      d.qty += l.qty;
      d.amount += (l.unitPrice - extra) * l.qty;
      dishes.set(l.itemId, d);
      for (const m of l.mods)
        if (m.price > 0) {
          extras.qty += l.qty;
          extras.amount += m.price * l.qty;
        }
    }

  const types: Summary['types'] = { dine_in: { orders: 0, takings: 0 }, takeaway: { orders: 0, takings: 0 } };
  for (const o of kept) {
    const t = o.type === 'dine_in' ? 'dine_in' : 'takeaway'; // an order with no type must not break the report
    types[t].orders += 1;
    types[t].takings += o.total;
  }

  const byHour = new Map<number, Order[]>();
  for (const o of kept) {
    const h = istHour(o.createdAt);
    byHour.set(h, byHour.get(h) ?? []);
    byHour.get(h)!.push(o);
  }
  const seen = [...byHour.keys()];
  const first = Math.min(SHOP.hours.open, ...seen);
  // the latest closing hour of any day in the range (a weekend day closes later)
  const closes = Array.from({ length: Math.max(1, Math.min(7, daysBetween(fromDay, toDay))) }, (_, i) =>
    closeOn(addDays(fromDay, i)),
  );
  const last = Math.max(Math.max(...closes) - 1, ...seen);
  const hours = Array.from({ length: last - first + 1 }, (_, i) => {
    const on = byHour.get(first + i) ?? [];
    return {
      hour: first + i,
      orders: on.length,
      takings: on.reduce((a, o) => a + o.total, 0),
      bills: [...on]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, HOUR_BILLS)
        .map((o) => ({ token: o.token, day: o.tokenDay, at: o.createdAt, total: o.total, type: o.type })),
    };
  });

  const n = daysBetween(fromDay, toDay);
  const days = Array.from({ length: Math.max(0, n) }, (_, i) => {
    const day = addDays(fromDay, i);
    const on = kept.filter((o) => o.tokenDay === day);
    return { day, takings: on.reduce((a, o) => a + o.total, 0), orders: on.length };
  });

  return {
    takings,
    orders: kept.length,
    avgBill: kept.length ? Math.round(takings / kept.length) : 0,
    refunds: { count: refunded.length, amount: refunded.reduce((a, o) => a + (o.refundAmount ?? o.total), 0) },
    discounts: { count: kept.filter((o) => o.savings > 0).length, amount: kept.reduce((a, o) => a + o.savings, 0) },
    split,
    confirmed,
    types,
    dishes: [...dishes.values()].sort((a, b) => b.qty - a.qty || b.amount - a.amount),
    extras,
    packaging,
    hours,
    days,
    gst: {
      taxable: r2(kept.reduce((a, o) => a + o.subtotal, 0)),
      cgst: r2(kept.reduce((a, o) => a + o.cgst, 0)),
      sgst: r2(kept.reduce((a, o) => a + o.sgst, 0)),
      roundOff: r2(kept.reduce((a, o) => a + o.roundOff, 0)),
      total: takings,
    },
  };
}

// The period just before [from, to], of the same length (yesterday for a day, the 7 days before a week…).
export function previousPeriod(fromDay: string, toDay: string) {
  const n = daysBetween(fromDay, toDay);
  return { from: addDays(fromDay, -n), to: addDays(fromDay, -1) };
}

// How many of an hour's bills its list leaves out (the "and 7 more" under a very busy hour).
export const billsNotListed = (h: { orders: number; bills: unknown[] }) => Math.max(0, h.orders - h.bills.length);

// Dishes on the menu that sold nothing in a summary's period. Test-only dishes, hidden ones and
// unpublished drafts are not on sale, so they are left out. In menu order.
export function notSelling<T extends { id: string; testOnly?: boolean; hidden?: boolean; draft?: boolean }>(
  dishes: DishRow[],
  items: T[],
): T[] {
  const sold = new Set(dishes.filter((d) => d.qty > 0).map((d) => d.itemId));
  return items.filter((i) => !i.testOnly && !i.hidden && !i.draft && !sold.has(i.id));
}

// The same weekday a week before a day: what it took in all, and (when asked for a moment in that
// day) what it had taken by then, so today at 1 pm is compared with last week at 1 pm.
export interface WeekAgo {
  day: string;
  takings: number;
  byNow: number | null; // null: no moment to compare at (the day asked about is over)
}
// Days are the shop's own (IST) days: an order belongs to its `tokenDay`, as everywhere else here.
// "By this time" is the same moment exactly seven days earlier (India has no clock changes, so
// that is the same time of day), compared as instants, not as text.
export function weekAgo(orders: Order[], day: string, nowIso?: string): WeekAgo {
  const then = addDays(day, -7);
  const kept = orders.filter((o) => o.tokenDay === then && counts(o));
  const sum = (list: Order[]) => list.reduce((a, o) => a + o.total, 0);
  const cut = nowIso ? Date.parse(nowIso) - 7 * 86_400_000 : null;
  return {
    day: then,
    takings: sum(kept),
    byNow: cut === null ? null : sum(kept.filter((o) => Date.parse(o.createdAt) <= cut)),
  };
}

// "₹420 more than last Monday by this time". Nothing to say when the shop took nothing that day
// (closed, or before it opened for business): a comparison with zero tells the owner nothing.
export function weekAgoLine(takings: number, w: WeekAgo): { text: string; down: boolean } | null {
  if (w.takings <= 0) return null;
  const weekday = new Date(w.day + 'T12:00:00Z').toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' });
  const than = `last ${weekday}${w.byNow === null ? '' : ' by this time'}`;
  const diff = takings - (w.byNow ?? w.takings);
  if (diff === 0) return { text: `Same as ${than}`, down: false };
  return {
    text: `₹${Math.abs(diff).toLocaleString('en-IN')} ${diff > 0 ? 'more' : 'less'} than ${than}`,
    down: diff < 0,
  };
}

// ---------- CSV for the CA ----------
const cell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  // Quote when needed, and defuse spreadsheet formulas (a name like "=HYPERLINK(…)" must stay text).
  // A plain negative number (the discount line) is a number, not a formula: it must stay summable.
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const csv = (rows: unknown[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
const istTime = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(11, 16);

// How a bill's money is traced: the gateway's own payment id (to match against Easebuzz's
// settlement report), or that a person said it was paid (UPI with no gateway id: check it), or
// nothing for card and cash, which are always confirmed at the counter.
export const payRefOf = (o: Pick<Order, 'payMethod' | 'payRef' | 'payGateway'>) =>
  o.payRef
    ? `${o.payGateway ? o.payGateway[0].toUpperCase() + o.payGateway.slice(1) + ' ' : ''}${o.payRef}`
    : o.payMethod === 'upi'
      ? 'Marked paid by hand'
      : '';

const refundDay = (iso?: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? istDay(new Date(iso)) : '');

export function billsCsv(all: Order[]) {
  const rows: unknown[][] = [
    [
      'Date',
      'Time',
      'Invoice',
      'Order',
      'Type',
      'Payment',
      'Items',
      'Discount',
      'Code',
      'Packaging',
      'Taxable value',
      'CGST',
      'SGST',
      'Round off',
      'Total',
      'Refunded',
      'Refund reason',
      'Refunded on',
      'Payment reference',
    ],
  ];
  for (const o of all.filter(isPaid)) {
    rows.push([
      o.tokenDay,
      istTime(o.createdAt),
      o.invoiceNo ?? '',
      o.token,
      o.type === 'dine_in' ? 'Dine-in' : 'Takeaway',
      o.payMethod.toUpperCase(),
      o.lines.map((l) => `${l.qty} x ${l.name}${l.reward ? ' (free, 5th visit)' : ''}`).join('; '),
      o.savings ? o.savings.toFixed(2) : '',
      o.discountCode ?? '',
      packagingOf(o.lines) ? packagingOf(o.lines).toFixed(2) : '',
      o.subtotal.toFixed(2),
      o.cgst.toFixed(2),
      o.sgst.toFixed(2),
      o.roundOff.toFixed(2),
      o.total.toFixed(2),
      o.refundedAt ? (o.refundAmount ?? o.total).toFixed(2) : '',
      o.refundReason ?? '',
      refundDay(o.refundedAt), // may be days after the sale, in another month
      payRefOf(o),
    ]);
  }
  return csv(rows);
}

export function gstCsv(all: Order[], fromDay: string, toDay: string) {
  const rows: unknown[][] = [['Date', 'Bills', 'Taxable value', 'CGST 2.5%', 'SGST 2.5%', 'Round off', 'Total']];
  for (const d of summarize(all, fromDay, toDay).days) {
    const s = summarize(
      all.filter((o) => o.tokenDay === d.day),
      d.day,
      d.day,
    );
    rows.push([
      d.day,
      s.orders,
      s.gst.taxable.toFixed(2),
      s.gst.cgst.toFixed(2),
      s.gst.sgst.toFixed(2),
      s.gst.roundOff.toFixed(2),
      s.gst.total.toFixed(2),
    ]);
  }
  return csv(rows);
}

export function dishesCsv(all: Order[], fromDay: string, toDay: string) {
  const s = summarize(all, fromDay, toDay);
  return csv([
    ['Dish', 'Sold', 'Amount (before GST)'],
    ...s.dishes.map((d) => [d.name, d.qty, d.amount.toFixed(2)]),
    ['Extras', s.extras.qty, s.extras.amount.toFixed(2)],
    ...(s.packaging.amount ? [['Packaging (takeaway)', s.packaging.qty, s.packaging.amount.toFixed(2)]] : []),
    ...(s.discounts.amount ? [['Discount codes', s.discounts.count, (-s.discounts.amount).toFixed(2)]] : []),
  ]);
}

// The customer list for a WhatsApp or SMS tool. Numbers with +91 so they import as they are.
export function customersCsv(list: Customer[]) {
  return csv([
    ['Phone', 'Name', 'Orders', 'Spent', 'First order', 'Last order', 'Agreed to offers'],
    ...list.map((c) => [
      `91${c.phone}`,
      c.name ?? '',
      c.orders,
      c.spent.toFixed(2),
      c.firstOrderAt.slice(0, 10),
      c.lastOrderAt.slice(0, 10),
      (c.offers ?? true) ? 'Yes' : 'No',
    ]),
  ]);
}

// A day's takings short enough to sit on its bar: ₹850, ₹3.3k, ₹125k. The exact amount shows on a tap.
export function shortInr(n: number): string {
  if (n < 1000) return `₹${n}`;
  if (n >= 100_000) return `₹${Math.round(n / 1000)}k`;
  const hundreds = Math.round(n / 100);
  return `₹${Math.floor(hundreds / 10)}${hundreds % 10 ? `.${hundreds % 10}` : ''}k`;
}

// ---------- The owner app's headlines ----------
// Each section of Today and Reports opens with one line that gives the answer before the chart:
// `text` in ink, `accent` (the figure) in the brand colour. null = nothing to say (no orders): the
// screen then shows its plain "no orders" line. A tie is said as a tie, never settled by list order.
export interface Headline {
  text: string;
  accent: string;
}
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const both = (names: string[]) =>
  names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
const dayName = (day: string, long: boolean) =>
  new Date(day + 'T12:00:00Z').toLocaleDateString(
    'en-IN',
    long ? { weekday: 'long', timeZone: 'UTC' } : { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' },
  );

// The best day of a range. A week names the weekday; longer ranges name the date as well.
export function bestDayLine(days: Summary['days']): Headline | null {
  const max = Math.max(...days.map((d) => d.takings), 0);
  if (max <= 0 || days.length < 2) return null;
  const top = days.filter((d) => d.takings === max);
  const long = days.length <= 7;
  if (top.length === 1) return { text: `${dayName(top[0].day, long)} was the best day,`, accent: rupees(max) };
  if (top.length === 2)
    return { text: `${both(top.map((d) => dayName(d.day, long)))} tied,`, accent: `${rupees(max)} each` };
  return { text: `${top.length} days tied for best,`, accent: `${rupees(max)} each` };
}

// How people paid: the leading way and its share of the money.
export function payLine(split: Summary['split']): Headline | null {
  const parts = (
    [
      ['UPI', split.upi],
      ['card', split.card],
      ['cash', split.cash],
    ] as const
  ).filter(([, v]) => v > 0);
  const total = parts.reduce((a, [, v]) => a + v, 0);
  if (total <= 0) return null;
  const max = Math.max(...parts.map(([, v]) => v));
  const top = parts.filter(([, v]) => v === max).map(([k]) => k);
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  if (parts.length === 1) return { text: `All by ${top[0]},`, accent: rupees(total) };
  if (top.length > 1) return { text: `${cap(both([...top]))} level,`, accent: `${rupees(max)} each` };
  const pct = Math.floor((max * 100) / total); // rounded down, so "almost all" is never said of less
  const lead = pct >= 80 ? `Almost all by ${top[0]},` : pct >= 50 ? `Mostly ${top[0]},` : `${cap(top[0])} leads,`;
  return { text: lead, accent: `${pct}%` };
}

// What sold most (by count, as the list is ordered).
export function dishLine(dishes: DishRow[]): Headline | null {
  if (dishes.length === 0) return null;
  const max = Math.max(...dishes.map((d) => d.qty));
  const top = dishes.filter((d) => d.qty === max);
  if (top.length === 1) return { text: `${top[0].name} leads,`, accent: `${max} sold` };
  if (top.length === 2) return { text: `${both(top.map((d) => d.name))} lead,`, accent: `${max} sold each` };
  return { text: `${top.length} dishes lead,`, accent: `${max} sold each` };
}

// The busiest hour. Over several days the count is that hour's orders across all of them.
export function hoursLine(hours: Summary['hours'], days: number): Headline | null {
  const max = Math.max(...hours.map((h) => h.orders), 0);
  if (max <= 0) return null;
  const top = hours.filter((h) => h.orders === max);
  const n = `${max} ${max === 1 ? 'order' : 'orders'}`;
  const count = days > 1 ? `${n} in all` : n;
  if (top.length === 1) return { text: `Busiest at ${hourName(top[0].hour)},`, accent: count };
  if (top.length === 2)
    return {
      text: `Busiest at ${both(top.map((h) => hourName(h.hour)))},`,
      accent: `${n} each`,
    };
  return { text: `${top.length} hours equally busy,`, accent: `${n} each` };
}

// The kitchen right now, in the order the work moves.
export function kitchenLine(waiting: number, cooking: number, ready: number): Headline {
  if (waiting + cooking + ready === 0) return { text: 'Nothing in the kitchen', accent: '' };
  if (waiting + cooking === 0) return { text: 'Nothing cooking,', accent: `${ready} ready` };
  if (cooking === 0) return { text: `${waiting} waiting,`, accent: 'none on the tawa' };
  return { text: waiting ? `${waiting} waiting,` : 'None waiting,', accent: `${cooking} on the tawa` };
}

// The sentence under a report's big figure: how many orders made it, and how that compares.
// `span` is "in these 7 days" / "on this day" / …, `before` is "the week before" / ….
export function takingsLine(
  now: { takings: number; orders: number },
  was: { takings: number } | undefined,
  span: string,
  before: string,
): { lead: string; orders: string; change: string; down: boolean } {
  if (now.orders === 0) return { lead: `No orders ${span}.`, orders: '', change: '', down: false };
  const lead = `taken ${span} from `;
  const orders = `${now.orders} ${now.orders === 1 ? 'order' : 'orders'}`;
  if (!was) return { lead, orders, change: '', down: false };
  const diff = now.takings - was.takings;
  if (was.takings <= 0) return { lead, orders, change: `Nothing was taken in ${before}.`, down: false };
  if (diff === 0) return { lead, orders, change: `The same as ${before}.`, down: false };
  return {
    lead,
    orders,
    change: `${rupees(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${before}`,
    down: diff < 0,
  };
}
