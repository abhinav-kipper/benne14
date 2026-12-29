import { describe, expect, it } from 'vitest';
import {
  billsCsv,
  billsNotListed,
  dishesCsv,
  gstCsv,
  HOUR_BILLS,
  notSelling,
  previousPeriod,
  summarize,
  payRefOf,
  shortInr,
  bestDayLine,
  payLine,
  dishLine,
  hoursLine,
  kitchenLine,
  takingsLine,
  weekAgo,
  weekAgoLine,
} from '@/lib/reports';
import { priceOrder } from '@/lib/pricing';
import type { Order, OrderStatus, PayMethod } from '@/lib/orders';

let n = 0;
function order(
  day: string,
  hhmm: string,
  status: OrderStatus,
  pay: PayMethod,
  cart: Parameters<typeof priceOrder>[0],
  extra: Partial<Order> = {},
): Order {
  const p = priceOrder(cart);
  const createdAt = new Date(Date.parse(`${day}T${hhmm}:00+05:30`)).toISOString();
  return {
    ...p,
    id: `o${n}`,
    token: String(++n),
    tokenDay: day,
    type: 'takeaway',
    customerName: null,
    payMethod: pay,
    status,
    createdAt,
    updatedAt: createdAt,
    paidAt: null,
    readyAt: null,
    ...extra,
  };
}
const dosa = [{ itemId: 'masala-dosa', qty: 2, choices: { dosaExtras: ['benne'] }, notes: [] }]; // 2 × (209 + 25) = 468, GST 23 (11.50 + 11.50) → 491
const tea = [{ itemId: 'masala-tea', qty: 1, choices: {}, notes: [] }]; // 49 + 2 → 51

