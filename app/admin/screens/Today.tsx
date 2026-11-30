'use client';
// Today at a glance: takings vs yesterday, payments waiting, the kitchen right now, what's selling.
import { useState } from 'react';
import { api, type SystemReport } from '@/lib/client';
import { SystemLine } from './System';
import { istDay, istHour, type Order, type OrderStatus } from '@/lib/orders';
import { dishLine, hoursLine, kitchenLine, weekAgoLine } from '@/lib/reports';
import { Bar, DishRow, Hours, Say, Split, dayLabel, inr, time, useReport, type Ctx, type Tab } from './shared';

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
    <section className="screen-today">
      <div className="counter">
        <Bar
          right={
            <>
              <b>{dayLabel(today)}</b>Today
            </>
          }
        />
      </div>
      <div className="slip" data-testid="today-slip">
        <div className="top">
          <span className="eyebrow">Today&apos;s takings</span>
          <span className="live">
            <i />
            Live
          </span>
        </div>
        <div className="big" data-testid="today-takings">
          {s ? inr(s.takings) : '…'}
        </div>
        {s && y && (
          <div className={`vs ${diff < 0 ? 'down' : ''}`}>
            {diff === 0 ? 'Same as yesterday' : `${inr(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than yesterday`}
          </div>
        )}
        {week && (
          <div className={`vs wk ${week.down ? 'down' : ''}`} data-testid="today-week">
            {week.text}
          </div>
        )}
        {err && <div className="vs down">{err}</div>}
        <div className="three">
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
        {s && <Split s={s} />}
      </div>
      <SystemLine sys={p.sys} open={() => p.go('system')} />

      {due.length > 0 && (
        <div className="sec">
          <div className="sec-h">
            <h2>Needs you</h2>
            <button className="link" onClick={() => p.go('orders')}>
              All orders
            </button>
          </div>
          {paidErr && (
            <div className="vs down" data-testid="need-error">
              {paidErr}
            </div>
          )}
          {due.map((o) => (
            <div className="need" key={o.id} data-testid={`need-${o.token}`}>
              <span className="tok">{o.token}</span>
              <div className="what">
                <b>
                  {o.payMethod === 'upi' ? 'UPI' : o.payMethod === 'card' ? 'Card' : 'Cash'} {inr(o.total)} ·{' '}
                  {o.payMethod === 'upi' ? 'says paid' : 'at counter'}
                </b>
                {o.payMethod === 'upi'
                  ? 'Check the soundbox'
                  : `${o.itemCount} ${o.itemCount === 1 ? 'item' : 'items'}`}
                {o.customerName ? ` · ${o.customerName}` : ''} · {time(o.createdAt)}
              </div>
              <button onClick={() => paid(o)} disabled={busy === o.id}>
                Paid
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="sec">
        <div className="sec-h">
          <h2>Kitchen now</h2>
        </div>
        <Say h={kitchenLine(count('new'), count('cooking'), count('ready'))} id="say-kitchen" />
        <div className="kitchen-now">
          <div>
            <b>{count('new')}</b>waiting
          </div>
          <div>
            <b>{count('cooking')}</b>on the tawa
          </div>
          <div>
            <b>{count('ready')}</b>ready
          </div>
        </div>
      </div>

      <div className="sec">
        <div className="sec-h">
          <h2>Selling today</h2>
        </div>
        {s && s.dishes.length === 0 && <div className="none">No orders yet today.</div>}
        {s && <Say h={dishLine(s.dishes)} id="say-dishes" />}
        <div className="dishes">
          {s?.dishes.slice(0, 5).map((d) => (
            <DishRow key={d.itemId} d={d} max={s.dishes[0].qty} />
          ))}
        </div>
        <button className="link" onClick={() => p.go('reports')}>
          All dishes in Reports
        </button>
      </div>

      {s && (
        <div className="sec">
          <div className="sec-h">
            <h2>Busy hours</h2>
          </div>
          <Say h={hoursLine(s.hours, 1)} id="say-hours" />
          <Hours s={s} days={1} now={istHour(new Date().toISOString())} />
        </div>
      )}
    </section>
  );
}
