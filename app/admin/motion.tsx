'use client';
// Motion for the owner app. One rule keeps it from ever changing what a page says: React draws what
// is true, and the code here only moves the picture towards it. Nothing below holds data or decides
// what is shown.
//
// Boxes move on the browser's own animation engine (element.animate). It never writes a style onto
// an element React draws: when a move ends, is cut short, or the browser stops drawing, the element is
// simply where React put it. (The sliding tab is this file's own element and is placed by it.) (A library was tried first, Motion 15: stopped mid-move it wrote one more
// frame onto the element afterwards, which could leave a section at the wrong height.)
// Nothing moves at all on a phone set to reduce motion.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { countFrom, figureAt, readFigure } from './figure';

export const still = (): boolean =>
  typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'; // quick away, gentle arrival, no overshoot
function move(el: Element, frames: Keyframe[], ms: number, fill: FillMode = 'none'): Animation | null {
  try {
    return el.animate(frames, { duration: ms, easing: EASE, fill });
  } catch {
    return null;
  }
}
// A height as CSS wants it (without padding and borders, unless the box counts them) from one measured
// on screen (with them).
function cssHeight(el: HTMLElement, onScreen: number): string {
  const c = getComputedStyle(el);
  if (c.boxSizing === 'border-box') return `${onScreen}px`;
  const extra = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'] as const;
  return `${Math.max(0, onScreen - extra.reduce((a, k) => a + (parseFloat(c[k]) || 0), 0))}px`;
}
const CLIP = { overflow: 'hidden', clipPath: 'inset(0)' }; // nothing spills out of a box while it changes size

// A figure that counts to its new value instead of jumping: from nothing when it first appears, from
// the old figure when it changes. Give it the words React draws; put the ref on the element that
// holds only those words. React writes the real words first; this plays the frames between, and a
// timer puts the real words back within a second even if the browser has stopped drawing.
export function useCount<T extends HTMLElement>(text: string) {
  const ref = useRef<T>(null);
  const was = useRef<string | null>(null);
  const at = useRef<number | null>(null); // where a count that was cut short had got to
  useLayoutEffect(() => {
    const el = ref.current;
    const node = el?.firstChild;
    const from = was.current;
    const mid = at.current;
    was.current = text;
    at.current = null;
    if (!el || !node || node.nodeType !== 3 || el.childNodes.length !== 1) return;
    if (node.nodeValue !== text) node.nodeValue = text; // a count cut short never leaves its last frame behind
    const to = readFigure(text);
    if (!to || still()) return;
    const start = countFrom(from, to, mid);
    if (start === to.n) return;
    let live = true;
    let frame = 0;
    const t0 = performance.now();
    const end = () => {
      if (!live) return;
      live = false;
      cancelAnimationFrame(frame);
      clearTimeout(t);
      at.current = null;
      node.nodeValue = text;
    };
    const step = (now: number) => {
      if (!live) return;
      const k = Math.min(1, (now - t0) / 600);
      if (k >= 1) return end();
      const v = start + (to.n - start) * (1 - Math.pow(1 - k, 3));
      at.current = v;
      node.nodeValue = figureAt(to, v);
      frame = requestAnimationFrame(step);
    };
    node.nodeValue = figureAt(to, start);
    frame = requestAnimationFrame(step);
    const t = setTimeout(end, 1000);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      clearTimeout(t);
    };
  }, [text]);
  return ref;
}

