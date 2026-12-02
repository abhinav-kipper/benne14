'use client';
// The open offer on the order screen (lib/offer.ts): a yellow card saying how much more to add, the
// host walking a dotted road to a coupon, and dishes that would get there. Once the order reaches
// the offer the card turns green and asks for a tap; the tap stamps the coupon and the money comes off
// the bill on screen, so the customer sees it go on (owner's ask, 2026-12-02: with it on by itself,
// people were not sure it was applied). The server applies it either way: a customer who goes to pay
// without tapping still gets it. Styles: the .ot- rules in kiosk.css.
import { useEffect, useRef, useState } from 'react';
import { GangHost } from '@/components/Gang';
import type { DiscountRule } from '@/lib/discounts';
import type { MenuItem } from '@/lib/menu';
import { offerWords } from '@/lib/offer';
import { Photo } from './shared';

const calm = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// A figure that counts to its new value instead of jumping. `live` off: it just shows the value.
export function Count({ to, fmt, live = true }: { to: number; fmt: (n: number) => string; live?: boolean }) {
  const [n, setN] = useState(to);
  const [bumps, setBumps] = useState(0); // each change gives the figure a small bump as well
  const from = useRef(to);
  useEffect(() => {
    const start = from.current;
    from.current = to;
    if (!live || start === to || calm()) return setN(to);
    setBumps((b) => b + 1);
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 550);
      setN(Math.round(start + (to - start) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, live]);
  if (!live) return <>{fmt(to)}</>;
  return (
    <i key={bumps} className={bumps ? 'ot-n ot-tick' : 'ot-n'}>
      {fmt(n)}
    </i>
  );
}

// A small burst from the coupon: enough to say "you did it", gone in a second.
const BITS = ['#f5c542', '#e8553a', '#3e7c51', '#1c1a15', '#ffffff', '#ff8fa3'];
function party(from: HTMLElement) {
  if (calm()) return;
  const r = from.getBoundingClientRect();
  const k = r.width / (from.offsetWidth || r.width); // the kiosk is drawn scaled: the burst is too
  const box = document.createElement('div');
  box.className = 'ot-bits';
  box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 30; i++) {
    const b = document.createElement('i');
    const a = (Math.PI * 2 * i) / 30 + Math.random() * 0.4;
    const d = (110 + Math.random() * 200) * k;
    b.style.left = `${r.left + r.width / 2}px`;
    b.style.top = `${r.top + r.height / 2}px`;
    b.style.width = `${16 * k}px`;
    b.style.height = `${22 * k}px`;
    b.style.background = BITS[i % BITS.length];
    b.style.setProperty('--dx', `${Math.cos(a) * d}px`);
    b.style.setProperty('--dy', `${Math.sin(a) * d - 60 * k}px`);
    b.style.setProperty('--r', `${Math.random() * 540 - 270}deg`);
    if (i % 3 === 0) b.style.borderRadius = '50%';
    box.appendChild(b);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 1500);
}

