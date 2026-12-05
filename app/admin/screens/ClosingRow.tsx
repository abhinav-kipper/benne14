'use client';
// One line of the closing checklist (Closing.tsx). A person's line takes three gestures: a tap ticks
// it, a swipe to the left uncovers a red Delete, and a press held for 400 ms lifts it to be moved
// (closingLift.ts). While the finger is down the line follows it exactly; on letting go it settles
// with a short transition that the next touch can catch. The app's own two lines take none.
import { useEffect, useRef } from 'react';
import { clock, type NightLine } from '@/lib/closing';

const HOLD_MS = 400;
const SLOP = 8; // px a finger may wander before a touch is a swipe or a scroll
const OPEN = 96; // the Delete button's width
const SETTLE = 'transform 320ms cubic-bezier(0.32, 0.72, 0, 1)';
const WIDTH = 'width 320ms cubic-bezier(0.32, 0.72, 0, 1)';

export const Tick = ({ on, pop }: { on: boolean; pop?: boolean }) => (
  <span className={`ck-tk ${on ? 'on' : ''} ${pop ? 'pop' : ''}`} aria-hidden="true">
    {on && (
      <svg viewBox="0 0 14 14">
        <path
          d="M2.5 7.5l3 3 6-7"
          fill="none"
          stroke="#14120f"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )}
  </span>
);

// The text of a line: its name, and under it who ticked it and when (or what the app saw).
export const Words = ({ l }: { l: NightLine }) => (
  <span className="ck-t">
    {l.name}
    {l.note ? <small>{l.note}</small> : l.done && l.by && l.at ? <small>{`${l.by} · ${clock(l.at)}`}</small> : null}
  </span>
);

