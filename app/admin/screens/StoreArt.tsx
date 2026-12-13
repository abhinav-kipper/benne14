'use client';
// The store's drawings (owner app → Store; the approved mockup is prototype/store.html): each thing
// drawn at a level from 0 (empty) to 1 (full), the fridge's tubs with their day tape, and Benne.
// All in one 100 × 100 box. Names reach the drawings as text, never as markup.
import { useId, type ReactNode } from 'react';
import {
  Pile,
  Tubs,
  Cups,
  Plates,
  Tissues,
  Tin,
  Jerry,
  Bucket,
  Sack,
  Jar,
  Cutlery,
  Bags,
  colourOf,
  word,
  TAPE_FILL,
  TAPE_SHORT,
} from './StoreDraw';
export { TAPE_FILL, TAPE_SHORT, colourOf } from './StoreDraw';

const Svg = ({ children, className }: { children: ReactNode; className?: string }) => (
  <svg viewBox="0 0 100 100" aria-hidden="true" className={className}>
    <defs>
      <linearGradient id="st-metal" x1="0" x2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0" />
        <stop offset=".18" stopColor="#fff" stopOpacity=".55" />
        <stop offset=".4" stopColor="#fff" stopOpacity=".05" />
        <stop offset="1" stopColor="#000" stopOpacity=".12" />
      </linearGradient>
    </defs>
    {children}
  </svg>
);

const clamp = (l: number) => Math.min(1, Math.max(0, Number.isFinite(l) ? l : 0.5));

// A thing on a shelf. `level`: 0 empty to 1 full.
export function Art({
  id,
  pic,
  name,
  level,
  className,
}: {
  id: string;
  pic: string;
  name: string;
  level: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const l = clamp(level);
  const colour = colourOf(id, pic);
  const drawn = (() => {
    switch (pic) {
      case 'bowls':
        return <Pile l={l} base="#f3efe6" rim="#fffdf8" inner="#e3dccd" h={5.2} />;
      case 'tubs':
        return <Tubs l={l} />;
      case 'cups':
        return <Cups l={l} />;
      case 'plates':
        return <Plates l={l} />;
      case 'stack':
        return <Tissues l={l} />;
      case 'tin':
        return <Tin l={l} fill={colour} label={word(name)} />;
      case 'jerry':
        return <Jerry l={l} label={word(name)} id={`j${uid}`} />;
      case 'bucket':
        return <Bucket l={l} fill={colour} tape="#c9d1d6" label="" id={`b${uid}`} />;
      case 'sack':
        return <Sack l={l} colour={colour} label={word(name)} />;
      case 'jar':
        return <Jar l={l} fill={colour} id={`r${uid}`} />;
      case 'podi':
        return <Jar l={l} fill={colour} id={`r${uid}`} band={{ fill: '#2f6fb0', label: word(name) }} />;
      case 'cutlery':
        return <Cutlery l={l} fork={/fork/i.test(name)} label={word(name)} />;
      case 'bags':
        return <Bags l={l} />;
      default:
        return <Pile l={l} base="#f3efe6" rim="#fffdf8" inner="#e3dccd" h={5.2} />;
    }
  })();
  return <Svg className={className}>{drawn}</Svg>;
}

// A tub in the fridge: the kind's colour, filled to `level`, with the tape of the day it was made.
export function TubArt({
  id,
  pic,
  tape,
  level,
  className,
}: {
  id: string;
  pic: string;
  tape: number;
  level: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const l = Math.max(0.08, clamp(level));
  const colour = colourOf(id, pic === 'jar' ? 'jar' : 'bucket');
  return (
    <Svg className={className}>
      {pic === 'jar' || pic === 'podi' ? (
        <Jar l={l} fill={colour} id={`t${uid}`} band={{ fill: TAPE_FILL[tape], label: TAPE_SHORT[tape] }} />
      ) : (
        <Bucket l={l} fill={colour} tape={TAPE_FILL[tape]} label={TAPE_SHORT[tape]} id={`t${uid}`} />
      )}
    </Svg>
  );
}

// Benne, the butter. Smiles unless something needs doing today.
export function Benne({ happy = true }: { happy?: boolean }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <g className="bg">
        <ellipse cx="50" cy="93" rx="30" ry="5" fill="rgba(90,55,20,.18)" />
        <path d="M18 48 Q18 30 34 28 L66 26 Q82 26 83 44 L84 78 Q84 90 70 90 L30 91 Q17 91 17 78 Z" fill="#ffe07a" />
        <path d="M18 48 Q18 30 34 28 L66 26 Q82 26 83 44 L83 50 Q60 58 18 52 Z" fill="#fff0b0" />
        <path d="M26 36 Q40 31 56 32" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" opacity=".8" />
        <circle cx="40" cy="62" r="4.2" fill="#3a2a12" />
        <circle cx="62" cy="62" r="4.2" fill="#3a2a12" />
        <circle cx="41.4" cy="60.6" r="1.4" fill="#fff" />
        <circle cx="63.4" cy="60.6" r="1.4" fill="#fff" />
        <rect className="lid" x="35" y="57" width="10" height="10" fill="#ffe07a" />
        <rect className="lid" x="57" y="57" width="10" height="10" fill="#ffe07a" />
        <path
          d={happy ? 'M34 53 L44 52 M68 53 L58 52' : 'M34 55 L44 51.5 M68 55 L58 51.5'}
          stroke="#3a2a12"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d={happy ? 'M42 74 Q51 84 60 74' : 'M44 77 Q47.5 74 51 77 Q54.5 80 58 77'}
          stroke="#3a2a12"
          strokeWidth="2.6"
          strokeLinecap="round"
          fill="none"
        />
        <ellipse cx="31" cy="71" rx="5" ry="3" fill="#ffb27a" opacity=".6" />
        <ellipse cx="71" cy="71" rx="5" ry="3" fill="#ffb27a" opacity=".6" />
      </g>
    </svg>
  );
}