// The white tab of a row of choices (.i-seg), sliding to whichever is chosen. Put <Glide /> first
// inside the row. At rest the chosen button wears its own white back, exactly as it always has; the
// tab exists only for the length of a slide (class `ready`), and hands back to the button when the
// slide ends, is cut short, or has not ended after 0.7 seconds.
export function Glide() {
  const ref = useRef<HTMLSpanElement>(null);
  const at = useRef<{ x: number; w: number } | null>(null);
  const turn = useRef(0);
  const place = (slide: boolean) => {
    const el = ref.current;
    const row = el?.parentElement;
    if (!el || !row) return;
    const on = row.querySelector<HTMLElement>(':scope > button.on');
    const to = on ? { x: on.offsetLeft, w: on.offsetWidth } : null;
    const was = at.current;
    // drawn again with the same choice while its slide is still running: leave the slide to finish
    if (to && was && was.x === to.x && was.w === to.w && el.classList.contains('ready')) return;
    at.current = to;
    const mine = ++turn.current;
    const rest = () => {
      if (turn.current === mine) el.classList.remove('ready');
    };
    let now = was;
    try {
      const box = el.getBoundingClientRect(); // where the tab is on screen, if it is mid-slide
      if (el.classList.contains('ready'))
        now = { x: box.left - row.getBoundingClientRect().left - row.clientLeft, w: box.width };
      for (const a of el.getAnimations()) a.cancel();
    } catch {
      // a browser without getAnimations: the slide starts from the last button instead
    }
    if (!to || !now || !slide || !was || (was.x === to.x && was.w === to.w) || still()) return rest();
    el.style.transform = `translateX(${to.x}px)`;
    el.style.width = `${to.w}px`;
    const a = move(
      el,
      [
        { transform: `translateX(${now.x}px)`, width: `${now.w}px` },
        { transform: `translateX(${to.x}px)`, width: `${to.w}px` },
      ],
      380,
    );
    if (!a) return rest();
    el.classList.add('ready');
    a.onfinish = rest;
    setTimeout(rest, 700);
  };
  useLayoutEffect(() => place(true)); // after every draw: the choice may have changed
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
    // measured from the list's own top, so the list moving down the page is not taken for its rows moving
    for (const el of root.children) next.set(el, (el as HTMLElement).offsetTop - root.offsetTop);
    if (!still())
      for (const [el, top] of next) {
        const old = tops.current.get(el);
        if (old === undefined || Math.abs(old - top) < 2) continue;
        move(el, [{ transform: `translateY(${old - top}px)` }, { transform: 'translateY(0)' }], 550);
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
  const going = useRef<Animation | null>(null);
  const watched = useRef<{ el: T; ro: ResizeObserver | null } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el !== (watched.current?.el ?? null)) {
      // the box has come onto the page, gone, or been drawn afresh: what the old one measured is not its height
      watched.current?.ro?.disconnect();
      going.current?.cancel();
      going.current = null;
      last.current = null;
      watched.current = null;
      if (el) {
        // a height change this hook did not see happen (a row opening inside, the phone turned) is
        // not one to animate later: keep the last known height up to date
        const ro =
          typeof ResizeObserver === 'undefined'
            ? null
            : new ResizeObserver(() => {
                if (going.current?.playState !== 'running') last.current = el.offsetHeight;
              });
        ro?.observe(el);
        watched.current = { el, ro };
      }
    }
    if (!el) return;
    const moving = going.current?.playState === 'running';
    const seen = el.offsetHeight; // what is on screen now, mid-move or not
    going.current?.cancel();
    going.current = null;
    const h = el.offsetHeight; // what the content asks for
    const from = moving ? seen : last.current;
    last.current = h;
    if (from === null || Math.abs(from - h) < 2 || still()) return;
    going.current = move(
      el,
      [
        { height: cssHeight(el, from), ...CLIP },
        { height: cssHeight(el, h), ...CLIP },
      ],
      450,
    );
  });
  useEffect(
    () => () => {
      watched.current?.ro?.disconnect();
      going.current?.cancel();
    },
    [],
  );
  return ref;
}

// A section that opens and closes (Fold): `open` is the truth and changes at once; `drawn` says
// whether its content is still on the page, which on closing lasts until it has finished shrinking
// (or 0.9 seconds, whichever comes first). Call `before()` in the tap, ahead of the change, so the
// closing box keeps the padding it had.
export function useUnfold(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [kept, setKept] = useState(open);
  const first = useRef(true);
  const pad = useRef('0px');
  const going = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    if (first.current) return void (first.current = false);
    const el = ref.current;
    const moving = going.current?.playState === 'running';
    const seen = el ? el.offsetHeight : 0; // mid-move or not
    going.current?.cancel();
    going.current = null;
    if (!el || still()) return setKept(open);
    if (open) {
      setKept(true);
      going.current = move(
        el,
        [
          { height: cssHeight(el, moving ? seen : 0), opacity: moving ? 0.5 : 0, ...CLIP },
          { height: cssHeight(el, el.offsetHeight), opacity: 1, ...CLIP },
        ],
        450,
      );
      // an opening that has not finished in 0.9 seconds is dropped: the section is then simply open
      const a = going.current;
      const t = setTimeout(() => a?.cancel(), 900);
      return () => clearTimeout(t);
    }
    let live = true;
    const done = () => {
      if (!live) return;
      live = false;
      clearTimeout(t);
      setKept(false);
    };
    // it holds its last frame (nothing) until React has taken the content off the page: see below
    const a = move(
      el,
      [
        { height: cssHeight(el, seen), paddingBottom: pad.current, ...CLIP },
        { height: '0px', paddingBottom: '0px', opacity: 0, ...CLIP },
      ],
      400,
      'forwards',
    );
    going.current = a;
    if (a) a.onfinish = done;
    const t = setTimeout(done, 900);
    if (!a) done();
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [open]);
  useLayoutEffect(() => {
    if (open || kept) return;
    going.current?.cancel(); // closed and off the page: the held last frame has done its job
    going.current = null;
  }, [open, kept]);
  useEffect(() => () => going.current?.cancel(), []);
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
  // one rule at a time: with an error nothing is kept, otherwise the newest answer is
  const want = drop ? null : (now ?? last);
  if (want !== last) setLast(want);
  useEffect(() => {
    if (now) return;
    const t = setTimeout(() => setLast(null), ms);
    return () => clearTimeout(t);
  }, [now, ms]);
  const shown = now ?? (still() ? null : want);
  return { shown, waiting: !now && !!shown };
}
