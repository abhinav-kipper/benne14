'use client';
// One kiosk visit, step by step with the time of each (System → Kiosk, a visit tapped). The words
// are `tell` in lib/visitview.ts.
import type { Visit } from '@/lib/visit';
import { span, stretches, tell } from '@/lib/visitview';
import { Grab } from './Grab';
import { Strip } from './KioskCharts';
import { inr } from './shared';

const at = (iso: string, secs = 0, withSecs = false) =>
  new Date(Date.parse(iso) + secs * 1000).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    second: withSecs ? '2-digit' : undefined,
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });

export function VisitSheet({ v, paid, close }: { v: Visit; paid: boolean; close: () => void }) {
  const qrs = v.steps.filter((s) => s.k === 'qr').length;
  return (
    <>
      <div className="scrim k-scrim" onClick={close} />
      <div className="sheet kio-sheet" data-testid="kio-sheet">
        <Grab close={close} />
        <div className="k-sh">
          <div>
            <h3>{at(v.startedAt)}</h3>
            <p>
              {span(v.secs)}
              {v.items > 0 && ` · ${v.items} ${v.items === 1 ? 'dish' : 'dishes'}`}
              {qrs > 1 && ` · ${qrs} QRs`}
            </p>
          </div>
          <span className={`k-tag ${paid ? 'paid' : 'left'}`}>{paid ? `Paid ${inr(v.total)}` : 'Not paid'}</span>
        </div>
        <Strip parts={stretches(v)} end={paid ? 'paid' : 'left'} wide />
        <ol className="k-tl">
          {tell(v, paid).map((s, n) => (
            <li className={s.tone} key={n}>
              <time>{at(v.startedAt, s.t, true).replace(/ ?[ap]m$/i, '')}</time>
              <i />
              <div>
                <b>{s.text}</b>
                {s.sub && <small>{s.sub}</small>}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
