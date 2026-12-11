import { describe, expect, it } from 'vitest';
import type { Step, Visit } from '@/lib/visit';
import { byHour, clock, isPaidVisit, qrWaits, sayVisit, span, stretches, tell } from '@/lib/visitview';

const O1 = '11111111-1111-4111-8111-111111111111';
const O2 = '22222222-2222-4222-8222-222222222222';
const visit = (steps: Step[], over: Partial<Visit> = {}): Visit => ({
  id: 'v',
  startedAt: '2026-12-11T15:30:00.000Z', // 9:00 pm in India
  secs: 100,
  end: 'over',
  reached: 'menu',
  orders: [],
  total: 0,
  items: 0,
  steps,
  ...over,
});
// menu 40 s, order 20 s, pay 5 s, a QR left for another, a second QR, paid
const twoQrs = visit(
  [
    { t: 0, k: 'screen', v: 'menu' },
    { t: 10, k: 'add', v: 'menu' },
    { t: 14, k: 'add', v: 'menu' },
    { t: 40, k: 'screen', v: 'cart' },
    { t: 41, k: 'row', v: 'more' },
    { t: 48, k: 'swipe', v: 'more' },
    { t: 50, k: 'add', v: 'more' },
    { t: 60, k: 'screen', v: 'pay' },
    { t: 64, k: 'method', v: 'upi' },
    { t: 65, k: 'screen', v: 'upi' },
    { t: 65, k: 'qr', v: 1100 },
    { t: 74, k: 'leave', v: 'other' },
    { t: 74, k: 'screen', v: 'pay' },
    { t: 78, k: 'method', v: 'upi' },
    { t: 79, k: 'screen', v: 'upi' },
    { t: 80, k: 'qr', v: 1400 },
    { t: 95, k: 'screen', v: 'done' },
  ],
  { end: 'paid', orders: [O1, O2], total: 219, items: 3 },
);

describe('a kiosk visit, drawn', () => {
  it('is paid by its orders, whatever the kiosk thought; with no order the kiosk is believed', () => {
    expect(isPaidVisit(twoQrs, new Set([O2]))).toBe(true);
    expect(isPaidVisit(twoQrs, new Set())).toBe(false);
    expect(isPaidVisit(visit([], { end: 'paid' }), new Set())).toBe(true);
    expect(isPaidVisit(visit([], { end: 'idle', orders: [O1] }), new Set([O1]))).toBe(true);
  });

  it('is a line of stretches, one per screen in turn, without the order number screen', () => {
    expect(stretches(twoQrs)).toEqual([
      { part: 'menu', secs: 40 },
      { part: 'order', secs: 20 },
      { part: 'pay', secs: 5 },
      { part: 'qr', secs: 9 },
      { part: 'pay', secs: 5 },
      { part: 'qr', secs: 16 },
    ]);
    // the last screen runs to the end of the visit; the counter is drawn as paying
    expect(
      stretches(
        visit(
          [
            { t: 0, k: 'screen', v: 'menu' },
            { t: 30, k: 'screen', v: 'counter' },
          ],
          { secs: 50 },
        ),
      ),
    ).toEqual([
      { part: 'menu', secs: 30 },
      { part: 'qr', secs: 20 },
    ]);
    expect(stretches(visit([]))).toEqual([]);
  });

  it('is one sentence in the list', () => {
    expect(sayVisit(twoQrs, true)).toBe('Paid ₹219 · second QR');
    expect(sayVisit(visit([{ t: 0, k: 'screen', v: 'menu' }]), false)).toBe('Looked and left');
    expect(
      sayVisit(
        visit(
          [
            { t: 0, k: 'screen', v: 'menu' },
            { t: 30, k: 'screen', v: 'cart' },
          ],
          { total: 1340, items: 2 },
        ),
        false,
      ),
    ).toBe('Left at the order · ₹1,340');
    expect(sayVisit(twoQrs, false)).toBe('Order number shown, not paid · ₹219');
    expect(sayVisit(visit([], { end: 'reload' }), false)).toMatch(/reloaded/);
  });

  it('is told step by step: adds in a row are one line, the cancelled QR is marked, the end says paid', () => {
    const told = tell(twoQrs, true);
    expect(told.map((s) => s.text)).toEqual([
      'Tapped the screen',
      'Added 2 dishes',
      'Opened the order',
      'Swiped "Anything else?"',
      'Added a dish',
      'Choosing how to pay',
      'Chose UPI',
      'Payment screen opened',
      'QR shown',
      'Tapped "Other ways to pay"',
      'Choosing how to pay',
      'Chose UPI again',
      'Payment screen opened',
      'Another QR shown',
      'Paid ₹219',
    ]);
    expect(told.find((s) => s.text === 'QR shown')?.sub).toBe('after 1.1 s');
    expect(told.find((s) => s.tone === 'bad')?.text).toBe('Tapped "Other ways to pay"');
    expect(told.at(-1)).toMatchObject({ tone: 'paid', t: 100 });
    expect(told.find((s) => s.text === 'Added a dish')?.sub).toBe('from "Anything else?"');
  });

  it('ends in words when nothing was paid, and a refused order is said plainly', () => {
    const left = visit(
      [
        { t: 0, k: 'screen', v: 'menu' },
        { t: 20, k: 'fail', v: 503 },
      ],
      { end: 'idle', total: 180, items: 1 },
    );
    const told = tell(left, false);
    expect(told[1]).toMatchObject({ tone: 'bad', text: 'The order could not be placed' });
    expect(told.at(-1)).toMatchObject({ tone: 'end', text: 'Walked away', sub: '₹180 in the order' });
    // an order number shown for money that never came is not called paid
    expect(tell(twoQrs, false).at(-1)?.text).toMatch(/no payment came/);
  });

  it('counts a day by the hour in India time, quiet hours included, reloads left out', () => {
    const at = (iso: string, over: Partial<Visit> = {}) => visit([], { startedAt: iso, ...over });
    const rows = byHour(
      [
        at('2026-12-11T13:35:00.000Z', { end: 'paid' }), // 7:05 pm
        at('2026-12-11T13:50:00.000Z'), // 7:20 pm
        at('2026-12-11T15:40:00.000Z', { orders: [O1] }), // 9:10 pm, paid by its order
        at('2026-12-11T15:45:00.000Z', { end: 'reload' }),
      ],
      new Set([O1]),
    );
    expect(rows).toEqual([
      { hour: 19, paid: 1, left: 1 },
      { hour: 20, paid: 0, left: 0 },
      { hour: 21, paid: 1, left: 0 },
    ]);
    expect(byHour([], new Set())).toEqual([]);
  });

  it('lists every wait for a QR, quickest first', () => {
    expect(qrWaits([twoQrs, visit([{ t: 3, k: 'qr', v: 600 }])])).toEqual([600, 1100, 1400]);
  });

  it('writes times the short way', () => {
    expect(span(26)).toBe('26 s');
    expect(span(99)).toBe('1 min 39 s');
    expect(clock(102)).toBe('1:42');
    expect(clock(5)).toBe('0:05');
  });
});
