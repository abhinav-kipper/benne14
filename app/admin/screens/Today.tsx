'use client';
// Today at a glance: takings vs yesterday, payments waiting, the kitchen right now, what's selling.
import { useState } from 'react';
import { api, type SystemReport } from '@/lib/client';
import { SystemLine, SystemNote } from './System';
import { istDay, istHour, type Order, type OrderStatus } from '@/lib/orders';
import { hoursLine, weekAgoLine } from '@/lib/reports';
import { DishRow, Hours, Say, Split, dayLabel, inr, time, useReport, type Ctx, type Tab } from './shared';

export function Today(
  p: Ctx & { live: Order[]; refreshLive: () => void; go: (t: Tab) => void; sys: SystemReport | null },
) {
  const today = istDay();
  const { r, err } = useReport(p, today, today, 15_000);
  const s = r?.current,
    y = r?.previous.summary;
  const due = p.live.filter((o) => o.status === 'awaiting_cash');
  const count = (st: OrderStatus) => p.live.filter((o) => o.status === st).length;
  const [busy, setBusy] = useState<string | null>(null);
  const [paidErr, setPaidErr] = useState<string | null>(null);
  const paid = async (o: Order) => {
    setBusy(o.id);
    setPaidErr(null);
    try {
      await api.setStatus(o.id, 'new', p.pin, o.status);
    } catch (e) {
      p.onAuthError(e);
      // this is the only place a card or cash payment is confirmed: a refusal must be seen
      setPaidErr(e instanceof Error && e.message ? e.message : 'Could not mark it paid. Try again.');
    }
    setBusy(null);
    p.refreshLive();
  };
  const diff = s && y ? s.takings - y.takings : 0;
  const week = s && r?.weekAgo ? weekAgoLine(s.takings, r.weekAgo) : null;
  return (
    <section className="ios today">
      <header className="i-top">
        <div>
          <div className="i-wm">
            Benne <i>14</i>
          </div>
          <div className="i-date">{dayLabel(today)}</div>
          <h1>Today</h1>
        </div>
        <SystemLine pill sys={p.sys} open={() => p.go('system')} />
      </header>
      <SystemNote sys={p.sys} open={() => p.go('system')} />

      <div className="i-card i-hero" data-testid="today-slip">
        <div className="i-in">
          <div className="i-lbl">
            Takings
            <span className="i-live">
              <i />
              Live
            </span>
          </div>
          <div className="i-big" data-testid="today-takings">
            {s ? inr(s.takings) : '…'}
          </div>
          {s && y && (
            <div className={`i-vs ${diff < 0 ? 'down' : ''}`}>
              {diff === 0
                ? 'Same as yesterday'
                : `${diff > 0 ? '↑' : '↓'} ${inr(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than yesterday`}
            </div>
          )}
          {week && (
            <div className={`i-vs wk ${week.down ? 'down' : ''}`} data-testid="today-week">
              {week.text}
            </div>
          )}
          {err && <div className="i-vs down">{err}</div>}
          {s && <Split s={s} />}
        </div>
        <div className="i-three">
          <div>
            <b data-testid="today-orders">{s?.orders ?? '–'}</b>orders
          </div>
          <div>
            <b>{s ? inr(s.avgBill) : '–'}</b>average bill
          </div>
          <div>
            <b>{s ? inr(s.refunds.amount) : '–'}</b>refunds
          </div>
        </div>
      </div>

      {due.length > 0 && (
        <>
          <h2 className="i-h">
            Needs you
            <button onClick={() => p.go('orders')}>All orders</button>
          </h2>
          {paidErr && (
            <div className="i-vs down i-pad" data-testid="need-error">
              {paidErr}
            </div>
          )}
          <div className="i-card i-list">
            {due.map((o) => (
              <div className="i-row i-need" key={o.id} data-testid={`need-${o.token}`}>
                <span className="i-tok">{o.token}</span>
                <div className="i-t">
                  {o.payMethod === 'upi' ? 'UPI' : o.payMethod === 'card' ? 'Card' : 'Cash'} {inr(o.total)} ·{' '}
                  {o.payMethod === 'upi' ? 'says paid' : 'at counter'}
                  <small>
                    {o.payMethod === 'upi'
                      ? 'Check the soundbox'
                      : `${o.itemCount} ${o.itemCount === 1 ? 'item' : 'items'}`}
                    {o.customerName ? ` · ${o.customerName}` : ''} · {time(o.createdAt)}
                  </small>
                </div>
                <button onClick={() => paid(o)} disabled={busy === o.id}>
                  Paid
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      <h2 className="i-h">Kitchen now</h2>
      <div className="i-card i-list" data-testid="kitchen-now">
        <div className="i-row">
          <span className="i-ico wait">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
          </span>
          <span className="i-t">Waiting</span>
          <b className="i-v">{count('new')}</b>
        </div>
        <div className="i-row">
          <span className="i-ico tawa">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z" />
            </svg>
          </span>
          <span className="i-t">On the tawa</span>
          <b className="i-v">{count('cooking')}</b>
        </div>
        <div className="i-row">
          <span className="i-ico ready">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <span className="i-t">Ready to collect</span>
          <b className="i-v">{count('ready')}</b>
        </div>
      </div>

      <h2 className="i-h">
        Selling today
        <button onClick={() => p.go('reports')}>All dishes</button>
      </h2>
      <div className="i-card i-list i-dishes" data-testid="today-dishes">
        {s && s.dishes.length === 0 && <div className="i-row i-none">No orders yet today.</div>}
        {s?.dishes.slice(0, 5).map((d) => (
          <DishRow key={d.itemId} d={d} max={s.dishes[0].qty} />
        ))}
      </div>

      {s && (
        <>
          <h2 className="i-h">Busy hours</h2>
          <div className="i-card i-hours">
            <Say h={hoursLine(s.hours, 1)} id="say-hours" />
            <Hours s={s} days={1} now={istHour(new Date().toISOString())} />
          </div>
        </>
      )}
    </section>
  );
}
