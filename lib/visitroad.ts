// A day of kiosk visits, counted (lib/visit.ts, docs/visits.md): how far customers got, where they
// left, how the payment screen went, whether the suggestion rows added dishes, and how long each
// screen took. What the owner app's page will draw. Pure, so each number has a test.
// Read by the owner app only: listed in lib/notscreens.ts, so changing it never reloads the shop.
import { VISIT_SCREENS, type Visit, type VisitScreen } from './visit';

export interface Road {
  visits: number; // customers who tapped to order (a visit cut short by a reload is not one of these)
  cutShort: number; // …those are counted here
  // how many visits got at least this far; `paid` is by the order's own word, not the kiosk's
  got: { dish: number; cart: number; pay: number; qr: number; paid: number };
  leftAt: Partial<Record<VisitScreen, number>>; // unpaid visits, by the last screen they were on
  secsToPaid: number | null; // median, first tap to the order number
  screenSecs: Partial<Record<VisitScreen, number>>; // median seconds on each screen, over visits that saw it
  qrMs: { median: number | null; slow: number | null; n: number }; // wait for something to pay; slow = 9 in 10 were quicker
  leaves: Record<string, number>; // how the payment screen was left unpaid, by kind
  again: number; // visits that placed more than one order
  failed: number; // visits in which placing the order was refused at least once
  rows: Record<'more' | 'offer', { shown: number; swiped: number; added: number }>;
  offer: number; // visits whose order reached the open offer
  unpaidValue: number[]; // the order's value in each unpaid visit that had dishes, smallest first
}

const median = (a: number[], q = 0.5): number | null => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

// Seconds spent on each screen in one visit: from each screen step to the next, the last to the end.
export function screenTimes(v: Visit): Partial<Record<VisitScreen, number>> {
  const out: Partial<Record<VisitScreen, number>> = {};
  const shown = v.steps.filter((s) => s.k === 'screen');
  shown.forEach((s, i) => {
    const until = i + 1 < shown.length ? shown[i + 1].t : Math.max(v.secs, s.t);
    const name = s.v as VisitScreen;
    out[name] = (out[name] ?? 0) + Math.max(0, until - s.t);
  });
  return out;
}

// `paidOrders`: the ids, among these visits' orders, that were paid in the end. A customer who left
// the QR and paid a minute later is a paid visit, whatever the kiosk thought when it cleared; and
// one who was shown an order number for money that never came is not.
export function road(all: Visit[], paidOrders: ReadonlySet<string>): Road {
  const visits = all.filter((v) => v.end !== 'reload');
  // (a visit that reached the order number with no order to ask is taken at the kiosk's word)
  const paid = (v: Visit) => (v.orders.length ? v.orders.some((o) => paidOrders.has(o)) : v.end === 'paid');
  const has = (v: Visit, k: string, val?: string) =>
    v.steps.some((s) => s.k === k && (val === undefined || s.v === val));
  const saw = (v: Visit, s: VisitScreen) => has(v, 'screen', s);
  const r: Road = {
    visits: visits.length,
    cutShort: all.length - visits.length,
    got: {
      dish: visits.filter((v) => v.items > 0 || has(v, 'add') || saw(v, 'pay')).length,
      cart: visits.filter((v) => saw(v, 'cart') || saw(v, 'pay')).length,
      pay: visits.filter((v) => saw(v, 'pay')).length,
      qr: visits.filter((v) => saw(v, 'upi') || saw(v, 'counter') || v.orders.length > 0).length,
      paid: visits.filter(paid).length,
    },
    leftAt: {},
    secsToPaid: median(visits.filter((v) => v.end === 'paid' && paid(v)).map((v) => lastAt(v, 'done') ?? v.secs)),
    screenSecs: {},
    qrMs: { median: null, slow: null, n: 0 },
    leaves: {},
    again: visits.filter((v) => v.orders.length > 1).length,
    failed: visits.filter((v) => has(v, 'fail')).length,
    rows: {
      more: { shown: 0, swiped: 0, added: 0 },
      offer: { shown: 0, swiped: 0, added: 0 },
    },
    offer: visits.filter((v) => has(v, 'reached')).length,
    unpaidValue: visits
      .filter((v) => !paid(v) && v.items > 0)
      .map((v) => v.total)
      .sort((a, b) => a - b),
  };
  const times: Partial<Record<VisitScreen, number[]>> = {};
  const qr: number[] = [];
  for (const v of visits) {
    if (!paid(v)) {
      const last = [...v.steps].reverse().find((s) => s.k === 'screen')?.v as VisitScreen | undefined;
      if (last) r.leftAt[last] = (r.leftAt[last] ?? 0) + 1;
    }
    for (const [name, secs] of Object.entries(screenTimes(v))) (times[name as VisitScreen] ??= []).push(secs);
    for (const s of v.steps) {
      if (s.k === 'qr' && typeof s.v === 'number') qr.push(s.v);
      if (s.k === 'leave') r.leaves[String(s.v)] = (r.leaves[String(s.v)] ?? 0) + 1;
    }
    for (const row of ['more', 'offer'] as const) {
      if (has(v, 'row', row)) r.rows[row].shown++;
      if (has(v, 'swipe', row)) r.rows[row].swiped++;
      if (has(v, 'add', row)) r.rows[row].added++;
    }
  }
  for (const s of VISIT_SCREENS) if (times[s]) r.screenSecs[s] = median(times[s]!)!;
  r.qrMs = { median: median(qr), slow: median(qr, 0.9), n: qr.length };
  return r;
}

const lastAt = (v: Visit, screen: VisitScreen): number | null =>
  [...v.steps].reverse().find((s) => s.k === 'screen' && s.v === screen)?.t ?? null;