// The app's own lines: ticked by what it sees. "Today's costs added" has a button to add them, and
// one to mark the night's day "nothing bought" (Money's quiet day).
export function AutoRow(p: { l: NightLine; add?: () => void; none?: () => void; busy?: boolean }) {
  const l = p.l;
  return (
    <div className="ck-sw" data-testid={`closing-${l.id}`}>
      <div className={`ck-row auto ${l.done ? 'done' : ''}`} role="checkbox" aria-checked={l.done} aria-readonly>
        <Tick on={l.done} />
        <Words l={l} />
        {p.add && !l.done && (
          <span className="ck-two">
            <button className="ck-go" onClick={p.add} disabled={p.busy} data-testid="closing-add-costs">
              Add
            </button>
            {p.none && (
              <button className="ck-go plain" onClick={p.none} disabled={p.busy} data-testid="closing-nothing-bought">
                Nothing bought
              </button>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

type Mode = 'idle' | 'maybe' | 'swipe' | 'lift' | 'scroll';
export interface Lifted {
  move: (y: number) => void;
  drop: () => void;
  cancel: () => void; // the touch was taken away (a call came in): back where it was, nothing saved
}

export function LineRow(p: {
  l: NightLine;
  pop: boolean; // just ticked here: the tick pops
  open: boolean; // swiped open, showing Delete
  leaving: boolean; // deleted: the line folds away
  setOpen: (on: boolean) => void;
  tick: () => void;
  askDelete: () => void;
  lift: (y: number) => Lifted | null;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const del = useRef<HTMLButtonElement>(null);
  const cb = useRef(p);
  cb.current = p;
  const g = useRef({
    mode: 'idle' as Mode,
    id: -1,
    x0: 0,
    y0: 0,
    x: 0, // where the line sits now (0 closed, −OPEN open)
    base: 0, // where it sat when the finger landed
    hist: [] as { x: number; t: number }[],
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
    lifted: null as Lifted | null,
    eat: false, // the click that follows a swipe or a move is not a tap
    touch: false, // this touch is a finger's (touch events), not the mouse's (pointer events)
  });

  // move the line sideways: at once while the finger is down, with a transition after
  const slide = (x: number, animate: boolean) => {
    const s = g.current;
    s.x = x;
    const r = row.current!,
      d = del.current!;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    r.style.transition = animate && !calm ? SETTLE : 'none';
    d.style.transition = animate && !calm ? WIDTH : 'none';
    r.style.transform = x ? `translateX(${x}px)` : '';
    d.style.width = `${Math.max(0, -x)}px`;
  };

  // closed by the page (another line opened, Keep in the sheet, a tap elsewhere)
  useEffect(() => {
    if (!p.open && g.current.x !== 0 && g.current.mode !== 'swipe') slide(0, true);
    if (p.open && g.current.x === 0) slide(-OPEN, true);
  }, [p.open]);

  // deleted: fold the line away (the page takes it out of the list once this is done)
  useEffect(() => {
    const w = wrap.current;
    if (!p.leaving || !w) return;
    w.style.height = `${w.offsetHeight}px`;
    w.classList.add('going');
    requestAnimationFrame(() => (w.style.height = '0px'));
  }, [p.leaving]);

  const unpress = () => row.current?.classList.remove('press');
  // A finger or the mouse lands at (x, y). `capture` keeps a mouse's later moves coming to this line;
  // a finger's touch events come to it anyway, wherever the finger goes.
  const start = (id: number, x: number, y: number, t: number, capture?: () => void) => {
    const s = g.current;
    s.mode = 'maybe';
    s.id = id;
    s.x0 = x;
    s.y0 = y;
    s.base = s.x;
    s.hist = [{ x: s.x, t }];
    s.eat = false;
    row.current!.classList.add('press'); // felt the moment the finger lands
    clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      if (s.mode !== 'maybe') return;
      unpress();
      if (s.x !== 0) slide(0, true);
      const lifted = cb.current.lift(s.y0);
      if (!lifted) return;
      s.mode = 'lift';
      s.lifted = lifted;
      s.eat = true;
      try {
        capture?.();
      } catch {
        // the pointer is already gone: the up that follows ends it
      }
      navigator.vibrate?.(8);
    }, HOLD_MS);
  };
  const moved = (x: number, y: number, t: number, capture?: () => void) => {
    const s = g.current;
    const dx = x - s.x0,
      dy = y - s.y0;
    if (s.mode === 'maybe') {
      if (Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy) * 1.2) {
        s.mode = 'swipe';
        s.eat = true;
        clearTimeout(s.timer);
        unpress();
        try {
          capture?.();
        } catch {
          // gone already
        }
        cb.current.setOpen(true); // closes any other open line
      } else if (Math.abs(dy) > SLOP) {
        s.mode = 'scroll';
        clearTimeout(s.timer);
        unpress();
      }
    }
    if (s.mode === 'swipe') {
      let nx = s.base + dx;
      if (nx > 0) nx = nx * 0.2; // nothing to the right: it resists
      slide(nx, false);
      s.hist.push({ x: nx, t });
      if (s.hist.length > 6) s.hist.shift();
    } else if (s.mode === 'lift') s.lifted?.move(y);
  };
  const ended = (cancelled: boolean) => {
    const s = g.current;
    clearTimeout(s.timer);
    unpress();
    const was = s.mode;
    s.mode = 'idle';
    s.id = -1;
    if (was === 'lift') {
      if (cancelled) s.lifted?.cancel();
      else s.lifted?.drop();
      s.lifted = null;
    } else if (was === 'swipe') {
      const a = s.hist[0],
        b = s.hist[s.hist.length - 1];
      const v = b.t > a.t ? (b.x - a.x) / (b.t - a.t) : 0; // px a ms; negative is leftwards
      const width = row.current!.offsetWidth;
      if (cancelled) {
        slide(0, true);
        cb.current.setOpen(false);
      } else if (s.x < -width / 2) {
        slide(-OPEN, true);
        cb.current.askDelete();
      } else if (s.x < -OPEN / 2 || v < -0.4) {
        slide(-OPEN, true);
        cb.current.setOpen(true);
      } else {
        slide(0, true);
        cb.current.setOpen(false);
      }
    }
  };

  // A finger is followed by its touch events, not pointer events: an iPhone takes a pointer away
  // (pointercancel, then silence) the moment it thinks the page might scroll, but a touch's events keep
  // coming to the line it landed on until the finger lifts. Only a non-passive touchmove can stop the
  // page scrolling under a sideways swipe or a lifted line, and an iPhone only obeys one that was
  // listening before the finger landed, so these are put on once.
  useEffect(() => {
    const r = row.current;
    if (!r) return;
    const mine = (e: TouchEvent) => [...e.changedTouches].find((t) => t.identifier === g.current.id);
    const ts = (e: TouchEvent) => {
      const s = g.current;
      if (s.mode !== 'idle') {
        // a second finger: whatever was going on is called off
        if (s.touch) ended(true);
        return;
      }
      if (e.touches.length !== 1) return;
      const t = e.changedTouches[0];
      s.touch = true;
      start(t.identifier, t.clientX, t.clientY, e.timeStamp);
    };
    const tm = (e: TouchEvent) => {
      const s = g.current;
      const t = s.touch ? mine(e) : undefined;
      if (!t) return;
      moved(t.clientX, t.clientY, e.timeStamp);
      if ((s.mode === 'swipe' || s.mode === 'lift') && e.cancelable) e.preventDefault();
    };
    const te = (e: TouchEvent) => {
      const s = g.current;
      if (!s.touch || !mine(e)) return;
      // a swipe or a move ends here: no tap is made of it. The browser usually sends no click
      // after it, so the flag that would eat one is put down again shortly
      const acted = s.mode === 'swipe' || s.mode === 'lift';
      ended(e.type === 'touchcancel');
      s.touch = false;
      if (acted) {
        if (e.cancelable) e.preventDefault();
        setTimeout(() => (s.eat = false), 350);
      }
    };
    r.addEventListener('touchstart', ts, { passive: true });
    r.addEventListener('touchmove', tm, { passive: false });
    r.addEventListener('touchend', te, { passive: false });
    r.addEventListener('touchcancel', te);
    return () => {
      r.removeEventListener('touchstart', ts);
      r.removeEventListener('touchmove', tm);
      r.removeEventListener('touchend', te);
      r.removeEventListener('touchcancel', te);
    };
    // start, moved and ended read only refs: the first ones made are as good as the latest
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the mouse (and a pen): pointer events, held to this line while a button is down
  const down = (e: React.PointerEvent) => {
    const s = g.current;
    if (e.pointerType === 'touch' || s.mode !== 'idle' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const id = e.pointerId;
    s.touch = false;
    start(id, e.clientX, e.clientY, e.timeStamp, () => row.current!.setPointerCapture(id));
  };
  const move = (e: React.PointerEvent) => {
    const s = g.current;
    if (s.touch || e.pointerId !== s.id) return;
    const id = e.pointerId;
    moved(e.clientX, e.clientY, e.timeStamp, () => row.current!.setPointerCapture(id));
  };
  const up = (e: React.PointerEvent) => {
    const s = g.current;
    if (s.touch || e.pointerId !== s.id) return;
    ended(e.type === 'pointercancel');
  };
  const click = () => {
    const s = g.current;
    if (s.eat) {
      s.eat = false;
      return;
    }
    if (s.x !== 0) {
      slide(0, true);
      cb.current.setOpen(false);
      return;
    }
    cb.current.tick();
  };

  const l = p.l;
  return (
    <div className="ck-sw" ref={wrap} data-id={l.id} data-grp={l.grp} data-testid={`closing-${l.id}`}>
      <button
        className="ck-del"
        ref={del}
        tabIndex={p.open ? 0 : -1}
        aria-hidden={!p.open}
        onClick={() => cb.current.askDelete()}
        data-testid={`closing-delete-${l.id}`}
      >
        Delete
      </button>
      <div
        ref={row}
        className={`ck-row ${l.done ? 'done' : ''}`}
        role="checkbox"
        aria-checked={l.done}
        tabIndex={0}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClick={click}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            cb.current.tick();
          }
        }}
      >
        <Tick on={l.done} pop={p.pop} />
        <Words l={l} />
      </div>
    </div>
  );
}
