// The store's drawings, one function each (StoreArt.tsx puts them together): ported from the
// approved mockup, prototype/store.html. Each draws at a level from 0 (empty) to 1 (full).
export const SHADOW = 'rgba(90,55,20,.16)';
export const FONT = { fontFamily: 'Big Shoulders', fontWeight: 800 } as const;
export const TAPE_FILL = ['#d14f2b', '#e8892b', '#d9a82a', '#3e7c51', '#7b4fa0', '#7d8a92', '#2f6fb0'];
export const TAPE_SHORT = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
// a thing's own colour, where its picture takes one
const COLOUR: Record<string, string> = {
  'urad-dal': '#ece6d6',
  'chana-dal': '#f3c77a',
  rice: '#e8dcc0',
  'arhar-dal': '#f1d58a',
  besan: '#f0d9a0',
  'red-chilli': '#c0392b',
  rai: '#3b2a20',
  imli: '#7a4a24',
  jeera: '#9b7a4a',
  methi: '#c9a227',
  'filter-coffee': '#5a3a22',
  'masala-tea': '#8a4b2a',
  podi: '#b5532a',
  batter: '#f6ecd2',
  'coconut-chutney': '#eef3e4',
  'tomato-chutney': '#d9634a',
  sambar: '#e0904a',
  ghee: '#f0b93a',
};
const DEFAULT_COLOUR: Record<string, string> = {
  sack: '#e8dcc0',
  jar: '#b08a5a',
  bucket: '#f6ecd2',
  tin: '#f0b93a',
  podi: '#b5532a',
};
export const colourOf = (id: string, pic: string) => COLOUR[id] ?? DEFAULT_COLOUR[pic] ?? '#e8dcc0';
export const word = (name: string) => (name.trim().split(/\s+/)[0] ?? '').toUpperCase().slice(0, 9);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const shadow = (rx: number, ry = 4) => <ellipse cx="50" cy="95" rx={rx} ry={ry} fill={SHADOW} />;

