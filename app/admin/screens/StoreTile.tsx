'use client';
// One thing on a store shelf (StoreShelf.tsx): its picture and label. Press shows at once, a
// sideways swipe scrolls the shelf and opens nothing, and a 420 ms hold hands it to the shelves
// to lift and move.
import { useEffect, useRef, useState } from 'react';
import type { ShelfView, ThingView } from '@/lib/shelf';
import { Art } from './StoreArt';
import { labelOf, levelOf, lookOf } from './storeKit';

const HOLD_MS = 420;

// One thing on a shelf. Press shows at once; a sideways swipe scrolls the shelf and opens nothing.
export function Tile(p: {
  t: ThingView;
  s: ShelfView;
  anim: boolean;
  delay: number;
  held: boolean;
  moving: boolean;
  open: () => void;
  hold: (el: HTMLElement, x: number, y: number) => boolean;
  follow: (x: number, y: number) => void;
  letGo: () => void;
  dragging: () => boolean;
}) {
  const { t, s } = p;
  const el = useRef<HTMLButtonElement>(null);
  const [pressed, setPressed] = useState(false);
  const st = useRef({ x0: 0, y0: 0, moved: false, timer: 0 as unknown as ReturnType<typeof setTimeout>, held: false });
  const props = useRef(p);
  props.current = p;
  const look = lookOf(t, s.done);
  const [n, u] = labelOf(t, look);

  useEffect(() => {
    const b = el.current!;
    // a finger that holds and drags: the page must not scroll under it
    const tm = (e: TouchEvent) => {
      if (!props.current.dragging()) return;
      e.preventDefault();
      props.current.follow(e.touches[0].clientX, e.touches[0].clientY);
    };
    const te = (e: TouchEvent) => {
      if (!props.current.dragging()) return;
      e.preventDefault(); // no tap after a hold: it would land on the sheet's backdrop
      props.current.letGo();
    };
    const menu = (e: Event) => e.preventDefault();
    b.addEventListener('touchmove', tm, { passive: false });
    b.addEventListener('touchend', te, { passive: false });
    b.addEventListener('contextmenu', menu);
    return () => {
      b.removeEventListener('touchmove', tm);
      b.removeEventListener('touchend', te);
      b.removeEventListener('contextmenu', menu);
    };
  }, []);

  return (
    <button
      ref={el}
      type="button"
      role="listitem"
      data-thing={t.id}
      data-testid={`thing-${t.id}`}
      className={
        'thing ' +
        look +
        (p.anim ? ' drop' : '') +
        (pressed ? ' pressed' : '') +
        (p.held ? ' held' : '') +
        (p.moving ? ' moving' : '')
      }
      style={p.anim ? { animationDelay: p.delay + 'ms' } : undefined}
      onPointerDown={(e) => {
        const x = st.current;
        x.x0 = e.clientX;
        x.y0 = e.clientY;
        x.moved = false;
        x.held = false;
        setPressed(true);
        clearTimeout(x.timer);
        const target = e.currentTarget;
        x.timer = setTimeout(() => {
          x.held = props.current.hold(target, x.x0, x.y0);
          if (x.held) setPressed(false);
        }, HOLD_MS);
      }}
      onPointerMove={(e) => {
        const x = st.current;
        if (Math.abs(e.clientX - x.x0) > 8 || Math.abs(e.clientY - x.y0) > 8) {
          x.moved = true;
          clearTimeout(x.timer);
          setPressed(false);
        }
      }}
      onPointerUp={() => {
        clearTimeout(st.current.timer);
        setPressed(false);
      }}
      onPointerCancel={() => {
        st.current.moved = true;
        clearTimeout(st.current.timer);
        setPressed(false);
      }}
      onPointerLeave={() => setPressed(false)}
      onClick={(e) => {
        const x = st.current;
        if (x.moved || x.held) {
          e.preventDefault();
          x.held = false;
          return;
        }
        p.open();
      }}
    >
      <div className="lift">
        <div className="pic">
          <div className="halo" />
          <Art id={t.id} pic={t.pic} name={t.name} level={levelOf(t)} />
        </div>
        <div className="name">{t.name}</div>
        <div className="label">
          {n && <span className="n">{n}</span>}
          <span className="u">{u}</span>
        </div>
      </div>
    </button>
  );
}
