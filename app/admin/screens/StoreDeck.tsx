'use client';
// The count deck (Store.tsx): one card per thing, full screen. Up or down on the picture fixes the
// figure; swipe right (or the right button) says it is right, left skips it. The same deck fills a
// shelf the first time (right saves, left says the shop does not keep it), does the weekly count,
// sets up a fridge shelf (the day tapes, then its tubs) and the night check (one card per tub).
import { useEffect, useRef, useState } from 'react';
import { dateWords, WEEKDAYS, weekdayOf, type ShelfView, type ThingView, type TubView } from '@/lib/shelf';
import { dialFigure } from './dial';
import { Art, Benne, TubArt } from './StoreArt';
import { TAPE_FILL, TAPE_SHORT } from './StoreDraw';
import { Dial } from './StoreDial';
import { fillOf, maxOf } from './storeKit';

export type Card =
  { kind: 'thing'; t: ThingView } | { kind: 'tape' } | { kind: 'more' } | { kind: 'tub'; u: TubView; t: ThingView };
export type Mode = 'setup' | 'weekly' | 'night';

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const buzz = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // no buzz on this phone
  }
};
const startOf = (c: Card) => (c.kind === 'thing' ? (c.t.n ?? 0) : c.kind === 'tub' ? c.u.qty : 0);
const words = (v: number, c: Card) => {
  const unit = c.kind === 'thing' || c.kind === 'tub' ? c.t.unit : 'pc';
  const f = dialFigure(v, unit);
  return f.u ? `${f.n} ${f.u}` : f.n;
};

