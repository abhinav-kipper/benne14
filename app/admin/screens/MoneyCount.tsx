'use client';
// Food left in the store: the owner's rough count, in rupees, of the food in the store at the end of
// a night. It replaces the app's estimate for that night (lib/stock.ts). Optional, changed or removed
// from the same sheet. Nothing is filled in for Save: the app's figure shows only as a hint, so a
// count is always one the owner typed.
import { useEffect, useState } from 'react';
import { admin, ApiError } from '@/lib/client';
import type { MoneySummary } from '@/lib/money';
import type { StockCount } from '@/lib/stock';
import { addDays } from '@/lib/orders';
import { Bin } from './MoneyAddParts';
import { MoneyDay } from './MoneyDay';
import { dm, longDm, monthName, span } from './MoneyStock';
import { inr, type Ctx } from './shared';
import { Grab } from './Grab';

export function MoneyCount(
  p: Ctx & {
    day: string;
    today: string;
    counts: StockCount[];
    stockReady: boolean;
    close: () => void;
    changed: () => Promise<unknown>;
  },
) {
  const { pin, onAuthError } = p;
  const [day, setDay] = useState(p.day);
  const [typed, setTyped] = useState('');
  const [s, setS] = useState<MoneySummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const first = `${day.slice(0, 8)}01`;

  // the month up to that night: what was bought, and what the store held then
  useEffect(() => {
    let live = true;
    setS(null);
    admin.money(pin, first, day).then(
      (r) => live && setS(r.summary),
      (e) => {
        if (!live) return;
        onAuthError(e);
        setErr(e instanceof ApiError ? e.message : 'Could not load. Check the internet.');
      },
    );
    return () => {
      live = false;
    };
  }, [pin, onAuthError, first, day]);

  const saved = p.counts.find((c) => c.day === day) ?? null;
  const amount = /^\d{1,8}$/.test(typed) ? Number(typed) : null;
  const figure = amount ?? s?.stock.end ?? null;
  const whole = addDays(day, 1).slice(8) === '01'; // the last night of its month
  const period = whole ? `in ${monthName(day)}` : span(first, day);
  const run = async (b: Parameters<typeof admin.moneyChange>[1]) => {
    setBusy(true);
    setErr(null);
    try {
      await admin.moneyChange(pin, b);
      await p.changed();
      p.close();
    } catch (e) {
      onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Not saved: no internet.');
    }
    setBusy(false);
  };

  return (
    <>
      <div className="scrim" onClick={p.close} />
      <div className="sheet i-sheet mn-sheet" data-testid="mn-count-sheet">
        <Grab close={p.close} />
        <div className="hd">
          <div>
            <span className="eyebrow">Only if you want to</span>
            <div className="disp ttl">Food left in the store</div>
          </div>
          <button className="mn-x" onClick={p.close} aria-label="Close">
            ×
          </button>
        </div>
        <MoneyDay
          pin={pin}
          onAuthError={onAuthError}
          day={day}
          setDay={(d) => {
            setDay(d);
            setTyped('');
            setErr(null);
          }}
          today={p.today}
        />
        <div className="mn-body">
          <div className="mn-q">
            <label htmlFor="mn-count-amount">About how much food was in the store on the night of {longDm(day)}?</label>
            <div className="mn-amt">
              <i>₹</i>
              <input
                id="mn-count-amount"
                inputMode="numeric"
                autoComplete="off"
                placeholder={s ? s.stock.end.toLocaleString('en-IN') : ''}
                value={typed ? Number(typed).toLocaleString('en-IN') : ''}
                onChange={(e) => {
                  setTyped(e.target.value.replace(/\D/g, '').slice(0, 8));
                  setErr(null);
                }}
                data-testid="mn-count-amount"
              />
            </div>
          </div>
          {s && (
            <p className="mn-note" data-testid="mn-count-said">
              {saved
                ? `${inr(saved.amount)} is your count for this night. Type a new figure to change it, or remove it.`
                : `${inr(s.stock.end)} is the app's estimate, from what was bought and how fast each thing runs out. Change it if you know better. A rough figure is fine.`}
            </p>
          )}
          {s && figure !== null && (
            <>
              <div className="mn-tripslip mn-cslip" data-testid="mn-count-slip">
                {s.stock.start > 0 && (
                  <div className="mn-tl">
                    <div>In the store on {dm(first)}</div>
                    <b>{inr(s.stock.start)}</b>
                  </div>
                )}
                <div className="mn-tl">
                  <div>Bought {period}</div>
                  <b>
                    {s.stock.start > 0 ? '+ ' : ''}
                    {inr(s.bought.food)}
                  </b>
                </div>
                <div className="mn-tl">
                  <div>Still in the store on {dm(day)}</div>
                  <b>− {inr(figure)}</b>
                </div>
                <div className="mn-tot">
                  <span>Food used {period}</span>
                  <b>{inr(s.stock.start + s.bought.food - figure)}</b>
                </div>
              </div>
              <p className="mn-note">
                This {inr(figure)} is counted in {monthName(addDays(day, 1))}, as it gets used.
              </p>
            </>
          )}
          {!p.stockReady && (
            <p className="mn-note" data-testid="mn-count-update">
              Counts need a one-time database update (0026_stock_counts) before one can be saved.
            </p>
          )}
          {saved && p.stockReady && (
            <div className="mn-danger">
              <Bin
                label="Remove this count"
                sure={`Yes, remove ${inr(saved.amount)}`}
                disabled={busy}
                onConfirm={() => run({ uncount: day })}
                testid="mn-count-remove"
              />
            </div>
          )}
        </div>

        {err && (
          <div className="err" data-testid="mn-count-err">
            {err}
          </div>
        )}
        <div className="mn-foot">
          {p.stockReady ? (
            <button
              className="btn y"
              disabled={busy || amount === null || amount === saved?.amount}
              onClick={() => run({ count: { day, amount: amount! } })}
              data-testid="mn-count-save"
            >
              {amount === null ? 'Nothing typed yet' : `Save ${inr(amount)}`}
            </button>
          ) : (
            <button className="btn o" onClick={p.close}>
              Close
            </button>
          )}
        </div>
      </div>
    </>
  );
}
