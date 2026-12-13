'use client';
// Pieces the dashboard screens share: formatting, the top bar, the report loader and the small charts.
import { useEffect, useRef, useState } from 'react';
import { admin, ApiError, usePoll, type Report } from '@/lib/client';
import { useCatalog } from '@/components/Catalog';
import { itemById, photoFor, placeholderOf } from '@/lib/menu';
import type { OrderStatus } from '@/lib/orders';
import { useCount } from '../motion';
import { billsNotListed, shortInr, type Headline, type Summary } from '@/lib/reports';

export type Tab =
  | 'today'
  | 'orders'
  | 'menu'
  | 'offers'
  | 'money'
  | 'reports'
  | 'history'
  | 'system'
  | 'tech'
  | 'closing'
  | 'kiosk'
  | 'store';
export const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
export const inr2 = (n: number) =>
  '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  });
export const dayLabel = (
  d: string,
  opts: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'short' },
) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' });
export const hourLabel = (h: number) => (h % 12 || 12) + (h < 12 ? ' am' : ' pm');
const hourTick = (h: number) => String(h % 12 || 12);

export interface Ctx {
  pin: string;
  onAuthError: (e: unknown) => void;
}

// The new look's header: one short black line with the brand, the screen's name and, on the right,
// whatever that screen needs (a status, a day picker, its main action).
export function Top({
  title,
  back,
  backLabel,
  children,
}: {
  title: string;
  back?: () => void; // a page opened from a tab: an arrow back in place of the brand
  backLabel?: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="i-top">
      {back ? (
        <button className="i-back" onClick={back} aria-label={backLabel}>
          <svg width="11" height="19" viewBox="0 0 11 19" aria-hidden="true">
            <path
              d="M9.5 1.5l-8 8 8 8"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      ) : (
        <div className="i-wm">
          Benne <i>14</i>
        </div>
      )}
      <h1>{title}</h1>
      {children}
    </header>
  );
}

