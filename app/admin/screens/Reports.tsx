'use client';
// Takings, dishes, busy hours and GST for a day, week, month or custom range, with CSV downloads.
import { useMemo, useState } from 'react';
import { admin, ApiError } from '@/lib/client';
import { useCatalog } from '@/components/Catalog';
import { addDays, istDay } from '@/lib/orders';
import { dishLine, hoursLine, notSelling, payLine, takingsLine } from '@/lib/reports';
import { Confirmed } from './Confirmed';
import { Fold } from './Fold';
import { Glide, useCount, useEaseHeight, useFlip, useHeld } from '../motion';
import {
  Days,
  DishRow,
  Hours,
  Say,
  Split,
  Types,
  dayLabel,
  hourLabel,
  inr,
  inr2,
  openPicker,
  tied,
  Top,
  useReport,
  type Ctx,
} from './shared';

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

export function Reports(p: Ctx) {
  const today = istDay();
  const [kind, setKind] = useState<Range>('week');
  const [anchor, setAnchor] = useState(today);
  const [custom, setCustom] = useState({ from: addDays(today, -29), to: today });
  const { from, to } = useMemo(() => rangeFor(kind, anchor, custom), [kind, anchor, custom]);
  const { r: fresh, err } = useReport(p, from, to);
  // While the next period loads, the last one stays on screen, greyed and untappable, so its figures
  // can count across to the new ones. Its words stay those of the period it belongs to.
  const { shown: r, waiting } = useHeld(fresh, !!err, 1500);
  const [shownKind, setShownKind] = useState(kind);
  if (fresh && fresh.from === from && fresh.to === to && shownKind !== kind) setShownKind(kind);
  const wordsFor = waiting ? shownKind : kind;
  const [allDishes, setAllDishes] = useState(false);
  const catalog = useCatalog();
  const [dl, setDl] = useState<string | null>(null);
  const s = r?.current,
    y = r?.previous.summary;
  const days = r ? r.current.days.length : 1;
  const quiet = s ? notSelling(s.dishes, catalog.items) : [];
  // what the arrows on the four numbers are measured against, in words
  const before =
    wordsFor === 'day'
      ? 'the day before'
      : wordsFor === 'week'
        ? 'the week before'
        : wordsFor === 'month'
          ? 'the month before'
          : `the ${days} ${days === 1 ? 'day' : 'days'} before`;
  // the same stretch of time, as the sentence under the big figure calls it
  const span =
    wordsFor === 'day' || days === 1 ? 'on this day' : wordsFor === 'month' ? 'in this month' : `in these ${days} days`;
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
  const peak = s?.hours.reduce<{ hour: number; orders: number } | null>(
    (a, h) => (h.orders > (a?.orders ?? 0) ? h : a),
    null,
  );
  const line = s && takingsLine(s, y, span, before);
  const charted = days > 1 && days <= 31;
  const big = useCount<HTMLDivElement>(s ? inr(s.takings) : '');
  const avg = useCount<HTMLElement>(s ? inr(s.avgBill) : '');
  const ateIn = s && s.orders > 0 ? `${Math.round((s.types.dine_in.orders / s.orders) * 100)}%` : '–';
  const ate = useCount<HTMLElement>(ateIn);
  const back = useCount<HTMLElement>(s ? inr(s.refunds.amount) : '');
  const card = useEaseHeight<HTMLDivElement>();
  const rows = useFlip<HTMLDivElement>();
  return (
    <section className={`ios i-reports ${waiting ? 'i-wait' : ''}`} aria-busy={waiting || undefined}>
      <Top title="Reports" />
      <div className="i-seg i-periods">
        <Glide />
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
        <div className="i-card i-custom">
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
        <div className="i-card i-period">
          <button onClick={() => setAnchor(stepAnchor(kind, anchor, -1))} aria-label="Earlier">
            <Chevron left />
          </button>
          {/* the date is a calendar too: the phone's own date picker lies over it, unseen */}
          <label className="ondate">
            <span data-testid="period">{label}</span>
            <small>{waiting ? 'Loading…' : 'Tap to pick a date'}</small>
            <input
              type="date"
              value={anchor}
              max={today}
              onChange={(e) => e.target.value && e.target.value <= today && setAnchor(e.target.value)}
              onClick={openPicker}
              aria-label="Pick a date"
              data-testid="pick-date"
            />
          </label>
          <button onClick={() => setAnchor(stepAnchor(kind, anchor, 1))} disabled={to >= today} aria-label="Later">
            <Chevron />
          </button>
        </div>
      )}
      {err && <p className="i-foot i-bad">{err}</p>}
      {(!s || (waiting && kind === 'custom')) && !err && <p className="i-foot">Loading…</p>}
      {s && line && (
        <div className="i-card i-hero i-board">
          <div className="i-in" ref={card}>
            <div className="i-lbl">Takings</div>
            <div className="i-big" data-testid="report-takings" ref={big}>
              {inr(s.takings)}
            </div>
            <p className="i-line" data-testid="report-line">
              {line.lead}
              {line.orders && <b>{line.orders}</b>}
              {line.orders && '. '}
              {line.change && (
                <>
                  {line.change.endsWith('.') ? (
                    line.change
                  ) : (
                    <>
                      That is <span className={line.down ? 'down' : 'up'}>{line.change.replace(/ than .*/, '')}</span>
                      {line.change.replace(/^.*?( than .*)$/, '$1')}.
                    </>
                  )}
                </>
              )}
            </p>
            {charted && (
              <div className="days">
                <Days s={s} />
              </div>
            )}
          </div>
          {y && (
            <div className="i-three">
              <div>
                <b ref={avg}>{inr(s.avgBill)}</b>average bill
              </div>
              <div>
                <b ref={ate}>{ateIn}</b>ate in
              </div>
              <div>
                <b ref={back}>{inr(s.refunds.amount)}</b>
                refunded{s.refunds.count > 0 && ` · ${s.refunds.count} ${s.refunds.count === 1 ? 'order' : 'orders'}`}
              </div>
            </div>
          )}
        </div>
      )}
      {s && y && (
        <>
          <Fold id="pay" title="How people paid">
            <Say h={payLine(s.split)} id="say-pay" />
            <Split s={s} />
            <Confirmed s={s} />
          </Fold>
          <Fold id="dishes" title="What sold" summary={s.dishes.length > 0 && `${s.dishes.length} sold`}>
            <Say h={dishLine(s.dishes)} id="say-dishes" />
            {s.dishes.length === 0 ? (
              <div className="none">No orders in this period.</div>
            ) : (
              <div className={`dishes i-dishes ${tied(s.dishes) ? 'tied' : ''}`} data-testid="dishes" ref={rows}>
                {(allDishes ? s.dishes : s.dishes.slice(0, 5)).map((d) => (
                  <DishRow key={d.itemId} d={d} max={s.dishes[0].qty} />
                ))}
                {s.extras.qty > 0 && (
                  <div className="i-row">
                    <span className="i-t">Extras</span>
                    <span className="i-d">
                      {s.extras.qty} · {inr(s.extras.amount)}
                    </span>
                  </div>
                )}
                {s.packaging.amount > 0 && (
                  <div className="i-row" data-testid="report-packaging">
                    <span className="i-t">Packaging (takeaway)</span>
                    <span className="i-d">
                      {s.packaging.qty} · {inr(s.packaging.amount)}
                    </span>
                  </div>
                )}
              </div>
            )}
            {s.dishes.length > 5 && (
              <button className="i-row i-new" onClick={() => setAllDishes(!allDishes)}>
                {allDishes ? 'Top 5 only' : `All ${s.dishes.length} dishes`}
              </button>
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
                    <div className="i-row" key={i.id}>
                      <span className="i-t">{i.name}</span>
                      <span className="i-d">{inr(i.price)}</span>
                    </div>
                  ))}
                </div>
              </Fold>
            </div>
          )}
          <Fold
            id="types"
            title="Dine-in and takeaway"
            open={false}
            summary={s.orders > 0 && `${Math.round((s.types.dine_in.orders / s.orders) * 100)}% dine-in`}
          >
            <Types s={s} />
          </Fold>
          <Fold id="hours" title="Busy hours" open={false} summary={peak && `Busiest ${hourLabel(peak.hour)}`}>
            <Say h={hoursLine(s.hours, days)} id="say-hours" />
            <Hours s={s} days={days} />
          </Fold>
          <Fold id="gst" title="GST for the CA" open={false} summary={`${inr2(s.gst.cgst + s.gst.sgst)} tax`}>
            <div className="gst" data-testid="gst">
              <div className="i-row">
                <span className="i-t">Taxable value</span>
                <b>{inr2(s.gst.taxable)}</b>
              </div>
              <div className="i-row">
                <span className="i-t">CGST @ 2.5%</span>
                <b>{inr2(s.gst.cgst)}</b>
              </div>
              <div className="i-row">
                <span className="i-t">SGST @ 2.5%</span>
                <b>{inr2(s.gst.sgst)}</b>
              </div>
              {s.gst.roundOff !== 0 && (
                <div className="i-row">
                  <span className="i-t">Round off</span>
                  <b>
                    {s.gst.roundOff < 0 ? '−' : '+'}
                    {inr2(Math.abs(s.gst.roundOff))}
                  </b>
                </div>
              )}
              <div className="i-row">
                <span className="i-t">Total billed</span>
                <b>{inr2(s.gst.total)}</b>
              </div>
            </div>
            <div className="was">
              Paid orders only. Refunded and cancelled orders are left out.
              {s.discounts.amount > 0 &&
                ` Discount codes took off ${inr(s.discounts.amount)} on ${s.discounts.count} ${s.discounts.count === 1 ? 'order' : 'orders'} (already left out of these numbers).`}
            </div>
          </Fold>
          <h2 className="i-h">Downloads</h2>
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

function Chevron({ left }: { left?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={left ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'} />
    </svg>
  );
}
