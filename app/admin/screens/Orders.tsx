'use client';
// Today's orders (or an earlier day's), and one order's sheet: bill, timeline, Paid / Cancel /
// recorded refund, and the bill to hand to a customer who asks later (QR or WhatsApp).
import { useEffect, useState } from 'react';
import { admin, api, ApiError, useTodayOrders } from '@/lib/client';
import { billShare, CONFIRMER_NAME, counts, isPaid, istDay, type Order, type OrderEvent } from '@/lib/orders';
import { packagingOf } from '@/lib/pricing';
import { Chevron, PAY, STATUS, Top, inr, inr2, time, type Ctx, openPicker } from './shared';
import { Grab } from './Grab';
import { Glide } from '../motion';

export function Orders(p: Ctx & { refreshLive: () => void }) {
  const today = istDay();
  const [day, setDay] = useState(today); // an earlier day: to find an order someone comes back about
  const past = day !== today;
  const live = useTodayOrders(true, 5000, p.pin) ?? [];
  const [old, setOld] = useState<{ day: string; orders: Order[] | null; err?: string }>({ day: '', orders: null });
  useEffect(() => {
    if (!past) return;
    let on = true;
    setOld({ day, orders: null });
    admin
      .ordersOn(p.pin, day)
      .then((orders) => on && setOld({ day, orders }))
      .catch((e) => {
        p.onAuthError(e);
        if (on) setOld({ day, orders: [], err: e instanceof ApiError ? e.message : 'No internet. Try again.' });
      });
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the day changes
  }, [day, past]);
  const all = past ? (old.day === day ? (old.orders ?? []) : []) : live;
  const loading = past && (old.day !== day || old.orders === null);
  const [fresh, setFresh] = useState<Record<string, Order>>({}); // results of this screen's own actions, until the next poll
  const list = all.map((o) => (fresh[o.id] && fresh[o.id].updatedAt >= o.updatedAt ? fresh[o.id] : o));
  const [filter, setFilter] = useState<'all' | 'confirm' | 'cancelled'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const confirmN = list.filter((o) => o.status === 'awaiting_cash').length;
  const shown = list.filter(
    (o) =>
      filter === 'all' ||
      (filter === 'confirm' ? o.status === 'awaiting_cash' : o.status === 'cancelled' || !!o.refundedAt),
  );
  const counted = list.filter(counts);
  const sel = list.find((o) => o.id === open) ?? null;
  return (
    <section>
      <div className="ios orders">
        <Top title="Orders">
          <label className="i-pill i-day">
            <span>{past ? dayName(day) : 'Today'}</span>
            <Chevron />
            <input
              type="date"
              value={day}
              max={today}
              onChange={(e) => {
                setOpen(null);
                setDay(e.target.value && e.target.value <= today ? e.target.value : today);
              }}
              onClick={openPicker}
              aria-label="Day"
              data-testid="orders-day"
            />
          </label>
        </Top>
        <div className="i-seg">
          <Glide />
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
            All
          </button>
          <button
            className={filter === 'confirm' ? 'on' : ''}
            onClick={() => setFilter('confirm')}
            data-testid="filter-confirm"
          >
            To confirm{confirmN > 0 && <em>{confirmN}</em>}
          </button>
          <button className={filter === 'cancelled' ? 'on' : ''} onClick={() => setFilter('cancelled')}>
            Cancelled
          </button>
        </div>
        <h2 className="i-h">
          <span>
            {counted.length} paid {counted.length === 1 ? 'order' : 'orders'} ·{' '}
            {inr(counted.reduce((n, o) => n + o.total, 0))}
          </span>
          {past && (
            <button onClick={() => setDay(today)} data-testid="orders-today">
              Back to today
            </button>
          )}
        </h2>
        <div className="i-card i-list olist">
          {shown.length === 0 && (
            <div className="i-row i-none">{loading ? 'Loading…' : (past && old.err) || 'Nothing here.'}</div>
          )}
          {shown.map((o) => {
            const [label, cls] = o.refundedAt ? ['Refunded', 'refund'] : STATUS[o.status];
            // waiting and on the tawa share a class in the old look; here each has its colour
            const tone = o.status === 'new' && !o.refundedAt ? 'wait' : o.status === 'cancelled' ? 'refund' : cls;
            return (
              <button
                className={`i-row i-ord ${o.refundedAt || o.status === 'cancelled' ? 'void' : ''}`}
                key={o.id}
                onClick={() => setOpen(o.id)}
                data-testid={`ord-${o.token}`}
              >
                <span className="i-tok">{o.token}</span>
                <span className="i-t">
                  {o.type === 'dine_in' ? 'Dine-in' : 'Takeaway'}
                  {o.customerName ? ` · ${o.customerName}` : ''}
                  <small className="l2">
                    {o.lines.map((l) => `${l.qty} × ${l.name}`).join(', ')}
                    {o.refundReason ? ` · ${o.refundReason}` : ''}
                  </small>
                  <small>
                    {time(o.createdAt)}
                    {o.confirmedBy && (
                      <span className={`i-by ${o.confirmedBy}`} data-testid={`ord-by-${o.token}`}>
                        {CONFIRMER_NAME[o.confirmedBy]}
                      </span>
                    )}
                  </small>
                </span>
                <span className="i-amt">
                  <b>{inr(o.total)}</b>
                  <small className={tone}>
                    {label}
                    {o.status === 'handed_over' && !o.refundedAt ? ` · ${PAY[o.payMethod]}` : ''}
                  </small>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {sel && (
        <OrderSheet
          {...p}
          o={sel}
          close={() => setOpen(null)}
          changed={(o) => {
            setFresh((f) => ({ ...f, [o.id]: o }));
            p.refreshLive();
          }}
        />
      )}
    </section>
  );
}

// "Fri 27 Nov" for a day given as YYYY-MM-DD.
const dayName = (day: string) =>
  new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });

// How a change of state reads in an order's history.
const MOVES: Record<string, string> = {
  'pending_payment>awaiting_cash': 'Customer tapped "I\'ve paid"',
  'pending_payment>new': 'Payment confirmed',
  'awaiting_cash>new': 'Payment confirmed',
  'pending_payment>cancelled': 'Cancelled before paying',
  'awaiting_cash>cancelled': 'Cancelled before paying',
  'new>cooking': 'Started cooking',
  'cooking>ready': 'Ready at the counter',
  'cooking>new': 'Put back to waiting',
  'ready>handed_over': 'Handed over',
  'ready>cooking': 'Sent back to the kitchen',
  'handed_over>ready': 'Brought back to the counter',
};
const REASONS = ['Wrong order', 'Customer left', 'Food issue', 'Paid twice'];

function OrderSheet(p: Ctx & { o: Order; close: () => void; changed: (o: Order) => void }) {
  const { o } = p;
  const [refunding, setRefunding] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [other, setOther] = useState('');
  const [sure, setSure] = useState(false);
  const [surePaid, setSurePaid] = useState(false); // a UPI QR still open is normally confirmed by the provider: ask twice
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(false);
  const share = billShare(o, typeof window === 'undefined' ? '' : window.location.origin);
  const act = async (f: () => Promise<Order>) => {
    setBusy(true);
    setErr(null);
    try {
      p.changed(await f());
      setRefunding(false);
      setSure(false);
      setSurePaid(false);
    } catch (e) {
      p.onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'No internet. Try again.');
    }
    setBusy(false);
  };
  // The order's own history. Reloaded whenever its state changes; until it arrives (or before
  // migration 0006) the sheet shows the few times stored on the order itself.
  const [log, setLog] = useState<OrderEvent[]>([]);
  const { pin } = p;
  useEffect(() => {
    let live = true;
    admin
      .orderEvents(pin, o.id)
      .then((l) => live && setLog(l))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [pin, o.id, o.status, o.refundedAt]);
  const unpaid = o.status === 'awaiting_cash' || o.status === 'pending_payment';
  const why = reason === 'Other' ? other.trim() : reason;
  const [label] = o.refundedAt ? ['Refunded'] : STATUS[o.status];
  return (
    <>
      <div className="scrim" onClick={p.close} />
      <div className="sheet i-sheet" data-testid="order-sheet">
        <Grab close={p.close} />
        <div className="hd">
          <span className="tok">{o.token}</span>
          <div className="meta">
            <b>
              {o.type === 'dine_in' ? 'Dine-in' : 'Takeaway'}
              {o.customerName ? ` · ${o.customerName}` : ''}
            </b>
            <br />
            {o.tokenDay === istDay() ? 'Today' : dayName(o.tokenDay)} {time(o.createdAt)} · {PAY[o.payMethod]}
            {o.confirmedBy && (
              <span data-testid="order-by">
                {o.status === 'cancelled' ? ' · cancelled in the ' : ' · confirmed in the '}
                {CONFIRMER_NAME[o.confirmedBy].toLowerCase()}
              </span>
            )}
            <br />
            <span className="state">{label}</span>
          </div>
        </div>
        <div className="bill">
          {o.lines.map((l, i) => {
            const extras = l.mods.filter((m) => m.price > 0).map((m) => `+ ${m.name} (₹${m.price})`);
            const rest = [
              ...l.mods.filter((m) => !m.price && m.id !== 'regular').map((m) => m.name),
              ...l.notes.map((n) => n.label),
              ...(l.reward ? ['free · 5th visit (stamp card)'] : []),
            ];
            return (
              <div className="li" key={i}>
                <div>
                  {l.qty} × {l.name}
                  {(extras.length > 0 || rest.length > 0) && <small>{[...extras, ...rest].join(' · ')}</small>}
                </div>
                <b>{inr2(l.lineTotal)}</b>
              </div>
            );
          })}
          {o.savings > 0 && (
            <div className="row">
              <span>Discount{o.discountCode ? ` (${o.discountCode})` : ''}</span>
              <span>−{inr2(o.savings)}</span>
            </div>
          )}
          {packagingOf(o.lines) > 0 && (
            <div className="row" data-testid="order-packaging">
              <span>Packaging</span>
              <span>{inr2(packagingOf(o.lines))}</span>
            </div>
          )}
          <div className="row">
            <span>{packagingOf(o.lines) > 0 ? 'Taxable value' : o.savings > 0 ? 'After discount' : 'Subtotal'}</span>
            <span>{inr2(o.subtotal)}</span>
          </div>
          <div className="row">
            <span>CGST 2.5% + SGST 2.5%</span>
            <span>{inr2(o.cgst + o.sgst)}</span>
          </div>
          {o.roundOff !== 0 && (
            <div className="row">
              <span>Round off</span>
              <span>
                {o.roundOff < 0 ? '−' : '+'}
                {inr2(Math.abs(o.roundOff))}
              </span>
            </div>
          )}
          <div className="tot">
            <span>Total</span>
            <b>{inr2(o.total)}</b>
          </div>
        </div>
        <div className="timeline" data-testid="timeline">
          {log.length > 0 ? (
            // every change of state, as the database recorded it
            log.map((e, i) => (
              <div key={i}>
                <time>{time(e.at)}</time>
                {e.kind === 'placed'
                  ? 'Ordered at the kiosk'
                  : e.kind === 'refund'
                    ? `Refunded ${e.note ?? ''}`
                    : (MOVES[`${e.from}>${e.to}`] ?? `${STATUS[e.to!][0]}`)}
              </div>
            ))
          ) : (
            <>
              <div>
                <time>{time(o.createdAt)}</time>Ordered at the kiosk
              </div>
              {o.paidAt && (
                <div>
                  <time>{time(o.paidAt)}</time>Payment confirmed
                </div>
              )}
              {o.readyAt && (
                <div>
                  <time>{time(o.readyAt)}</time>Ready at the counter
                </div>
              )}
              {o.refundedAt && (
                <div>
                  <time>{time(o.refundedAt)}</time>Refunded {inr(o.refundAmount ?? o.total)} · {o.refundReason}
                </div>
              )}
            </>
          )}
        </div>
        {isPaid(o) && (
          <div className="share" data-testid="share-bill">
            <div className="share-h">Give the customer this bill</div>
            <div className="share-b">
              <button className={`btn o ${qr ? 'on' : ''}`} onClick={() => setQr(!qr)} data-testid="share-qr">
                {qr ? 'Hide QR' : 'Show QR'}
              </button>
              <a className="btn o" href={share.whatsapp} target="_blank" rel="noreferrer" data-testid="share-whatsapp">
                Send on WhatsApp
              </a>
            </div>
            {qr && (
              <div className="share-qr">
                <img src={`/api/qr?u=${encodeURIComponent(share.link)}`} alt="QR for this order's bill" />
                <span>The customer points their phone camera here. The GST bill opens on their phone.</span>
              </div>
            )}
          </div>
        )}
        {err && <div className="err">{err}</div>}
        <div className="actions">
          {unpaid && (
            <button
              className="btn y"
              disabled={busy}
              onClick={() =>
                o.status === 'pending_payment' && !surePaid
                  ? setSurePaid(true)
                  : act(() => api.setStatus(o.id, 'new', p.pin, o.status))
              }
              data-testid="sheet-paid"
            >
              {o.status === 'pending_payment'
                ? surePaid
                  ? `Yes, ${inr2(o.total)} arrived`
                  : 'Mark as paid without the QR…'
                : 'Paid'}
            </button>
          )}
          {unpaid && (
            <button
              className="btn r"
              disabled={busy}
              onClick={() => (sure ? act(() => api.setStatus(o.id, 'cancelled', p.pin, o.status)) : setSure(true))}
              data-testid="sheet-cancel"
            >
              {sure ? 'Yes, cancel this order' : 'Cancel order'}
            </button>
          )}
          {counts(o) && !refunding && (
            <button className="btn r" onClick={() => setRefunding(true)} data-testid="sheet-refund">
              Refund this order…
            </button>
          )}
        </div>
        {refunding && (
          <div className="reason">
            <p>
              <b>
                Refund {inr(o.total)}
                {o.customerName ? ` to ${o.customerName}` : ''}?
              </b>{' '}
              Give the money back from the Paytm app or the cash drawer first. This only records it, so the takings stay
              right.
            </p>
            <div className="opts">
              {[...REASONS, 'Other'].map((r) => (
                <button key={r} className={reason === r ? 'on' : ''} onClick={() => setReason(r)}>
                  {r === 'Other' ? 'Other…' : r}
                </button>
              ))}
            </div>
            {reason === 'Other' && (
              <input
                className="in"
                value={other}
                maxLength={80}
                onChange={(e) => setOther(e.target.value)}
                placeholder="What happened?"
                aria-label="Refund reason"
              />
            )}
            <button
              className="btn y"
              style={{ width: '100%', marginTop: 10 }}
              disabled={busy || !why}
              onClick={() => act(() => admin.refund(p.pin, o.id, why!))}
              data-testid="sheet-record-refund"
            >
              Record refund
            </button>
          </div>
        )}
        <div className="actions">
          <button className="btn o" onClick={() => (refunding ? setRefunding(false) : p.close())}>
            {refunding ? 'Don’t refund' : 'Close'}
          </button>
        </div>
      </div>
    </>
  );
}
