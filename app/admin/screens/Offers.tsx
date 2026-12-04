'use client';
// Offers: what the kiosk's cart asks for (two switches), the discount codes, and the phone numbers
// customers gave for offers. Nothing here sends messages; the list downloads for a WhatsApp or SMS tool.
import { useCallback, useEffect, useState } from 'react';
import { admin, ApiError } from '@/lib/client';
import { usable, type Customer, type DiscountCode, type KioskSettings, type KioskSwitch } from '@/lib/discounts';
import type { CodeStats } from '@/lib/codestats';
import { codeWords, offerWords } from './offerWords';
import { CodeSheet } from './CodeSheet';
import { KioskSwitches } from './KioskSwitches';
import { WhatsAppCard } from './WhatsAppCard';
import { Chevron, Top, dayLabel, inr, Say, type Ctx } from './shared';

const SHOWN = 30; // customers listed on the phone; the CSV has all of them

export function Offers(p: Ctx) {
  const [data, setData] = useState<{
    settings: KioskSettings;
    codes: DiscountCode[];
    today: string;
    stampsAvailable?: boolean;
    stats?: CodeStats | null; // missing from an older server
  } | null>(null);
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [edit, setEdit] = useState<DiscountCode | 'new' | null>(null);
  const [note, setNote] = useState<string | null>(null); // what a save changed besides the code itself
  const [showCust, setShowCust] = useState(false); // the list of numbers opens in place
  const failed = useCallback(
    (e: unknown, what: string) => {
      p.onAuthError(e);
      setErr(e instanceof ApiError ? e.message : what);
    },
    [p],
  );
  const { pin } = p;
  const load = useCallback(() => {
    admin
      .offers(pin)
      .then((d) => {
        setData(d);
        setErr(null);
      })
      .catch((e) => failed(e, 'Could not load offers. Check the internet.'));
    admin
      .customers(pin)
      .then(setCustomers)
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `failed` changes every render; the PIN is what matters
  }, [pin]);
  useEffect(() => {
    load();
  }, [load]);

  const flip = async (k: KioskSwitch) => {
    if (!data) return;
    const next = !data.settings[k];
    setData({ ...data, settings: { ...data.settings, [k]: next } });
    try {
      await admin.saveSettings(pin, { [k]: next });
    } catch (e) {
      failed(e, 'Not saved: no internet.');
    }
    load();
  };
  const flipCode = async (c: DiscountCode) => {
    if (!data) return;
    setData({ ...data, codes: data.codes.map((x) => (x.code === c.code ? { ...x, active: !c.active } : x)) });
    try {
      // (without `auto`: which code is on the kiosk is only ever changed in the code's own sheet)
      await admin.saveCode(pin, { ...c, active: !c.active, auto: undefined });
    } catch (e) {
      failed(e, 'Not saved: no internet.');
    }
    load();
  };

  const s = data?.settings;
  const st = data?.stats ?? null;
  const usedOf = (code: string) => st?.codes.find((u) => u.code === code);
  const short = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });
  return (
    <section>
      <div className="ios offers">
        <Top title="Offers" />
        {err && <div className="err pad">{err}</div>}
        {data && s && (
          <>
            <KioskSwitches
              settings={s}
              codes={data.codes}
              today={data.today}
              flip={flip}
              stampsAvailable={data.stampsAvailable === true}
            />
            <WhatsAppCard pin={pin} />

            <div className="mcat">
              <div className="hidden-h">
                <h3>Discount codes</h3>
              </div>
              <div className="i-card i-list">
                {data.codes.length === 0 && (
                  <div className="i-row i-none">No codes yet. Make one for an opening offer.</div>
                )}
                {data.codes.map((c) => {
                  const u = usedOf(c.code);
                  const expired = !!c.expiresOn && c.expiresOn < data.today;
                  return (
                    <div
                      className={`orow ${usable(c, data.today) ? '' : 'dim'}`}
                      key={c.code}
                      data-testid={`code-${c.code}`}
                    >
                      <button className="open" onClick={() => setEdit(c)}>
                        <b className="code">{c.code}</b>
                        <small>{codeWords(c)}</small>
                        {/* the open offer: on the kiosk's order screen, applied without typing */}
                        {(c.auto || c.expiresOn) && (
                          <small>
                            {[
                              c.auto ? 'On the kiosk' : '',
                              c.expiresOn ? `${expired ? 'ended' : 'until'} ${short(c.expiresOn)}` : '',
                              expired && c.active ? 'tap to give it a later last day' : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        )}
                        {u && (
                          <small data-testid={`code-used-${c.code}`}>
                            Used {u.uses} {u.uses === 1 ? 'time' : 'times'} · {inr(u.given)} given away · those bills
                            came to {inr(u.takings)}
                          </small>
                        )}
                      </button>
                      {/* A code past its last day does nothing whatever its switch says: say "Ended", not "On". */}
                      {expired && c.active ? (
                        <button className="ended" onClick={() => setEdit(c)} data-testid={`code-ended-${c.code}`}>
                          Ended
                        </button>
                      ) : (
                        <button
                          className={`sw ${c.active ? '' : 'off'}`}
                          role="switch"
                          aria-checked={c.active}
                          aria-label={`Code ${c.code}`}
                          onClick={() => flipCode(c)}
                          data-testid={`code-sw-${c.code}`}
                        >
                          <span className="swlbl">{c.active ? 'On' : 'Off'}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
                <button className="i-row i-new" onClick={() => setEdit('new')} data-testid="new-code">
                  New code
                </button>
              </div>
            </div>
            {note && (
              <p className="i-foot" data-testid="code-note">
                {note}
              </p>
            )}

            {/* how the codes did, as figures in a list; the kiosk's offer gets its line first */}
            {st && st.used > 0 && (
              <div className="mcat" data-testid="code-stats">
                <div className="hidden-h">
                  <h3>Codes, last 30 days</h3>
                </div>
                <div className="i-card i-list">
                  {st.offer && (
                    <div className="i-row i-say">
                      <Say h={offerWords(st.offer)} id="offer-line" />
                    </div>
                  )}
                  <div className="i-row">
                    <span className="i-t">Orders with a code</span>
                    <span className="i-d">
                      {st.used} of {st.orders} orders
                    </span>
                  </div>
                  <div className="i-row">
                    <span className="i-t">Given away</span>
                    <span className="i-d">{inr(st.given)}</span>
                  </div>
                  <div className="i-row">
                    <span className="i-t">Average order with a code</span>
                    <span className="i-d">{inr(st.avgWith)}</span>
                  </div>
                  {!!st.avgWithout && (
                    <div className="i-row">
                      <span className="i-t">Average order without a code</span>
                      <span className="i-d">{inr(st.avgWithout)}</span>
                    </div>
                  )}
                </div>
                {st.offer?.before && (
                  <p className="i-foot" data-testid="offer-compare">
                    Since the first order with {st.offer.code}, on {short(st.offer.since)}, the average order is{' '}
                    {inr(st.offer.after.avgOrder)} ({st.offer.after.orders} orders). Before that it was{' '}
                    {inr(st.offer.before.avgOrder)} ({st.offer.before.orders} orders).
                  </p>
                )}
                {/* the bill on Orders includes GST; a code's minimum counts the dishes before it */}
                <p className="i-foot" data-testid={st.offer?.minOrder ? 'offer-min-note' : undefined}>
                  Paid orders only. Order sizes are dishes and drinks, before GST and the discount.
                  {st.offer?.minOrder
                    ? ` The ₹${st.offer.minOrder} minimum is counted the same way, so a bill a little over ₹${st.offer.minOrder} (GST added) can still miss it.`
                    : ''}
                </p>
              </div>
            )}
            {st && st.used === 0 && data.codes.length > 0 && (
              <p className="i-foot" data-testid="code-stats-none">
                No order has used a code in the last 30 days.
              </p>
            )}

            <div className="mcat">
              <div className="hidden-h">
                <h3>Customers</h3>
              </div>
              <div className="i-card i-list">
                <button
                  className="i-row i-cust"
                  onClick={() => setShowCust(!showCust)}
                  aria-expanded={showCust}
                  data-testid="customers-open"
                >
                  <span className="i-ico k-people">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="12" cy="8" r="4" />
                      <path d="M4 21c1-5 15-5 16 0" />
                    </svg>
                  </span>
                  <span className="i-t">
                    Phone numbers
                    <small>
                      {customers
                        ? customers.length === 0
                          ? 'No numbers yet.'
                          : `${customers.filter((c) => c.offers !== false).length} agreed to offers`
                        : 'Loading…'}
                    </small>
                  </span>
                  <b className="i-v">{customers?.length ?? ''}</b>
                  <span className={`i-chev ${showCust ? 'open' : ''}`}>
                    <Chevron />
                  </span>
                </button>
                {showCust &&
                  (customers ?? []).slice(0, SHOWN).map((c) => (
                    <div className="orow" key={c.phone} data-testid="customer">
                      <div>
                        <b>{c.name ?? 'No name'}</b>
                        <small>
                          {c.phone.slice(0, 5)} {c.phone.slice(5)} · last{' '}
                          {dayLabel(c.lastOrderAt.slice(0, 10), { day: 'numeric', month: 'short' })}
                        </small>
                        {/* with the stamp card on, offers are the customer's own tick: say who did not tick it */}
                        <small data-testid="customer-offers">
                          {c.offers === false ? 'No offers, please' : 'Agreed to offers'}
                        </small>
                      </div>
                      <div className="r">
                        <b>{inr(c.spent)}</b>
                        <small>
                          {c.orders} {c.orders === 1 ? 'order' : 'orders'}
                        </small>
                      </div>
                    </div>
                  ))}
              </div>
              {showCust && customers && customers.length > SHOWN && (
                <p className="i-foot">
                  Showing the latest {SHOWN}. The download has all {customers.length}.
                </p>
              )}
              <p className="i-foot">
                Numbers customers typed at the kiosk on orders they paid for. Message only those who agreed to offers.
              </p>
            </div>
            {customers && customers.length > 0 && (
              <div className="dl">
                <button
                  onClick={() => admin.download(pin, 'customers').catch((e) => failed(e, 'Download failed.'))}
                  data-testid="dl-customers"
                >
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
                  Customer list (CSV)
                  <small>
                    {customers.length} {customers.length === 1 ? 'row' : 'rows'}
                  </small>
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {edit && (
        <CodeSheet
          {...p}
          code={edit === 'new' ? null : edit}
          close={() => setEdit(null)}
          saved={(said) => {
            setEdit(null);
            setNote(said ?? null);
            load();
          }}
        />
      )}
    </section>
  );
}
