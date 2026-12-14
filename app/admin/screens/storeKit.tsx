'use client';
// Pieces the Store and Fridge pages share (Store.tsx): a sheet that comes up from the bottom, the
// toast, a key for each change, and how a thing on a shelf reads (its look and its label).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Say, ThingView } from '@/lib/shelf';
import { Grab } from './Grab';
import { dialFigure, dialMax } from './dial';

// a fresh key for one change; a retry of the same change sends the same key again
export const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '')
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 12);

// who is doing it: the name this phone uses in Closing, if it has one
export const byName = () => {
  try {
    return localStorage.getItem('benne14.closingName') || undefined;
  } catch {
    return undefined;
  }
};

export const NO_NET = 'Not saved: no internet.';

// A sheet: comes up on the iOS curve, goes back down the same way. `close` slides it away first;
// pulling it down (Grab) or Android's Back closes it at once, as it has already gone.
export function Sheet(p: {
  close: () => void;
  label: string;
  over?: boolean; // on top of the count deck or another sheet
  testid?: string;
  cls?: string; // more classes on the sheet
  children: (shut: () => void) => ReactNode;
}) {
  const [up, setUp] = useState(false);
  const leaving = useRef(false);
  const closeRef = useRef(p.close);
  closeRef.current = p.close;
  useEffect(() => {
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setUp(true)));
    return () => cancelAnimationFrame(r);
  }, []);
  const shut = () => {
    if (leaving.current) return;
    leaving.current = true;
    setUp(false);
    setTimeout(() => closeRef.current(), 420);
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && shut();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  return (
    <>
      <div
        className="scrim anim"
        style={{ opacity: up ? 0.38 : 0, pointerEvents: 'auto', zIndex: p.over ? 14 : undefined }}
        onClick={shut}
      />
      <div
        className={'st-sheet anim' + (p.cls ? ' ' + p.cls : '')}
        role="dialog"
        aria-modal="true"
        aria-label={p.label}
        data-testid={p.testid}
        style={{
          visibility: 'visible',
          transform: up ? 'translate(-50%, 0)' : 'translate(-50%, 110%)',
          zIndex: p.over ? 15 : undefined,
        }}
      >
        <Grab close={() => closeRef.current()} />
        <div className="body">{p.children(shut)}</div>
      </div>
    </>
  );
}

export interface ToastMsg {
  text: string;
  undo?: () => void;
}
export function Toast({ msg }: { msg: ToastMsg | null }) {
  return (
    <div className={'toast' + (msg ? ' on' : '')} role="status" aria-live="polite">
      {msg?.text}
      {msg?.undo && (
        <button type="button" className="undo" onClick={msg.undo}>
          Undo
        </button>
      )}
    </div>
  );
}

// The largest figure a thing has had lately: how full its picture is drawn against.
export const topOf = (t: ThingView) => Math.max(t.n ?? 0, ...t.recent.map((r) => r.qty), 0);
export const levelOf = (t: ThingView) => {
  if (t.n === null) return 0.5;
  const top = topOf(t);
  return top ? t.n / (top * 1.1) : 0;
};
export const maxOf = (t: ThingView) => dialMax(topOf(t), t.step);
// how full a thing's picture is beside its dial: the same scale as the ruler, so they move together
export const fillOf = (t: ThingView, n: number) => Math.min(1, Math.max(0, n) / maxOf(t));

export type Look = 'new' | 'learn' | 'unsure' | 'today' | 'soon' | 'ok';
export function lookOf(t: ThingView, counted: boolean): Look {
  if (!counted || t.n === null) return 'new';
  if (t.guess) return 'unsure';
  if (t.perDay === null) return 'learn';
  if (t.daysLeft === null) return 'ok';
  return t.daysLeft <= 2 ? 'today' : t.daysLeft <= 5 ? 'soon' : 'ok';
}
// the label under a thing: [figure, word]
export function labelOf(t: ThingView, look: Look): [string, string] {
  if (look === 'new') return ['', 'count'];
  if (look === 'unsure') return ['?', 'count'];
  if (look === 'learn') {
    const f = dialFigure(t.n ?? 0, t.unit);
    return [f.n, f.u || 'left'];
  }
  const d = t.daysLeft;
  if (d === null) return ['', 'plenty'];
  if (d < 1) return ['0', 'today'];
  if (d < 14) return [String(d), d === 1 ? 'day' : 'days'];
  if (d < 30) return [String(Math.round(d / 7)), 'wks'];
  const m = Math.round(d / 30);
  return [String(m), m === 1 ? 'month' : 'months'];
}

export const Tick = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="3"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M4 12.5l5 5L20 6.5" />
  </svg>
);
export const Chevron = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M9 5l7 7-7 7" />
  </svg>
);
export const AddPic = ({ cold }: { cold?: boolean }) => (
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <rect
      x="22"
      y="30"
      width="56"
      height="60"
      rx="12"
      fill="none"
      stroke={cold ? '#a9bcc6' : '#b9ab92'}
      strokeWidth="2.4"
      strokeDasharray="6 5"
    />
    <path d="M50 46 V74 M36 60 H64" stroke={cold ? '#7c919c' : '#9c8f78'} strokeWidth="5" strokeLinecap="round" />
  </svg>
);

// What Benne says, with the setup's progress as dots while a room is being filled.
export function Bubble(p: { say: Say; done: number; of: number; setup: boolean; id: string }) {
  return (
    <div className="bub" aria-live="polite" data-testid={p.id}>
      <b>{p.say.lead}</b> {p.say.rest}
      {p.say.small && <small>{p.say.small}</small>}
      {p.setup && (
        <div className="dots">
          {Array.from({ length: p.of }, (_, i) => (
            <i key={i} className={i < p.done ? 'on' : ''} />
          ))}
        </div>
      )}
    </div>
  );
}

export function BackButton({ back }: { back: () => void }) {
  return (
    <button className="stback" type="button" aria-label="Back to Today" onClick={back}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </button>
  );
}
