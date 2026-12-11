'use client';
// Motion for the owner app (the library is Motion, motion.dev). One rule keeps it from ever changing
// what a page says: React draws what is true, and the code here only moves the picture towards it.
// Nothing below holds data or decides what is shown. Each piece does nothing at all on a phone set to
// reduce motion, and if the library throws, the page is already showing the right thing.
import { animate } from 'motion';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { countFrom, figureAt, readFigure } from './figure';

export const still = (): boolean =>
  typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const SPRING = { type: 'spring' as const, bounce: 0, duration: 0.5 };
const EASE: [number, number, number, number] = [0.2, 0.7, 0.2, 1];
type Going = { stop: () => void; then: (f: () => void) => unknown };
function run(f: () => Going): Going | null {
  try {
    return f();
  } catch {
    return null;
  }
}

// However a move ends, `done` runs once: when it finishes, or after `ms` if the browser never got
// round to it (a frozen tab, a webview that stopped drawing). A page is never left part-way.
function settle(going: Going | null, ms: number, done: () => void): () => void {
  let over = false;
  const once = () => {
    if (over) return;
    over = true;
    clearTimeout(t);
    done();
  };
  const t = setTimeout(() => {
    going?.stop();
    once();
  }, ms);
  if (going) going.then(once);
  else once();
  return () => {
    over = true;
    clearTimeout(t);
    going?.stop();
  };
}

// A figure that counts to its new value instead of jumping: from nothing when it first appears, from
// the old figure when it changes. Give it the words React draws; put the ref on the element that
// holds only those words. React still writes the real words first; this then plays the frames between.
export function useCount<T extends HTMLElement>(text: string) {
  const ref = useRef<T>(null);
  const was = useRef<string | null>(null);
  const at = useRef<number | null>(null); // where a count that was cut short had got to
  useLayoutEffect(() => {
    const el = ref.current;
    const node = el?.firstChild;
    const from = was.current;
    was.current = text;
    if (!el || !node || node.nodeType !== 3 || el.childNodes.length !== 1) return;
    if (node.nodeValue !== text) node.nodeValue = text; // a count cut short never leaves its last frame behind
    const to = readFigure(text);
    if (!to || still()) return void (at.current = null);
    const start = at.current ?? countFrom(from, to);
    if (start === to.n) return void (at.current = null);
    let live = true;
    node.nodeValue = figureAt(to, start);
    const going = run(() =>
      animate(start, to.n, {
        duration: 0.6,
        ease: EASE,
        onUpdate: (v) => {
          if (!live) return;
          at.current = v;
          node.nodeValue = figureAt(to, v);
        },
        onComplete: () => {
          if (!live) return;
          at.current = null;
          node.nodeValue = text;
        },
      }),
    );
    // the real words are back on screen within a second whatever happens to the frames
    const t = setTimeout(() => {
      if (!live) return;
      going?.stop();
      at.current = null;
      node.nodeValue = text;
    }, 1000);
    if (!going) node.nodeValue = text;
    return () => {
      live = false;
      clearTimeout(t);
      going?.stop();
    };
  }, [text]);
  return ref;
}

// The white tab of a row of choices (.i-seg), sliding to whichever is chosen. Put <Glide /> first
// inside the row. Until it has found its place the chosen button keeps its own white back, as before.
export function Glide() {
  const ref = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  const check = useRef<ReturnType<typeof setTimeout>>(undefined);
  const place = (slide: boolean) => {
    const el = ref.current;
    const on = el?.parentElement?.querySelector<HTMLElement>(':scope > button.on');
    if (!el) return;
    const ok =
      !!on &&
      !!run(() =>
        animate(
          el,
          { x: on.offsetLeft, width: on.offsetWidth },
          slide && placed.current && !still() ? { ...SPRING, duration: 0.4 } : { duration: 0 },
        ),
      );
    el.classList.toggle('ready', ok);
    placed.current = ok;
    // a tab that did not arrive must not mark the wrong choice: hand the mark back to the button itself
    clearTimeout(check.current);
    if (ok)
      check.current = setTimeout(() => {
        const now = ref.current?.parentElement?.querySelector<HTMLElement>(':scope > button.on');
        const there = now && Math.abs(now.getBoundingClientRect().left - el.getBoundingClientRect().left) < 3;
        if (there) return;
        el.classList.remove('ready');
        placed.current = false;
      }, 900);
  };
  useLayoutEffect(() => place(true)); // after every draw: the choice, or a label's width, may have changed
  useEffect(() => {
    const again = () => place(false);
    window.addEventListener('resize', again);
    return () => {
      window.removeEventListener('resize', again);
      clearTimeout(check.current);
    };
  }, []);
  return <span className="i-glide" aria-hidden="true" ref={ref} />;
}

