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
      <h3>On the kiosk</h3>
      {(
        [
          ['codes', 'Discount code box', 'Customers can type a code in their order. Shows only while a code is on.'],
          ['phone', 'Phone number box', 'Optional. The kiosk says it is for offers from benne 14.'],
          [
            'card',
            'Card',
            'Customers can choose card and pay on the card machine at the counter. Staff then mark it paid.',
          ],
          ['cash', 'Cash', 'Customers can choose to pay cash at the counter. Staff then mark it paid.'],
          [
            'stamps',
            'Stamp card',
            'Customers type their number to collect a stamp each visit. Every 5th visit, a benne dosa is free. Needs the phone number box on.',
          ],
        ] as const
      )
        .filter(([k]) => k !== 'stamps' || p.stampsAvailable)
        .map(([k, title, sub]) => (
          <div className="orow" key={k}>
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
  );
}