describe('owner reports', () => {
  const day = '2026-11-13';
  const orders = [
    order(day, '08:30', 'handed_over', 'upi', dosa),
    order(day, '08:45', 'cooking', 'cash', tea),
    order(day, '09:10', 'ready', 'card', tea),
    order(day, '09:20', 'handed_over', 'upi', tea, {
      refundedAt: '2026-11-13T04:00:00Z',
      refundReason: 'Wrong order',
      refundAmount: 51,
    }),
    order(day, '09:30', 'cancelled', 'upi', dosa), // never paid
    order(day, '09:40', 'pending_payment', 'upi', dosa), // QR still open
    order(day, '09:50', 'awaiting_cash', 'cash', dosa), // not confirmed yet
    order(day, '23:30', 'new', 'cash', tea), // after the usual hours
  ];
  const s = summarize(orders, day, day);

  it('counts paid orders only; refunds come off and are shown on their own', () => {
    expect(s.orders).toBe(4);
    expect(s.takings).toBe(491 + 51 + 51 + 51);
    expect(s.refunds).toEqual({ count: 1, amount: 51 });
    expect(s.avgBill).toBe(Math.round(644 / 4));
  });

  it('splits takings by payment type', () => {
    expect(s.split).toEqual({ upi: 491, card: 51, cash: 102 });
  });

  it('splits card and cash takings by who confirmed them: the counter app, the owner app, or not recorded', () => {
    const marked = [
      order(day, '10:00', 'handed_over', 'cash', tea, { confirmedBy: 'counter' }),
      order(day, '10:05', 'new', 'cash', dosa, { confirmedBy: 'counter' }),
      order(day, '10:10', 'ready', 'card', tea, { confirmedBy: 'owner' }),
      order(day, '10:15', 'cancelled', 'cash', tea, { confirmedBy: 'counter' }), // customer left: no money
      order(day, '10:20', 'handed_over', 'card', tea, {
        confirmedBy: 'counter',
        refundedAt: '2026-11-13T05:00:00Z',
        refundReason: 'Wrong order',
        refundAmount: 51,
      }), // refunded: not takings
    ];
    expect(summarize(marked, day, day).confirmed).toEqual({
      counter: { cash: 51 + 491, card: 0, orders: 2 },
      owner: { cash: 0, card: 51, orders: 1 },
    });
    // orders from before the counter app (nobody recorded) count in neither
    expect(s.confirmed).toEqual({ counter: { cash: 0, card: 0, orders: 0 }, owner: { cash: 0, card: 0, orders: 0 } });
  });

  it('dish amounts exclude extras, which have their own line', () => {
    expect(s.dishes[0]).toMatchObject({ itemId: 'masala-tea', qty: 3, amount: 147 });
    expect(s.dishes[1]).toMatchObject({ itemId: 'masala-dosa', qty: 2, amount: 418 });
    expect(s.extras).toEqual({ qty: 2, amount: 50 });
    expect(s.dishes.reduce((a, d) => a + d.amount, 0) + s.extras.amount).toBe(s.gst.taxable);
  });

  it('GST adds up to the takings', () => {
    expect(Math.round((s.gst.taxable + s.gst.cgst + s.gst.sgst + s.gst.roundOff) * 100)).toBe(s.gst.total * 100);
    expect(s.gst.total).toBe(s.takings);
  });

  it('busy hours cover the shop day and stretch to late orders', () => {
    expect(s.hours[0].hour).toBe(8);
    expect(s.hours.at(-1)!.hour).toBe(23);
    expect(s.hours.find((h) => h.hour === 8)!.orders).toBe(2);
    expect(s.hours.find((h) => h.hour === 9)!.orders).toBe(1);
  });

  it('lists every day in a range, empty days too', () => {
    const w = summarize(orders, '2026-11-07', day);
    expect(w.days.map((d) => d.day)).toEqual([
      '2026-11-07',
      '2026-11-08',
      '2026-11-09',
      '2026-11-10',
      '2026-11-11',
      '2026-11-12',
      '2026-11-13',
    ]);
    expect(w.days.at(-1)!.takings).toBe(644);
    expect(w.days[0]).toEqual({ day: '2026-11-07', takings: 0, orders: 0 });
  });

  it('compares with the period just before, of the same length', () => {
    expect(previousPeriod(day, day)).toEqual({ from: '2026-11-12', to: '2026-11-12' }); // yesterday
    expect(previousPeriod('2026-11-07', day)).toEqual({ from: '2026-10-31', to: '2026-11-06' });
    expect(previousPeriod('2026-03-01', '2026-03-31')).toEqual({ from: '2026-01-29', to: '2026-02-28' });
  });

  it('is empty, not broken, for a day with no orders', () => {
    const e = summarize([], day, day);
    expect(e).toMatchObject({ takings: 0, orders: 0, avgBill: 0, refunds: { count: 0, amount: 0 } });
  });

  it('busy hours run to the day’s closing time: 10 pm on a weekday, 11 pm at the weekend', () => {
    expect(summarize([], '2026-12-04', '2026-12-04').hours.at(-1)!.hour).toBe(21); // Friday: the 9 pm hour is the last
    expect(summarize([], '2026-12-05', '2026-12-05').hours.at(-1)!.hour).toBe(22); // Saturday
    expect(summarize([], '2026-11-30', '2026-12-06').hours.at(-1)!.hour).toBe(22); // a week with a weekend in it
  });

  it('CSV for the CA: paid bills (refunds marked), GST per day, dishes', () => {
    const bills = billsCsv(orders).trim().split('\r\n');
    expect(bills).toHaveLength(1 + 5); // header + 4 counted + 1 refunded
    expect(bills.find((l) => l.includes('Wrong order'))).toContain('51.00');
    const gst = gstCsv(orders, day, day).trim().split('\r\n');
    expect(gst[1]).toBe(`${day},4,615.00,15.39,15.39,-1.78,644.00`); // each bill's own tax and round off, added up
    expect(dishesCsv(orders, day, day)).toContain('Extras,2,50.00');
  });

  it('the bills file says when a refund was recorded and how each payment can be traced', () => {
    const rows = billsCsv([
      order(day, '10:00', 'handed_over', 'upi', tea, { payGateway: 'instacollect', payRef: 'IC123ABC' }),
      order(day, '10:05', 'handed_over', 'upi', tea), // someone said it was paid
      order(day, '10:10', 'handed_over', 'cash', tea),
      order(day, '10:15', 'handed_over', 'card', tea, {
        refundedAt: '2026-11-18T19:00:00Z', // five days later, past midnight in India
        refundReason: 'Paid twice',
        refundAmount: 51,
      }),
    ])
      .trim()
      .split('\r\n')
      .map((r) => r.split(','));
    expect(rows[0].slice(-2)).toEqual(['Refunded on', 'Payment reference']);
    expect(rows[1].slice(-2)).toEqual(['', 'Instacollect IC123ABC']);
    expect(rows[2].slice(-2)).toEqual(['', 'Marked paid by hand']);
    expect(rows[3].slice(-2)).toEqual(['', '']);
    expect(rows[4].slice(-2)).toEqual(['2026-11-19', '']);
    expect(rows[4][0]).toBe(day); // the bill stays on the day of the sale
    expect(rows.every((r) => r.length === rows[0].length)).toBe(true);
    expect(payRefOf({ payMethod: 'upi', payRef: 'E1', payGateway: null })).toBe('E1');
  });

  it('a refund recorded days later comes off the day of the sale, whenever the report is made', () => {
    const sale = order(day, '10:00', 'handed_over', 'upi', tea);
    const before = summarize([sale], day, day);
    const after = summarize([{ ...sale, refundedAt: '2026-11-18T10:00:00Z', refundAmount: sale.total }], day, day);
    expect(before.takings).toBe(51);
    expect(after.takings).toBe(0);
    expect(after.orders).toBe(0);
    expect(after.refunds).toEqual({ count: 1, amount: 51 });
    expect(after.gst.total).toBe(0);
    expect(after.dishes).toEqual([]);
  });

  it('CSV cells are quoted, and names cannot become spreadsheet formulas', () => {
    const evil = order(day, '10:00', 'handed_over', 'cash', tea, {
      refundedAt: 'x',
      refundReason: '=HYPERLINK("http://x","click"), "quoted"',
    });
    const row = billsCsv([evil]).trim().split('\r\n')[1];
    expect(row).toContain(`"'=HYPERLINK(""http://x"",""click""), ""quoted"""`);
  });

  it('each busy hour carries its takings and its bills, by the same rule as the totals', () => {
    const at8 = s.hours.find((h) => h.hour === 8)!;
    expect(at8.takings).toBe(491 + 51);
    expect(at8.bills.map((b) => b.total)).toEqual([51, 491]); // latest first
    expect(at8.bills[1]).toEqual({
      token: orders[0].token,
      day,
      at: orders[0].createdAt,
      total: 491,
      type: 'takeaway',
    });
    const at9 = s.hours.find((h) => h.hour === 9)!; // one paid; the refund, the cancelled and the unpaid are left out
    expect(at9).toMatchObject({ orders: 1, takings: 51 });
    expect(at9.bills).toHaveLength(1);
    expect(s.hours.find((h) => h.hour === 10)).toMatchObject({ orders: 0, takings: 0, bills: [] });
    expect(s.hours.reduce((a, h) => a + h.takings, 0)).toBe(s.takings);
    expect(s.hours.every((h) => Number.isInteger(h.takings))).toBe(true);
  });

  it('a very busy hour lists only its latest bills, but still counts them all', () => {
    const many = Array.from({ length: HOUR_BILLS + 5 }, (_, i) =>
      order(day, `12:${String(i).padStart(2, '0')}`, 'handed_over', 'upi', tea),
    );
    const noon = summarize(many, day, day).hours.find((h) => h.hour === 12)!;
    expect(noon.orders).toBe(HOUR_BILLS + 5);
    expect(noon.takings).toBe(51 * (HOUR_BILLS + 5));
    expect(noon.bills).toHaveLength(HOUR_BILLS);
    expect(noon.bills[0].token).toBe(many.at(-1)!.token);
    expect(billsNotListed(noon)).toBe(5); // "and 5 more" under the list
    expect(billsNotListed(s.hours[0])).toBe(0);
    expect(billsNotListed({ orders: 0, bills: [] })).toBe(0);
  });

  it('splits orders and takings into dine-in and takeaway, adding up to the totals', () => {
    const mixed = [
      order(day, '10:00', 'handed_over', 'upi', dosa, { type: 'dine_in' }),
      order(day, '10:05', 'ready', 'cash', tea, { type: 'dine_in' }),
      order(day, '10:10', 'new', 'upi', tea),
      order(day, '10:15', 'cancelled', 'upi', dosa, { type: 'dine_in' }), // never paid
      order(day, '10:20', 'handed_over', 'upi', dosa, { refundedAt: '2026-11-13T06:00:00Z' }), // refunded
    ];
    const m = summarize(mixed, day, day);
    expect(m.types).toEqual({ dine_in: { orders: 2, takings: 542 }, takeaway: { orders: 1, takings: 51 } });
    expect(m.types.dine_in.orders + m.types.takeaway.orders).toBe(m.orders);
    expect(m.types.dine_in.takings + m.types.takeaway.takings).toBe(m.takings);
    expect(summarize([], day, day).types).toEqual({
      dine_in: { orders: 0, takings: 0 },
      takeaway: { orders: 0, takings: 0 },
    });
  });

  it('names the dishes on the menu that did not sell, leaving out what is not on sale', () => {
    const menu = [
      { id: 'masala-dosa', name: 'Masala Dosa' },
      { id: 'plain-dosa', name: 'Plain Dosa' },
      { id: 'masala-tea', name: 'Masala Tea' },
      { id: 'test-1', name: 'Test', testOnly: true },
      { id: 'c-abc123', name: 'Old special', hidden: true },
      { id: 'c-def456', name: 'Not out yet', draft: true },
      { id: 'filter-coffee', name: 'Filter Coffee' },
    ];
    expect(notSelling(s.dishes, menu).map((i) => i.id)).toEqual(['plain-dosa', 'filter-coffee']); // menu order
    expect(notSelling([], menu)).toHaveLength(4);
    expect(notSelling(s.dishes, [])).toEqual([]);
  });

  it('compares today with the same weekday a week ago, up to the same time of day', () => {
    const friday = '2026-11-20'; // a week after `day`
    const w = weekAgo(orders, friday, '2026-11-20T03:35:00.000Z'); // 09:05 IST
    expect(w).toEqual({ day, takings: 644, byNow: 491 + 51 }); // only the two bills before 09:05 that day
    expect(weekAgo(orders, friday, '2026-11-20T02:00:00.000Z').byNow).toBe(0); // 07:30: nothing sold yet
    expect(weekAgo(orders, friday)).toEqual({ day, takings: 644, byNow: null }); // a past day: the whole day
    expect(weekAgo(orders, '2026-11-21').takings).toBe(0); // only that one day is looked at
  });

  it('says the comparison in words, and says nothing when last week has no takings', () => {
    const w = { day, takings: 644, byNow: 542 };
    expect(weekAgoLine(962, w)).toEqual({ text: '₹420 more than last Friday by this time', down: false });
    expect(weekAgoLine(500, w)).toEqual({ text: '₹42 less than last Friday by this time', down: true });
    expect(weekAgoLine(542, w)).toEqual({ text: 'Same as last Friday by this time', down: false });
    expect(weekAgoLine(1000, { ...w, byNow: null })).toEqual({ text: '₹356 more than last Friday', down: false });
    expect(weekAgoLine(125000, { ...w, byNow: 0 })?.text).toBe('₹1,25,000 more than last Friday by this time');
    expect(weekAgoLine(500, { day, takings: 0, byNow: 0 })).toBeNull();
  });

  it('hours and order types each add up exactly to the totals; unpaid, cancelled and refunded orders are in neither', () => {
    const mixed = [
      ...orders, // paid, refunded, cancelled, QR open, cash not confirmed, one after hours
      order(day, '12:10', 'handed_over', 'upi', dosa, { type: 'dine_in' }),
      order(day, '12:20', 'cancelled', 'upi', dosa, { type: 'dine_in' }),
      order(day, '12:30', 'ready', 'card', tea, { type: 'dine_in', refundedAt: '2026-11-13T08:00:00Z' }),
      order(day, '12:40', 'awaiting_cash', 'cash', tea, { type: 'dine_in' }),
    ];
    const m = summarize(mixed, day, day);
    const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
    expect(m.takings).toBe(644 + 491);
    expect(sum(m.hours.map((h) => h.takings))).toBe(m.takings);
    expect(sum(m.hours.map((h) => h.orders))).toBe(m.orders);
    expect(m.types.dine_in.takings + m.types.takeaway.takings).toBe(m.takings);
    expect(m.types.dine_in.orders + m.types.takeaway.orders).toBe(m.orders);
    expect(m.types.dine_in).toEqual({ orders: 1, takings: 491 });
    // an hour's list holds only orders that count as takings
    const listed = m.hours.flatMap((h) => h.bills.map((b) => b.token));
    const counted = mixed.filter(
      (o) => !['cancelled', 'pending_payment', 'awaiting_cash'].includes(o.status) && !o.refundedAt,
    );
    expect(listed.sort()).toEqual(counted.map((o) => o.token).sort());
    expect(m.hours.find((h) => h.hour === 12)!.bills).toHaveLength(1);
    for (const h of m.hours) {
      expect(Number.isInteger(h.takings)).toBe(true);
      expect(sum(h.bills.map((b) => b.total))).toBe(h.takings);
      expect(h.bills.every((b) => Number.isInteger(b.total))).toBe(true);
    }
    expect(Number.isInteger(m.types.dine_in.takings) && Number.isInteger(m.types.takeaway.takings)).toBe(true);
  });

  it('a week ago is an IST day: around midnight only that day, and only up to the same IST time', () => {
    const last = '2026-11-13',
      now = '2026-11-20';
    const around = [
      order('2026-11-12', '23:55', 'handed_over', 'upi', dosa), // the evening before: another day
      order(last, '00:05', 'handed_over', 'upi', tea), // just after midnight IST (18:35 UTC the day before)
      order(last, '23:50', 'handed_over', 'upi', tea),
      order('2026-11-14', '00:02', 'handed_over', 'upi', dosa), // the next day
    ];
    const istNow = (hhmm: string) => new Date(Date.parse(`${now}T${hhmm}:00+05:30`)).toISOString();
    expect(weekAgo(around, now, istNow('00:01'))).toEqual({ day: last, takings: 102, byNow: 0 });
    expect(weekAgo(around, now, istNow('00:10')).byNow).toBe(51);
    expect(weekAgo(around, now, istNow('23:59')).byNow).toBe(102);
    // the database may write the same instant with an offset and no "Z": still the same moment
    const offset = around.map((o) => ({ ...o, createdAt: o.createdAt.replace('.000Z', '+00:00') }));
    expect(weekAgo(offset, now, istNow('00:10')).byNow).toBe(51);
    // refunded and unpaid orders that day are not takings there either
    const void2 = [
      order(last, '10:00', 'handed_over', 'upi', dosa, { refundedAt: '2026-11-13T06:00:00Z' }),
      order(last, '10:05', 'cancelled', 'upi', dosa),
      order(last, '10:10', 'awaiting_cash', 'cash', dosa),
    ];
    expect(weekAgo(void2, now, istNow('12:00'))).toEqual({ day: last, takings: 0, byNow: 0 });
  });

  it('a week-ago day with no orders gives zeros, and no line on the slip', () => {
    const w = weekAgo([], '2026-11-20', '2026-11-20T10:00:00.000Z');
    expect(w).toEqual({ day: '2026-11-13', takings: 0, byNow: 0 });
    expect(weekAgoLine(900, w)).toBeNull();
    expect(weekAgoLine(900, weekAgo([], '2026-11-20'))).toBeNull();
  });
});