// The tapped dish hops from its button to the host, so it is plain what was added and why the road grew.
// It flies over the page itself (not inside the scaled kiosk box), from and to where things are on screen.
function fly(pic: Element, to: Element, then: () => void) {
  const a = pic.getBoundingClientRect();
  const z = to.getBoundingClientRect();
  const dot = pic.cloneNode(true) as HTMLElement;
  dot.className = 'ot-fly';
  Object.assign(dot.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
  document.body.appendChild(dot);
  requestAnimationFrame(() => {
    dot.style.transform = `translate(${z.left + z.width / 2 - a.left - a.width / 2}px, ${z.top + z.height / 2 - a.top - a.height / 2}px) scale(0.35)`;
    dot.style.opacity = '0.6';
  });
  setTimeout(() => {
    dot.remove();
    then();
  }, 440);
}

export function OfferTrail(p: {
  offer: DiscountRule;
  gross: number; // the order's item total, before any discount
  picks: MenuItem[]; // dishes to add while short: one or several, the figure counts down as they go in
  qtyOf: (itemId: string) => number; // how many of a dish the order has
  onAdd: (id: string) => void;
  claimed: boolean; // the customer has tapped to apply it
  onClaim: () => void;
}) {
  const w = offerWords(p.gross, p.offer);
  const walker = useRef<HTMLDivElement>(null);
  const coupon = useRef<HTMLDivElement>(null);
  const flying = useRef(false);
  const applied = w.won && p.claimed;
  // What changed since this card was last drawn: a bigger order makes the host waddle, and the tap
  // that applies the offer (not arriving with it already applied) stamps the coupon and bursts.
  const was = useRef({ gross: p.gross, applied });
  const [steps, setSteps] = useState(0);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    const before = was.current;
    was.current = { gross: p.gross, applied };
    if (p.gross > before.gross) setSteps((n) => n + 1);
    if (applied === before.applied) return;
    setFresh(applied);
    if (!applied || !coupon.current) return;
    const el = coupon.current;
    const t = setTimeout(() => party(el), 300);
    return () => clearTimeout(t);
  }, [p.gross, applied]);

  const add = (id: string, btn: HTMLElement) => {
    if (flying.current) return;
    const pic = btn.querySelector('.ot-ph > *');
    if (calm() || !pic || !walker.current) return p.onAdd(id);
    flying.current = true;
    fly(pic, walker.current, () => {
      flying.current = false;
      p.onAdd(id);
    });
  };
  const at = `${(w.at * 100).toFixed(1)}%`;
  return (
    <div
      className={`ot-trail ${w.won ? 'ot-won' : ''} ${applied ? 'ot-applied' : ''} ${fresh ? 'ot-fresh' : ''}`}
      data-testid="offer-trail"
      data-won={w.won}
      data-applied={applied}
    >
      <div className="ot-head">
        <div className="ot-amt" data-testid="offer-amt">
          {/* remade when the words around the figure change, so "41 more" never counts into "30 off" */}
          <Count key={String(w.won)} to={w.won ? w.off : w.short} fmt={(n) => (w.won ? `₹${n} off` : `₹${n} more`)} />
        </div>
        <div className="ot-txt" data-testid="offer-txt">
          {w.won && !applied ? 'is ready for you. Tap below to apply it.' : w.txt}
        </div>
      </div>
      <div className="ot-road">
        <div className="ot-way">
          <div className="ot-dash" />
          <div className="ot-done" style={{ width: at }} />
          <div className="ot-walker" style={{ left: at }} ref={walker}>
            <div key={steps} className={steps ? 'ot-step' : ''}>
              <GangHost />
            </div>
          </div>
        </div>
        <div className="ot-coupon" ref={coupon} data-testid="offer-coupon">
          <b>{w.coupon}</b>
          <span>OFF</span>
        </div>
      </div>
      {w.won && !applied && (
        <button className="ot-claim" onClick={p.onClaim} data-testid="offer-claim">
          Tap to apply {w.coupon} off
        </button>
      )}
      {!w.won && p.picks.length > 0 && (
        <div className="ot-gets">
          <h3 data-testid="offer-heading">Add one, or a few, to get there</h3>
          <div className="ot-picks">
            {p.picks.map((it) => (
              <button
                className="ot-pick"
                key={it.id}
                onClick={(e) => add(it.id, e.currentTarget)}
                data-testid={`offer-pick-${it.id}`}
              >
                <span className="ot-ph">
                  <Photo item={it} />
                  {p.qtyOf(it.id) > 0 && <u data-testid={`offer-has-${it.id}`}>{p.qtyOf(it.id)}</u>}
                </span>
                <span>
                  <b>{it.name.replace(/^(Udupi|Bengaluru) /, '')}</b>
                  <small>₹{it.price}</small>
                </span>
                <i>+</i>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
