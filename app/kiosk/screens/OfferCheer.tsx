'use client';
// The moment an order reaches the open offer, on the menu or in the order: a popup says the money
// is off, already on the bill, with what the order was and is now. The offer goes on by itself (a
// discount nobody would turn down needs no "apply"); owner's ask, 2026-12-02, because customers were
// not sure it had been applied. One button closes it, so does a tap outside, and it goes by itself
// after a few seconds. Styles: the .oc- rules in kiosk.css.
import { useEffect, useRef, useState } from 'react';
import type { DiscountRule } from '@/lib/discounts';
import { cheerWords } from '@/lib/offer';
import { party } from './OfferTrail';

export interface Cheer {
  off: number; // rupees off
  was: number; // to pay without it
  now: number; // to pay with it
}

const SHOW_MS = 7000;

// Watches the order: when it goes from not having the open offer to having it, there is news.
// `applied` is "the open offer is what came off this order" (not a typed code, no combo).
export function useOfferCheer(applied: boolean, make: () => Cheer | null, interrupted = false) {
  const [cheer, setCheer] = useState<Cheer | null>(null);
  const was = useRef(applied);
  const build = useRef(make);
  build.current = make;
  useEffect(() => {
    const before = was.current;
    was.current = applied;
    if (applied && !before) setCheer(build.current());
    if (!applied) setCheer(null);
  }, [applied]);
  useEffect(() => {
    if (interrupted) setCheer(null);
  }, [interrupted]);
  return [cheer, () => setCheer(null)] as const;
}

export function OfferCheer({ cheer, offer, onClose }: { cheer: Cheer; offer: DiscountRule; onClose: () => void }) {
  const w = cheerWords(offer, cheer.off);
  const coupon = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = coupon.current;
    const burst = setTimeout(() => el && party(el), 350);
    const gone = setTimeout(() => close.current(), SHOW_MS);
    return () => {
      clearTimeout(burst);
      clearTimeout(gone);
    };
  }, []);
  return (
    <div className="k-idle oc-wrap" onClick={onClose} data-testid="offer-cheer">
      <div
        className="oc-box"
        role="dialog"
        aria-modal="true"
        aria-labelledby="oc-head"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="oc-coupon" ref={coupon}>
          <b>{offer.kind === 'percent' ? `${offer.value}%` : `₹${offer.value}`}</b>
          <span>OFF</span>
        </div>
        <h2 className="disp" id="oc-head" data-testid="offer-cheer-head">
          {w.head}
          <small>{w.sub}</small>
        </h2>
        <p data-testid="offer-cheer-why">{w.why}</p>
        <div className="oc-slip" data-testid="offer-cheer-slip">
          <div>
            <span>Was</span>
            <s>₹{cheer.was}</s>
          </div>
          <i aria-hidden="true">→</i>
          <div className="now">
            <span>Now you pay</span>
            <b>₹{cheer.now}</b>
          </div>
        </div>
        <button className="oc-ok" onClick={onClose} data-testid="offer-cheer-ok" autoFocus>
          Great, carry on
          <i style={{ animationDuration: `${SHOW_MS}ms` }} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
