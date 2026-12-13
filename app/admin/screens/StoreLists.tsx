'use client';
// To buy (the Store page) and To make (the Fridge page), as a sheet (Store.tsx). Swipe a row right,
// or tap it, and say what came or what was made; the row goes once that is saved. To buy can be sent
// on WhatsApp as plain text.
import { useRef } from 'react';
import { qtyWords, TAPES, weekdayOf, type ThingView } from '@/lib/shelf';
import { Art, TubArt } from './StoreArt';
import { labelOf, levelOf, lookOf, Sheet, Tick } from './storeKit';

const buzz = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // no buzz on this phone
  }
};

export function listText(items: ThingView[]) {
  return ['Benne 14: to buy', ...items.map((t) => `- ${t.name}: ${qtyWords(t.get ?? 0, t.unit)}`)].join('\n');
}

export function List(p: {
  make: boolean;
  items: ThingView[];
  night: string;
  close: () => void;
  pick: (t: ThingView) => void;
}) {
  const sum = p.items.reduce((s, t) => s + (t.price ?? 0), 0);
  return (
    <Sheet close={p.close} label={p.make ? 'To make' : 'To buy'} testid="list">
      {() => (
        <>
          <h4>{p.make ? 'To make' : 'To buy'}</h4>
          <p className="lede">
            {!p.items.length
              ? p.make
                ? 'Nothing to make tonight.'
                : 'All bought.'
              : p.make
                ? 'For tomorrow. Less what is in the fridge.'
                : `${p.items.length} ${p.items.length === 1 ? 'thing' : 'things'}${
                    sum ? ' · about ₹' + sum.toLocaleString('en-IN') : ''
                  } · amounts are a suggestion`}
          </p>
          <ul className="rows">
            {p.items.map((t) => (
              <Row key={t.id} t={t} make={p.make} night={p.night} pick={() => p.pick(t)} />
            ))}
          </ul>
          {p.items.length > 0 && (
            <div className="swipehint">Swipe a row right when it is {p.make ? 'made' : 'bought'}</div>
          )}
          {!p.make && p.items.length > 0 && (
            <a
              className="btn dark"
              style={{ width: '100%', textDecoration: 'none' }}
              href={'https://wa.me/?text=' + encodeURIComponent(listText(p.items))}
              target="_blank"
              rel="noreferrer"
            >
              Send list on WhatsApp
            </a>
          )}
        </>
      )}
    </Sheet>
  );
}

function Row({ t, make, night, pick }: { t: ThingView; make: boolean; night: string; pick: () => void }) {
  const row = useRef<HTMLDivElement>(null);
  const bg = useRef<HTMLDivElement>(null);
  const st = useRef({ x0: 0, y0: 0, dx: 0, on: false, lock: null as 'x' | 'y' | null, t: 0, v: 0 });
  const back = () => {
    const r = row.current!;
    r.style.transition = 'transform .35s cubic-bezier(.2,1.2,.4,1)';
    r.style.transform = 'translateX(0)';
    bg.current?.classList.remove('armed');
  };
  const look = lookOf(t, true);
  const [n, u] = labelOf(t, look);
  return (
    <li className="rowwrap" data-testid={`row-${t.id}`}>
      <div className="rowbg" ref={bg}>
        <Tick />
        {make ? 'Made' : 'Bought'}
      </div>
      <div
        className="row"
        ref={row}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && pick()}
        onPointerDown={(e) => {
          Object.assign(st.current, {
            x0: e.clientX,
            y0: e.clientY,
            dx: 0,
            on: true,
            lock: null,
            t: e.timeStamp,
            v: 0,
          });
          row.current!.style.transition = 'none';
        }}
        onPointerMove={(e) => {
          const s = st.current;
          if (!s.on) return;
          const dx = e.clientX - s.x0,
            dy = e.clientY - s.y0;
          if (!s.lock) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            s.lock = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
            if (s.lock === 'x') e.currentTarget.setPointerCapture(e.pointerId);
          }
          if (s.lock !== 'x') return;
          const was = s.dx;
          s.dx = dx > 0 ? dx : -Math.pow(-dx, 0.6);
          s.v = (s.dx - was) / Math.max(1, e.timeStamp - s.t);
          s.t = e.timeStamp;
          row.current!.style.transform = `translateX(${s.dx}px)`;
          const armed = s.dx > e.currentTarget.offsetWidth * 0.4;
          if (armed !== bg.current?.classList.contains('armed')) {
            bg.current?.classList.toggle('armed', armed);
            buzz(armed ? 12 : 4);
          }
        }}
        onPointerUp={(e) => {
          const s = st.current;
          if (!s.on) return;
          s.on = false;
          if (!s.lock) return pick();
          if (s.lock !== 'x') return;
          if (s.dx > e.currentTarget.offsetWidth * 0.4 || s.v > 0.6) {
            buzz(15);
            pick();
          }
          back();
        }}
        onPointerCancel={() => {
          st.current.on = false;
          back();
        }}
      >
        {make ? (
          <TubArt id={t.id} pic={t.pic} tape={weekdayOf(night)} level={0.85} />
        ) : (
          <Art id={t.id} pic={t.pic} name={t.name} level={levelOf(t)} />
        )}
        <div>
          <b>{t.name}</b>
          <small>
            {make
              ? `tonight · ${TAPES[weekdayOf(night)]} tape`
              : t.guess
                ? 'not counted lately'
                : n
                  ? `${n} ${u} left`
                  : u}
          </small>
        </div>
        <div className="amt">
          {qtyWords(t.get ?? 0, t.unit)}
          {!make && t.price !== null && <small>about ₹{t.price.toLocaleString('en-IN')}</small>}
        </div>
      </div>
    </li>
  );
}
