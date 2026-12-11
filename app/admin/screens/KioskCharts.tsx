// The drawings on System → Kiosk. Each takes plain numbers; colours are classes in app/admin/kiosk.css
// (one colour per screen, the same everywhere on the page, with its name beside it).
import { hourLabel } from './shared';
import { PART_NAME, span, type Part } from '@/lib/visitview';

export function Ring({ pct }: { pct: number }) {
  const r = 62;
  const c = 2 * Math.PI * r;
  const a = (c * Math.min(100, Math.max(0, pct))) / 100;
  return (
    <svg className="k-ring" viewBox="0 0 160 160" width="150" height="150" role="img" aria-label={`${pct}% ordered`}>
      <defs>
        <linearGradient id="k-rg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe08a" />
          <stop offset="1" stopColor="#f0a818" />
        </linearGradient>
        <filter id="k-gl" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <circle cx="80" cy="80" r={r} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth="14" />
      {pct > 0 && (
        <g
          fill="none"
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={`${a.toFixed(1)} ${c.toFixed(1)}`}
          transform="rotate(-90 80 80)"
        >
          <circle cx="80" cy="80" r={r} stroke="#f5c542" filter="url(#k-gl)" opacity=".55" />
          <circle cx="80" cy="80" r={r} stroke="url(#k-rg)" />
        </g>
      )}
      <text x="80" y="84" textAnchor="middle" className="rn">
        {pct}
        <tspan className="rp">%</tspan>
      </text>
      <text x="80" y="106" textAnchor="middle" className="rl">
        ordered
      </text>
    </svg>
  );
}

