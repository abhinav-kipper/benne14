'use client';
// The Fridge page's sheets (Store.tsx): a tub (drag to how much is left, Empty, Refill) and Made
// (which kind, the night it was made with that night's tape, how much). Nothing here throws a tub
// away by itself: emptying and refilling are done by hand (owner's call, 2026-12-13).
import { useState } from 'react';
import { addDays } from '@/lib/orders';
import { qtyWords, TAPES, WEEKDAYS, weekdayOf, type ThingView, type TubView } from '@/lib/shelf';
import { dialMax } from './dial';
import { TubArt } from './StoreArt';
import { TAPE_FILL } from './StoreDraw';
import { Dial } from './StoreDial';
import { Sheet } from './storeKit';

const SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function Swatch({ day, line }: { day: string; line: string }) {
  const w = weekdayOf(day);
  return (
    <div className="swatch">
      <i style={{ background: TAPE_FILL[w] }} />
      <div>
        <b>
          {WEEKDAYS[w]} · {line}
        </b>
        <small>{TAPES[w]} tape</small>
      </div>
    </div>
  );
}

export function TubCard(p: {
  u: TubView;
  t: ThingView;
  close: () => void;
  set: (qty: number) => Promise<boolean>;
  empty: () => void;
  refill: () => void;
}) {
  const { u, t } = p;
  const [n, setN] = useState(u.qty);
  return (
    <Sheet close={p.close} label={t.name} testid="tub">
      {(shut) => (
        <>
          <h4>{t.name}</h4>
          <Swatch day={u.day} line={u.word} />
          <Dial
            value={n}
            step={t.step}
            max={dialMax(Math.max(u.qty, t.step * 10), t.step)}
            unit={t.unit}
            label={`${t.name}: how much is left in the tub`}
            onSettle={async (v) => {
              setN(v);
              if (v !== u.qty && !(await p.set(v))) setN(u.qty);
            }}
          >
            {(x) => (
              <TubArt
                id={t.id}
                pic={t.pic}
                tape={u.tape}
                level={Math.min(1, (x / Math.max(u.qty, t.step * 10)) * 0.9)}
              />
            )}
          </Dial>
          <div className="dhint">Drag to how much is left</div>
          <div className="acts">
            <button className="btn main" type="button" onClick={p.refill}>
              Refill
            </button>
            <button
              className="btn plain"
              type="button"
              onClick={() => {
                p.empty();
                shut();
              }}
            >
              Empty
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}

// Made: a new tub, or (with `refill`) the same tub filled again tonight.
export function Made(p: {
  kinds: ThingView[];
  kind?: string;
  qty?: number;
  night: string;
  refill?: TubView;
  over?: boolean;
  close: (saved: boolean) => void;
  save: (thing: string, day: string, qty: number) => Promise<boolean>;
}) {
  const startKind = p.refill?.thing ?? p.kind ?? p.kinds[0]?.id;
  const [kind, setKind] = useState(startKind);
  const t = p.kinds.find((k) => k.id === kind) ?? p.kinds[0];
  const usual = (k: ThingView) => k.get ?? k.recent.find((r) => r.kind === 'made')?.qty ?? k.step * 10;
  const [n, setN] = useState(p.refill?.qty || p.qty || (t ? usual(t) : 0));
  const [day, setDay] = useState(p.night);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  if (!t) return null;
  const nights = Array.from({ length: 7 }, (_, i) => addDays(p.night, i - 6));
  const w = weekdayOf(day);
  return (
    <Sheet close={() => p.close(saved)} label={p.refill ? `Refill ${t.name}` : 'Made'} testid="made" over={p.over}>
      {(shut) => (
        <>
          <h4>{p.refill ? t.name : 'Made'}</h4>
          {!p.refill && p.kinds.length > 1 && (
            <div className="seg" style={{ gridTemplateColumns: `repeat(${p.kinds.length},1fr)`, marginBottom: 10 }}>
              {p.kinds.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  className={k.id === kind ? 'on' : ''}
                  onClick={() => {
                    setKind(k.id);
                    setN(usual(k));
                  }}
                >
                  {k.name}
                </button>
              ))}
            </div>
          )}
          {!p.refill && (
            <>
              <div className="k2" style={{ marginTop: 0 }}>
                Made on
              </div>
              <div className="days">
                {nights.map((d) => (
                  <button key={d} type="button" className={d === day ? 'on' : ''} onClick={() => setDay(d)}>
                    <i style={{ background: TAPE_FILL[weekdayOf(d)] }} />
                    {SHORT[weekdayOf(d)]}
                  </button>
                ))}
              </div>
            </>
          )}
          <Swatch day={day} line={day === p.night ? `put the ${TAPES[w]} tape on it` : `${TAPES[w]} tape`} />
          <Dial
            value={n}
            step={t.step}
            max={dialMax(Math.max(n, usual(t)), t.step)}
            unit={t.unit}
            label={`How much ${t.name} was made`}
            onSettle={setN}
          >
            <TubArt id={t.id} pic={t.pic} tape={w} level={0.85} />
          </Dial>
          <button
            className="btn main"
            type="button"
            style={{ width: '100%', marginTop: 14 }}
            disabled={busy || n <= 0}
            onClick={async () => {
              setBusy(true);
              const ok = await p.save(t.id, day, n);
              setBusy(false);
              if (ok) {
                setSaved(true);
                shut();
              }
            }}
          >
            {p.refill ? 'Refill' : 'Put in the fridge'}
          </button>
        </>
      )}
    </Sheet>
  );
}

export const madeWords = (t: ThingView, qty: number, day: string) =>
  `${t.name} ${qtyWords(qty, t.unit)} in the fridge, ${TAPES[weekdayOf(day)]} tape`;
