'use client';
// Paying by UPI. With a payment gateway (Easebuzz) there is no countdown: the kiosk waits for the
// payment and moves on by itself; if nothing happens for a long while it asks "Still there?" and, if
// nobody answers, goes back to the start WITHOUT cancelling, so a late payment still becomes the order.
// Without a gateway: the shop's own QR with a 5-minute timer, "I've paid", and staff confirm.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, useOrder, usePoll, type GatewayView } from '@/lib/client';
import type { Order } from '@/lib/orders';
import { Idle } from './Idle';
import { BackChevron, PAY_GRACE_S, PAY_QUIET_MS } from './shared';
import { note } from '../visit';

export function Upi({
  order,
  mock,
  onPaid,
  onOther,
  onCancel,
  onDown,
}: {
  order: Order;
  mock: boolean;
  onPaid: () => void;
  onOther: () => void;
  onCancel: () => void;
  onDown: () => void; // UPI can't be taken right now: back to card and cash
}) {
  const live = useOrder(order.id, 1500);
  const [left, setLeft] = useState(300);
  const [claiming, setClaiming] = useState(false);
  // How to show the payment: asked once per order. null while asking; 'direct' if the gateway is off
  // or didn't answer, so there is always a way to pay.
  const [view, setView] = useState<GatewayView | null>(null);
  const [trouble, setTrouble] = useState<'failed' | 'problem' | null>(null);
  useEffect(() => {
    let live = true;
    api
      .gatewayStart(order.id)
      .then((v) => live && setView(v))
      .catch(() => live && setView({ kind: 'down' })); // couldn't even ask: same as the gateway being down
    return () => {
      live = false;
    };
  }, [order.id]);
  // For the visit's diary: how long the customer waited for something to pay.
  const opened = useRef(Date.now());
  useEffect(() => {
    if (view && view.kind !== 'down') note('qr', Date.now() - opened.current);
  }, [view]);
  const auto = view !== null && view.kind !== 'direct'; // the gateway tells us when it is paid
  // Ask the gateway every few seconds; when it says paid, the order changes and the effect below moves on.
  // Has a QR that can be paid been shown? Ours is at once; on the gateway's page only after the
  // customer's two taps, which the gateway reports as "pending".
  const [qrShown, setQrShown] = useState(false);
  const quietSince = useRef(Date.now());
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (view?.kind === 'qr') setQrShown(true);
  }, [view]);
  usePoll(
    async () => {
      const r = await api.gatewayCheck(order.id);
      setTrouble(r.state === 'failed' || r.state === 'problem' ? r.state : null);
      if (r.gatewayStatus === 'pending')
        setQrShown((was) => {
          if (!was) quietSince.current = Date.now(); // the QR just appeared: the customer is here
          return true;
        });
    },
    3000,
    auto,
  );
  // No countdown with the gateway. Only a long silence asks "Still there?".
  useEffect(() => {
    if (!auto) return;
    const touch = () => {
      quietSince.current = Date.now();
    };
    window.addEventListener('pointerdown', touch);
    const t = setInterval(() => {
      if (Date.now() - quietSince.current > PAY_QUIET_MS) setAsking(true);
    }, 1000);
    return () => {
      window.removeEventListener('pointerdown', touch);
      clearInterval(t);
    };
  }, [auto]);
  // The shop's own QR keeps its 5-minute timer (staff confirm those by hand). It counts from the
  // moment the screen opens, whatever the network is doing; it only acts when that QR is what's shown.
  useEffect(() => {
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, []);
  // Staff may confirm on the soundbox before the customer taps: move on as soon as the order leaves pending.
  useEffect(() => {
    if (!live || live.status === 'pending_payment') return;
    if (live.status === 'cancelled') onCancel();
    else onPaid();
  }, [live, onPaid, onCancel]);
  // Release the order if the customer walks away or picks another way to pay.
  const drop = (then: () => void) => {
    api.claim(order.id, 'cancel').catch(() => {});
    then();
  };
  useEffect(() => {
    if (left === 0 && view?.kind === 'direct') {
      note('leave', 'timeout');
      drop(onCancel);
    }
  }, [left, view]); // eslint-disable-line react-hooks/exhaustive-deps
  // UPI isn't working: release this order and go back to the other ways to pay.
  useEffect(() => {
    if (view?.kind === 'down') {
      note('leave', 'down');
      drop(onDown);
    }
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  // Nobody answered "Still there?". If a QR was on screen it may yet be paid: leave the order waiting
  // (the kitchen screen keeps checking it) and just free the kiosk. If no QR ever appeared, nothing can
  // be paid, so the order is cancelled.
  const walkedAway = useCallback(() => {
    note('leave', 'quiet');
    if (qrShown) onCancel();
    else drop(onCancel);
  }, [qrShown]); // eslint-disable-line react-hooks/exhaustive-deps
  const paid = async () => {
    if (claiming) return;
    setClaiming(true);
    try {
      await api.claim(order.id, 'paid');
      onPaid();
    } catch {
      setClaiming(false);
    }
  };
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  return (
    <div className="screen k-upi" data-token={order.token}>
      <div className="bar">
        <button
          className="back"
          onClick={() => {
            note('leave', 'other');
            drop(onOther);
          }}
        >
          <span>
            <BackChevron />
          </span>
          Other ways to pay
        </button>
        <div className="timer" hidden={view?.kind !== 'direct'}>
          QR valid for
          <div className="ring">
            <svg viewBox="0 0 64 64">
              <circle cx="32" cy="32" r="28" fill="none" stroke="#E2D8C7" strokeWidth="5" />
              <circle
                cx="32"
                cy="32"
                r="28"
                fill="none"
                stroke="#9C6A00"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray="176"
                strokeDashoffset={176 * (1 - left / 300)}
              />
            </svg>
            <b>{mm}</b>
          </div>
        </div>
      </div>
      <h1 className="disp">Scan &amp; pay</h1>
      <div className="sub">
        {view?.kind === 'page'
          ? `Tap “Pay by QR”, then “Pay ₹${order.total}”, and scan with any UPI app.`
          : 'With Google Pay, PhonePe, Paytm, BHIM or any UPI app.'}
      </div>
      {view?.kind === 'page' && (
        // the gateway's own payment page (until it lets us draw the QR ourselves)
        <div className="gateway" data-testid="gateway-page">
          <div className="frame">
            <iframe src={view.url} title="Pay by UPI" />
          </div>
        </div>
      )}
      <div className="qrcard" hidden={view?.kind === 'page'}>
        <span className="corner c1" />
        <span className="corner c2" />
        <span className="corner c3" />
        <span className="corner c4" />
        {view === null ? (
          <div className="qrwait">Getting your QR…</div>
        ) : view.kind === 'qr' ? (
          <div className="qrsvg" data-testid="gateway-qr" dangerouslySetInnerHTML={{ __html: view.svg }} />
        ) : view.kind === 'direct' ? (
          <img src={`/api/orders/${order.id}/upi`} alt="UPI QR code" />
        ) : null}
        <div className="who">
          <div>
            <b>benne 14</b>
            {/* no order number here: it is the customer's only once the payment is in */}
            <small>Pay by UPI</small>
          </div>
          <span>₹{order.total}</span>
        </div>
      </div>
      {view === null ? (
        // Still asking how this payment will be shown: no "I've paid" button and no instructions
        // that might turn out to be for the other way of paying.
        <div className="apps" data-testid="pay-loading">
          One moment…
        </div>
      ) : auto ? (
        <>
          {trouble ? (
            <div className="waitline bad" data-testid="pay-trouble">
              {trouble === 'failed'
                ? 'That payment didn’t go through. Try another way to pay.'
                : 'We received a payment we couldn’t match to this order. Please ask at the counter.'}
            </div>
          ) : (
            // Customers pay on their phone and walk off: this is the one thing they must read.
            <div className="stay" data-testid="pay-waiting">
              <span className="n">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 4h14v16l-2.3-1.5L14.3 20 12 18.5 9.7 20l-2.4-1.5L5 20z" />
                  <path d="M9 9h6M9 13h4" />
                </svg>
              </span>
              <b>After paying, wait for your order number</b>
              <span className="l2">It comes on this screen in a few seconds. Nothing to tap.</span>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="apps">The amount is filled in. Pay in your app, then tap below.</div>
          <button className="paidbtn" onClick={paid} disabled={claiming} data-testid="i-paid">
            <span>
              <b>{claiming ? 'Getting your order number…' : "I've paid"}</b>
              <span className="alt">Tap after paying</span>
            </span>
            <span className="arr">✓</span>
          </button>
        </>
      )}
      <div className="foot">
        <span>
          {mock
            ? 'Demo mode: no real money moves.'
            : view === null
              ? 'Paid to benne 14'
              : auto
                ? 'Paid to benne 14 · confirmed automatically'
                : 'Paid to benne 14 · counter confirms on the soundbox'}
        </span>
        {mock && (
          <button className="sim" onClick={() => api.mockPay(order.id)} data-testid="simulate-paid">
            Simulate payment
          </button>
        )}
        <button
          onClick={() => {
            note('leave', 'cancel');
            drop(onCancel);
          }}
        >
          Cancel order
        </button>
      </div>
      {asking && (
        <Idle
          seconds={PAY_GRACE_S}
          text={(n) =>
            `Waiting for your payment of ₹${order.total}. This screen clears for the next customer in ${n} seconds. If you have already paid, your order is safe.`
          }
          stay="I'm still paying"
          leave="I'm done here"
          onStay={() => {
            quietSince.current = Date.now();
            setAsking(false);
          }}
          onReset={walkedAway}
        />
      )}
    </div>
  );
}