// A date field that lies unseen over a button: a tap anywhere on it opens the phone's calendar.
// Chrome opens it by itself only from the small calendar mark at the field's end.
export const openPicker = (e: React.MouseEvent<HTMLInputElement>) => {
  try {
    (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
  } catch {
    // already open, or not allowed here: the tap itself opens it
  }
};

export const Chevron = () => (
  <svg width="7" height="12" viewBox="0 0 7 12" aria-hidden="true">
    <path
      d="M1 1l5 5-5 5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

// A section's headline: the answer in words, its figure in the brand colour (lib/reports.ts writes them).
export function Say({ h, id }: { h: Headline | null; id?: string }) {
  if (!h) return null;
  return (
    <p className="say" data-testid={id}>
      {h.text} {h.accent && <em>{h.accent}</em>}
    </p>
  );
}

export function useReport({ pin, onAuthError }: Ctx, from: string, to: string, every = 0) {
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const range = useRef({ from, to });
  range.current = { from, to }; // an answer for a range the owner has already left is dropped
  // `every` = 0: load once per range (a day keeps the poll asleep); otherwise refresh on that interval.
  const reload = usePoll(
    async () => {
      try {
        const x = await admin.report(pin, from, to);
        if (x.from === range.current.from && x.to === range.current.to) setR(x);
        setErr(null);
      } catch (e) {
        onAuthError(e);
        setErr(e instanceof ApiError ? e.message : 'No internet');
        return false;
      }
    },
    every || 24 * 3600_000,
    true,
  );
  useEffect(() => {
    setR(null);
    reload();
  }, [from, to, reload]);
  return { r, err };
}

export function Split({ s }: { s: Summary }) {
  const t = s.split.upi + s.split.card + s.split.cash;
  const parts = [
    ['UPI', s.split.upi, 'var(--cream)'],
    ['Card', s.split.card, 'var(--benne)'],
    ['Cash', s.split.cash, 'var(--s3)'],
  ] as const;
  return (
    <div className="split" data-testid="split">
      <div className="track">
        {t > 0 ? (
          parts.map(([k, v, c]) => <i key={k} style={{ flex: v, background: c }} />)
        ) : (
          <i style={{ flex: 1, background: 'var(--s2)' }} />
        )}
      </div>
      <div className="legend">
        {parts.map(([k, v, c]) => (
          <div key={k} style={{ '--c': c } as React.CSSProperties}>
            <span>{k}</span>
            <b>{inr(v)}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

// Two dishes level at the top: there is no one winner to mark (the list keeps its bars).
export const tied = (dishes: Summary['dishes']) => dishes.length > 1 && dishes[0].qty === dishes[1].qty;

export function DishRow({ d, max }: { d: Summary['dishes'][number]; max: number }) {
  const dish = itemById(d.itemId, useCatalog());
  const qty = useCount<HTMLElement>(String(d.qty));
  const src = photoFor(dish) ?? photoFor({ id: d.itemId });
  return (
    <div className="dish">
      {src ? (
        <img src={src} alt="" />
      ) : (
        <div className="ph">{dish?.custom ? d.name.split(' ').slice(0, 2).join(' ') : placeholderOf(d.itemId)}</div>
      )}
      <div>
        <b>{d.name}</b>
        <small>{inr(d.amount)}</small>
        <div className="meter">
          <i style={{ width: `${max ? (d.qty / max) * 100 : 0}%` }} />
        </div>
      </div>
      <div className="r">
        <b ref={qty}>{String(d.qty)}</b>
        <small>sold</small>
      </div>
    </div>
  );
}

// What one hour did, under the chart: its orders and takings, then the bills themselves.
function HourDetail({ h, days }: { h: Summary['hours'][number]; days: number }) {
  return (
    <div className="hour" data-testid="hour-detail">
      <div className="hour-h">
        <b>
          {hourLabel(h.hour)}–{hourLabel(h.hour + 1)}
        </b>
        <span data-testid="hour-total">
          {h.orders} {h.orders === 1 ? 'order' : 'orders'} · {inr(h.takings)}
        </span>
      </div>
      {h.orders === 0 ? (
        <div className="none">No orders in this hour.</div>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Order</th>
              <th>Time</th>
              <th>Type</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {h.bills.map((b) => (
              <tr key={b.day + b.token}>
                <td>{b.token}</td>
                <td>
                  {days > 1 ? `${dayLabel(b.day, { day: 'numeric', month: 'short' })}, ` : ''}
                  {time(b.at)}
                </td>
                <td>{b.type === 'dine_in' ? 'Dine-in' : 'Takeaway'}</td>
                <td>{inr(b.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {billsNotListed(h) > 0 && (
        <div className="was" data-testid="hour-more">
          and {billsNotListed(h)} more
        </div>
      )}
    </div>
  );
}

// Takings day by day. A tap on a bar shows that day's orders and takings underneath; a week has
// room for the amount on every bar, a month only for the tapped one.
export function Days({ s }: { s: Summary }) {
  const [picked, setPicked] = useState<string | null>(null);
  const max = Math.max(...s.days.map((d) => d.takings), 0);
  const week = s.days.length <= 7;
  const sel = s.days.find((d) => d.day === picked);
  const tops = s.days.filter((d) => max > 0 && d.takings === max);
  const best = tops.length === 1 ? tops[0] : null; // a tie has no one best day to name
  return (
    <div data-testid="days">
      <div className={week ? 'bars' : 'bars many'}>
        {s.days.map((d, i) => (
          <button
            key={i /* by place, not date: stepping a week keeps each bar and moves its height */}
            onClick={() => setPicked(picked === d.day ? null : d.day)}
            aria-pressed={picked === d.day}
            aria-label={`${dayLabel(d.day)}, ${inr(d.takings)}`}
            data-testid={`day-${d.day}`}
          >
            <i
              className={picked === d.day ? 'on' : d.takings === max && max > 0 ? 'hi' : ''}
              style={{ height: `${max ? (d.takings / max) * 100 : 0}%` }}
            >
              {d.takings > 0 && (week || picked === d.day) && <b>{shortInr(d.takings)}</b>}
            </i>
          </button>
        ))}
      </div>
      <div className="axis">
        {s.days.map((d, i) => (
          <span key={d.day}>{week ? dayLabel(d.day, { weekday: 'short' }) : i % 5 === 0 ? d.day.slice(8) : ''}</span>
        ))}
      </div>
      {sel ? (
        <div className="hour" data-testid="day-detail">
          <div className="hour-h">
            <b>{dayLabel(sel.day, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
            <span data-testid="day-total">
              {sel.orders} {sel.orders === 1 ? 'order' : 'orders'} · {inr(sel.takings)}
            </span>
          </div>
          {sel.orders === 0 && <div className="none">No orders on this day.</div>}
        </div>
      ) : best ? (
        <div className="hour best" data-testid="day-best">
          <div className="hour-h">
            <b>Best: {dayLabel(best.day, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
            <span>
              {best.orders} {best.orders === 1 ? 'order' : 'orders'} · {inr(best.takings)}
            </span>
          </div>
        </div>
      ) : (
        <div className="note">Tap a day to see its orders and takings.</div>
      )}
    </div>
  );
}

// `now`: the hour that is still running (Today only), so its low bar is not read as a quiet hour.
export function Hours({ s, days, now }: { s: Summary; days: number; now?: number }) {
  const [picked, setPicked] = useState<number | null>(null);
  const vals = s.hours.map((h) => h.orders / days);
  const max = Math.max(...vals, 0);
  const peak = max > 0 ? s.hours[vals.indexOf(max)] : null;
  const fmt = (v: number) => (days > 1 ? v.toFixed(v < 10 ? 1 : 0) : String(v));
  const sel = s.hours.find((h) => h.hour === picked);
  return (
    <div className="hours" data-testid="hours">
      <div className="bars">
        {s.hours.map((h, i) => (
          <button
            key={h.hour}
            onClick={() => setPicked(picked === h.hour ? null : h.hour)}
            aria-pressed={picked === h.hour}
            aria-label={`${hourLabel(h.hour)}, ${h.orders} ${h.orders === 1 ? 'order' : 'orders'}`}
            data-testid={`hour-${h.hour}`}
          >
            <i
              className={picked === h.hour ? 'on' : peak && h.hour === peak.hour ? 'peak' : ''}
              style={{ height: `${max ? (vals[i] / max) * 100 : 0}%` }}
            >
              {vals[i] > 0 && <b className={peak && h.hour === peak.hour ? '' : 'q'}>{fmt(vals[i])}</b>}
            </i>
          </button>
        ))}
      </div>
      <div className="axis">
        {s.hours.map((h) => (
          <span key={h.hour} className={h.hour === now ? 'now' : ''}>
            {h.hour === now ? 'now' : hourTick(h.hour)}
          </span>
        ))}
      </div>
      {!sel && (
        <div className="note">
          {peak ? `${days > 1 ? 'Average orders per hour. ' : ''}Tap an hour to see its orders.` : 'No orders yet.'}
        </div>
      )}
      {sel && <HourDetail h={sel} days={days} />}
    </div>
  );
}

// Dine-in against takeaway, drawn like the payment split: the bar is rupees, the legend adds the orders.
export function Types({ s }: { s: Summary }) {
  const t = s.types.dine_in.takings + s.types.takeaway.takings;
  const parts = [
    ['Dine-in', s.types.dine_in, 'var(--cream)'],
    ['Takeaway', s.types.takeaway, 'var(--benne)'],
  ] as const;
  return (
    <div className="split two" data-testid="types">
      <div className="track">
        {t > 0 ? (
          parts.map(([k, v, c]) => <i key={k} style={{ flex: v.takings, background: c }} />)
        ) : (
          <i style={{ flex: 1, background: 'var(--s2)' }} />
        )}
      </div>
      <div className="legend">
        {parts.map(([k, v, c]) => (
          <div key={k} style={{ '--c': c } as React.CSSProperties}>
            <span>{k}</span>
            <b>{inr(v.takings)}</b>
            <small data-testid={`types-${k === 'Dine-in' ? 'dine_in' : 'takeaway'}`}>
              {v.orders} {v.orders === 1 ? 'order' : 'orders'}
              {s.orders > 0 && ` · ${Math.round((v.orders / s.orders) * 100)}% of orders`}
            </small>
          </div>
        ))}
      </div>
    </div>
  );
}

export const STATUS: Record<OrderStatus, [string, string]> = {
  pending_payment: ['QR open', 'due'],
  awaiting_cash: ['To confirm', 'due'],
  new: ['Waiting', 'cooking'],
  cooking: ['On the tawa', 'cooking'],
  ready: ['Ready', 'ready'],
  handed_over: ['Collected', 'done'],
  cancelled: ['Cancelled', 'done'],
};
export const PAY = { upi: 'UPI', card: 'Card', cash: 'Cash' } as const;
