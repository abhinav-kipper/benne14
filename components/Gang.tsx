// The stamp card's cast and the card itself, shared by the kiosk's cart and the phone bill.
// Everything about WHO the friends are (names, the words under each place, drawings, what is said
// about them) is in the tables at the top of this file and nowhere else: the rules (lib/loyalty.ts)
// and the tests know them only as "friend 1 to 4 of 5". Styles: components/gang.css.
import type { ReactNode } from 'react';
import { VISITS } from '@/lib/loyalty';

const INK = '#3B2314';

// The little face every friend wears: the host's, smaller.
function Face({ cx, cy, k }: { cx: number; cy: number; k: number }) {
  return (
    <g>
      <ellipse cx={cx - 12 * k} cy={cy} rx={3.4 * k} ry={4.4 * k} fill={INK} />
      <ellipse cx={cx + 12 * k} cy={cy} rx={3.4 * k} ry={4.4 * k} fill={INK} />
      <circle cx={cx - 10.8 * k} cy={cy - 1.6 * k} r={1.2 * k} fill="#fff" />
      <circle cx={cx + 13.2 * k} cy={cy - 1.6 * k} r={1.2 * k} fill="#fff" />
      <ellipse cx={cx - 21 * k} cy={cy + 8 * k} rx={5 * k} ry={3.2 * k} fill="#FF8FA3" opacity=".8" />
      <ellipse cx={cx + 21 * k} cy={cy + 8 * k} rx={5 * k} ry={3.2 * k} fill="#FF8FA3" opacity=".8" />
      <path
        d={`M${cx - 6 * k} ${cy + 7 * k}q${6 * k} ${6.5 * k} ${12 * k} 0`}
        fill="none"
        stroke={INK}
        strokeWidth={2.4 * k}
        strokeLinecap="round"
      />
    </g>
  );
}
const Art = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 100 100" aria-hidden="true">
    {children}
  </svg>
);
// A steel bowl with something in it: chutney and sambar are the same bowl with a different filling.
const Bowl = ({ fill, children }: { fill: string; children: ReactNode }) => (
  <Art>
    <ellipse cx="50" cy="84" rx="32" ry="6" fill="#000" opacity=".12" />
    <path d="M12 42h76c0 26-14 40-38 40S12 68 12 42z" fill="#D5DAE1" stroke="#9AA2AD" strokeWidth="3" />
    <ellipse cx="50" cy="42" rx="38" ry="11" fill={fill} stroke="#9AA2AD" strokeWidth="3" />
    {children}
    <Face cx={50} cy={62} k={0.85} />
  </Art>
);

// The half-moon benne dosa: the host stands on two legs, the prize is the same dosa on a plate.
function DosaBody() {
  return (
    <>
      <path
        d="M16 132A104 104 0 0 1 224 132q0 14-14 14H30q-14 0-14-14z"
        fill="#FFD766"
        stroke="#D98A1F"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <path d="M36 124A84 84 0 0 1 112 46" fill="none" stroke="#FFEFB8" strokeWidth="9" strokeLinecap="round" />
      <g fill="#F2A53A" opacity=".7">
        <circle cx="176" cy="70" r="5" />
        <circle cx="198" cy="104" r="6" />
        <circle cx="150" cy="50" r="4" />
      </g>
      <path d="M104 22l30-6 6 22-30 7z" fill="#FFF6C9" stroke="#D98A1F" strokeWidth="3.5" strokeLinejoin="round" />
      <ellipse cx="97" cy="86" rx="6.2" ry="8" fill={INK} />
      <ellipse cx="143" cy="86" rx="6.2" ry="8" fill={INK} />
      <circle cx="99" cy="83" r="2.3" fill="#fff" />
      <circle cx="145" cy="83" r="2.3" fill="#fff" />
      <ellipse cx="80" cy="100" rx="9.5" ry="6" fill="#FF8FA3" opacity=".75" />
      <ellipse cx="160" cy="100" rx="9.5" ry="6" fill="#FF8FA3" opacity=".75" />
      <path d="M108 98q12 13 24 0" fill="none" stroke={INK} strokeWidth="4.5" strokeLinecap="round" />
    </>
  );
}
// The host from the kiosk's start screen (app/kiosk/screens/Mascots.tsx), without the folded hands.
export function GangHost() {
  return (
    <svg viewBox="0 0 240 200" aria-hidden="true">
      <g stroke="#D98A1F" strokeWidth="9" strokeLinecap="round">
        <path d="M92 140v30" />
        <path d="M148 140v30" />
      </g>
      <ellipse cx="86" cy="176" rx="17" ry="9" fill="#E8553A" />
      <ellipse cx="154" cy="176" rx="17" ry="9" fill="#E8553A" />
      <DosaBody />
    </svg>
  );
}

