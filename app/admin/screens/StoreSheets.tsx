'use client';
// The Store page's sheets (Store.tsx): a thing's card (its dial, what it uses, what to buy, and its
// last entries with their dates), Bought, Threw some away, and Add or edit a thing.
import { useEffect, useRef, useState } from 'react';
import { entryWords, qtyWords, type Recent, type ThingView, type Unit } from '@/lib/shelf';
import { dialFigure, dialMax } from './dial';
import { Art } from './StoreArt';
import { Dial } from './StoreDial';
import { levelOf, lookOf, maxOf, Sheet } from './storeKit';

const fig = (v: number, unit: Unit) => {
  const f = dialFigure(v, unit);
  return (
    <>
      {f.n}
      {f.u && <small>{f.u}</small>}
    </>
  );
};
const SETTLE_MS = 700; // a figure is saved once the dial has rested this long

// A thing's card. The dial saves a new count once it rests; an entry swiped left is taken back.
export function ThingCard(p: {
  t: ThingView;
  counted: boolean;
  close: () => void;
  count: (qty: number) => Promise<boolean>;
  bought: () => void;
  threw: () => void;
  remove: (r: Recent) => void;
}) {
  const { t } = p;
  const [n, setN] = useState(t.n ?? 0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const busy = useRef(false);
  useEffect(() => {
    if (!busy.current && !timer.current) setN(t.n ?? 0);
  }, [t.n]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const settle = (v: number) => {
    setN(v);
    clearTimeout(timer.current);
    if (v === (t.n ?? -1)) {
      timer.current = undefined;
      return;
    }
    timer.current = setTimeout(async () => {
      timer.current = undefined;
      busy.current = true;
      const ok = await p.count(v);
      busy.current = false;
      if (!ok) setN(t.n ?? 0);
    }, SETTLE_MS);
  };
  const look = lookOf(t, p.counted);
  const first = t.perDay === null;
  const per = t.perDay !== null ? dialFigure(Math.round(t.perDay), t.unit) : null;
  return (
    <Sheet close={p.close} label={t.name} testid="card" cls={'st-' + look}>
      {() => (
        <>
          <h3>{t.name}</h3>
          <div className="hero" data-testid="hero">
            {t.n === null ? (
              <span className="u">not counted yet</span>
            ) : first ? (
              <>
                <span className="n">{dialFigure(t.n, t.unit).n}</span>
                <span className="u">{dialFigure(t.n, t.unit).u} counted</span>
              </>
            ) : t.guess ? (
              <span className="u">a guess · count it</span>
            ) : t.daysLeft === null ? (
              <span className="u">plenty</span>
            ) : (
              <>
                <span className="n">{t.daysLeft}</span>
                <span className="u">{t.daysLeft === 1 ? 'day' : 'days'} left</span>
              </>
            )}
          </div>
          <div className="sub">
            {t.n === null || first
              ? "Days left show after next Sunday's count."
              : t.guess
                ? 'Drag it to what is on the shelf and it stops being a guess.'
                : t.runsOut
                  ? (t.daysLeft! <= 5 ? 'Runs out ' : 'Lasts till ') + t.runsOut
                  : 'Lasts more than two weeks'}
          </div>
          <Dial
            value={n}
            step={t.step}
            max={maxOf(t)}
            unit={t.unit}
            word="left"
            label={`${t.name}: how many are on the shelf`}
            onSettle={settle}
            className="cdial"
          >
            <Art id={t.id} pic={t.pic} name={t.name} level={levelOf({ ...t, n })} />
          </Dial>
          <div className="dhint">Drag up or down to what is on the shelf</div>
          <div className="tiles" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="tile">
              <div className="n">{per ? fig(Math.round(t.perDay!), t.unit) : '?'}</div>
              <div className="k">{per ? 'used a day' : 'used a day: learning'}</div>
            </div>
            <div className={'tile' + (t.get ? ' buy' : '')}>
              <div className="n">{t.get ? fig(t.get, t.unit) : '0'}</div>
              <div className="k">
                {t.get ? 'to buy' + (t.price !== null ? ' · ₹' + t.price.toLocaleString('en-IN') : '') : 'to buy now'}
              </div>
            </div>
          </div>
          {t.recent.length > 0 && (
            <ul className="entries" aria-label="Last entries">
              {t.recent.map((r) => (
                <Entry key={r.key} r={r} unit={t.unit} remove={() => p.remove(r)} />
              ))}
            </ul>
          )}
          <div className="acts">
            <button className="btn main" type="button" onClick={p.bought}>
              Bought more
            </button>
            <button className="btn plain" type="button" onClick={p.threw}>
              Threw some away
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}

// One dated entry. Swipe it left to take it back; while the finger is down it follows exactly.
function Entry({ r, unit, remove }: { r: Recent; unit: Unit; remove: () => void }) {
  const row = useRef<HTMLDivElement>(null);
  const st = useRef({ x0: 0, y0: 0, dx: 0, on: false, lock: null as 'x' | 'y' | null, t: 0, v: 0 });
  const [gone, setGone] = useState(false);
  const back = () => {
    const el = row.current!;
    el.style.transition = 'transform .35s cubic-bezier(.2,1.2,.4,1)';
    el.style.transform = '';
  };
  return (
    <li className={'entry' + (gone ? ' gone' : '')} data-testid="entry">
      <div className="entrybg" aria-hidden="true">
        Remove
      </div>
      <div
        ref={row}
        className="entryrow"
        onPointerDown={(e) => {
          const s = st.current;
          Object.assign(s, { x0: e.clientX, y0: e.clientY, dx: 0, on: true, lock: null, t: e.timeStamp, v: 0 });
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
          s.dx = dx < 0 ? dx : Math.pow(dx, 0.6);
          s.v = (s.dx - was) / Math.max(1, e.timeStamp - s.t);
          s.t = e.timeStamp;
          row.current!.style.transform = `translateX(${s.dx}px)`;
        }}
        onPointerUp={(e) => {
          const s = st.current;
          if (!s.on) return;
          s.on = false;
          if (s.lock !== 'x') return;
          const w = e.currentTarget.offsetWidth;
          if (s.dx < -w * 0.35 || s.v < -0.5) {
            const el = row.current!;
            el.style.transition = 'transform .3s var(--sheet-ease)';
            el.style.transform = 'translateX(-100%)';
            setTimeout(() => {
              setGone(true);
              remove();
            }, 200);
          } else back();
        }}
        onPointerCancel={() => {
          st.current.on = false;
          back();
        }}
      >
        {entryWords(r, unit)}
      </div>
    </li>
  );
}

// Bought: how many came and, if known, what was paid. Filled in from the list.
export function Got(p: {
  t: ThingView;
  close: () => void;
  save: (qty: number, paid: number | null) => Promise<boolean>;
}) {
  const { t } = p;
  const lastBuy = t.recent.find((r) => r.kind === 'bought' && r.qty > 0);
  const rate = t.get && t.price ? t.price / t.get : lastBuy?.paid ? lastBuy.paid / lastBuy.qty : 0;
  const [n, setN] = useState(t.get ?? lastBuy?.qty ?? t.step * 10);
  const [rs, setRs] = useState(Math.round(n * rate));
  const [rsSet, setRsSet] = useState(false);
  const [k, setK] = useState<'n' | 'rs'>('n');
  const [busy, setBusy] = useState(false);
  return (
    <Sheet close={p.close} label={`Bought ${t.name}`} testid="got" over>
      {(shut) => (
        <>
          <h4>{t.name}</h4>
          <p className="lede">
            {t.get
              ? `The list said ${qtyWords(t.get, t.unit)}${
                  t.price ? ' for about ₹' + t.price.toLocaleString('en-IN') : ''
                }. Save if that is what came.`
              : 'How many came, and what you paid.'}
          </p>
          <div className="pair">
            <button type="button" className={'fig' + (k === 'n' ? ' on' : '')} onClick={() => setK('n')}>
              <span className="k">How many came</span>
              <span className={'v' + (t.get && n !== t.get ? ' changed' : '')}>{fig(n, t.unit)}</span>
            </button>
            <button type="button" className={'fig' + (k === 'rs' ? ' on' : '')} onClick={() => setK('rs')}>
              <span className="k">Paid, if you know</span>
              <span className={'v' + (rsSet ? ' changed' : '')}>₹{rs.toLocaleString('en-IN')}</span>
            </button>
          </div>
          {k === 'n' ? (
            <Dial
              key="n"
              value={n}
              step={t.step}
              max={dialMax(Math.max(n, t.get ?? 0), t.step)}
              unit={t.unit}
              word="came"
              label="How many came"
              onSettle={(v) => {
                setN(v);
                if (!rsSet) setRs(Math.round(v * rate));
              }}
            >
              <Art id={t.id} pic={t.pic} name={t.name} level={levelOf({ ...t, n: (t.n ?? 0) + n })} />
            </Dial>
          ) : (
            <Dial
              key="rs"
              value={rs}
              step={10}
              max={Math.max(1000, Math.ceil((rs * 2) / 50) * 50)}
              unit="rs"
              label="Paid, in rupees"
              onSettle={(v) => {
                setRs(v);
                setRsSet(true);
              }}
            >
              <Art id={t.id} pic={t.pic} name={t.name} level={levelOf({ ...t, n: (t.n ?? 0) + n })} />
            </Dial>
          )}
          <div className="dhint">
            {k === 'n'
              ? t.get
                ? 'Filled in from the list. Drag if a different number came.'
                : 'Drag to how many came.'
              : 'Drag to what the bill says.'}
          </div>
          <button
            className="btn main"
            type="button"
            style={{ width: '100%', marginTop: 14 }}
            disabled={busy || n <= 0}
            onClick={async () => {
              setBusy(true);
              const ok = await p.save(n, rs > 0 ? rs : null);
              setBusy(false);
              if (ok) shut();
            }}
          >
            Save
          </button>
        </>
      )}
    </Sheet>
  );
}

const WHY = [
  ['spoiled', 'Spoiled'],
  ['broken', 'Broken'],
  ['spilled', 'Spilled'],
] as const;
export function Threw(p: {
  t: ThingView;
  close: () => void;
  save: (qty: number, why: 'spoiled' | 'broken' | 'spilled') => Promise<boolean>;
}) {
  const { t } = p;
  const [n, setN] = useState(0);
  const [why, setWhy] = useState<(typeof WHY)[number][0] | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet close={p.close} label={`Threw away ${t.name}`} testid="threw" over>
      {(shut) => (
        <>
          <h4>{t.name}</h4>
          <p className="lede">Threw some away. Why, and how much?</p>
          <div className="seg" style={{ gridTemplateColumns: 'repeat(3,1fr)' }}>
            {WHY.map(([w, label]) => (
              <button key={w} type="button" className={why === w ? 'on' : ''} onClick={() => setWhy(w)}>
                {label}
              </button>
            ))}
          </div>
          <Dial
            value={n}
            step={t.step}
            max={maxOf(t)}
            unit={t.unit}
            label="How much was thrown away"
            onSettle={setN}
            className="cdial"
          >
            <Art id={t.id} pic={t.pic} name={t.name} level={levelOf({ ...t, n: Math.max(0, (t.n ?? 0) - n) })} />
          </Dial>
          <div className="dhint">Drag to how much went</div>
          <button
            className="btn main"
            type="button"
            style={{ width: '100%', marginTop: 14 }}
            disabled={busy || !why || n <= 0}
            onClick={async () => {
              if (!why) return;
              setBusy(true);
              const ok = await p.save(n, why);
              setBusy(false);
              if (ok) shut();
            }}
          >
            Save
          </button>
        </>
      )}
    </Sheet>
  );
}
