import { describe, expect, it } from 'vitest';
import { cleanStep, cleanVisit, furthest, MAX_STEPS, type Visit } from '@/lib/visit';
import { road, screenTimes } from '@/lib/visitroad';

const NOW = Date.parse('2026-12-10T14:00:00Z');
const O1 = '11111111-1111-4111-8111-111111111111';
const O2 = '22222222-2222-4222-8222-222222222222';
const O3 = '33333333-3333-4333-8333-333333333333';
const vid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sent = (over: Record<string, unknown> = {}) => ({
  id: vid(1),
  startedAt: '2026-12-10T13:58:00Z',
  secs: 95,
  end: 'paid',
  orders: [O1],
  total: 219,
  items: 1,
  steps: [
    { t: 0, k: 'screen', v: 'menu' },
    { t: 12, k: 'add', v: 'menu' },
    { t: 20, k: 'screen', v: 'cart' },
    { t: 41, k: 'screen', v: 'pay' },
    { t: 44, k: 'method', v: 'upi' },
    { t: 45, k: 'screen', v: 'upi' },
    { t: 46, k: 'qr', v: 830 },
    { t: 80, k: 'screen', v: 'done' },
  ],
  ...over,
});
const visit = (over: Record<string, unknown> = {}) => cleanVisit(sent(over), NOW) as Visit;

describe("a kiosk visit's diary", () => {
  it('is kept as sent when every part of it is on the list', () => {
    const v = visit();
    expect(v).toMatchObject({ id: vid(1), secs: 95, end: 'paid', reached: 'done', orders: [O1], total: 219 });
    expect(v.steps).toHaveLength(8);
    expect(v.startedAt).toBe('2026-12-10T13:58:00.000Z');
  });

  it('keeps no name, number or typed word, whatever a kiosk sends', () => {
    const v = cleanVisit(
      sent({
        name: 'Rahul',
        phone: '9876543210',
        steps: [
          { t: 0, k: 'screen', v: 'menu' },
          { t: 1, k: 'name', v: 'Rahul' }, // no such step
          { t: 2, k: 'add', v: 'Rahul' }, // a known step, a word that is not one of its own
          { t: 3, k: 'screen', v: 'cart', name: 'Rahul', phone: '9876543210' }, // extra fields on a good step
          { t: 4, k: 'qr', v: '9876543210' }, // a number is a number, not text
          { t: 5, k: 'reached', v: 'Rahul' }, // a step that carries nothing
          { t: 6, k: 'constructor', v: 'x' },
          'Rahul',
          null,
        ],
      }),
      NOW,
    )!;
    expect(JSON.stringify(v)).not.toMatch(/Rahul|9876543210/);
    expect(Object.keys(v).sort()).toEqual(
      ['end', 'id', 'items', 'orders', 'reached', 'secs', 'startedAt', 'steps', 'total'].sort(),
    );
    expect(v.steps).toEqual([
      { t: 0, k: 'screen', v: 'menu' },
      { t: 3, k: 'screen', v: 'cart' },
      { t: 5, k: 'reached' },
    ]);
    expect(v.reached).toBe('cart');
  });

  it('refuses what is not a visit at all', () => {
    for (const bad of [
      null,
      'visit',
      [],
      {},
      sent({ id: 'short' }),
      sent({ id: 'Zebediah' }), // a word is not an id: only what the kiosk itself makes
      sent({ id: '9876543210' }),
      sent({ id: 'has spaces in it' }),
      sent({ id: "x'; drop table orders; --" }),
      sent({ end: 'won' }),
      sent({ secs: -1 }),
      sent({ secs: '95' }),
      sent({ steps: 'none' }),
      sent({ startedAt: 'yesterday' }),
      sent({ startedAt: '2026-11-01T10:00:00Z' }), // weeks old
      sent({ startedAt: '2026-12-11T10:00:00Z' }), // tomorrow
    ])
      expect(cleanVisit(bad, NOW), JSON.stringify(bad)).toBeNull();
  });

  it('is bounded: steps, orders, figures', () => {
    const many = Array.from({ length: 500 }, (_, i) => ({ t: i, k: 'add', v: 'menu' }));
    const v = visit({ steps: many, orders: [O1, 'not-an-order', 7, O2], total: 1e12, items: 1.4, secs: 1e9 });
    expect(v.steps).toHaveLength(MAX_STEPS);
    expect(v.orders).toEqual([O1, O2]);
    expect(v.total).toBe(1_000_000);
    expect(v.items).toBe(1);
    expect(v.secs).toBe(4 * 3600);
    expect(cleanStep({ t: 1e9, k: 'qr', v: 1e12 })).toEqual({ t: 4 * 3600, k: 'qr', v: 3_600_000 });
    for (const bad of [{ t: -1, k: 'reached' }, { t: NaN, k: 'reached' }, { k: 'reached' }, { t: 1 }, { t: 1, k: 7 }])
      expect(cleanStep(bad), JSON.stringify(bad)).toBeNull();
  });

  it('the furthest screen is worked out from the steps, not taken on trust', () => {
    expect(visit({ reached: 'done', steps: [{ t: 0, k: 'screen', v: 'menu' }] }).reached).toBe('menu');
    expect(
      furthest([
        { t: 0, k: 'screen', v: 'pay' },
        { t: 9, k: 'screen', v: 'cart' },
      ]),
    ).toBe('pay');
    expect(furthest([])).toBe('menu');
  });
});

