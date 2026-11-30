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
const Bowl = ({ fill, top, children }: { fill: string; top: number; children: ReactNode }) => (
  <Art>
    <ellipse cx="50" cy={top + 40} rx="32" ry="6" fill="#000" opacity=".12" />
    <path
      d={`M14 ${top}h72c0 26-13 37-36 37S14 ${top + 26} 14 ${top}z`}
      fill="#D5DAE1"
      stroke="#9AA2AD"
      strokeWidth="3"
    />
    <ellipse cx="50" cy={top} rx="36" ry="10" fill={fill} stroke="#9AA2AD" strokeWidth="3" />
    {children}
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
  name: string; // the first, black half of the reveal: "Captain Idli"
  label: string; // the word under their place on the card
  quip: string; // the second, red half: "reporting."
  art: ReactNode;
}
// The four friends, in the order they are collected (lib/loyalty.ts FRIENDS). Each is dressed up
// (a cap, a moustache, headphones, a mortarboard) so nobody reads a stamp as "a free idli today":
// only the fifth place, the crowned dosa, is something given away.
export const GANG: GangMember[] = [
  {
    id: 'idli',
    name: 'Captain Idli',
    label: 'Capt. Idli',
    quip: 'reporting.',
    art: (
      <Art>
        <ellipse cx="50" cy="84" rx="34" ry="7" fill="#000" opacity=".12" />
        <path
          d="M12 62c0-22 17-34 38-34s38 12 38 34c0 13-17 20-38 20S12 75 12 62z"
          fill="#FFFDF6"
          stroke="#D8CFBE"
          strokeWidth="3"
        />
        <Face cx={50} cy={60} k={1} />
        <path d="M27 30q23-26 46 0v5H27z" fill="#1F3A5F" />
        <rect x="24" y="31" width="52" height="7" rx="3.5" fill="#F5C542" />
        <path d="M24 38h44q-10 9-44 4z" fill="#15283F" />
        <circle cx="50" cy="21" r="4.5" fill="#F5C542" />
      </Art>
    ),
  },
  {
    id: 'vada',
    name: 'Vada Anna',
    label: 'Vada Anna',
    quip: 'has arrived.',
    art: (
      <Art>
        <ellipse cx="50" cy="84" rx="34" ry="7" fill="#000" opacity=".12" />
        <circle cx="50" cy="50" r="36" fill="#C9782F" stroke="#9A5518" strokeWidth="3" />
        <circle cx="50" cy="32" r="8" fill="#7A3F0E" />
        <g fill="#E39B4A">
          <circle cx="24" cy="38" r="3" />
          <circle cx="76" cy="40" r="3.5" />
          <circle cx="30" cy="72" r="2.5" />
          <circle cx="72" cy="70" r="3" />
        </g>
        <Face cx={50} cy={54} k={0.9} />
        <path d="M50 62c-7-8-20-6-25 3 8 3 18 4 25-3zM50 62c7-8 20-6 25 3-8 3-18 4-25-3z" fill={INK} />
      </Art>
    ),
  },
  {
    id: 'chutney',
    name: 'DJ Chutney',
    label: 'DJ Chutney',
    quip: 'drops in.',
    art: (
      <Bowl fill="#6DB56A" top={46}>
        <path d="M40 78q10 7 20 0" fill="none" stroke={INK} strokeWidth="2.4" strokeLinecap="round" />
        <ellipse cx="30" cy="70" rx="4.5" ry="3" fill="#FF8FA3" opacity=".8" />
        <ellipse cx="70" cy="70" rx="4.5" ry="3" fill="#FF8FA3" opacity=".8" />
        <rect x="30" y="58" width="17" height="11" rx="4.5" fill="#1c1a15" />
        <rect x="53" y="58" width="17" height="11" rx="4.5" fill="#1c1a15" />
        <path d="M46 62h8" stroke="#1c1a15" strokeWidth="3" />
        <path d="M34 61h5" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".7" />
        <path d="M10 54a40 42 0 0 1 80 0" fill="none" stroke="#E8553A" strokeWidth="5" strokeLinecap="round" />
        <rect x="3" y="50" width="13" height="22" rx="6" fill="#E8553A" />
        <rect x="84" y="50" width="13" height="22" rx="6" fill="#E8553A" />
      </Bowl>
    ),
  },
  {
    id: 'sambar',
    name: 'Professor Sambar',
    label: 'Prof. Sambar',
    quip: 'approves.',
    art: (
      <Bowl fill="#E8793A" top={50}>
        <Face cx={50} cy={68} k={0.8} />
        <circle cx="40.5" cy="68" r="7.5" fill="none" stroke="#1c1a15" strokeWidth="2.4" />
        <circle cx="59.5" cy="68" r="7.5" fill="none" stroke="#1c1a15" strokeWidth="2.4" />
        <path d="M48 68h4" stroke="#1c1a15" strokeWidth="2.4" />
        <path d="M34 26v10q16 8 32 0V26" fill="#2b2822" />
        <path d="M50 8l36 13-36 13-36-13z" fill="#1c1a15" />
        <path d="M82 22v14" stroke="#F5C542" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="82" cy="38" r="3.5" fill="#F5C542" />
      </Bowl>
    ),
  },
];
// The fifth place: the free dish, wearing a crown. The only place that is something to eat.
export const PRIZE: GangMember = {
  id: 'prize',
  name: 'Benne dosa.',
  label: 'FREE dosa',
  quip: 'On us.',
  art: (
    <Art>
      <ellipse cx="50" cy="86" rx="36" ry="6" fill="#000" opacity=".12" />
      <path
        d="M8 74A42 42 0 0 1 92 74q0 7-7 7H15q-7 0-7-7z"
        fill="#FFD766"
        stroke="#D98A1F"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M18 70A32 32 0 0 1 46 42" fill="none" stroke="#FFEFB8" strokeWidth="5" strokeLinecap="round" />
      <Face cx={50} cy={62} k={0.85} />
      <path
        d="M32 16l7 11 11-16 11 16 7-11v20H32z"
        fill="#F5C542"
        stroke="#D98A1F"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <circle cx="50" cy="29" r="2.5" fill="#E8553A" />
    </Art>
  ),
};
export const memberAt = (place: number) => (place >= GANG.length ? PRIZE : GANG[place]);

// What the host says, by the place on the card a visit fills (0 to 3 a friend, 4 the free dish):
// on the kiosk before ordering, and on the phone bill before and after the scratch.
export const SAY: { kiosk: string; before: string; after: string }[] = [
  {
    kiosk: 'New here? Collect four stamps. Fifth visit, a benne dosa is on us.',
    before: 'Scratch that silver bit. Someone is hiding under it.',
    after: 'Captain Idli is on your card. Three more stamps, then a free benne dosa.',
  },
  {
    kiosk: 'Welcome back! One stamp so far.',
    before: 'You came back! Go on, scratch.',
    after: 'Two stamps. Vada Anna says the Captain talks about you.',
  },
  {
    kiosk: 'Welcome back! Two stamps so far.',
    before: 'Third time. This is becoming a habit. Scratch!',
    after: 'Three stamps. Somewhere, a tawa is being warmed for you.',
  },
  {
    kiosk: 'Welcome back! Three stamps. One more to go.',
    before: 'Nearly there. Scratch and see.',
    after: 'Card full! Next visit, your benne dosa is free.',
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
