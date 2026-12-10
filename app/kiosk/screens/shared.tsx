'use client';
// Pieces the kiosk screens share: the cart line type, timings, the dish photo and two icons.
import { useEffect, useRef } from 'react';
import { photoFor, placeholderFor, type MenuItem } from '@/lib/menu';
import type { CartLine } from '@/lib/pricing';

export type Screen = 'home' | 'menu' | 'cart' | 'pay' | 'upi' | 'counter' | 'done';
export interface Line extends CartLine {
  uid: string;
}

export const IDLE_MS = 120_000; // "Still there?" after this long with no touch, scroll or typing
export const IDLE_GRACE_S = 15;
// Paying through the gateway has no countdown: the kiosk waits. Only if nothing happens for this long
// does it ask "Still there?", so a customer who walked off doesn't leave their QR for the next one.
export const PAY_QUIET_MS = 4 * 60_000;
export const PAY_GRACE_S = 30;
// Card or cash at the counter: the kiosk waits for staff to say it is paid. After this long with no
// touch it asks, then drops the unpaid order so the next customer is not left looking at it.
export const COUNTER_QUIET_MS = 3 * 60_000;
export const COUNTER_GRACE_S = 60;
// The order-number screen: time to read the number and scan the bill, then it asks before clearing for the
// next customer.
export const DONE_STAY_S = 90;
export const DONE_GRACE_S = 30; // twice the menu's prompt: they may be mid-scan
export const DONE_MORE_S = 60; // what "I need more time" adds

export function Photo({ item, big }: { item: MenuItem; big?: boolean }) {
  const src = photoFor(item);
  return src ? (
    <img src={src} alt="" />
  ) : (
    <div className="nophoto" style={big ? { fontSize: 80 } : undefined}>
      {placeholderFor(item)}
    </div>
  );
}

export const DineIcon = () => (
  <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
    <circle cx="32" cy="34" r="20" />
    <circle cx="32" cy="34" r="12" />
    <path d="M6 12v14m0 0c0 3 4 3 4 0V12m-2 14v28M58 12c-4 4-4 14 0 16v26" />
  </svg>
);
export const BagIcon = () => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    stroke="currentColor"
    strokeWidth="3"
    strokeLinejoin="round"
    strokeLinecap="round"
  >
    <path d="M12 22h40l-3 34H15z" />
    <path d="M23 22v-4a9 9 0 0 1 18 0v4" />
    <path d="M26 38c4 4 8 4 12 0" />
  </svg>
);

// "Go on": a short, bold chevron. Sits in a round dark button on the kiosk's yellow bars.
// The same chevron pointing back, for the "Menu" / "Order" buttons at the top of a screen.
export const BackChevron = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="3.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M15 5l-7 7 7 7" />
  </svg>
);

export const Chevron = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="3.2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M9 5l7 7-7 7" />
  </svg>
);

// A turn-back arrow for "Start over".
export function StartOverIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 5v6h6" />
      <path d="M4.6 11A8 8 0 1 1 6.3 17.7" />
    </svg>
  );
}

// A row of dishes that swipes sideways (more than three dishes: the third is cut off at the edge). When it
// comes up it slides a little and settles back, once, so it is plain the row moves. A touch stops it.
export const SWIPE_FROM = 4;
export function useNudge<T extends HTMLElement>(on: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!on || !el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const go = (left: number) => el.scrollTo({ left, behavior: 'smooth' });
    // The row snaps to a dish when a swipe ends, which would pull so small a move straight back: the
    // snapping is off for the nudge and back on once it is over, or the moment the row is touched.
    const snap = (on: boolean) => (el.style.scrollSnapType = on ? '' : 'none');
    const timers = [
      setTimeout(() => (snap(false), go(84)), 700),
      setTimeout(() => go(0), 1500),
      setTimeout(() => snap(true), 2400),
    ];
    // A touch ends it: what is left of the nudge is dropped and the row put back at its start, so a
    // dish tapped while the row was out is not left half cut off on the left. (A swipe goes on from there.)
    let out = false;
    timers.push(
      setTimeout(() => (out = true), 700),
      setTimeout(() => (out = false), 2400),
    );
    const stop = () => {
      timers.forEach(clearTimeout);
      if (out) el.scrollTo({ left: 0 });
      out = false;
      snap(true);
    };
    const acts = ['pointerdown', 'touchstart', 'wheel'];
    for (const a of acts) el.addEventListener(a, stop, { passive: true });
    return () => {
      stop();
      for (const a of acts) el.removeEventListener(a, stop);
    };
  }, [on]);
  return ref;
}