describe("a day's visits, counted", () => {
  const left = (id: string, steps: unknown[], over: Record<string, unknown> = {}) =>
    visit({ id, end: 'over', orders: [], total: 0, items: 0, secs: 30, steps, ...over });
  const day = [
    visit(), // paid in 80 s
    left(vid(2), [{ t: 0, k: 'screen', v: 'menu' }], { end: 'idle' }), // looked and left
    left(
      vid(3),
      [
        { t: 0, k: 'screen', v: 'menu' },
        { t: 5, k: 'add', v: 'menu' },
        { t: 9, k: 'screen', v: 'cart' },
        { t: 10, k: 'row', v: 'offer' },
        { t: 14, k: 'swipe', v: 'offer' },
        { t: 16, k: 'add', v: 'offer' },
        { t: 17, k: 'reached' },
      ],
      { total: 420, items: 3, secs: 40 },
    ),
    // a QR, "Other ways to pay", a second QR, then walked off: and the second order was paid later
    left(
      vid(4),
      [
        { t: 0, k: 'screen', v: 'menu' },
        { t: 4, k: 'add', v: 'menu' },
        { t: 8, k: 'screen', v: 'cart' },
        { t: 9, k: 'row', v: 'more' },
        { t: 20, k: 'screen', v: 'pay' },
        { t: 22, k: 'method', v: 'upi' },
        { t: 22, k: 'screen', v: 'upi' },
        { t: 28, k: 'qr', v: 5200 },
        { t: 30, k: 'leave', v: 'other' },
        { t: 30, k: 'screen', v: 'pay' },
        { t: 33, k: 'method', v: 'upi' },
        { t: 33, k: 'screen', v: 'upi' },
        { t: 34, k: 'qr', v: 900 },
        { t: 200, k: 'leave', v: 'quiet' },
      ],
      { end: 'cancel', orders: [O3, O2], total: 219, items: 1, secs: 200 },
    ),
    left(vid(5), [{ t: 0, k: 'screen', v: 'menu' }], { end: 'reload' }), // a new version came out
  ];
  const r = road(day, new Set([O1, O2]));

  it('how far customers got, by the order’s own word on being paid', () => {
    expect(r.visits).toBe(4);
    expect(r.cutShort).toBe(1);
    expect(r.got).toEqual({ dish: 3, cart: 3, pay: 2, qr: 2, paid: 2 });
    expect(r.leftAt).toEqual({ menu: 1, cart: 1 });
    expect(road(day, new Set([O1])).got.paid).toBe(1);
    expect(road(day, new Set([O1])).leftAt).toEqual({ menu: 1, cart: 1, upi: 1 });
    // an order number shown for money that never came is not a paid visit
    expect(road(day, new Set()).got.paid).toBe(0);
    expect(road(day, new Set()).secsToPaid).toBeNull();
    // …and with no order to ask, the kiosk's word stands
    expect(road([visit({ orders: [] })], new Set()).got.paid).toBe(1);
    // an old tablet's id (a time and a few letters) is an id too
    expect(visit({ id: '1765375200000-k3j9x2a' }).id).toBe('1765375200000-k3j9x2a');
  });

  it('the payment screen: the wait for a QR, how it was left, second tries', () => {
    expect(r.qrMs).toEqual({ median: 900, slow: 5200, n: 3 });
    expect(r.leaves).toEqual({ other: 1, quiet: 1 });
    expect(r.again).toBe(1);
    expect(r.failed).toBe(0);
  });

  it('the suggestion rows, the offer, and what unpaid orders were worth', () => {
    expect(r.rows).toEqual({
      more: { shown: 1, swiped: 0, added: 0 },
      offer: { shown: 1, swiped: 1, added: 1 },
    });
    expect(r.offer).toBe(1);
    expect(r.unpaidValue).toEqual([420]);
  });

  it('time: first tap to the order number, and on each screen', () => {
    expect(r.secsToPaid).toBe(80);
    expect(screenTimes(day[0])).toEqual({ menu: 20, cart: 21, pay: 4, upi: 35, done: 15 });
    expect(screenTimes(day[3])).toMatchObject({ pay: 5, upi: 175 }); // both stays on each, added up
    expect(r.screenSecs.menu).toBe(20); // of 8, 9, 20 and 30 seconds: the upper of the middle two
  });

  it('an empty day is all zeros and no medians', () => {
    const none = road([], new Set());
    expect(none.visits).toBe(0);
    expect(none.got.paid).toBe(0);
    expect(none.secsToPaid).toBeNull();
    expect(none.qrMs).toEqual({ median: null, slow: null, n: 0 });
  });
});
