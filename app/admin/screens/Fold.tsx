'use client';
// A section of a report that opens and closes when its heading is tapped, so the owner keeps on
// screen only what they want to see. The choice is remembered on this phone, per section.
import { useState } from 'react';

const KEY = 'benne14.fold.';

function useFold(id: string, openAtFirst: boolean) {
  const [open, setOpen] = useState(() => {
    try {
      const v = window.localStorage.getItem(KEY + id);
      return v === null ? openAtFirst : v === '1';
    } catch {
      return openAtFirst; // no storage (private mode, blocked): it still opens and closes
    }
  });
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      window.localStorage.setItem(KEY + id, next ? '1' : '0');
    } catch {
      // not remembered, nothing else lost
    }
  };
  return [open, toggle] as const;
}

export function Fold(p: {
  id: string;
  title: React.ReactNode;
  summary?: React.ReactNode; // one short line shown beside the heading while closed
  open?: boolean; // how it starts on a phone that has never touched it
  small?: boolean; // a line inside another section, not a section of its own
  right?: React.ReactNode; // a link at the end of the heading row, shown while open
  className?: string;
  children: React.ReactNode;
}) {
  const [open, toggle] = useFold(p.id, p.open ?? true);
  const button = (
    <button
      className="fold-b"
      onClick={toggle}
      aria-expanded={open}
      aria-controls={`fold-${p.id}`}
      data-testid={`fold-${p.id}`}
    >
      <span>{p.title}</span>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
      {!open && p.summary && <small>{p.summary}</small>}
    </button>
  );
  return (
    <div className={`${p.small ? 'quiet' : 'sec'} fold ${open ? 'open' : ''} ${p.className ?? ''}`}>
      <div className={p.small ? 'quiet-h' : 'sec-h'}>
        {p.small ? <h3>{button}</h3> : <h2>{button}</h2>}
        {open && p.right}
      </div>
      <div id={`fold-${p.id}`} hidden={!open}>
        {open && p.children}
      </div>
    </div>
  );
}
