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
          <div className="orow" key={k}>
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
          ? 'Nothing is sent yet: the WhatsApp account’s keys are not set. Until then the kiosk’s number box stays as it is.'
          : s.bill
            ? `Last 24 hours: ${d.bills} ${d.bills === 1 ? 'bill' : 'bills'} and ${d.reviews} review ${d.reviews === 1 ? 'request' : 'requests'} sent${d.failed ? `, ${d.failed} not sent (see System)` : ''}. The kiosk’s number box reads “Get your bill on WhatsApp”.`
            : 'With the bill off, the kiosk’s number box is for offers, as before.'}
      </p>
      {err && (
        <p className="i-foot why" data-testid="wa-error">
          {err}
        </p>
      )}
    </div>
  );
}