describe('shortInr', () => {
  it('keeps small amounts exact and shortens thousands to one decimal', () => {
    expect(shortInr(0)).toBe('₹0');
    expect(shortInr(850)).toBe('₹850');
    expect(shortInr(999)).toBe('₹999');
    expect(shortInr(1000)).toBe('₹1k');
    expect(shortInr(3275)).toBe('₹3.3k');
    expect(shortInr(9960)).toBe('₹10k');
    expect(shortInr(12_345)).toBe('₹12.3k');
    expect(shortInr(125_400)).toBe('₹125k');
  });
});

describe('headlines', () => {
  const day = (d: string, takings: number) => ({ day: d, takings, orders: takings ? 1 : 0 });
  it('names the best day, says a tie as a tie, and says nothing of an empty range or a single day', () => {
    const week = [day('2026-11-27', 500), day('2026-11-28', 9210), day('2026-11-29', 8340)];
    expect(bestDayLine(week)).toEqual({ text: 'Saturday was the best day,', accent: '₹9,210' });
    expect(bestDayLine([day('2026-11-28', 700), day('2026-11-29', 700)])).toEqual({
      text: 'Saturday and Sunday tied,',
      accent: '₹700 each',
    });
    expect(bestDayLine([day('2026-11-27', 7), day('2026-11-28', 7), day('2026-11-29', 7)])?.text).toBe(
      '3 days tied for best,',
    );
    expect(bestDayLine([day('2026-11-28', 0), day('2026-11-29', 0)])).toBeNull();
    expect(bestDayLine([day('2026-11-28', 900)])).toBeNull();
    const month = Array.from({ length: 30 }, (_, i) =>
      day(`2026-11-${String(i + 1).padStart(2, '0')}`, i === 27 ? 9 : 1),
    );
    expect(bestDayLine(month)?.text).toBe('Sat, 28 Nov was the best day,');
  });
  it('says how people paid without overstating the share', () => {
    expect(payLine({ upi: 41900, card: 4180, cash: 2180 })).toEqual({ text: 'Almost all by UPI,', accent: '86%' });
    expect(payLine({ upi: 799, card: 201, cash: 0 })).toEqual({ text: 'Mostly UPI,', accent: '79%' });
    expect(payLine({ upi: 40, card: 35, cash: 25 })).toEqual({ text: 'UPI leads,', accent: '40%' });
    expect(payLine({ upi: 0, card: 0, cash: 3275 })).toEqual({ text: 'All by cash,', accent: '₹3,275' });
    expect(payLine({ upi: 500, card: 500, cash: 0 })).toEqual({ text: 'UPI and card level,', accent: '₹500 each' });
    expect(payLine({ upi: 0, card: 0, cash: 0 })).toBeNull();
  });
  it('names the leading dish, or the dishes that share the lead', () => {
    const d = (name: string, qty: number) => ({ itemId: name, name, qty, amount: qty * 100 });
    expect(dishLine([d('Masala Dosa', 11), d('Filter Coffee', 9)])).toEqual({
      text: 'Masala Dosa leads,',
      accent: '11 sold',
    });
    expect(dishLine([d('Masala Dosa', 4), d('Filter Coffee', 4)])).toEqual({
      text: 'Masala Dosa and Filter Coffee lead,',
      accent: '4 sold each',
    });
    expect(dishLine([d('A', 2), d('B', 2), d('C', 2)])?.text).toBe('3 dishes lead,');
    expect(dishLine([])).toBeNull();
  });
  it('names the busiest hour, and gives no count for an average over several days', () => {
    const h = (hour: number, orders: number) => ({ hour, orders, takings: 0, bills: [] });
    expect(hoursLine([h(9, 3), h(10, 21), h(19, 19)], 1)).toEqual({ text: 'Busiest at 10 am,', accent: '21 orders' });
    expect(hoursLine([h(10, 5), h(19, 5)], 1)).toEqual({ text: 'Busiest at 10 am and 7 pm,', accent: '5 orders each' });
    expect(hoursLine([h(12, 1)], 1)?.accent).toBe('1 order');
    expect(hoursLine([h(0, 4), h(10, 2)], 7)).toEqual({ text: 'Busiest at 12 am,', accent: '4 orders in all' });
    expect(hoursLine([h(9, 0)], 1)).toBeNull();
  });
  it('describes the kitchen in every state', () => {
    expect(kitchenLine(2, 3, 1)).toEqual({ text: '2 waiting,', accent: '3 on the tawa' });
    expect(kitchenLine(0, 3, 0)).toEqual({ text: 'None waiting,', accent: '3 on the tawa' });
    expect(kitchenLine(2, 0, 0)).toEqual({ text: '2 waiting,', accent: 'none on the tawa' });
    expect(kitchenLine(0, 0, 4)).toEqual({ text: 'Nothing cooking,', accent: '4 ready' });
    expect(kitchenLine(0, 0, 0).text).toBe('Nothing in the kitchen');
  });
  it('writes the sentence under the takings for more, less, the same, nothing before and no orders', () => {
    const t = (now: number, orders: number, was?: number) =>
      takingsLine(
        { takings: now, orders },
        was === undefined ? undefined : { takings: was },
        'in these 7 days',
        'the week before',
      );
    expect(t(48260, 187, 45120)).toEqual({
      lead: 'taken in these 7 days from ',
      orders: '187 orders',
      change: '₹3,140 more than the week before',
      down: false,
    });
    expect(t(100, 1, 400)).toMatchObject({ orders: '1 order', change: '₹300 less than the week before', down: true });
    expect(t(100, 1, 100).change).toBe('The same as the week before.');
    expect(t(100, 1, 0).change).toBe('Nothing was taken in the week before.');
    expect(t(100, 1).change).toBe('');
    expect(t(0, 0, 500)).toEqual({ lead: 'No orders in these 7 days.', orders: '', change: '', down: false });
  });
});
