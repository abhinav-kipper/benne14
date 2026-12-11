'use client';
// Money: what came in, what went out, what the shop kept (lib/money.ts). Purchases are added from
// the yellow button (MoneyAdd), rent, salaries and bills once (MoneyCosts), the owner's count of the
// food left in the store from "Food in the store now" (MoneyStock, MoneyCount). Styles: the money part
// of ios.css; the sheets keep the .mn- rules in admin.css.
import { useCallback, useEffect, useRef, useState } from 'react';
import { admin, ApiError, type MoneyReport } from '@/lib/client';
import { MAX_BACK, periodFor, rangeFor, type Period, type Trip } from '@/lib/money';
import { istDay } from '@/lib/orders';
import { MoneyAdd } from './MoneyAdd';
import { Biggest, Days, Hundred, Rows, TripRow } from './MoneySections';
import { MoneyCosts } from './MoneyCosts';
import { MoneyCount } from './MoneyCount';
import { CountAsk, countDay, Intro, StoreRow } from './MoneyStock';
import { Chevron, dayLabel, inr, Top, type Ctx } from './shared';
import { Glide, useCount } from '../motion';

const short = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });

export function Money(p: Ctx) {
  const today = istDay();
  const [period, setPeriod] = useState<Period>({ back: 0 });
  const [saved, setSaved] = useState<{ text: string; day: string } | null>(null); // what was just saved, and where it shows
  const { from, to } = rangeFor(period, today);
  const [d, setD] = useState<MoneyReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ day: string; editing?: Trip } | null>(null);
  const [quieted, setQuieted] = useState<string | null>(null); // a day just marked "nothing bought", to undo
  const [costs, setCosts] = useState(false);
  const [counting, setCounting] = useState<string | null>(null); // the night the count sheet is on
  const { pin, onAuthError } = p;
  // Only the latest request's answer is shown: tapping through months quickly must never leave an
  // older month's figures under a newer month's name.
  const asked = useRef(0);
  const load = useCallback(() => {
    const n = ++asked.current;
    return admin
      .money(pin, from, to)
      .then((r) => {
        if (n !== asked.current) return;
        setD(r);
        setErr(null);
      })
      .catch((e) => {
        if (n !== asked.current) return;
        onAuthError(e);
        setErr(e instanceof ApiError ? e.message : 'Could not load. Check the internet.');
      });
  }, [pin, from, to, onAuthError]);
  useEffect(() => {
    load();
  }, [load]);
  const change = async (b: Parameters<typeof admin.moneyChange>[1]) => {
    try {
      await admin.moneyChange(pin, b);
      await load();
      return true;
    } catch (e) {
      onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Not saved: no internet.');
      return false;
    }
  };

  const s = d?.summary;
  const back = 'back' in period ? period.back : -1;
  // a month a year or more back carries its year, so it is never taken for this one
  const monthName = dayLabel(from, back >= 12 ? { month: 'long', year: 'numeric' } : { month: 'long' });
  const name = back === -1 ? 'this week' : back === 0 ? 'this month' : back === 1 ? 'last month' : `in ${monthName}`;
  const tabs: [string, string, Period][] = [
    ['week', 'This week', { week: true }],
    ['month', 'This month', { back: 0 }],
    ['last', back > 1 ? monthName : 'Last month', { back: back > 1 ? back : 1 }],
  ];
  const isOn = (t: Period) => ('week' in t ? back === -1 : back > 0 ? t.back > 0 : t.back === 0);
  const keptRef = useCount<HTMLDivElement>(s ? (s.kept < 0 ? `−${inr(-s.kept)}` : inr(s.kept)) : '…');
  return (
    <section className="ios i-money">
      <Top title="Money" />
      <Intro />
      <div className="i-seg i-periods" role="tablist">
        <Glide />
        {tabs.map(([k, label, t]) => (
          <button
            key={k}
            role="tab"
            aria-selected={isOn(t)}
            className={isOn(t) ? 'on' : ''}
            onClick={() => {
              setPeriod(t);
              setSaved(null);
            }}
            data-testid={`money-${k}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="i-card i-hero" data-testid="money-slip">
        {back > 0 && (
          <div className="i-months">
            <button
              onClick={() => {
                setPeriod({ back: back + 1 });
                setSaved(null);
              }}
              disabled={back >= MAX_BACK}
              aria-label="Earlier month"
              data-testid="money-earlier"
            >
              ‹ Earlier
            </button>
            <b data-testid="money-month-name">{dayLabel(from, { month: 'long', year: 'numeric' })}</b>
            <button
              onClick={() => {
                setPeriod({ back: back - 1 });
                setSaved(null);
              }}
              aria-label="Later month"
              data-testid="money-later"
            >
              Later ›
            </button>
          </div>
        )}
        <div className="i-in">
          <div className="i-lbl">
            Kept {name}
            {s?.per100 && s.spent + s.out.staff + s.out.rent > 0 && (
              <span className="i-share" data-testid="money-share">
                {s.per100.kept} of every ₹100
              </span>
            )}
          </div>
          <div className={`i-big ${s && s.kept < 0 ? 'loss' : ''}`} data-testid="money-kept" ref={keptRef}>
            {s ? (s.kept < 0 ? `−${inr(-s.kept)}` : inr(s.kept)) : '…'}
          </div>
          {s && (
            <div className="i-vs plain">
              {s.from === s.to ? short(s.from) : `${short(s.from)} to ${short(s.to)}`}, after GST
            </div>
          )}
          {err && <div className="i-vs down">{err}</div>}
        </div>
        {s && <Rows s={s} today={today} setUp={() => setCosts(true)} />}
      </div>
      {s && <StoreRow s={s} today={today} open={() => setCounting(s.to < today ? s.to : countDay(today))} />}

      {saved && (
        <div className="i-ask done" data-testid="money-saved">
          <i />
          <div>{saved.text}</div>
          <button onClick={() => setAdding({ day: saved.day })} data-testid="money-add-more">
            Add more
          </button>
          <button onClick={() => setSaved(null)} aria-label="Close">
            OK
          </button>
        </div>
      )}
      {d && !d.ready && (
        <div className="i-ask" data-testid="money-not-ready">
          <i />
          <div>Money needs a one-time database update (0021_money) before anything can be saved.</div>
        </div>
      )}
      {s?.gap && (
        <div className="i-ask" data-testid="money-gap">
          <i />
          <div>
            Nothing added for <b>{dayLabel(s.gap, { weekday: 'long', day: 'numeric' })}</b>. Was nothing bought?
          </div>
          <button onClick={() => setAdding({ day: s.gap! })}>Add</button>
          <button
            onClick={async () => {
              const day = s.gap!;
              if (await change({ quiet: day })) setQuieted(day);
            }}
            data-testid="money-quiet"
          >
            Nothing bought
          </button>
        </div>
      )}

      {s && d?.stockReady && <CountAsk s={s} today={today} count={setCounting} />}

      {quieted && !s?.gap && (
        <div className="i-ask done" data-testid="money-quieted">
          <i />
          <div>Marked nothing bought on {dayLabel(quieted, { weekday: 'long', day: 'numeric' })}.</div>
          <button
            onClick={async () => {
              if (await change({ quiet: quieted, on: false })) setQuieted(null);
            }}
            data-testid="money-unquiet"
          >
            Undo
          </button>
        </div>
      )}
      {s && s.per100 && s.spent > 0 && <Hundred s={s} />}
      {s && s.takings > 0 && <Days s={s} />}
      {s && s.moved.length > 0 && (
        <>
          <h2 className="i-h">Prices that moved</h2>
          <div className="i-card i-list">
            {s.moved.map((m) => (
              <div className="i-row" key={m.name}>
                <div className="i-t">
                  {m.name}
                  <small>
                    {inr(m.was)} → {inr(m.now)} a {m.unit} · bought {m.times} {m.times === 1 ? 'time' : 'times'}
                  </small>
                </div>
                <b className={`i-v ${m.pct > 0 ? 'up' : 'down'}`}>
                  {m.pct > 0 ? '+' : '−'}
                  {Math.abs(m.pct)}%
                </b>
              </div>
            ))}
          </div>
        </>
      )}
      {s && s.top.length > 0 && <Biggest s={s} />}

      <h2 className="i-h">Costs</h2>
      <div className="i-card i-list">
        <button className="i-row i-go" onClick={() => setCosts(true)} data-testid="money-costs">
          <div className="i-t">
            Every month
            <small>
              {d?.costs.length
                ? `${d.costs.length} ${d.costs.length === 1 ? 'cost' : 'costs'} · ${inr(d.costs.reduce((a, c) => a + c.amount, 0))} a month`
                : 'Rent, salaries and bills. Not set up yet.'}
            </small>
          </div>
          <Chevron />
        </button>
      </div>

      {d && (
        <>
          <h2 className="i-h">What was bought</h2>
          <div className="i-card i-list" data-testid="money-trips">
            {d.trips.length === 0 && <div className="i-row i-none">Nothing added {name} yet.</div>}
            {d.trips.map((t) => (
              <TripRow
                key={t.key}
                t={t}
                edit={() => setAdding({ day: t.day, editing: t })}
                remove={() => change({ removeTrip: t.key })}
              />
            ))}
          </div>
        </>
      )}

      <button className="mn-fab" onClick={() => setAdding({ day: today })} disabled={!d?.ready} data-testid="money-add">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Add what you bought
      </button>
      {adding && d && (
        <MoneyAdd
          {...p}
          tiles={d.tiles}
          hidden={d.hiddenItems ?? []}
          editing={adding.editing ?? null}
          buyers={d.buyers}
          usual={d.usual ?? []}
          repeat={d.repeat ?? null}
          today={today}
          day={adding.day}
          close={() => setAdding(null)}
          saved={(what) => {
            setAdding(null);
            // show the month the purchase is in, and say where it went
            const to = periodFor(what.day, period, today);
            const same = JSON.stringify(to) === JSON.stringify(period);
            setSaved({
              text:
                `Saved: ${what.label} ${inr(what.total)} for ${dayLabel(what.day, { weekday: 'short', day: 'numeric', month: 'short' })}` +
                (same
                  ? '.'
                  : `. Showing ${'back' in to && to.back === 0 ? 'this month' : dayLabel(what.day, { month: 'long' })}.`),
              day: what.day,
            });
            if (same) load();
            else setPeriod(to);
          }}
        />
      )}
      {costs && d && (
        <MoneyCosts {...p} costs={d.costs} need={s?.needPerDay ?? null} close={() => setCosts(false)} changed={load} />
      )}
      {counting && d && (
        <MoneyCount
          {...p}
          day={counting}
          today={today}
          counts={d.counts ?? []}
          stockReady={d.stockReady === true}
          close={() => setCounting(null)}
          changed={load}
        />
      )}
    </section>
  );
}
