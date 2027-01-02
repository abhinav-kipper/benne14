'use client';
// The TV waits a moment before it says there is more to collect. The cook taps the chit as the plate
// leaves the tawa, and someone else carries it to the counter: called at once, the customer would be
// standing there before the plate (owner, 2026-12-03). Only good news waits. Anything that takes
// away from what can be collected (a line taken back, "marked ready by mistake", handed over) shows
// at once, so a tap made by mistake and undone within the wait never reaches the TV at all. Plates
// given one after another within the wait arrive on the TV together, as one piece of news.
import { useEffect, useRef, useState } from 'react';
import type { Order } from '@/lib/orders';
import { collectable, rose } from './sound';

export const HOLD_MS = 7000;

// What the TV shows of an order (`shown`), and the newer state it is waiting to show (`next`, first
// seen at `since`).
export type Held = { shown: Order; next?: Order; since?: number };
const amount = (o: Order) => collectable([o]).get(o.id) ?? 0;
// An order the TV has not seen before has had nothing announced yet.
const blank = (o: Order): Order => ({ ...o, given: [], status: o.status === 'ready' ? 'cooking' : o.status });

export function hold(before: Map<string, Held> | null, orders: Order[], now: number): Map<string, Held> {
  const out = new Map<string, Held>();
  for (const o of orders) {
    // the first answer after the TV starts is shown as it is: what is already waiting is not news
    if (!before) {
      out.set(o.id, { shown: o });
      continue;
    }
    const was = before.get(o.id);
    const base = was?.shown ?? blank(o);
    if (amount(o) <= amount(base)) {
      out.set(o.id, { shown: o });
      continue;
    }
    const since = was?.since ?? now;
    out.set(o.id, now - since >= HOLD_MS ? { shown: o } : { shown: base, next: o, since });
  }
  return out;
}

// Is the TV holding news back? Given each answer as it comes. Meanwhile the TV asks at a faster pace
// (lib/client/poll.ts paceOf), so a tap undone in the wait is seen as undone before the wait is over.
export function newsWatch() {
  let before: Map<string, number> | null = null;
  let until = 0;
  return (orders: Order[], now = Date.now()) => {
    const count = collectable(orders);
    if (before && rose(before, count)) until = now + HOLD_MS;
    before = count;
    return now < until;
  };
}

export function useHeld(orders: Order[] | null): Order[] | null {
  const slots = useRef<Map<string, Held> | null>(null);
  const [shown, setShown] = useState<Order[] | null>(null);
  useEffect(() => {
    if (!orders) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const step = () => {
      const next = hold(slots.current, orders, Date.now());
      slots.current = next;
      setShown(orders.map((o) => next.get(o.id)!.shown));
      const due = Math.min(...[...next.values()].map((s) => (s.since === undefined ? Infinity : s.since + HOLD_MS)));
      if (Number.isFinite(due)) timer = setTimeout(step, Math.max(50, due - Date.now()));
    };
    step();
    return () => clearTimeout(timer);
  }, [orders]);
  return shown;
}
