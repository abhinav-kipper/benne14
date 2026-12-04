'use client';
// Offers → "WhatsApp": the owner's switches for the two messages a customer gets after typing their
// number at the kiosk (lib/whatsapp.ts), and how many went in the last day.
import { useEffect, useState } from 'react';
import { admin, type WhatsApp } from '@/lib/client';

export function WhatsAppCard({ pin }: { pin: string }) {
  const [wa, setWa] = useState<WhatsApp | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    admin.whatsapp(pin).then(setWa, () => {}); // the rest of Offers works without it
  }, [pin]);
  if (!wa) return null;
  const flip = async (k: 'bill' | 'review') => {
    const next = !wa.settings[k];
    setWa({ ...wa, settings: { ...wa.settings, [k]: next } });
    setErr('');
    try {
      setWa(await admin.setWhatsapp(pin, { [k]: next }));
    } catch (e) {
      setWa(wa);
      setErr(e instanceof Error ? e.message : 'Could not save. Try again.');
    }
  };
  const s = wa.settings;
  const d = wa.day;
  return (
    <div className="mcat" data-testid="wa-card">
      <div className="hidden-h">
        <h3>WhatsApp</h3>
      </div>
      <div className="i-card i-list">
        {(
          [
            ['bill', 'Bill on WhatsApp', 'Sent once the order is paid, to the number typed at the kiosk.'],
            [
              'review',
              'Review request',
              'One message after they have eaten, asking for a Google review. Once per number.',
            ],
          ] as const
        ).map(([k, title, sub]) => (
          <div className="orow ic" key={k}>
            <span className={`i-ico k-wa-${k}`}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                {k === 'bill' ? (
                  <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" />
                ) : (
                  <path d="M12 3l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17l-5.4 2.8 1.1-6.1L3.200 9.400l6.100-.8z" />
                )}
              </svg>
            </span>
            <div>
              <b>{title}</b>
              <small>{sub}</small>
              {k === 'review' && s.review && !s.bill && (
                <small className="why" data-testid="wa-review-why">
                  Not sent now: it goes only to a customer who got their bill on WhatsApp. Switch the bill on above.
                </small>
              )}
            </div>
            <button
              className={`sw ${s[k] ? '' : 'off'}`}
              role="switch"
              aria-checked={s[k]}
              aria-label={title}
              disabled={!wa.ready && !s[k]}
              onClick={() => flip(k)}
              data-testid={`wa-${k}`}
            >
              <span className="swlbl">{s[k] ? 'On' : 'Off'}</span>
            </button>
          </div>
        ))}
      </div>
      <p className="i-foot" data-testid="wa-foot">
        {!wa.ready
          ? 'Nothing is sent yet and the switches stay off: the WhatsApp account’s keys are not set. The kiosk’s number box stays as it is.'
          : s.bill
            ? `Last 24 hours: ${d.bills} ${d.bills === 1 ? 'bill' : 'bills'} and ${d.reviews} review ${d.reviews === 1 ? 'request' : 'requests'} sent${d.failed ? `, ${d.failed} not sent` : ''}. The kiosk’s number box reads “Get your bill on WhatsApp”.`
            : 'With the bill off, the kiosk’s number box is for offers, as before.'}
      </p>
      {wa.ready && d.failed > 0 && d.lastError && (
        <p className="i-foot" data-testid="wa-last-error">
          Why the last one was not sent: {d.lastError}
        </p>
      )}
      {err && (
        <p className="i-foot why" data-testid="wa-error">
          {err}
        </p>
      )}
    </div>
  );
}
