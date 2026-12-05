'use client';
// Pieces of the closing checklist (Closing.tsx): the top of the page, the "+ Add to Kitchen" box,
// Deleted lines, the two small sheets (who is ticking, and taking a line off the list) and the
// paper that falls when all is done.
import { useEffect, useRef, useState } from 'react';
import { clock, GROUP_NAME, MAX_BY, MAX_NAME, type Group, type Line, type Night } from '@/lib/closing';
import { Grab } from './Grab';
import { dayLabel, hourLabel } from './shared';

// The back arrow, the page's name, the big number of lines done and the bar under it.
export function Hero({ n, complete, back }: { n: Night | undefined; complete: boolean; back: () => void }) {
  return (
    <>
      <header className="ck-top">
        <button className="ck-back" onClick={back} aria-label="Back to Today" data-testid="closing-back">
          <svg width="11" height="19" viewBox="0 0 11 19" aria-hidden="true">
            <path
              d="M9.5 1.5l-8 8 8 8"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <h1>Closing</h1>
      </header>

      {n && (
        <>
          <div className="ck-hero">
            <b data-testid="closing-done">{n.done}</b>
            <div>
              <strong data-testid="closing-of">of {n.total} done</strong>
              {dayLabel(n.day).replace(',', '')} ·{' '}
              {complete && n.finishedAt ? `finished ${clock(n.finishedAt)}` : `closes ${hourLabel(n.closesAt)}`}
            </div>
          </div>
          <div className="ck-bar" aria-hidden="true">
            {n.lines.map((l, i) => (
              <i key={l.id} className={i < n.done ? 'on' : ''} />
            ))}
          </div>
        </>
      )}
    </>
  );
}