export function Deck(p: {
  mode: Mode;
  shelf: ShelfView | null; // the shelf being filled
  cards: Card[];
  tubsHere: number; // tubs on the fridge shelf being set up, as saved
  close: () => void;
  count: (t: ThingView, qty: number) => void;
  hide: (t: ThingView) => void;
  addThing: () => Promise<ThingView | null>;
  addTub: () => void;
  done: (s: ShelfView) => void;
  night: (list: { tub: string; qty: number | null }[]) => void;
}) {
  const [queue, setQueue] = useState(p.cards);
  const [i, setI] = useState(0);
  const [vals, setVals] = useState<number[]>(() => p.cards.map(startOf));
  const [over, setOver] = useState<{ n: number; s: number; fixed: number } | null>(null);
  const started = useRef(Date.now());
  const fixed = useRef(0);
  const night = useRef<{ tub: string; qty: number | null }[]>([]);
  const top = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const gone = useRef(false);
  const c = queue[i];
  const setup = p.mode === 'setup';
  const fridge = p.shelf?.area === 'fridge';

  const finish = () => {
    if (p.mode === 'night') {
      p.night(night.current);
      p.close();
    } else if (setup && p.shelf) {
      p.done(p.shelf);
      p.close();
    } else {
      setOver({
        n: queue.length,
        s: Math.max(1, Math.round((Date.now() - started.current) / 1000)),
        fixed: fixed.current,
      });
      buzz(20);
    }
  };
  const act = (dir: 1 | -1) => {
    const v = vals[i];
    if (c.kind === 'thing') {
      if (setup) {
        if (dir > 0) p.count(c.t, v);
        else p.hide(c.t);
      } else if (dir > 0) {
        if (v !== startOf(c)) fixed.current++;
        p.count(c.t, v);
      }
    } else if (c.kind === 'tub') night.current.push({ tub: c.u.id, qty: dir > 0 ? v : null });
    if (c.kind === 'more' && dir > 0) return finish();
    if (i + 1 >= queue.length) finish();
    else setI(i + 1);
  };
  // the top card flies off to the side it was swiped to, at the speed it was let go
  const fly = (dir: 1 | -1, speed = 1.6) => {
    const el = top.current;
    if (!el || gone.current || !c) return;
    if (c.kind === 'more' && dir < 0) return;
    gone.current = true;
    const w = window.innerWidth;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ms = calm ? 0 : clamp((w * 1.2) / Math.max(Math.abs(speed), 1.2), 180, 380);
    el.style.transition = `transform ${ms}ms cubic-bezier(.2,.6,.3,1)`;
    el.style.transform = `translateX(${dir * w * 1.3}px) rotate(${dir * 24}deg)`;
    const stamp = el.querySelector<HTMLElement>(dir > 0 ? '.stamp.ok' : '.stamp.skip');
    if (stamp) stamp.style.opacity = '1';
    const b = back.current;
    if (b) {
      b.style.transition = 'transform .3s var(--sheet-ease),opacity .3s';
      b.style.transform = 'scale(1) translateY(0)';
      b.style.opacity = '1';
    }
    buzz(dir > 0 ? 14 : 6);
    setTimeout(() => {
      gone.current = false;
      act(dir);
    }, ms);
  };
  const flyRef = useRef(fly);
  flyRef.current = fly;

  // a swipe that starts off the dial moves the card with the finger; let go far or fast and it flies
  useEffect(() => {
    const el = top.current;
    if (!el) return;
    let x0 = 0,
      y0 = 0,
      dx = 0,
      on = false,
      locked = false,
      last = { x: 0, t: 0 },
      v = 0;
    const down = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('.dial, .addbig')) return;
      on = true;
      locked = false;
      x0 = e.clientX;
      y0 = e.clientY;
      dx = 0;
      v = 0;
      last = { x: e.clientX, t: e.timeStamp };
      el.style.transition = 'none';
    };
    const move = (e: PointerEvent) => {
      if (!on) return;
      const ddx = e.clientX - x0,
        ddy = e.clientY - y0;
      if (!locked) {
        if (Math.abs(ddx) < 8 && Math.abs(ddy) < 8) return;
        if (Math.abs(ddy) > Math.abs(ddx)) {
          on = false;
          return;
        }
        locked = true;
        el.setPointerCapture(e.pointerId);
      }
      dx = ddx;
      v = (e.clientX - last.x) / Math.max(1, e.timeStamp - last.t);
      last = { x: e.clientX, t: e.timeStamp };
      el.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
      const ok = el.querySelector<HTMLElement>('.stamp.ok'),
        skip = el.querySelector<HTMLElement>('.stamp.skip');
      if (ok) ok.style.opacity = String(clamp(dx / 90, 0, 1));
      if (skip) skip.style.opacity = String(clamp(-dx / 90, 0, 1));
      const b = back.current;
      if (b) {
        const f = clamp(Math.abs(dx) / 150, 0, 1);
        b.style.transition = 'none';
        b.style.transform = `scale(${0.94 + 0.06 * f}) translateY(${16 - 16 * f}px)`;
        b.style.opacity = String(0.7 + 0.3 * f);
      }
    };
    const up = () => {
      if (!on) return;
      on = false;
      if (!locked) return;
      if (Math.abs(dx) > el.offsetWidth * 0.35 || Math.abs(v) > 0.5) {
        flyRef.current((dx || v) > 0 ? 1 : -1, v);
        return;
      }
      el.style.transition = 'transform .45s cubic-bezier(.2,1.3,.4,1)';
      el.style.transform = '';
      el.querySelectorAll<HTMLElement>('.stamp').forEach((s) => (s.style.opacity = '0'));
      const b = back.current;
      if (b) {
        b.style.transition = 'transform .3s,opacity .3s';
        b.style.transform = '';
        b.style.opacity = '';
      }
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  }, [i, over]);

  const buttons: [string, string] = !c
    ? ['', '']
    : c.kind === 'tub'
      ? ['Empty', 'Right']
      : c.kind === 'tape'
        ? ['Later', 'Got it']
        : c.kind === 'more'
          ? ['', "That's all"]
          : setup
            ? ["We don't keep this", 'Save']
            : ['Skip', 'Looks right'];
  const stamps: [string, string] = !c
    ? ['', '']
    : c.kind === 'tub'
      ? ['Right', 'Empty']
      : c.kind === 'tape'
        ? ['Got it', 'Later']
        : c.kind === 'more'
          ? ["That's all", "That's all"]
          : setup
            ? ['Saved', 'Not ours']
            : ['Right', 'Skip'];
  const label = setup
    ? fridge
      ? `Set up ${p.shelf!.name}`
      : `Fill ${p.shelf!.name}`
    : p.mode === 'night'
      ? 'Night check'
      : 'Weekly count';

  const say = (card: Card, v: number) => {
    if (card.kind === 'tub') {
      return v !== card.u.qty
        ? `Changed from ${words(card.u.qty, card)}`
        : `${WEEKDAYS[weekdayOf(card.u.day)]} · ${card.u.word}`;
    }
    if (card.kind !== 'thing') return '';
    if (setup) return v ? 'Swipe right to save' : 'How many are there now?';
    if (v !== startOf(card)) return `Changed from ${words(startOf(card), card)}`;
    if (card.t.guess && card.t.lastCount)
      return `A guess. Nobody has counted it since ${dateWords(card.t.lastCount).slice(4)}.`;
    return 'The app thinks this. Is it right?';
  };

  const face = (card: Card, k: number, isTop: boolean) => {
    if (card.kind === 'more') {
      return (
        <>
          <h5>{fridge ? p.shelf!.name : 'Anything else?'}</h5>
          <p className="say">
            {fridge
              ? p.tubsHere
                ? `${p.tubsHere} in. Any more tubs on this shelf?`
                : 'Add each tub on this shelf, with the day it was made.'
              : `Is something on ${p.shelf?.name} that is not here?`}
          </p>
          <div className="more">
            <button
              className="addbig"
              type="button"
              disabled={!isTop}
              onClick={async () => {
                if (fridge) return p.addTub();
                const t = await p.addThing();
                if (!t) return;
                setQueue((q) => [...q.slice(0, k), { kind: 'thing', t }, ...q.slice(k)]);
                setVals((x) => [...x.slice(0, k), 0, ...x.slice(k)]);
              }}
            >
              <span>
                <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round">
                  <path d="M24 10v28M10 24h28" />
                </svg>
                <br />
                {fridge ? 'Add a tub' : 'Add a thing'}
              </span>
            </button>
          </div>
          <div className="how">Swipe right when that is all</div>
        </>
      );
    }
    if (card.kind === 'tape') {
      return (
        <>
          <h5>Day tapes</h5>
          <p className="say">
            Each day has its own tape colour. Stick the day&apos;s colour on every tub you make: batter, chutney,
            sambar.
          </p>
          <div className="tapes">
            {TAPE_FILL.map((f, d) => (
              <div key={d}>
                <i style={{ background: f }} />
                {TAPE_SHORT[d].charAt(0) + TAPE_SHORT[d].slice(1).toLowerCase()}
              </div>
            ))}
          </div>
          <p className="say" style={{ color: 'var(--ink-soft)', fontSize: 14 }}>
            Then the fridge can say which tub to use first. Buy 7 rolls of coloured tape.
          </p>
          <div className="how">Swipe right when you have read it</div>
        </>
      );
    }
    const t = card.t;
    const v = vals[k];
    // the picture at a figure: the dial redraws it at each mark as the ruler moves
    const pic = (x: number) =>
      card.kind === 'tub' ? (
        <TubArt
          id={t.id}
          pic={t.pic}
          tape={card.u.tape}
          level={Math.min(1, (x / Math.max(card.u.qty, t.step * 10)) * 0.9)}
        />
      ) : (
        <Art id={t.id} pic={t.pic} name={t.name} level={fillOf(t, x)} />
      );
    const name = card.kind === 'tub' ? `${t.name} · ${WEEKDAYS[weekdayOf(card.u.day)].slice(0, 3)}` : t.name;
    return (
      <>
        <h5>{name}</h5>
        <div className={'guess' + (say(card, v).startsWith('Changed') ? ' changed' : '')}>{say(card, v)}</div>
        {isTop ? (
          <Dial
            value={v}
            step={t.step}
            max={card.kind === 'tub' ? Math.max(maxOf(t), card.u.qty * 2) : maxOf(t)}
            unit={t.unit}
            word="left"
            label={`${name}: how many are there`}
            onSettle={(x) => setVals((a) => a.map((y, j) => (j === k ? x : y)))}
          >
            {pic}
          </Dial>
        ) : (
          <div className="dial">
            <div className="dpic">{pic(v)}</div>
            <div className="ruler">
              <div className="dval">
                <b>{dialFigure(v, t.unit).n}</b>
                <small>{dialFigure(v, t.unit).u || 'left'}</small>
              </div>
            </div>
          </div>
        )}
        <div className="how">
          {setup
            ? 'Drag the ruler to what is on the shelf · swipe right to save'
            : 'Up or down to fix it · swipe right when it is right'}
        </div>
      </>
    );
  };

  return (
    <div className="deck on" role="dialog" aria-modal="true" aria-label={label} data-testid="deck">
      <div className="deckhead">
        <button className="x" type="button" aria-label="Close" onClick={p.close}>
          &times;
        </button>
        <div className="bar">
          <i style={{ width: (over ? 100 : (i / Math.max(1, queue.length)) * 100) + '%' }} />
        </div>
        <div style={{ fontWeight: 700, minWidth: 44, textAlign: 'right' }}>
          {Math.min(i + 1, queue.length)} / {queue.length}
        </div>
      </div>
      <div className="stack">
        <div className={'done' + (over ? ' on' : '')}>
          <div style={{ width: 120, height: 120 }}>
            <Benne />
          </div>
          <h5>All counted</h5>
          <p>
            {over &&
              `${over.n} things in ${over.s} seconds${over.fixed ? `, ${over.fixed} fixed` : ''}. See you next Sunday.`}
          </p>
          <button
            className="btn main"
            type="button"
            style={{ flex: 'none', marginTop: 14, padding: '15px 40px' }}
            onClick={p.close}
          >
            Back to the store
          </button>
        </div>
        {!over && queue[i + 1] && (
          <div className="card under" ref={back} key={'b' + (i + 1)}>
            {face(queue[i + 1], i + 1, false)}
          </div>
        )}
        {!over && c && (
          <div className="card" ref={top} key={'t' + i + c.kind}>
            <div className="stamp ok">{stamps[0]}</div>
            <div className="stamp skip">{stamps[1]}</div>
            {face(c, i, true)}
          </div>
        )}
      </div>
      <div className="deckbtns" style={{ visibility: over ? 'hidden' : 'visible' }}>
        <button
          className="btn plain"
          type="button"
          style={{ visibility: buttons[0] ? 'visible' : 'hidden' }}
          onClick={() => fly(-1)}
        >
          {buttons[0] || 'Skip'}
        </button>
        <button className="btn main" type="button" onClick={() => fly(1)}>
          {buttons[1]}
        </button>
      </div>
    </div>
  );
}