// A list whose rows change order (dishes by what sold): a row that moved slides to its new place.
// Put the ref on the element whose children are the rows, and key the rows by what they are.
export function useFlip<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const tops = useRef(new Map<Element, number>());
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const next = new Map<Element, number>();
    for (const el of root.children) next.set(el, (el as HTMLElement).offsetTop);
    if (!still())
      for (const [el, top] of next) {
        const old = tops.current.get(el);
        if (old === undefined || Math.abs(old - top) < 2) continue;
        const going = run(() => animate(el, { y: [old - top, 0] }, { ...SPRING, duration: 0.55 }));
        settle(going, 900, () => ((el as HTMLElement).style.transform = ''));
      }
    tops.current = next;
  });
  return ref;
}

// A box whose content changes height (the week's chart coming and going): the box grows or shrinks
// to fit instead of jumping, so the page below slides.
export function useEaseHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const last = useRef<number | null>(null);
  const going = useRef<Going | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const seen = el.offsetHeight; // what is on screen now, mid-move or not
    const moving = going.current;
    moving?.stop();
    going.current = null;
    el.style.height = el.style.overflow = '';
    const h = el.offsetHeight; // what the content asks for
    const from = moving ? seen : last.current;
    last.current = h;
    if (from === null || Math.abs(from - h) < 2 || still()) return;
    el.style.overflow = 'hidden';
    const g = run(() => animate(el, { height: [from, h] }, { ...SPRING, duration: 0.45 }));
    going.current = g;
    settle(g, 900, () => {
      if (going.current !== g) return;
      going.current = null;
      el.style.height = el.style.overflow = '';
    });
  });
  useEffect(() => () => going.current?.stop(), []);
  return ref;
}

// A section that opens and closes (Fold): `open` is the truth and changes at once; `drawn` says
// whether its content is still on the page, which on closing lasts until it has finished shrinking.
// Call `before()` in the tap, ahead of the change, so the closing box keeps the padding it had.
export function useUnfold(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState(open);
  const first = useRef(true);
  const pad = useRef('');
  useLayoutEffect(() => {
    const el = ref.current;
    if (first.current) return void (first.current = false);
    if (!el || still()) return setKept(open);
    const clear = () => (el.style.height = el.style.overflow = el.style.opacity = el.style.paddingBottom = '');
    let live = true;
    let stop: () => void;
    if (open) {
      const from = parseFloat(el.style.height) || 0; // reopened while still closing: carry on from there
      clear();
      setKept(true);
      const h = el.offsetHeight;
      el.style.overflow = 'hidden';
      const going = run(() =>
        animate(el, { height: [from, h], opacity: [from ? 0.5 : 0, 1] }, { ...SPRING, duration: 0.45 }),
      );
      stop = settle(going, 900, () => live && clear());
    } else {
      const from = el.offsetHeight;
      el.style.overflow = 'hidden';
      el.style.paddingBottom = pad.current;
      const going = run(() => animate(el, { height: [from, 0], opacity: 0 }, { ...SPRING, duration: 0.4 }));
      stop = settle(going, 900, () => {
        if (!live) return;
        clear();
        setKept(false);
      });
    }
    return () => {
      live = false;
      stop();
    };
  }, [open]);
  const before = () => {
    if (ref.current) pad.current = getComputedStyle(ref.current).paddingBottom;
  };
  return { ref, drawn: open || kept, before };
}

// The last answer, kept on screen (greyed by the page) while the next one is on its way, so figures
// can count from old to new instead of the page going blank between. Never for long: after `ms`
// without an answer, or on any error, it lets go and the page says it is loading, as it always did.
export function useHeld<T>(now: T | null, drop: boolean, ms = 2500): { shown: T | null; waiting: boolean } {
  const [last, setLast] = useState<T | null>(null);
  if (now && last !== now) setLast(now);
  if (drop && last) setLast(null);
  useEffect(() => {
    if (now) return;
    const t = setTimeout(() => setLast(null), ms);
    return () => clearTimeout(t);
  }, [now, ms]);
  const shown = now ?? (still() ? null : last);
  return { shown, waiting: !now && !!shown };
}
