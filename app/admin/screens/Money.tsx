'use client';
// Money: what came in, what went out, what the shop kept (lib/money.ts). Purchases are added from
// the yellow button (MoneyAdd), rent, salaries and bills once (MoneyCosts). Styles: the .mn- rules
// in admin.css.
import { useCallback, useEffect, useState } from 'react';
import { admin, ApiError, type MoneyReport } from '@/lib/client';
import { KIND_NAME, PAID_NAME, qtyLabel, type MoneySummary, type Trip } from '@/lib/money';
import { addDays, istDay } from '@/lib/orders';
import { MoneyAdd } from './MoneyAdd';
import { MoneyCosts } from './MoneyCosts';
import { Bar, dayLabel, inr, type Ctx } from './shared';

type Period = 'week' | 'month' | 'last';
const PERIODS: [Period, string][] = [
  ['week', 'This week'],
  ['month', 'This month'],
  ['last', 'Last month'],
];
export function rangeFor(p: Period, today: string) {
  if (p === 'week') {
    const dow = new Date(today + 'T00:00:00Z').getUTCDay();
    return { from: addDays(today, -((dow + 6) % 7)), to: today };
  }
  const first = `${today.slice(0, 8)}01`;
  if (p === 'month') return { from: first, to: today };
  const end = addDays(first, -1);
  return { from: `${end.slice(0, 8)}01`, to: end };
}
const short = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });
const kInr = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

export function Money(p: Ctx) {
  const today = istDay();
  const [period, setPeriod] = useState<Period>('month');
  const { from, to } = rangeFor(period, today);
  const [d, setD] = useState<MoneyReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ day: string } | null>(null);
  const [costs, setCosts] = useState(false);
  const { pin, onAuthError } = p;
  const load = useCallback(
    () =>
      admin
        .money(pin, from, to)
        .then((r) => {
          setD(r);
          setErr(null);
        })
        .catch((e) => {
          onAuthError(e);
          setErr(e instanceof ApiError ? e.message : 'Could not load. Check the internet.');
        }),
    [pin, from, to, onAuthError],
  );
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
  const name = PERIODS.find(([k]) => k === period)![1].toLowerCase();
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
          {PERIODS.map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={period === k}
              className={period === k ? 'on' : ''}
              onClick={() => setPeriod(k)}
              data-testid={`money-${k}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="slip mn-slip" data-testid="money-slip">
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
          <button onClick={() => change({ quiet: s.gap! })} data-testid="money-quiet">
            Nothing bought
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
            <TripRow key={t.key} t={t} remove={() => change({ removeTrip: t.key })} />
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
          buyers={d.buyers}
          today={today}
          day={adding.day}
          close={() => setAdding(null)}
          saved={() => {
            setAdding(null);
            load();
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

const PARTS = [
  ['food', 'Food & gas'],
  ['staff', 'Staff'],
  ['rent', 'Rent & bills'],
  ['other', 'Other'],
  ['kept', 'Kept'],
] as const;
function Hundred({ s }: { s: MoneySummary }) {
  const h = s.per100!;
  return (
    <div className="sec" data-testid="money-hundred">
      <div className="sec-h">
        <h2>Where each ₹100 goes</h2>
      </div>
      <p className="say">
        Food is <em>₹{h.food} of every ₹100</em>
      </p>
      <div className="mn-split">
        {PARTS.map(([k]) => (h[k] ? <i key={k} className={`mn-c-${k}`} style={{ flex: h[k] }} /> : null))}
      </div>
      <div className="mn-legend">
        {PARTS.map(([k, label]) => (
          <span key={k}>
            <i className={`mn-c-${k}`} />
            {label}
            <b>₹{h[k]}</b>
          </span>
        ))}
      </div>
      <div className="was">Many restaurants aim to keep food at ₹28 to ₹35 of every ₹100.</div>
    </div>
  );
}

function Days({ s }: { s: MoneySummary }) {
  const top = Math.max(...s.daily.map((x) => x.takings), s.needPerDay ?? 0, 1);
  const best = Math.max(...s.daily.map((x) => x.takings));
  return (
    <div className="sec" data-testid="money-days">
      <div className="sec-h">
        <h2>Each day</h2>
      </div>
      {s.needPerDay ? (
        <p className="say">
          A day needs <em>{inr(s.needPerDay)}</em> to cover its costs
        </p>
      ) : (
        <p className="say">Takings each day, after GST</p>
      )}
      <div className="mn-chart">
        {s.needPerDay && (
          <div className="mn-even" style={{ bottom: `${(s.needPerDay * 100) / top}%` }}>
            <span>{inr(s.needPerDay)}</span>
          </div>
        )}
        {s.daily.map((x) => (
          <div
            key={x.day}
            className={`mn-b ${s.needPerDay && x.takings < s.needPerDay ? 'low' : ''} ${x.takings === best && best > 0 ? 'top' : ''}`}
            style={{ height: `${Math.max(1, (x.takings * 100) / top)}%` }}
          >
            {x.takings > 0 && <small>{kInr(x.takings)}</small>}
          </div>
        ))}
      </div>
      <div className="mn-days">
        {s.daily.map((x) => (
          <span key={x.day}>{dayLabel(x.day, { weekday: 'short' })}</span>
        ))}
      </div>
    </div>
  );
}

function TripRow({ t, remove }: { t: Trip; remove: () => void }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const one = t.lines.length === 1;
  return (
    <div className={`mn-trip ${open ? 'open' : ''}`} data-testid="money-trip">
      <button className="mn-it" onClick={() => setOpen(!open)}>
        <div>
          {one ? t.lines[0].name : `Shopping trip · ${t.lines.length} items`}
          <small>
            {dayLabel(t.day, { weekday: 'short', day: 'numeric', month: 'short' })}
            {t.buyer ? ` · ${t.buyer}` : ''} · {PAID_NAME[t.paidWith]}
          </small>
        </div>
        <b>{inr(t.total)}</b>
      </button>
      {open && (
        <div className="mn-lines">
          {t.lines.map((l) => (
            <div key={l.line}>
              <span>
                {l.name}
                <small>
                  {l.qty && l.unit ? qtyLabel(l.qty, l.unit) + ' · ' : ''}
                  {KIND_NAME[l.kind]}
                </small>
              </span>
              <b>{inr(l.amount)}</b>
            </div>
          ))}
          <button className="link rm" onClick={() => (sure ? remove() : setSure(true))} data-testid="money-remove">
            {sure ? 'Yes, take it out' : one ? 'Take this out' : 'Take this trip out'}
          </button>
        </div>
      )}
    </div>
  );
}
