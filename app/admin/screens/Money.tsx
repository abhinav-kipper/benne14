'use client';
// Money: what came in, what went out, what the shop kept (lib/money.ts). Purchases are added from
// the yellow button (MoneyAdd), rent, salaries and bills once (MoneyCosts). Styles: the .mn- rules
// in admin.css.
import { useCallback, useEffect, useRef, useState } from 'react';
import { admin, ApiError, type MoneyReport } from '@/lib/client';
import { MAX_BACK, periodFor, qtyLabel, rangeFor, type MoneySummary, type Period, type Trip } from '@/lib/money';
import { istDay } from '@/lib/orders';
import { MoneyAdd } from './MoneyAdd';
import { Days, Hundred, TripRow } from './MoneySections';
import { MoneyCosts } from './MoneyCosts';
import { Bar, dayLabel, inr, type Ctx } from './shared';

const short = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });

export function Money(p: Ctx) {
  const today = istDay();
  const [period, setPeriod] = useState<Period>({ back: 0 });
  const [saved, setSaved] = useState<string | null>(null); // what was just saved, and where it shows
  const { from, to } = rangeFor(period, today);
  const [d, setD] = useState<MoneyReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ day: string; editing?: Trip } | null>(null);
  const [quieted, setQuieted] = useState<string | null>(null); // a day just marked "nothing bought", to undo
  const [costs, setCosts] = useState(false);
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
  return (
    <section className="screen-money">
      <div className="counter">
        <Bar
          right={
            <>
              <b>Money</b>
              {dayLabel(from, { month: 'long' })}
            </>
          }
        />
        <div className="mn-periods" role="tablist">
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
      </div>
      <div className="slip mn-slip" data-testid="money-slip">
        {back > 0 && (
          <div className="mn-months">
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
        <div className="mn-top">
          <span className="eyebrow">Kept {name}</span>
          {s?.per100 && s.spent + s.out.staff + s.out.rent > 0 && (
            <em data-testid="money-share">{s.per100.kept} of every ₹100</em>
          )}
        </div>
        <div className={`big ${s && s.kept < 0 ? 'mn-loss' : ''}`} data-testid="money-kept">
          {s ? (s.kept < 0 ? `−${inr(-s.kept)}` : inr(s.kept)) : '…'}
        </div>
        {s && (
          <div className="mn-sub">
            {s.from === s.to ? short(s.from) : `${short(s.from)} to ${short(s.to)}`}, after GST
          </div>
        )}
        {err && <div className="vs down">{err}</div>}
        {s && <Rows s={s} setUp={() => setCosts(true)} />}
      </div>

      {saved && (
        <div className="mn-ask done" data-testid="money-saved">
          <i />
          <div>{saved}</div>
          <button onClick={() => setSaved(null)} aria-label="Close">
            OK
          </button>
        </div>
      )}
      {d && !d.ready && (
        <div className="mn-ask" data-testid="money-not-ready">
          <i />
          <div>Money needs a one-time database update (0021_money) before anything can be saved.</div>
        </div>
      )}
      {s?.gap && (
        <div className="mn-ask" data-testid="money-gap">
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

      {quieted && !s?.gap && (
        <div className="mn-ask done" data-testid="money-quieted">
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
        <div className="sec">
          <div className="sec-h">
            <h2>Prices that moved</h2>
          </div>
          <p className="say">
            {s.moved[0].name} {s.moved[0].pct > 0 ? 'up' : 'down'}{' '}
            <em>
              {inr(Math.abs(s.moved[0].now - s.moved[0].was))} a {s.moved[0].unit}
            </em>
          </p>
          <div className="mn-list">
            {s.moved.map((m) => (
              <div className="mn-it" key={m.name}>
                <div>
                  {m.name}
                  <small>
                    {inr(m.was)} → {inr(m.now)} a {m.unit} · bought {m.times} {m.times === 1 ? 'time' : 'times'}
                  </small>
                </div>
                <b className={m.pct > 0 ? 'up' : 'down'}>
                  {m.pct > 0 ? '+' : '−'}
                  {Math.abs(m.pct)}%
                </b>
              </div>
            ))}
          </div>
        </div>
      )}
      {s && s.top.length > 0 && (
        <div className="sec" data-testid="money-top">
          <div className="sec-h">
            <h2>Biggest spends</h2>
          </div>
          <p className="say">
            {s.top[0].name}
            {s.top[1] && (
              <>
                , then <em>{s.top[1].name.toLowerCase()}</em>
              </>
            )}
          </p>
          <div className="mn-list">
            {s.top.map((t) => (
              <div className="mn-it" key={t.itemId}>
                <div>
                  {t.name}
                  <small>
                    {t.unit && t.qty
                      ? qtyLabel(t.qty, t.unit as 'kg')
                      : `${t.times} ${t.times === 1 ? 'purchase' : 'purchases'}`}
                  </small>
                </div>
                <b>{inr(t.amount)}</b>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="sec">
        <button className="mn-row" onClick={() => setCosts(true)} data-testid="money-costs">
          <div>
            <b>Every month</b>
            <small>
              {d?.costs.length
                ? `${d.costs.length} ${d.costs.length === 1 ? 'cost' : 'costs'} · ${inr(d.costs.reduce((a, c) => a + c.amount, 0))} a month`
                : 'Rent, salaries and bills. Not set up yet.'}
            </small>
          </div>
          <span className="go">›</span>
        </button>
      </div>

      {d && (
        <div className="sec" data-testid="money-trips">
          <div className="sec-h">
            <h2>What was bought</h2>
          </div>
          {d.trips.length === 0 && <div className="none">Nothing added {name} yet.</div>}
          {d.trips.map((t) => (
            <TripRow
              key={t.key}
              t={t}
              edit={() => setAdding({ day: t.day, editing: t })}
              remove={() => change({ removeTrip: t.key })}
            />
          ))}
        </div>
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
          today={today}
          day={adding.day}
          close={() => setAdding(null)}
          saved={(what) => {
            setAdding(null);
            // show the month the purchase is in, and say where it went
            const to = periodFor(what.day, period, today);
            const same = JSON.stringify(to) === JSON.stringify(period);
            setSaved(
              `Saved: ${what.label} ${inr(what.total)} for ${dayLabel(what.day, { weekday: 'short', day: 'numeric', month: 'short' })}` +
                (same
                  ? '.'
                  : `. Showing ${'back' in to && to.back === 0 ? 'this month' : dayLabel(what.day, { month: 'long' })}.`),
            );
            if (same) load();
            else setPeriod(to);
          }}
        />
      )}
      {costs && d && (
        <MoneyCosts {...p} costs={d.costs} need={s?.needPerDay ?? null} close={() => setCosts(false)} changed={load} />
      )}
    </section>
  );
}

// The receipt: takings, each kind of cost, and a line to set up the monthly ones until there are any.
function Rows({ s, setUp }: { s: MoneySummary; setUp: () => void }) {
  const row = (label: string, v: number, id: string, out = true) => (
    <div className={`mn-dl ${out ? 'out' : ''}`} data-testid={id}>
      <span>{label}</span>
      <i />
      <b>{out ? `−${inr(v)}` : inr(v)}</b>
    </div>
  );
  return (
    <div className="mn-rows">
      {row('Takings, less GST', s.takings, 'money-takings', false)}
      {row('Food & gas', s.out.food, 'money-food')}
      {s.costsSet ? (
        <>
          {row('Staff', s.out.staff, 'money-staff')}
          {row('Rent & bills', s.out.rent, 'money-rent')}
        </>
      ) : (
        <div className="mn-dl mn-unset">
          <span>Rent, staff &amp; bills</span>
          <i />
          <button onClick={setUp} data-testid="money-setup">
            Set up
          </button>
        </div>
      )}
      {row('Packaging & other', s.out.other, 'money-other')}
    </div>
  );
}