// ---- Who is on the card. Swap names, labels, drawings and lines here; nothing else reads them. ----
export interface GangMember {
  id: string;
  name: string; // as said in a sentence: "Today you met Idli."
  label: string; // the word under their place on the card
  quip: string; // the second, red half of the reveal: "Idli. Soft landing."
  art: ReactNode;
}
// The four friends, in the order they are collected (lib/loyalty.ts FRIENDS).
export const GANG: GangMember[] = [
  {
    id: 'idli',
    name: 'Idli',
    label: 'Idli',
    quip: 'Soft landing.',
    art: (
      <Art>
        <ellipse cx="50" cy="78" rx="34" ry="7" fill="#000" opacity=".12" />
        <path
          d="M12 56c0-22 17-34 38-34s38 12 38 34c0 13-17 20-38 20S12 69 12 56z"
          fill="#FFFDF6"
          stroke="#D8CFBE"
          strokeWidth="3"
        />
        <path d="M24 44c6-10 16-14 26-14" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
        <Face cx={50} cy={52} k={1} />
      </Art>
    ),
  },
  {
    id: 'vada',
    name: 'Vada',
    label: 'Vada',
    quip: 'Well rounded.',
    art: (
      <Art>
        <ellipse cx="50" cy="82" rx="34" ry="7" fill="#000" opacity=".12" />
        <circle cx="50" cy="50" r="36" fill="#C9782F" stroke="#9A5518" strokeWidth="3" />
        <circle cx="50" cy="36" r="9" fill="#7A3F0E" />
        <g fill="#E39B4A">
          <circle cx="24" cy="38" r="3" />
          <circle cx="76" cy="40" r="3.5" />
          <circle cx="30" cy="70" r="2.5" />
          <circle cx="72" cy="68" r="3" />
        </g>
        <Face cx={50} cy={60} k={0.9} />
      </Art>
    ),
  },
  {
    id: 'chutney',
    name: 'Chutney',
    label: 'Chutney',
    quip: 'Fresh.',
    art: (
      <Bowl fill="#6DB56A">
        <g fill="#3E7C51">
          <circle cx="38" cy="40" r="2.5" />
          <circle cx="58" cy="44" r="2" />
          <circle cx="64" cy="38" r="2.5" />
        </g>
      </Bowl>
    ),
  },
  {
    id: 'sambar',
    name: 'Sambar',
    label: 'Sambar',
    quip: 'Hot stuff.',
    art: (
      <Bowl fill="#E8793A">
        <g fill="#F5C542">
          <circle cx="36" cy="42" r="3" />
          <circle cx="60" cy="39" r="2.5" />
        </g>
        <circle cx="50" cy="45" r="2.5" fill="#3E7C51" />
      </Bowl>
    ),
  },
];
// The fifth place: the free dish. (A placeholder drawing: the host's own dosa, off its legs.)
export const PRIZE: GangMember = {
  id: 'prize',
  name: 'Benne dosa',
  label: '5th visit',
  quip: 'On us.',
  art: (
    <svg viewBox="4 4 232 156" aria-hidden="true">
      <DosaBody />
    </svg>
  ),
};
export const memberAt = (place: number) => (place >= GANG.length ? PRIZE : GANG[place]);

// What the host says, by the place on the card a visit fills (0 to 3 a friend, 4 the free dish):
// on the kiosk before ordering, and on the phone bill before and after the scratch.
export const SAY: { kiosk: string; before: string; after: string }[] = [
  {
    kiosk: 'New here? Collect the gang. Fifth visit, benne dosa on us.',
    before: 'Scratch that silver bit. There is someone under it.',
    after: 'First friend! Four more visits and the benne dosa is on us.',
  },
  {
    kiosk: 'Welcome back! Idli missed you.',
    before: 'You came back! Go on, scratch.',
    after: 'Two down. Vada says the idli talks about you.',
  },
  {
    kiosk: 'Welcome back! Two friends so far.',
    before: 'Third time. This is becoming a habit. Scratch!',
    after: 'Past halfway. Somewhere, a dosa is getting crisp.',
  },
  {
    kiosk: 'Welcome back! Three in, two to go.',
    before: 'Nearly there. Scratch and see.',
    after: 'One more visit. The dosa can smell you coming.',
  },
  {
    kiosk: 'Fifth visit! Your benne dosa is on us today.',
    before: 'Fifth visit. You know what is under there.',
    after: 'It is on your order already. The benne dosa is yours, hot and free.',
  },
];
export const REWARD_WORDS = 'benne dosa'; // the free dish, as the card's own sentences call it

// "3 more visits to the free benne dosa"
export const visitsLeft = (have: number) =>
  VISITS - have === 1
    ? `One more visit to the free ${REWARD_WORDS}`
    : `${VISITS - have} more visits to the free ${REWARD_WORDS}`;

// The yellow card: the host and what it says, a tear line, the five places, and the count.
// `have`: places filled (5 = a full card). `fresh`: the place that has just been filled, which lands
// with a thump. `foot`: the line beside the count, when it is not the usual "N more visits".
export function GangCard(p: {
  have: number;
  line: string;
  fresh?: number | null;
  hop?: boolean;
  foot?: string;
  big?: boolean; // the kiosk's size
}) {
  const full = p.have >= VISITS;
  return (
    <div
      className={`gang-card ${p.big ? 'gang-big' : ''}`}
      data-testid="gang-card"
      data-have={Math.min(p.have, VISITS)}
    >
      <div className="gang-top">
        <div className={`gang-host ${p.hop ? 'gang-hop' : ''}`}>
          <GangHost />
        </div>
        <div className="gang-say" data-testid="gang-say">
          {p.line}
        </div>
      </div>
      <div className="gang-tear" />
      <div className="gang-row">
        {[...GANG, PRIZE].map((g, i) => (
          <div
            key={g.id}
            className={`gang-slot ${i < p.have ? 'gang-got' : ''} ${i === p.fresh ? 'gang-new' : ''} ${i === VISITS - 1 ? 'gang-prize' : ''}`}
            data-testid={`gang-slot-${i + 1}`}
            data-got={i < p.have}
          >
            <div className="gang-disc">
              {g.art}
              {i < VISITS - 1 && <b>{i + 1}</b>}
            </div>
            <span>{g.label}</span>
          </div>
        ))}
      </div>
      <div className="gang-count">
        <b data-testid="gang-count">{full ? `${REWARD_WORDS} earned` : `${p.have} of ${VISITS}`}</b>
        <span data-testid="gang-foot">{full ? 'A new card starts next time' : (p.foot ?? visitsLeft(p.have))}</span>
      </div>
    </div>
  );
}
