'use client';
// Offers → "On the kiosk": the owner's switches for what the kiosk's cart asks for and takes.
import { usable, type DiscountCode, type KioskSettings, type KioskSwitch } from '@/lib/discounts';

export function KioskSwitches(p: {
  settings: KioskSettings;
  codes: DiscountCode[];
  today: string;
  flip: (k: KioskSwitch) => void;
  stampsAvailable: boolean; // false: the stamp card is held back, and has no switch
}) {
  const s = p.settings;
  return (
    <div className="mcat">
      <div className="hidden-h">
        <h3>On the kiosk</h3>
      </div>
      <div className="i-card i-list">
        {(
          [
            ['codes', 'Discount code box', 'Customers can type a code. Shows only while a code is on.'],
            ['phone', 'Phone number box', 'Optional, for offers from benne 14.'],
            ['card', 'Card', 'Paid on the card machine at the counter. Staff then mark it paid.'],
            ['cash', 'Cash', 'Paid in cash at the counter. Staff then mark it paid.'],
            [
              'stamps',
              'Stamp card',
              'A stamp each visit; every 5th visit a benne dosa is free. Needs the phone number box on.',
            ],
          ] as const
        )
          .filter(([k]) => k !== 'stamps' || p.stampsAvailable)
          .map(([k, title, sub]) => (
            <div className="orow ic" key={k}>
              <span className={`i-ico k-${k}`}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  {ICON[k]}
                </svg>
              </span>
              <div>
                <b>{title}</b>
                <small>{sub}</small>
                {k === 'codes' && s.codes && !p.codes.some((c) => usable(c, p.today)) && (
                  <small className="why" data-testid="codes-why">
                    Not on the kiosk now: {p.codes.length ? 'every code has ended or is off' : 'there is no code yet'}.{' '}
                    {p.codes.length
                      ? 'Switch a code on, give an ended one a later last day, or make a new one.'
                      : 'Make one below.'}
                  </small>
                )}
                {k === 'stamps' && s.stamps && !s.phone && (
                  <small className="why" data-testid="stamps-why">
                    Not on the kiosk now: the phone number box is off. Switch it on above.
                  </small>
                )}
              </div>
              <button
                className={`sw ${s[k] ? '' : 'off'}`}
                role="switch"
                aria-checked={s[k]}
                aria-label={title}
                onClick={() => p.flip(k)}
                data-testid={`set-${k}`}
              >
                <span className="swlbl">{s[k] ? 'On' : 'Off'}</span>
              </button>
            </div>
          ))}
      </div>
      {!s.card && !s.cash && <p className="i-foot">With Card and Cash off, the kiosk takes UPI only.</p>}
    </div>
  );
}

const ICON: Record<KioskSwitch, React.ReactNode> = {
  codes: (
    <>
      <path d="M3 4h8l10 10-7 7L4 11z" />
      <circle cx="8" cy="8.5" r="1" />
    </>
  ),
  phone: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M11 18h2" />
    </>
  ),
  card: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="M3 10h18" />
    </>
  ),
  cash: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  stamps: <path d="M12 3l2.7 5.6 6.1.8-4.5 4.300 1.100 6.100L12 17l-5.400 2.800 1.100-6.100L3.200 9.400l6.100-.8z" />,
};