export function Pile({ l, base, rim, inner, h }: { l: number; base: string; rim: string; inner: string; h: number }) {
  const n = Math.max(1, Math.round(l * 11));
  const ty = 92 - (n - 1) * h - h - 4;
  return (
    <>
      {shadow(34, 4.5)}
      {range(n).map((i) => {
        const y = 92 - i * h;
        return <path key={i} d={`M18 ${y - h - 4} Q20 ${y} 50 ${y + 1} Q80 ${y} 82 ${y - h - 4} Z`} fill={base} />;
      })}
      <ellipse cx="50" cy={ty} rx="32" ry="6.5" fill={rim} />
      <ellipse cx="50" cy={ty + 0.5} rx="26" ry="4.6" fill={inner} />
    </>
  );
}
export function Tubs({ l }: { l: number }) {
  const n = Math.max(1, Math.round(l * 9));
  const ty = 92 - (n - 1) * 6.4 - 7;
  return (
    <>
      {shadow(28)}
      {range(n).map((i) => {
        const y = 92 - i * 6.4;
        return (
          <path
            key={i}
            d={`M27 ${y - 7} L30 ${y} L70 ${y} L73 ${y - 7} Z`}
            fill={i % 2 ? '#dfe9ee' : '#e9f1f4'}
            stroke="#c4d3da"
            strokeWidth=".6"
          />
        );
      })}
      <rect x="24" y={ty - 4} width="52" height="5" rx="2.5" fill="#9cc7d6" />
    </>
  );
}
export function Cups({ l }: { l: number }) {
  const n = Math.max(1, Math.round(l * 14));
  const ty = 92 - n * 4.6 - 10;
  return (
    <>
      {shadow(20, 3.5)}
      <path d={`M37 92 L33 ${ty} L67 ${ty} L63 92 Z`} fill="#f7f9fb" stroke="#d4dde3" strokeWidth=".8" />
      {range(n).map((i) => {
        const y = 92 - i * 4.6 - 8;
        return <path key={i} d={`M35 ${y} L65 ${y}`} stroke="#d4dde3" strokeWidth=".8" />;
      })}
      <ellipse cx="50" cy={ty} rx="17" ry="3.2" fill="#fff" stroke="#d4dde3" strokeWidth=".8" />
    </>
  );
}
export function Plates({ l }: { l: number }) {
  const n = Math.max(1, Math.round(l * 14));
  return (
    <>
      {shadow(36, 4.5)}
      {range(n).map((i) => (
        <ellipse
          key={i}
          cx="50"
          cy={92 - i * 2.6}
          rx="36"
          ry="6"
          fill={i % 2 ? '#efe7d6' : '#f7f1e4'}
          stroke="#dcd0b8"
          strokeWidth=".6"
        />
      ))}
      <ellipse cx="50" cy={92 - (n - 1) * 2.6} rx="24" ry="3.6" fill="#e9dfca" />
    </>
  );
}
export function Tissues({ l }: { l: number }) {
  const n = Math.max(1, Math.round(l * 6));
  const ty = 92 - n * 11;
  return (
    <>
      {shadow(30)}
      {range(n).map((i) => {
        const y = 92 - i * 11;
        return (
          <rect
            key={i}
            x="22"
            y={y - 10}
            width="56"
            height="10"
            rx="2"
            fill={i % 2 ? '#e8eef2' : '#f4f7f9'}
            stroke="#cfd8de"
            strokeWidth=".6"
          />
        );
      })}
      <path d={`M44 ${ty + 1} Q50 ${ty - 8} 56 ${ty + 1}`} fill="#fff" stroke="#cfd8de" />
    </>
  );
}
export function Tin({ l, fill, label }: { l: number; fill: string; label: string }) {
  const top = 20;
  const bot = 92;
  const lv = bot - 7 - (bot - top - 14) * l;
  return (
    <>
      {shadow(28)}
      <rect x="24" y={top} width="52" height={bot - top} rx="6" fill="#d7d2c8" />
      <rect x="24" y={top} width="52" height={bot - top} rx="6" fill="url(#st-metal)" />
      <rect x="44" y={top + 7} width="12" height={bot - top - 14} rx="6" fill="#5b5245" opacity=".35" />
      <rect x="44" y={lv} width="12" height={bot - 7 - lv} rx="5" fill={fill} />
      <rect x="28" y={top + 22} width="44" height="22" rx="3" fill="#fff8e6" />
      <text x="50" y={top + 37} textAnchor="middle" fontSize="12" fill="#7a5a10" style={FONT}>
        {label}
      </text>
      <rect x="22" y={top - 4} width="56" height="7" rx="3" fill="#bdb6a9" />
    </>
  );
}
const JERRY = 'M24 30 Q24 24 30 24 L60 24 L76 36 L76 88 Q76 92 72 92 L28 92 Q24 92 24 88 Z';
export function Jerry({ l, label, id }: { l: number; label: string; id: string }) {
  const lv = 90 - 60 * l;
  return (
    <>
      {shadow(30)}
      <path d={JERRY} fill="#f2d26a" opacity=".55" />
      <clipPath id={id}>
        <path d={JERRY} />
      </clipPath>
      <rect x="20" y={lv} width="60" height={96 - lv} fill="#e8b828" clipPath={`url(#${id})`} />
      <path d={JERRY} fill="none" stroke="#c99b1e" strokeWidth="1.5" />
      <rect x="30" y="14" width="18" height="12" rx="3" fill="#c0392b" />
      <path d="M52 24 L62 18" stroke="#c99b1e" strokeWidth="3" />
      <rect x="32" y="52" width="34" height="16" rx="2" fill="#fff8e6" opacity=".9" />
      <text x="49" y="63.5" textAnchor="middle" fontSize="10" fill="#7a5a10" style={FONT}>
        {label}
      </text>
    </>
  );
}
const BUCKET = 'M22 30 L28 90 Q29 93 33 93 L67 93 Q71 93 72 90 L78 30 Z';
export function Bucket({
  l,
  fill,
  tape,
  label,
  id,
}: {
  l: number;
  fill: string;
  tape: string;
  label: string;
  id: string;
}) {
  const lv = 86 - 54 * l;
  return (
    <>
      {shadow(30)}
      <clipPath id={id}>
        <path d={BUCKET} />
      </clipPath>
      <path d={BUCKET} fill="#eef1f3" />
      <rect x="18" y={lv} width="64" height={96 - lv} fill={fill} clipPath={`url(#${id})`} />
      <path d={BUCKET} fill="none" stroke="#c9d1d6" strokeWidth="1.5" />
      <ellipse cx="50" cy="30" rx="28" ry="5" fill="#dfe5e9" stroke="#c9d1d6" />
      <path d="M22 30 Q50 2 78 30" fill="none" stroke="#9aa6ad" strokeWidth="2" />
      <path d="M24.5 50 L75.5 50 L74.6 60 L25.4 60 Z" fill={tape} />
      <text x="50" y="57.6" textAnchor="middle" fontSize="8.5" fill="#fff" letterSpacing=".6" style={FONT}>
        {label}
      </text>
    </>
  );
}
export function Sack({ l, colour, label }: { l: number; colour: string; label: string }) {
  const h = 30 + 44 * l;
  const top = 92 - h;
  const w = 26 + 6 * l;
  return (
    <>
      {shadow(32, 4.5)}
      <path
        d={`M${50 - w} 92 Q${50 - w - 4} ${top + h * 0.45} ${50 - w + 6} ${top + 6} L42 ${top} Q50 ${top - 6} 58 ${top} L${50 + w - 6} ${top + 6} Q${50 + w + 4} ${top + h * 0.45} ${50 + w} 92 Z`}
        fill={colour}
      />
      <path d={`M41 ${top + 3} Q50 ${top + 7} 59 ${top + 3}`} stroke="rgba(0,0,0,.25)" strokeWidth="2" fill="none" />
      <path
        d={`M${50 - w + 8} ${top + h * 0.62} L${50 + w - 8} ${top + h * 0.62}`}
        stroke="rgba(0,0,0,.08)"
        strokeWidth="8"
      />
      <text x="50" y={top + h * 0.66} textAnchor="middle" fontSize="10" fill="rgba(60,35,10,.75)" style={FONT}>
        {label}
      </text>
    </>
  );
}
export function Jar({
  l,
  fill,
  id,
  band,
}: {
  l: number;
  fill: string;
  id: string;
  band?: { fill: string; label: string };
}) {
  const lv = 90 - 50 * l;
  return (
    <>
      <ellipse cx="50" cy="95" rx="22" ry="3.5" fill={SHADOW} />
      <clipPath id={id}>
        <rect x="30" y="38" width="40" height="54" rx="8" />
      </clipPath>
      <rect x="30" y="38" width="40" height="54" rx="8" fill="#eef3f2" opacity=".7" />
      <rect x="26" y={lv} width="48" height={96 - lv} fill={fill} clipPath={`url(#${id})`} />
      <rect x="30" y="38" width="40" height="54" rx="8" fill="none" stroke="#c9d4d2" strokeWidth="1.5" />
      <rect x="33" y="30" width="34" height="10" rx="3" fill="#8f5f33" />
      <path d="M36 46 L36 80" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".6" />
      {band && (
        <>
          <path d="M30.6 58 L69.4 58 L69.4 66 L30.6 66 Z" fill={band.fill} />
          <text x="50" y="64.4" textAnchor="middle" fontSize="7" fill="#fff" style={FONT}>
            {band.label}
          </text>
        </>
      )}
    </>
  );
}
export function Cutlery({ l, fork, label }: { l: number; fork: boolean; label: string }) {
  const n = Math.max(1, Math.round(l * 7));
  return (
    <>
      {shadow(22, 3.5)}
      {range(n).map((i) => {
        const x = 36 + i * (28 / Math.max(1, n - 1 || 1));
        const a = (i - (n - 1) / 2) * 5;
        return (
          <g key={i} transform={`rotate(${a} ${x} 92)`}>
            <rect
              x={x - 1.6}
              y="36"
              width="3.2"
              height="50"
              rx="1.6"
              fill="#f4f6f8"
              stroke="#cfd6dc"
              strokeWidth=".6"
            />
            {fork ? (
              <path
                d={`M${x - 5} 22 L${x - 5} 34 Q${x - 5} 40 ${x} 40 Q${x + 5} 40 ${x + 5} 34 L${x + 5} 22 M${x - 1.7} 22 L${x - 1.7} 34 M${x + 1.7} 22 L${x + 1.7} 34`}
                stroke="#cfd6dc"
                strokeWidth="1.6"
                fill="#f4f6f8"
                strokeLinecap="round"
              />
            ) : (
              <ellipse cx={x} cy="31" rx="5.5" ry="8" fill="#f4f6f8" stroke="#cfd6dc" strokeWidth=".8" />
            )}
          </g>
        );
      })}
      <path d="M32 62 L35 93 L65 93 L68 62 Z" fill="#c98f52" />
      <path d="M32 62 L68 62" stroke="#a8743d" strokeWidth="2" />
      <text x="50" y="81" textAnchor="middle" fontSize="9" fill="#fff8e6" style={FONT}>
        {label}
      </text>
    </>
  );
}
export function Bags({ l }: { l: number }) {
  const n = Math.max(1, Math.round(l * 8));
  const ty = 92 - n * 3;
  return (
    <>
      {shadow(30)}
      {range(n).map((i) => {
        const y = 92 - i * 3;
        return <rect key={i} x="20" y={y - 3} width="60" height="3.4" rx="1" fill={i % 2 ? '#b98552' : '#c99460'} />;
      })}
      <path d={`M28 ${ty - 34} L72 ${ty - 34} L76 ${ty} L24 ${ty} Z`} fill="#d6a46c" />
      <path
        d={`M40 ${ty - 34} Q40 ${ty - 46} 50 ${ty - 46} Q60 ${ty - 46} 60 ${ty - 34}`}
        stroke="#8f5f33"
        strokeWidth="2.4"
        fill="none"
      />
      <text x="50" y={ty - 14} textAnchor="middle" fontSize="9" fill="#5a3a18" style={FONT}>
        BENNE 14
      </text>
    </>
  );
}
