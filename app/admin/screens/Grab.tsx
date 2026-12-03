'use client';
// The handle at the top of a sheet, and the two gestures that come with it: pull the sheet down
// to close it, and Android's Back closes it. While the finger is down the sheet follows it exactly;
// on letting go it either slides away (pulled far enough, or flicked) or springs back.
import { useEffect, useRef } from 'react';
import { onBack } from '../back';

const AWAY = 'transform 260ms cubic-bezier(0.32, 0.72, 0, 1)';
const HOME = 'transform 220ms cubic-bezier(0.165, 0.84, 0.44, 1)';
// a pull never starts on these: they take the finger themselves
const OWN_TOUCH = 'input, textarea, select, [role="slider"], .grip, .share-qr';

export function Grab({ close }: { close: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const shut = useRef(close);
  shut.current = close;

  useEffect(() => onBack(() => shut.current()), []);

  useEffect(() => {
    const found = el.current?.parentElement;
    if (!found) return;
    const sheet: HTMLElement = found;
    const scrim = sheet.previousElementSibling instanceof HTMLElement ? sheet.previousElementSibling : null;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let from: { x: number; y: number } | null = null;
    let pulling = false;
    let y = 0;
    let last = { y: 0, t: 0 };
    let speed = 0; // px per ms, downwards
    let gone = false;
    let late: ReturnType<typeof setTimeout> | undefined; // the close that follows the slide away
    let unmounted = false;

    const place = (dy: number) => {
      y = dy;
      sheet.style.transform = `translate(-50%, ${dy}px)`;
      if (scrim) scrim.style.opacity = String(Math.max(0, 1 - dy / sheet.offsetHeight));
    };
    const start = (e: TouchEvent) => {
      if (gone) return;
      if (e.touches.length !== 1) {
        if (pulling) end(); // a second finger: let go
        from = null;
        return;
      }
      if (e.target instanceof Element && e.target.closest(OWN_TOUCH)) return;
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      pulling = false;
    };
    const move = (e: TouchEvent) => {
      if (!from || gone) return;
      const t = e.touches[0];
      const dy = t.clientY - from.y;
      if (!pulling) {
        const dx = t.clientX - from.x;
        if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
        // only a downward pull with the sheet scrolled to its top; anything else is a scroll
        if (dy <= 0 || Math.abs(dx) > dy || sheet.scrollTop > 0) {
          from = null;
          return;
        }
        pulling = true;
        if (e.cancelable) e.preventDefault(); // this very move: the browser decides here whether to scroll
        from = { x: t.clientX, y: t.clientY };
        sheet.style.animation = 'none';
        sheet.style.transition = 'none';
        if (scrim) scrim.style.transition = 'none';
        last = { y: 0, t: e.timeStamp };
        speed = 0;
        return;
      }
      if (e.cancelable) e.preventDefault(); // ours now: the page does not scroll or refresh under the finger
      const d = Math.max(0, t.clientY - from.y);
      if (e.timeStamp > last.t) speed = (d - last.y) / (e.timeStamp - last.t);
      last = { y: d, t: e.timeStamp };
      place(d);
    };
    function end() {
      if (!pulling) {
        from = null;
        return;
      }
      from = null;
      pulling = false;
      // A sheet with fields to fill in closes on a long pull only: a quick flick there is usually a
      // scroll that began at the top, and would throw the typing away.
      const form = !!sheet.querySelector('input, textarea, select');
      const far = y > sheet.offsetHeight * 0.4 || (!form && speed > 0.5 && y > 24);
      if (scrim) scrim.style.transition = far ? 'opacity 260ms ease-out' : 'opacity 220ms ease-out';
      if (!far) {
        sheet.style.transition = HOME;
        place(0);
        return;
      }
      gone = true;
      if (calm) return shut.current();
      sheet.style.transition = AWAY;
      sheet.style.transform = 'translate(-50%, 100%)';
      if (scrim) scrim.style.opacity = '0';
      let closed = false;
      const done = () => {
        if (closed || unmounted) return; // closed another way while it slid: that close stands
        closed = true;
        clearTimeout(late);
        sheet.removeEventListener('transitionend', slid);
        shut.current();
      };
      // only the sheet's own slide counts: a button inside finishing its press must not close it
      const slid = (e: TransitionEvent) => {
        if (e.target === sheet && e.propertyName === 'transform') done();
      };
      sheet.addEventListener('transitionend', slid);
      late = setTimeout(done, 320); // if the transition never reports
    }
    sheet.addEventListener('touchstart', start, { passive: true });
    sheet.addEventListener('touchmove', move, { passive: false });
    sheet.addEventListener('touchend', end);
    sheet.addEventListener('touchcancel', end);
    return () => {
      unmounted = true;
      clearTimeout(late);
      sheet.removeEventListener('touchstart', start);
      sheet.removeEventListener('touchmove', move);
      sheet.removeEventListener('touchend', end);
      sheet.removeEventListener('touchcancel', end);
    };
  }, []);

  return <div className="grab" ref={el} />;
}
