'use client';
// System → Kiosk: how customers use the kiosk, from its diary of each visit (docs/visits.md). How
// many visits ended in an order and where the rest left, the day by the hour, the wait for the QR,
// time on each screen, whether the suggestion rows add dishes, and every visit as one coloured
// line that opens into its steps. The one dark page in the owner app (owner's call, 2026-12-11):
// its look is app/admin/kiosk.css. The numbers come from /api/admin/visits.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePoll } from '@/lib/client';
import { admin, type VisitsDay } from '@/lib/client/admin';
import type { Visit } from '@/lib/visit';
import { byHour, clock, isPaidVisit, qrWaits, sayVisit, span, stretches, waited } from '@/lib/visitview';
import { Funnel, Hours, QrDots, Ring, RowCard, Split, Strip } from './KioskCharts';
import { VisitSheet } from './KioskVisit';
import { inr, type Ctx } from './shared';

const SHOWN = 30; // visits listed before "Show more"

export function KioskPage({ pin, onAuthError, back }: Ctx & { back: () => void }) {
  const [days, setDays] = useState<1 | 7>(1);
  const [got, setGot] = useState<VisitsDay | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Visit | null>(null);
  const [all, setAll] = useState(false);
  // Two reads can be out at once (today's, then seven days' a tap later): only the last one asked
  // for is put on screen, so an older answer that comes back late never replaces it.
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const r = await admin.visits(pin, days);
      if (mine !== asked.current) return;
      setGot(r);
      setFailed(false);
    } catch (e) {
      onAuthError(e);
      if (mine === asked.current) setFailed(true);
      return false;
    }
  }, [pin, days, onAuthError]);
  const refresh = usePoll(load, 60_000);
  // Today ↔ 7 days: read at once, not at the next minute
  useEffect(() => {
    refresh();
  }, [days, refresh]);
  // the page's colour in the phone's own bar, while this page is open
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const was = meta?.content ?? '';
    if (meta) meta.content = '#0f0d0a';
    return () => {
      if (meta) meta.content = was || '#FBF7EF'; // the owner app's own colour (app/admin/page.tsx)
    };
  }, []);
  const d = got && got.days === days ? got : null;
  const paid = useMemo(() => new Set(d?.paid ?? []), [d]);
  const visits = useMemo(() => (d?.visits ?? []).filter((v) => v.end !== 'reload'), [d]);
  const r = d?.road;
  const when = days === 1 ? 'today' : 'in these seven days';

  return (
    <section className="kio" data-testid="kiosk-page">
      <header>
        <button className="k-back" onClick={back} aria-label="Back to System">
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
        <h1>Kiosk</h1>
        <div className="k-seg" role="group" aria-label="Which days">
          {([1, 7] as const).map((n) => (
            <button
              key={n}
              className={days === n ? 'on' : ''}
              aria-pressed={days === n}
              onClick={() => setDays(n)}
              data-testid={`kio-days-${n}`}
            >
              {n === 1 ? 'Today' : '7 days'}
            </button>
          ))}
        </div>
      </header>

      {!r && <p className="k-none">{failed ? 'Could not load. Trying again…' : 'Loading…'}</p>}
      {r && r.visits === 0 && (
        <p className="k-none" data-testid="kio-empty">
          No visits {when} yet. Each one appears here when the customer has finished at the kiosk.
        </p>
      )}
      {r && r.visits > 0 && (
        <>
          <section className="k-card k-hero" data-testid="kio-hero">
            <div className="k-hr">
              <Ring pct={Math.round((100 * r.got.paid) / r.visits)} />
              <div>
                <div className="k-big" data-testid="kio-paid">
                  {r.got.paid}
                  <small> of {r.visits}</small>
                </div>
                <p>visits ended in an order</p>
                <div className="k-kp">
                  <div>
                    <b className="k-r">{r.visits - r.got.paid}</b>
                    <span>left</span>
                  </div>
                  {r.secsToPaid !== null && (
                    <div>
                      <b>{clock(r.secsToPaid)}</b>
                      <span>tap to paid</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
            {r.unpaidValue.length > 0 && (
              <div className="k-note">
                <i />
                {inr(r.unpaidValue.reduce((a, b) => a + b, 0))} of food was in the orders that walked away.
              </div>
            )}
          </section>

          <h2>How far they got</h2>
          <section className="k-card" data-testid="kio-funnel">
            <Funnel
              stops={[
                ['Tapped the screen', r.visits, 'start'],
                ['Chose a dish', r.got.dish, 'menu'],
                ['Opened the order', r.got.cart, 'order'],
                ['Chose how to pay', r.got.pay, 'pay'],
                ['Got to paying', r.got.qr, 'qr'],
                ['Paid', r.got.paid, 'paid'],
              ]}
            />
          </section>

          <h2>Through the day</h2>
          <section className="k-card">
            <Hours rows={byHour(visits, paid)} />
            <div className="k-leg">
              <span>
                <i className="paid" />
                Ordered
              </span>
              <span>
                <i className="left" />
                Left
              </span>
            </div>
          </section>

          {r.qrMs.n > 0 && r.qrMs.median !== null && (
            <>
              <h2>At the QR</h2>
              <section className="k-card" data-testid="kio-qr">
                <div className="k-tiles">
                  <div>
                    <b>{waited(r.qrMs.median)}</b>
                    <span>usual wait</span>
                  </div>
                  <div>
                    <b className={r.qrMs.slow !== null && r.qrMs.slow >= 3000 ? 'k-r' : ''}>
                      {waited(r.qrMs.slow ?? r.qrMs.median)}
                    </b>
                    <span>slowest tenth</span>
                  </div>
                  <div>
                    <b>{r.again}</b>
                    <span>made a second QR</span>
                  </div>
                </div>
                <QrDots waits={qrWaits(visits)} />
                <p className="k-cap">
                  Each dot is one QR, placed by how long it took to appear.
                  {(r.leftAt.upi ?? 0) > 0 &&
                    ` ${r.leftAt.upi} ${r.leftAt.upi === 1 ? 'customer' : 'customers'} left while looking at it.`}
                </p>
              </section>
            </>
          )}

          <h2>Time on each screen</h2>
          <section className="k-card">
            {r.secsToPaid !== null && (
              <div className="k-big sm">
                {clock(r.secsToPaid)}
                <small> first tap to order number</small>
              </div>
            )}
            <Split
              parts={[
                ['menu', r.screenSecs.menu ?? 0],
                ['order', r.screenSecs.cart ?? 0],
                ['pay', r.screenSecs.pay ?? 0],
                ['qr', r.screenSecs.upi ?? r.screenSecs.counter ?? 0],
              ]}
            />
            <p className="k-cap">The usual time on each screen, over the visits that saw it.</p>
          </section>

          {(r.rows.offer.shown > 0 || r.rows.more.shown > 0) && <h2>Suggestion rows</h2>}
          {r.rows.offer.shown > 0 && <RowCard name="Offer row" part="order" row={r.rows.offer} />}
          {r.rows.more.shown > 0 && <RowCard name="Anything else?" part="menu" row={r.rows.more} />}

          <h2>Visits</h2>
          <section className="k-card k-list" data-testid="kio-visits">
            {(all ? visits : visits.slice(0, SHOWN)).map((v) => {
              const ok = isPaidVisit(v, paid);
              const at = new Date(v.startedAt).toLocaleTimeString('en-IN', {
                hour: 'numeric',
                minute: '2-digit',
                hour12: true,
                timeZone: 'Asia/Kolkata',
              });
              const [hm, ap] = at.split(' ');
              return (
                <button className="k-vrow" key={v.id} onClick={() => setOpen(v)} data-testid="kio-visit">
                  <span className="k-vt">
                    <b>{hm}</b>
                    <small>{ap}</small>
                  </span>
                  <span className="k-vb">
                    <Strip parts={stretches(v)} end={ok ? 'paid' : 'left'} />
                    <span className={ok ? '' : 'left'}>{sayVisit(v, ok)}</span>
                  </span>
                  <small className="k-vd">{span(v.secs)}</small>
                </button>
              );
            })}
            {!all && visits.length > SHOWN && (
              <button className="k-more" onClick={() => setAll(true)}>
                Show all {visits.length}
              </button>
            )}
          </section>
          {r.cutShort > 0 && (
            <p className="k-cap end">
              {r.cutShort} more {r.cutShort === 1 ? 'visit was' : 'visits were'} cut short when the kiosk reloaded, and{' '}
              {r.cutShort === 1 ? 'is' : 'are'} not counted above.
            </p>
          )}
        </>
      )}
      {open && <VisitSheet v={open} paid={isPaidVisit(open, paid)} close={() => setOpen(null)} />}
    </section>
  );
}
