'use client';
import type React from 'react';
import { useOrderState } from '@/lib/client';
import { itemTotal, packagingOf } from '@/lib/pricing';
import { phonePretty, SHOP } from '@/lib/shop';
import { Stamps } from './Stamps';

const HEAD: Record<string, React.ReactNode> = {
  pending_payment: 'Waiting for your payment.',
  awaiting_cash: 'Confirming your payment at the counter. Then we start your order.',
  new: 'Order received! It goes on the tawa next.',
  cooking: (
    <>
      Your order is <b>on the tawa</b>.
    </>
  ),
  ready: (
    <>
      <b>Ready!</b> Please collect it from the counter.
    </>
  ),
  handed_over: 'Enjoy your meal! Come again soon.',
  cancelled: 'This order was cancelled.',
};

const PAY = { upi: 'UPI', card: 'Card', cash: 'Cash' } as const;
const money = (n: number) => `₹${n.toFixed(2)}`;

export default function Receipt({ id }: { id: string }) {
  const { order: o, missing } = useOrderState(id, 3000);
  if (!o && missing)
    return (
      <div className="rcpt">
        <div className="missing" data-testid="bill-missing">
          We couldn&apos;t find this bill. Please check the link, or ask at the counter.
        </div>
      </div>
    );
  if (!o)
    return (
      <div className="rcpt">
        <div className="missing">Loading your bill…</div>
      </div>
    );
  const stage = o.status === 'ready' || o.status === 'handed_over' ? 2 : o.status === 'cooking' ? 1 : 0;
  const when = new Date(o.createdAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });
  const unpaid = o.status === 'awaiting_cash' || o.status === 'pending_payment';
  const pack = packagingOf(o.lines);
  const day = (iso: string) =>
    new Date(iso).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
  return (
    <div className="rcpt">
      <div className="logo">
        Benne <i>14</i>
        <small>AUTHENTIC BANGALORE DOSA · INDIRAPURAM</small>
      </div>
      <div className="tkt">
        <div className="tt">
          <span>Order no.</span>
          <span>{o.type === 'dine_in' ? 'Dine-in' : 'Takeaway'}</span>
        </div>
        <div className="num">{o.token}</div>
        <div className="perf" />
        <div className="tb">
          <span>{o.customerName ?? 'Guest'}</span>
          <span>
            {o.itemCount} {o.itemCount === 1 ? 'item' : 'items'}
          </span>
        </div>
      </div>
      <div className="status" data-testid="receipt-status">
        {HEAD[o.status]}
      </div>
      <div className="track">
        <div className="st done">
          <i>✓</i>
          <b>Received</b>
        </div>
        <div className={`ln ${stage >= 1 ? 'on' : ''}`} />
        <div className={`st ${stage === 1 ? 'now' : stage > 1 ? 'done' : ''}`}>
          <i>{stage > 1 ? '✓' : ''}</i>
          <b>On the tawa</b>
        </div>
        <div className={`ln ${stage >= 2 ? 'on' : ''}`} />
        <div className={`st ${stage === 2 ? 'done' : ''}`}>
          <i>{stage === 2 ? '✓' : ''}</i>
          <b>Ready</b>
        </div>
      </div>

      {/* the stamp card, when the owner has it on (nothing otherwise) */}
      {!o.test && <Stamps id={id} status={o.status} />}

      <div className="bill" data-testid="bill">
        {/* What a GST tax invoice must carry (CGST Rule 46) and the FSSAI number: docs/tax-invoice.md */}
        <div className="bh">
          <h3 className="disp" data-testid="bill-title">
            {o.test ? 'Test order, not a bill' : o.invoiceNo ? 'Tax invoice' : 'Bill'}
          </h3>
          <div>
            {o.invoiceNo ? <b data-testid="bill-invoice">No. {o.invoiceNo}</b> : <b>Order {o.token}</b>}
            <span>{o.invoiceNo ? `${day(o.paidAt ?? o.createdAt)} · Order ${o.token}` : when}</span>
          </div>
        </div>
        <div className="from" data-testid="bill-from">
          <b>{SHOP.name}</b>
          {SHOP.address.map((l) => (
            <span key={l}>{l}</span>
          ))}
          <span className="ids">
            GSTIN <b>{SHOP.gstin}</b>
          </span>
          <span className="ids">
            FSSAI Reg. No. <b>{SHOP.fssai.number}</b>
          </span>
        </div>
        <div className="cols">
          <span>Item</span>
          <span>Qty</span>
          <span>Rate</span>
          <span>Amount</span>
        </div>
        {o.lines.map((l, i) => {
          const extras = l.mods.filter((m) => m.price > 0);
          const choices = [
            ...l.mods.filter((m) => !m.price && m.id !== 'regular').map((m) => m.name),
            ...l.notes.map((n) => n.label),
          ];
          return (
            <div className="li" key={i}>
              <div className="nm">
                {l.name}
                {extras.map((m) => (
                  <small key={m.id}>
                    + {m.name} (₹{m.price})
                  </small>
                ))}
                {choices.length > 0 && <small>{choices.join(' · ')}</small>}
                {l.reward && <small data-testid="bill-free">free · 5th visit</small>}
              </div>
              <span>{l.qty}</span>
              <span>{money(l.unitPrice)}</span>
              <span className="v">{money(l.lineTotal)}</span>
            </div>
          );
        })}
        <div className="sums">
          {(o.savings > 0 || pack > 0) && (
            <div className="row">
              <span>Item total</span>
              <span>{money(itemTotal(o))}</span>
            </div>
          )}
          {o.savings > 0 && (
            <div className="row" data-testid="bill-discount">
              <span>Discount{o.discountCode ? ` (${o.discountCode})` : ''}</span>
              <span>−{money(o.savings)}</span>
            </div>
          )}
          {pack > 0 && (
            <div className="row" data-testid="bill-packaging">
              <span>Packaging charges</span>
              <span>{money(pack)}</span>
            </div>
          )}
          <div className="row">
            <span>{o.savings > 0 || pack > 0 ? 'Taxable value' : 'Subtotal'}</span>
            <span>{money(o.subtotal)}</span>
          </div>
          <div className="row">
            <span>CGST @ 2.5%</span>
            <span>{money(o.cgst)}</span>
          </div>
          <div className="row">
            <span>SGST @ 2.5%</span>
            <span>{money(o.sgst)}</span>
          </div>
          {o.roundOff !== 0 && (
            <div className="row">
              <span>Round off</span>
              <span>
                {o.roundOff < 0 ? '−' : '+'}
                {money(Math.abs(o.roundOff))}
              </span>
            </div>
          )}
        </div>
        <div className="tot">
          <span>{unpaid ? 'To pay' : o.test ? 'Test order · not paid' : <>Paid by {PAY[o.payMethod]}</>}</span>
          <b data-testid="bill-total">{money(o.total)}</b>
        </div>
        {o.refundedAt && (
          <div className="refund" data-testid="bill-refund">
            Refunded {money(o.refundAmount ?? o.total)} on {day(o.refundedAt)}
            {o.refundReason ? ` · ${o.refundReason}` : ''}
          </div>
        )}
        <div className="legal">
          Restaurant service · SAC {SHOP.sac} · Place of supply: {SHOP.state.name} ({SHOP.state.code})
        </div>
      </div>
      <div className="foot">
        {SHOP.name} · {SHOP.tagline} · Indirapuram
        <br />
        Questions about this bill? Call {phonePretty(SHOP.phone)}
        <br />
        Prices in rupees. GST rounded to the nearest rupee.
        {o.invoiceNo && (
          <>
            <br />
            This is a computer-generated invoice and needs no signature.
          </>
        )}
      </div>
    </div>
  );
}