type Stop = [name: string, n: number, tone: Part | 'start' | 'paid'];
// One bar per stop, each as long as the visits that got that far, and what was lost between two.
export function Funnel({ stops }: { stops: Stop[] }) {
  const W = 326;
  const bw = 210;
  const bh = 30;
  const gap = 16;
  const top = Math.max(1, stops[0][1]);
  const w = (n: number) => (n > 0 ? Math.max(bh, (bw * n) / top) : 4); // nobody got here: a sliver, not a bar
  return (
    <svg
      className="k-funnel"
      viewBox={`0 0 ${W} ${stops.length * (bh + gap) - gap}`}
      width="100%"
      role="img"
      aria-label="How far visits got"
    >
      {stops.map(([name, n, tone], i) => {
        const y = i * (bh + gap);
        const next = stops[i + 1];
        const lost = next ? n - next[1] : 0;
        return (
          <g key={name} className={tone}>
            {next && (
              <path
                className="join"
                d={`M0,${y + bh} L${w(n)},${y + bh} L${w(next[1])},${y + bh + gap} L0,${y + bh + gap} Z`}
              />
            )}
            {lost > 0 && (
              <>
                <path className="lostline" d={`M${w(next[1]) + 6},${y + bh + gap / 2} H${W - 78}`} />
                <text x={W} y={y + bh + gap / 2 + 4} textAnchor="end" className="lost">
                  {lost} left here
                </text>
              </>
            )}
            <rect className="bar" x="0" y={y} width={w(n)} height={bh} rx="6" />
            <text x={w(n) + 10} y={y + 21} className="n" data-testid={`kio-stop-${tone}`}>
              {n}
            </text>
            {/* the name sits on its bar, or after the number when the bar is too short to hold it */}
            {w(n) >= 150 ? (
              <text x="10" y={y + 20} className="name on">
                {name}
              </text>
            ) : (
              <text x={w(n) + 16 + String(n).length * 11} y={y + 20} className="name">
                {name}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

// Visits by the hour: ordered below, left on top.
export function Hours({ rows }: { rows: { hour: number; paid: number; left: number }[] }) {
  const W = 326;
  const base = 104;
  const max = Math.max(4, ...rows.map((r) => r.paid + r.left));
  const k = 92 / max;
  const step = (W - 8) / Math.max(rows.length, 6);
  const bw = Math.min(22, step - 6);
  const grid = [Math.ceil(max / 2), max];
  const every = rows.length > 12 ? 3 : rows.length > 8 ? 2 : 1;
  return (
    <svg className="k-hours" viewBox={`0 0 ${W} 126`} width="100%" role="img" aria-label="Visits by the hour">
      {grid.map((g) => (
        <g key={g}>
          <path className="grid" d={`M0,${base - g * k} H${W}`} />
          <text x={W} y={base - g * k - 4} textAnchor="end" className="ax">
            {g}
          </text>
        </g>
      ))}
      {rows.map((r, i) => {
        const x = 4 + i * step + (step - bw) / 2;
        const ph = r.paid * k;
        const lh = r.left * k;
        return (
          <g key={r.hour}>
            <title>{`${hourLabel(r.hour)}: ${r.paid} ordered, ${r.left} left`}</title>
            {r.paid > 0 && <rect className="paid" x={x} y={base - ph} width={bw} height={ph} rx="4" />}
            {r.left > 0 && (
              <rect className="left" x={x} y={base - ph - lh - (r.paid ? 2 : 0)} width={bw} height={lh} rx="4" />
            )}
            {i % every === 0 && (
              <text x={x + bw / 2} y={base + 17} textAnchor="middle" className="ax">
                {hourLabel(r.hour)}
              </text>
            )}
          </g>
        );
      })}
      <path className="base" d={`M0,${base} H${W}`} />
    </svg>
  );
}

// Every QR as a dot, placed by how long it took to appear. Three seconds and over is the slow side.
const SLOW_MS = 3000;
export function QrDots({ waits }: { waits: number[] }) {
  const W = 326;
  const base = 104;
  const bins = 24; // a quarter second each, the last holds everything slower
  const stack: number[] = [];
  const tallest = 8;
  const dots = waits.map((ms) => {
    const b = Math.min(bins - 1, Math.floor(ms / 250));
    const n = (stack[b] = (stack[b] ?? 0) + 1) - 1;
    return { b, n, slow: ms >= SLOW_MS };
  });
  const most = Math.max(1, ...stack.filter(Boolean));
  const rise = Math.min(11, (tallest * 11) / most); // a tall pile is pressed together, never cut off
  return (
    <svg
      className="k-dots"
      viewBox={`0 0 ${W} 126`}
      width="100%"
      role="img"
      aria-label="How long each QR took to appear"
    >
      <rect className="slowzone" x={W / 2} y="6" width={W / 2} height={base - 6} rx="8" />
      <text x={W - 8} y="20" textAnchor="end" className="lost">
        slow
      </text>
      {dots.map((d, i) => (
        <circle
          key={i}
          className={d.slow ? 'slow' : ''}
          cx={8 + (d.b * (W - 16)) / bins + 6}
          cy={base - 7 - d.n * rise}
          r="4.5"
        />
      ))}
      <path className="base" d={`M0,${base} H${W}`} />
      {[0, 1, 2, 3, 4, 5, 6].map((s) => (
        <text key={s} x={8 + (s * (W - 16)) / 6} y={base + 17} textAnchor="middle" className="ax">
          {s === 6 ? '6 s+' : `${s} s`}
        </text>
      ))}
    </svg>
  );
}

// The usual visit's time, cut by screen.
export function Split({ parts }: { parts: [Part, number][] }) {
  const seen = parts.filter(([, s]) => s > 0);
  return (
    <>
      <div className="k-split">
        {seen.map(([p, s]) => (
          <i key={p} className={p} style={{ flex: s }} />
        ))}
      </div>
      <div className="k-sleg">
        {seen.map(([p, s]) => (
          <div key={p}>
            <i className={p} />
            <span>{PART_NAME[p]}</span>
            <b>{span(s)}</b>
          </div>
        ))}
      </div>
    </>
  );
}

export function RowCard({
  name,
  part,
  row,
}: {
  name: string;
  part: Part;
  row: { shown: number; swiped: number; added: number };
}) {
  const bar = (label: string, n: number) => (
    <div className="k-rb">
      <span>{label}</span>
      <div>
        <i className={part} style={{ width: `${(100 * n) / Math.max(1, row.shown)}%` }} />
      </div>
      <b>{n}</b>
    </div>
  );
  return (
    <section className="k-card k-rc" data-testid={`kio-row-${part}`}>
      <div className="k-rct">
        <h3>{name}</h3>
        <em>
          <b>{Math.round((100 * row.added) / Math.max(1, row.shown))}%</b> added a dish
        </em>
      </div>
      {bar('Shown', row.shown)}
      {bar('Swiped', row.swiped)}
      {bar('Added', row.added)}
    </section>
  );
}

// One visit as a line: a stretch per screen, as long as the time spent there, then how it ended.
export function Strip({
  parts,
  end,
  wide,
}: {
  parts: { part: Part; secs: number }[];
  end: 'paid' | 'left';
  wide?: boolean;
}) {
  const total = Math.max(
    1,
    parts.reduce((a, p) => a + p.secs, 0),
  );
  // in the list a line's length is the visit's (up to four minutes fills the row); in the sheet it fills it
  const fill = wide ? 100 : Math.min(100, Math.max(12, (100 * total) / 240));
  return (
    <span className="k-strip">
      <span style={{ width: `${fill}%` }}>
        {parts.map((p, i) => (
          <i
            key={i}
            className={p.part}
            style={{ flex: Math.max(p.secs, total / 40) }}
            title={`${PART_NAME[p.part]} ${span(p.secs)}`}
          />
        ))}
      </span>
      <b className={end} />
    </span>
  );
}
