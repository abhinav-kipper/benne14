'use client';
// Food left in the store: the owner's rough count, in rupees, of the food in the store at the end of
// a night. It replaces the app's estimate for that night (lib/stock.ts). Optional, changed or removed
// from the same sheet. The box holds the app's estimate (or the count already saved), selected when
// tapped so typing replaces it. The slip under it is the server's own dry run of the count (the same
// code as the tab), so what it says is what the tab shows after saving.
import { useEffect, useState, type FocusEvent, type MouseEvent } from 'react';
import { admin, ApiError } from '@/lib/client';
import type { MoneySummary } from '@/lib/money';
import { MAX_COUNT, type StockCount } from '@/lib/stock';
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
  const [typed, setTyped] = useState<string | null>(null); // null: the box holds its own figure
  const [s, setS] = useState<MoneySummary | null>(null);
  // the dry run for a figure: the tab's figures as they would be with it saved, why it is refused, or
  // that it could not be asked (no internet, a server fault); `s` stays the last answer that came
  const [pv, setPv] = useState<{
    amount: number;
    s: MoneySummary | null;
    refused: string | null;
    failed?: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const first = `${day.slice(0, 8)}01`;

  // the month up to that night: what was bought, and what the store held then
  useEffect(() => {
    let live = true;
    setS(null);
    setPv(null);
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
  const held = saved?.amount ?? s?.stock.end ?? null;
  const text = typed ?? (held === null ? '' : String(held));
  const amount = /^\d{1,8}$/.test(text) ? Number(text) : null;
  const tooBig = amount !== null && amount > MAX_COUNT;

  // asked once the typing stops; the last answer stays on screen, dimmed, until the next one is in
  useEffect(() => {
    if (!s || amount === null || tooBig) return;
    let live = true;
    const t = setTimeout(() => {
      admin.money(pin, first, day, { day, amount }).then(
        (r) => live && setPv({ amount, s: r.summary, refused: null }),
        (e) => {
          if (!live) return;
          onAuthError(e);
          const no = e instanceof ApiError && e.status === 400;
          setPv((o) => ({ amount, s: o?.s ?? null, refused: no ? e.message : null, failed: !no }));
        },
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [pin, onAuthError, first, day, amount, tooBig, s]);
  const fresh = pv !== null && pv.amount === amount;
  const refused = fresh ? pv.refused : null;
  const failed = fresh && !!pv.failed ? 'Could not check that figure. Check the internet.' : null;
  const answered = fresh && !refused && !failed; // the slip is this figure's
  const shown = pv?.s ?? null;
  const whole = addDays(day, 1).slice(8) === '01'; // the last night of its month
  const period = whole ? `in ${monthName(day)}` : span(first, day);
  const run = async (b: Parameters<typeof admin.moneyChange>[1]) => {
    setBusy(true);
    setErr(null);
    try {
      await admin.moneyChange(pin, b);
      await p.changed();
      p.close(); // the sheet is gone: nothing more to set on it
    } catch (e) {
      onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Not saved: no internet.');
      setBusy(false);
    }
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
            setTyped(null);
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
                value={text ? Number(text).toLocaleString('en-IN') : ''}
                onFocus={(e: FocusEvent<HTMLInputElement>) => {
                  e.currentTarget.select();
                  e.currentTarget.dataset.sel = '1';
                }}
                onMouseUp={(e: MouseEvent<HTMLInputElement>) => {
                  // the tap that focused it would undo the selection
                  if (!e.currentTarget.dataset.sel) return;
                  e.preventDefault();
                  delete e.currentTarget.dataset.sel;
                }}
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
          {shown && (
            <div
              className={`mn-tripslip mn-cslip ${answered ? '' : 'mn-wait'}`}
              aria-busy={!fresh}
              data-testid="mn-count-slip"
            >
              {shown.stock.start > 0 && (
                <div className="mn-tl">
                  <div>In the store on {dm(first)}</div>
                  <b>{inr(shown.stock.start)}</b>
                </div>
              )}
              <div className="mn-tl">
                <div>Bought {period}</div>
                <b>
                  {shown.stock.start > 0 ? '+ ' : ''}
                  {inr(shown.bought.food)}
                </b>
              </div>
              <div className="mn-tl">
                <div>Still in the store on {dm(day)}</div>
                <b>− {inr(shown.stock.end)}</b>
              </div>
              <div className="mn-tot">
                <span>Food used {period}</span>
                <b>{inr(shown.out.food)}</b>
              </div>
            </div>
          )}
          {amount !== null && !tooBig && answered && (
            <p className="mn-note" data-testid="mn-count-next">
              This {inr(amount)} is counted in {monthName(addDays(day, 1))}, as it gets used.
            </p>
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

        {(err ?? refused ?? failed) && (
          <div className="err" data-testid="mn-count-err">
            {err ?? refused ?? failed}
          </div>
        )}
        <div className="mn-foot">
          {p.stockReady ? (
            <button
              className="btn y"
              disabled={busy || amount === null || tooBig || refused !== null || amount === saved?.amount}
              onClick={() => run({ count: { day, amount: amount! } })}
              data-testid="mn-count-save"
            >
              {amount === null ? 'Save' : `Save ${inr(amount)}`}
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
