'use client';
// The kiosk's diary of one visit (lib/visit.ts, docs/visits.md): which screens came up and when,
// where dishes were added from, how the payment screen was left. Sent once, when the visit is over.
//
// The rule this file is built around: watching the kiosk must never change what the kiosk does.
//  - Nothing here is React state: a note never redraws a screen.
//  - Every function a screen calls is wrapped so that it cannot throw.
//  - Sending is never waited for, its answer is never shown, and it does not go through the kiosk's
//    usual request code, so a failure here is not counted as "the server is down".
//  - A full or missing storage, an odd clock, a refused request: the diary is lost and nothing else.
// tests/e2e/visits.spec.ts orders and pays with this file's server address broken.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { kioskHeader, newKey } from '@/lib/client';
import { MAX_STEPS, MAX_VISITS, ONCE, type Step, type StepKind, type Visit, type VisitEnd } from '@/lib/visit';
import type { Screen } from './screens/shared';

const DRAFT = 'benne14.visit'; // the visit under way, so one cut short by a reload is still sent
const OUTBOX = 'benne14.visits'; // visits that are over and not yet with the server
const SEND_MS = 8000;

type Draft = Omit<Visit, 'secs' | 'end' | 'reached'> & { t0: number };
let cur: Draft | null = null;

const safe =
  <A extends unknown[]>(f: (...a: A) => void) =>
  (...a: A) => {
    try {
      f(...a);
    } catch {
      // the diary loses a line; the kiosk carries on
    }
  };
const read = <T>(key: string, or: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? or;
  } catch {
    return or;
  }
};
const write = safe((key: string, v: unknown) =>
  v === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v)),
);

// One thing the customer did, with how far into the visit. Does nothing outside a visit.
export const note = safe((k: StepKind, v?: string | number) => {
  if (!cur || cur.steps.length >= MAX_STEPS) return;
  if (ONCE.includes(k) && cur.steps.some((s) => s.k === k && s.v === v)) return;
  const s: Step = { t: Math.max(0, Math.round((Date.now() - cur.t0) / 1000)), k };
  if (v !== undefined) s.v = v;
  cur.steps.push(s);
  write(DRAFT, cur);
});

const begin = safe(() => {
  cur = {
    id: newKey(),
    t0: Date.now(),
    startedAt: new Date().toISOString(),
    orders: [],
    total: 0,
    items: 0,
    steps: [],
  };
});
const close = (d: Draft, end: VisitEnd, at: number): Omit<Visit, 'reached'> => {
  const { t0, ...v } = d;
  return { ...v, secs: Math.max(0, Math.round((at - t0) / 1000)), end };
};
const finish = safe((end: VisitEnd) => {
  if (!cur) return;
  const done = close(cur, end, Date.now());
  cur = null;
  write(DRAFT, null);
  post(done);
});

// The outbox as it can be trusted: whatever else has got into that key is left out, so rubbish
// there costs those entries and never the visits that come after.
const waiting = (): Omit<Visit, 'reached'>[] => {
  const kept = read<unknown>(OUTBOX, []);
  return Array.isArray(kept)
    ? kept.filter((v): v is Omit<Visit, 'reached'> => !!v && typeof v === 'object' && typeof v.id === 'string')
    : [];
};

// Hand the server every visit it does not have yet. Kept in the outbox until it answers, so a
// moment without Wi-Fi loses nothing; the outbox is short, so a long one loses only the oldest.
const post = safe((add?: Omit<Visit, 'reached'>) => {
  const box = [...waiting(), ...(add ? [add] : [])].slice(-MAX_VISITS);
  if (!box.length) return;
  write(OUTBOX, box);
  const sent = new Set(box.map((v) => v.id));
  const c = new AbortController();
  setTimeout(() => c.abort(), SEND_MS);
  const body = JSON.stringify({ visits: box });
  void fetch('/api/visit', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...kioskHeader() },
    body,
    keepalive: body.length < 50_000, // (a browser refuses a larger one outright)
    signal: c.signal,
  }).then(
    safe((r: Response) => {
      // Heard and kept, or heard and refused as it stands (it would be refused again): either way
      // these are done with. A kiosk that has lost its key (401), a server in trouble, a database
      // that did not take them (503): keep them for the next time.
      if (!r.ok && r.status !== 400 && r.status !== 413) return;
      const left = waiting().filter((v) => !sent.has(v.id));
      write(OUTBOX, left.length ? left : null);
    }),
    () => {},
  );
});

// Kiosk.tsx calls this once. It only reads what the kiosk already knows: nothing is passed back.
// `off` is a test run (the owner practising): no diary is kept at all.
export function useVisit(now: {
  screen: Screen;
  idle: boolean;
  off: boolean;
  orderId: string | null;
  total: number;
  items: number;
  reached: boolean; // the order is at the open offer
}) {
  const was = useRef<{ screen: Screen; idle: boolean }>({ screen: 'home', idle: false });
  // A visit cut short by a reload (a new version, a crash) is sent as it stood, marked as such;
  // and anything left in the outbox from a moment without Wi-Fi goes with it.
  useEffect(
    () =>
      safe(() => {
        const cut = read<Draft | null>(DRAFT, null);
        write(DRAFT, null);
        const last = cut?.steps?.[cut.steps.length - 1]?.t ?? 0;
        post(cut && typeof cut.t0 === 'number' ? close(cut, 'reload', cut.t0 + last * 1000) : undefined);
      })(),
    [],
  );
  // (a layout effect, so "the order came up" is written before what the order's own rows note about
  // themselves: a screen's effects run before this component's ordinary ones)
  useLayoutEffect(
    () =>
      safe(() => {
        const prev = was.current;
        was.current = { screen: now.screen, idle: now.idle };
        if (now.screen === prev.screen) return;
        if (now.screen === 'home')
          return finish(
            prev.screen === 'done'
              ? 'paid'
              : prev.idle
                ? 'idle'
                : prev.screen === 'upi' || prev.screen === 'counter'
                  ? 'cancel'
                  : 'over',
          );
        if (prev.screen === 'home' && !now.off) begin();
        note('screen', now.screen);
      })(),
    [now.screen, now.idle, now.off],
  );
  // What the order holds, kept up to date so the visit's last word on it is right.
  useEffect(
    () =>
      safe(() => {
        if (!cur) return;
        if (now.orderId && !cur.orders.includes(now.orderId)) cur.orders.push(now.orderId);
        // (when the kiosk goes back to its start the effect above has already closed the visit, so
        // the emptied order of the next customer is never written over this one's)
        cur.total = now.total;
        cur.items = now.items;
        if (now.reached) note('reached');
        write(DRAFT, cur);
      })(),
    [now.orderId, now.total, now.items, now.reached],
  );
}

// The two rows of suggestions in the order: that one was shown, and that the customer moved it
// sideways (further than the row's own little nudge goes).
export function useRowNotes(ref: { current: HTMLElement | null }, row: 'more' | 'offer', shown: boolean) {
  useEffect(() => {
    try {
      const el = ref.current;
      if (!shown || !el) return;
      note('row', row);
      const moved = safe(() => {
        if (el.scrollLeft > 120) note('swipe', row);
      });
      el.addEventListener('scroll', moved, { passive: true });
      return () => el.removeEventListener('scroll', moved);
    } catch {
      return; // the row is not watched; it works as it always did
    }
  }, [ref, row, shown]);
}
