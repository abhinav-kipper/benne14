'use client';
// Takings, dishes, busy hours and GST for a day, week, month or custom range, with CSV downloads.
import { useMemo, useState } from 'react';
import { admin, ApiError } from '@/lib/client';
import { useCatalog } from '@/components/Catalog';
import { addDays, istDay } from '@/lib/orders';
import { notSelling } from '@/lib/reports';
import { Fold } from './Fold';
import { Bar, Hours, Split, Types, dayLabel, hourLabel, inr, inr2, useReport, type Ctx } from './shared';

type Range = 'day' | 'week' | 'month' | 'custom';
function rangeFor(kind: Range, anchor: string, custom: { from: string; to: string }) {
  if (kind === 'day') return { from: anchor, to: anchor };
  if (kind === 'week') return { from: addDays(anchor, -6), to: anchor };
  if (kind === 'month') {
    const first = anchor.slice(0, 8) + '01';
    const next = new Date(Date.parse(first + 'T00:00:00Z'));
    next.setUTCMonth(next.getUTCMonth() + 1);
    return { from: first, to: addDays(next.toISOString().slice(0, 10), -1) };
  }
  return custom;
}
function stepAnchor(kind: Range, anchor: string, dir: 1 | -1) {
  if (kind === 'day') return addDays(anchor, dir);
  if (kind === 'week') return addDays(anchor, 7 * dir);
  const d = new Date(Date.parse(anchor.slice(0, 8) + '01T00:00:00Z'));
  d.setUTCMonth(d.getUTCMonth() + dir);
  return d.toISOString().slice(0, 10);
}
const pct = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 100) : null);

