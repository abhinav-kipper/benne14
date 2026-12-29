'use client';
// Reports → How people paid: card and cash by who confirmed them, the staff's counter app or the
// owner app (lib/reports.ts `confirmed`), to tally against the cash drawer and the card machine.
import type { Summary } from '@/lib/reports';
import { inr } from './shared';

export function Confirmed({ s }: { s: Summary }) {
  const { counter, owner } = s.confirmed;
  if (!counter.orders && !owner.orders) return null;
  const rows = [
    ['Cash', 'counter app', counter.cash],
    ['Cash', 'owner app', owner.cash],
    ['Card', 'counter app', counter.card],
    ['Card', 'owner app', owner.card],
  ] as const;
  return (
    <div className="i-conf" data-testid="confirmed-by">
      <div className="i-conf-h">Card and cash, by who confirmed</div>
      {rows.map(([how, by, v]) => (
        <div key={how + by}>
          <span>
            {how} · {by}
          </span>
          <b>{inr(v)}</b>
        </div>
      ))}
      <p className="i-conf-n">Orders confirmed before the counter app came in are in neither line.</p>
    </div>
  );
}