// "Deleted lines" at the very bottom: a tap shows them, each with Put back.
export function DeletedLines({ lines, putBack }: { lines: Line[]; putBack: (id: string) => void }) {
  const [show, setShow] = useState(false);
  if (lines.length === 0) return null;
  return (
    <>
      <button className="ck-quiet" onClick={() => setShow((s) => !s)} data-testid="closing-deleted">
        Deleted lines
      </button>
      {show && (
        <div className="ck-card">
          {lines.map((l) => (
            <div className="ck-sw" key={l.id}>
              <div className="ck-row auto">
                <span className="ck-t">
                  {l.name}
                  <small>{GROUP_NAME[l.grp]}</small>
                </span>
                <button className="ck-pill" onClick={() => putBack(l.id)} data-testid={`closing-put-back-${l.id}`}>
                  Put back
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// "+ Add to Kitchen": a tap turns it into a box in place, with an Add button. Enter adds too.
export function AddLine(p: {
  grp: Group;
  on: boolean;
  setOn: (on: boolean) => void;
  taken: (name: string) => boolean;
  add: (name: string) => Promise<boolean>;
  error: (e: string | null) => void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (p.on) box.current?.focus();
  }, [p.on]);
  const go = async () => {
    const n = name.replace(/\s+/g, ' ').trim();
    if (!n || busy) return;
    if (p.taken(n)) return p.error('That is already on the list.');
    setBusy(true);
    const ok = await p.add(n);
    setBusy(false);
    if (ok) {
      setName('');
      box.current?.focus(); // ready for the next one
    }
  };
  if (!p.on)
    return (
      <button className="ck-new" data-grp={p.grp} onClick={() => p.setOn(true)} data-testid={`closing-new-${p.grp}`}>
        <span className="ck-pl">+</span>Add to {GROUP_NAME[p.grp]}
      </button>
    );
  return (
    <div className="ck-new" data-grp={p.grp}>
      <span className="ck-pl">+</span>
      <input
        ref={box}
        value={name}
        maxLength={MAX_NAME}
        enterKeyHint="done"
        placeholder={`A new line for ${GROUP_NAME[p.grp]}`}
        aria-label={`A new line for ${GROUP_NAME[p.grp]}`}
        onChange={(e) => {
          setName(e.target.value);
          p.error(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') go();
          if (e.key === 'Escape') p.setOn(false);
        }}
        onBlur={(e) => {
          // left empty: back to "+ Add to …" (but not when the finger went to the Add button)
          if (!name.trim() && !(e.relatedTarget as HTMLElement | null)?.closest?.('.ck-new')) p.setOn(false);
        }}
        data-testid={`closing-name-${p.grp}`}
      />
      <button className="ck-go" onClick={go} disabled={busy || !name.trim()} data-testid={`closing-save-${p.grp}`}>
        Add
      </button>
    </div>
  );
}

// "Who is ticking?": asked once on a phone (and again from "Ticking as … · change").
// `suggest` fills the box (this phone's name, or the one it uses in Money), to keep with OK or change.
export function WhoSheet(p: {
  names: string[];
  suggest?: string | null;
  pick: (name: string) => void;
  close: () => void;
}) {
  const [name, setName] = useState(p.suggest ?? '');
  const n = name.replace(/\s+/g, ' ').trim();
  return (
    <>
      <div className="ck-scrim" onClick={p.close} />
      <div className="ck-sheet" role="dialog" aria-label="Who is ticking?" data-testid="closing-who">
        <Grab close={p.close} />
        <h3>Who is ticking?</h3>
        <p>Your name goes beside the lines you tick. This phone remembers it.</p>
        {p.names.length > 0 && (
          <div className="ck-names">
            {p.names.map((x) => (
              <button key={x} onClick={() => p.pick(x)}>
                {x}
              </button>
            ))}
          </div>
        )}
        <form
          className="ck-who"
          onSubmit={(e) => {
            e.preventDefault();
            if (n) p.pick(n);
          }}
        >
          <input
            value={name}
            maxLength={MAX_BY}
            placeholder="Your name"
            aria-label="Your name"
            onChange={(e) => setName(e.target.value)}
            data-testid="closing-who-name"
          />
          <button className="ck-go" type="submit" disabled={!n} data-testid="closing-who-ok">
            OK
          </button>
        </form>
      </div>
    </>
  );
}

// "Take it off the list?": asked once, and it goes from every night's list.
export function DeleteSheet(p: { name: string; yes: () => void; close: () => void }) {
  return (
    <>
      <div className="ck-scrim" onClick={p.close} />
      <div className="ck-sheet" role="dialog" aria-label="Delete this line" data-testid="closing-ask-delete">
        <Grab close={p.close} />
        <h3>Take ‘{p.name}’ off the list?</h3>
        <p>It goes from every night’s list. You can put it back from Deleted lines.</p>
        <div className="ck-acts">
          <button onClick={p.close} data-testid="closing-keep">
            Keep
          </button>
          <button className="red" onClick={p.yes} data-testid="closing-delete-yes">
            Delete
          </button>
        </div>
      </div>
    </>
  );
}

// A short burst of paper from the top when the night's list is complete. Drawn on a canvas for
// about two seconds, then gone. Not drawn at all when the phone asks for less motion.
const COLOURS = ['#f2c230', '#4caf78', '#f3ecdc', '#e8743b', '#7fb4e6'];
export function Confetti({ done }: { done: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const end = useRef(done);
  end.current = done;
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      end.current();
      return;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.offsetWidth,
      h = c.offsetHeight;
    c.width = w * dpr;
    c.height = h * dpr;
    ctx.scale(dpr, dpr);
    const bits = Array.from({ length: 90 }, () => ({
      x: w / 2 + (Math.random() - 0.5) * w * 0.3,
      y: h * 0.18,
      vx: (Math.random() - 0.5) * 9,
      vy: -4 - Math.random() * 7,
      r: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      s: 6 + Math.random() * 6,
      c: COLOURS[Math.floor(Math.random() * COLOURS.length)],
    }));
    const start = performance.now();
    let frame = 0;
    const draw = (t: number) => {
      const age = t - start;
      ctx.clearRect(0, 0, w, h);
      ctx.globalAlpha = Math.max(0, Math.min(1, (2200 - age) / 500));
      for (const b of bits) {
        b.vy += 0.25;
        b.vx *= 0.985;
        b.x += b.vx;
        b.y += b.vy;
        b.r += b.vr;
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.r);
        ctx.fillStyle = b.c;
        ctx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2);
        ctx.restore();
      }
      if (age < 2200) frame = requestAnimationFrame(draw);
      else end.current();
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas className="ck-confetti" ref={ref} aria-hidden="true" data-testid="closing-confetti" />;
}