export function Reports(p: Ctx) {
  const today = istDay();
  const [kind, setKind] = useState<Range>('week');
  const [anchor, setAnchor] = useState(today);
  const [custom, setCustom] = useState({ from: addDays(today, -29), to: today });
  const { from, to } = useMemo(() => rangeFor(kind, anchor, custom), [kind, anchor, custom]);
  const { r, err } = useReport(p, from, to);
  const [allDishes, setAllDishes] = useState(false);
  const catalog = useCatalog();
  const [dl, setDl] = useState<string | null>(null);
  const s = r?.current,
    y = r?.previous.summary;
  const days = r ? r.current.days.length : 1;
  const quiet = s ? notSelling(s.dishes, catalog.items) : [];
  // what the arrows on the four numbers are measured against, in words
  const before =
    kind === 'day'
      ? 'the day before'
      : kind === 'week'
        ? 'the week before'
        : kind === 'month'
          ? 'the month before'
          : `the ${days} ${days === 1 ? 'day' : 'days'} before`;
  const label =
    from === to
      ? dayLabel(from, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
      : `${dayLabel(from, { day: 'numeric', month: 'short' })} – ${dayLabel(to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const download = async (k: 'bills' | 'gst' | 'dishes') => {
    setDl(null);
    try {
      await admin.download(p.pin, k, from, to);
    } catch (e) {
      p.onAuthError(e);
      setDl(e instanceof ApiError ? e.message : 'No internet. Try again.');
    }
  };
  const kpi = (name: string, val: string, now: number, was: number | undefined) => {
    const d = was === undefined ? null : pct(now, was);
    return (
      <div className="kpi">
        <span className="eyebrow">{name}</span>
        <b>{val}</b>
        {was !== undefined && (
          <small className={now < was ? 'down' : ''}>
            {d === null ? (now ? 'new' : '—') : `${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}%`} vs {before}
          </small>
        )}
      </div>
    );
  };
  const maxDay = Math.max(...(s?.days.map((d) => d.takings) ?? [0]), 0);
  const peak = s?.hours.reduce<{ hour: number; orders: number } | null>(
    (a, h) => (h.orders > (a?.orders ?? 0) ? h : a),
    null,
  );
  return (
    <section>
      <Bar />
      <div className="h1">Reports</div>
      <div className="range">
        {(['day', 'week', 'month', 'custom'] as const).map((k) => (
          <button
            key={k}
            className={kind === k ? 'on' : ''}
            onClick={() => {
              setKind(k);
              setAnchor(today);
            }}
            data-testid={`range-${k}`}
          >
            {k[0].toUpperCase() + k.slice(1)}
          </button>
        ))}
      </div>
      {kind === 'custom' ? (
        <div className="custom">
          <input
            type="date"
            value={custom.from}
            max={custom.to}
            onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })}
            aria-label="From"
          />
          <span>to</span>
          <input
            type="date"
            value={custom.to}
            min={custom.from}
            onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })}
            aria-label="To"
          />
        </div>
      ) : (
        <div className="period">
          <button onClick={() => setAnchor(stepAnchor(kind, anchor, -1))} aria-label="Earlier">
            ‹
          </button>
          <span data-testid="period">{label}</span>
          <button onClick={() => setAnchor(stepAnchor(kind, anchor, 1))} disabled={to >= today} aria-label="Later">
            ›
          </button>
        </div>
      )}
      {err && <div className="err pad">{err}</div>}
      {!s && !err && <div className="none pad">Loading…</div>}
      {s && y && (
        <>
          <div className="kpis">
            {kpi('Takings', inr(s.takings), s.takings, y.takings)}
            {kpi('Orders', String(s.orders), s.orders, y.orders)}
            {kpi('Average bill', inr(s.avgBill), s.avgBill, y.avgBill)}
            <div className="kpi">
              <span className="eyebrow">Refunds</span>
              <b>{inr(s.refunds.amount)}</b>
              <small className={s.refunds.count ? 'down' : ''}>
                {s.refunds.count} {s.refunds.count === 1 ? 'order' : 'orders'}
              </small>
            </div>
          </div>
          <Fold id="pay" title="Payments">
            <Split s={s} />
          </Fold>
          <Fold
            id="types"
            title="Dine-in and takeaway"
            open={false}
            summary={s.orders > 0 && `${Math.round((s.types.dine_in.orders / s.orders) * 100)}% dine-in`}
          >
            <Types s={s} />
          </Fold>
          {days > 1 && days <= 31 && (
            <Fold id="days" title="By day" className="days">
              <div className="bars">
                {s.days.map((d) => (
                  <i
                    key={d.day}
                    title={`${d.day}: ${inr(d.takings)}`}
                    className={d.takings === maxDay && maxDay > 0 ? 'hi' : ''}
                    style={{ height: `${maxDay ? (d.takings / maxDay) * 100 : 0}%` }}
                  />
                ))}
              </div>
              <div className="axis">
                {s.days.map((d, i) => (
                  <span key={d.day}>
                    {days <= 7 ? dayLabel(d.day, { weekday: 'short' }) : i % 5 === 0 ? d.day.slice(8) : ''}
                  </span>
                ))}
              </div>
            </Fold>
          )}
          <Fold
            id="dishes"
            title="Dishes"
            summary={s.dishes.length > 0 && `${s.dishes.length} sold`}
            right={
              s.dishes.length > 5 && (
                <button className="link" onClick={() => setAllDishes(!allDishes)}>
                  {allDishes ? 'Top 5' : `All ${s.dishes.length} →`}
                </button>
              )
            }
          >
            {s.dishes.length === 0 ? (
              <div className="none">No orders in this period.</div>
            ) : (
              <table className="tbl" data-testid="dishes">
                <thead>
                  <tr>
                    <th>Dish</th>
                    <th>Sold</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {(allDishes ? s.dishes : s.dishes.slice(0, 5)).map((d) => (
                    <tr key={d.itemId}>
                      <td>{d.name}</td>
                      <td>{d.qty}</td>
                      <td>{inr(d.amount)}</td>
                    </tr>
                  ))}
                  {s.extras.qty > 0 && (
                    <tr className="sub">
                      <td>Extras</td>
                      <td>{s.extras.qty}</td>
                      <td>{inr(s.extras.amount)}</td>
                    </tr>
                  )}
                  {s.packaging.amount > 0 && (
                    <tr className="sub" data-testid="report-packaging">
                      <td>Packaging (takeaway)</td>
                      <td>{s.packaging.qty}</td>
                      <td>{inr(s.packaging.amount)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
            <div className="was">Amounts before GST.</div>
          </Fold>
          {s.dishes.length > 0 && quiet.length > 0 && (
            <div className="sec under">
              <Fold
                id="quiet"
                small
                open={false}
                title={`${quiet.length} ${quiet.length === 1 ? 'dish' : 'dishes'} did not sell in this period`}
              >
                <div data-testid="not-selling">
                  {quiet.map((i) => (
                    <div className="row" key={i.id}>
                      <span>{i.name}</span>
                      <small>{inr(i.price)}</small>
                    </div>
                  ))}
                </div>
              </Fold>
            </div>
          )}
          <Fold id="hours" title="Busy hours" summary={peak && `Busiest ${hourLabel(peak.hour)}`}>
            <Hours s={s} days={days} />
          </Fold>
          <Fold id="gst" title="GST for the CA">
            <div className="gst" data-testid="gst">
              <div className="row">
                <span>Taxable value</span>
                <b>{inr2(s.gst.taxable)}</b>
              </div>
              <div className="row">
                <span>CGST @ 2.5%</span>
                <b>{inr2(s.gst.cgst)}</b>
              </div>
              <div className="row">
                <span>SGST @ 2.5%</span>
                <b>{inr2(s.gst.sgst)}</b>
              </div>
              {s.gst.roundOff !== 0 && (
                <div className="row">
                  <span>Round off</span>
                  <b>
                    {s.gst.roundOff < 0 ? '−' : '+'}
                    {inr2(Math.abs(s.gst.roundOff))}
                  </b>
                </div>
              )}
              <div className="row">
                <span>Total billed</span>
                <b>{inr2(s.gst.total)}</b>
              </div>
            </div>
            <div className="was">
              Paid orders only. Refunded and cancelled orders are left out.
              {s.discounts.amount > 0 &&
                ` Discount codes took off ${inr(s.discounts.amount)} on ${s.discounts.count} ${s.discounts.count === 1 ? 'order' : 'orders'} (already left out of these numbers).`}
            </div>
          </Fold>
          <div className="dl">
            {(
              [
                ['bills', 'Every bill', `${s.orders + s.refunds.count} rows`],
                ['gst', 'GST by day', `${days} rows`],
                ['dishes', 'Dish-wise sales', `${s.dishes.length + (s.extras.qty ? 1 : 0)} rows`],
              ] as const
            ).map(([k, t, n]) => (
              <button key={k} onClick={() => download(k)} data-testid={`dl-${k}`}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 4v11m0 0l-4-4m4 4l4-4M5 19h14" />
                </svg>
                {t} (CSV)<small>{n}</small>
              </button>
            ))}
            {dl && <div className="err">{dl}</div>}
          </div>
        </>
      )}
    </section>
  );
}
