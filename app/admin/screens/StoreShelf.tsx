'use client';
// The shelves of the Store page and the Fridge page (Store.tsx): wooden planks that scroll sideways,
// a drawn picture for each thing (or each tub), and the label under it. Tap opens it. Hold one
// (420 ms) and it lifts: let go to edit it, or keep holding and drag it to its place, on this shelf
// or another of the same room. While it is dragged a copy follows the finger exactly and the
// shelves make room under it; it lands where it is let go.
import { useEffect, useRef, useState } from 'react';
import type { ShelfId, ShelfView, StoreView, ThingView, TubView } from '@/lib/shelf';
import { Art, TubArt } from './StoreArt';
import { AddPic, Chevron, labelOf, levelOf, lookOf, Tick } from './storeKit';

const HOLD_MS = 420;
const buzz = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // no buzz on this phone
  }
};

export interface Plan {
  id: string;
  shelf: ShelfId;
  before: string | null; // the thing it lands in front of; null for the end of the shelf
}
// the shelves' order with a thing taken out and put back where `plan` says
export function placed(shelves: ShelfView[], plan: Plan | null): ShelfView[] {
  if (!plan) return shelves;
  const t = shelves.flatMap((s) => s.things).find((x) => x.id === plan.id);
  if (!t) return shelves;
  return shelves.map((s) => {
    const rest = s.things.filter((x) => x.id !== plan.id);
    if (s.id !== plan.shelf) return rest.length === s.things.length ? s : { ...s, things: rest };
    const at = plan.before ? rest.findIndex((x) => x.id === plan.before) : -1;
    return { ...s, things: at < 0 ? [...rest, t] : [...rest.slice(0, at), t, ...rest.slice(at)] };
  });
}

interface Drag {
  id: string;
  x0: number;
  y0: number;
  moved: boolean;
  el: HTMLElement;
}

export function Shelves(p: {
  v: StoreView;
  area: 'store' | 'fridge';
  drop: string | null; // a shelf whose things fall into place now, or 'all'
  open: (t: ThingView, s: ShelfView) => void;
  fill: (s: ShelfView) => void;
  add: (s: ShelfView) => void;
  edit: (t: ThingView, s: ShelfView) => void;
  move: (order: { shelf: ShelfId; ids: string[] }[], name: string, to: string | null) => void;
  tub: (u: TubView, s: ShelfView) => void;
  made: (s: ShelfView) => void;
  makeList: () => void;
}) {
  const { v, area } = p;
  const setup = area === 'store' ? !v.setup.store : !v.setup.fridge;
  const [plan, setPlan] = useState<Plan | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const planRef = useRef(plan);
  planRef.current = plan;
  const props = useRef(p);
  props.current = p;
  const mine = v.shelves.filter((s) => s.area === area);
  const shown = placed(mine, plan);
  const nextId = mine.find((s) => !s.done)?.id; // each room is filled in its own order

  // the finger moves a lifted thing: the copy follows it, the shelf under it makes room
  const follow = (x: number, y: number) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved) {
      if (Math.abs(x - d.x0) < 10 && Math.abs(y - d.y0) < 10) return;
      d.moved = true;
      setHeld(null);
    }
    const g = ghost.current;
    if (g) {
      g.style.display = 'block';
      g.style.left = x + 'px';
      g.style.top = y + 'px';
    }
    const sec = document
      .elementsFromPoint(x, y)
      .map((e) => e.closest<HTMLElement>(`[data-shelf][data-area="${area}"]`))
      .find(Boolean);
    if (!sec) return;
    const cells = [...sec.querySelectorAll<HTMLElement>('[data-thing]')].filter((c) => c.dataset.thing !== d.id);
    const hit = cells.find((c) => {
      const r = c.getBoundingClientRect();
      return x < r.left + r.width / 2;
    });
    const next: Plan = { id: d.id, shelf: sec.dataset.shelf as ShelfId, before: hit?.dataset.thing ?? null };
    const was = planRef.current;
    if (!was || was.shelf !== next.shelf || was.before !== next.before) {
      setPlan(next);
      buzz(4);
    }
  };
  const letGo = () => {
    const d = drag.current;
    drag.current = null;
    setHeld(null);
    if (ghost.current) ghost.current.style.display = 'none';
    if (!d) return;
    const all = props.current.v.shelves.filter((s) => s.area === area);
    const t = all.flatMap((s) => s.things).find((x) => x.id === d.id);
    const from = all.find((s) => s.things.some((x) => x.id === d.id));
    const pl = planRef.current;
    setPlan(null);
    if (!t || !from) return;
    if (!d.moved || !pl) {
      props.current.edit(t, from);
      return;
    }
    const after = placed(all, pl);
    const touched = [...new Set([from.id, pl.shelf])];
    const order = touched.map((id) => ({ shelf: id, ids: after.find((s) => s.id === id)!.things.map((x) => x.id) }));
    const to = pl.shelf === from.id ? null : all.find((s) => s.id === pl.shelf)!.name;
    props.current.move(order, t.name, to);
    buzz(10);
  };
  const followRef = useRef(follow);
  followRef.current = follow;
  const letGoRef = useRef(letGo);
  letGoRef.current = letGo;
  useEffect(() => {
    // a mouse drags through the page; a finger is followed on the thing it pressed (below)
    const mm = (e: PointerEvent) =>
      e.pointerType === 'mouse' && drag.current && followRef.current(e.clientX, e.clientY);
    const mu = (e: PointerEvent) => e.pointerType === 'mouse' && drag.current && letGoRef.current();
    document.addEventListener('pointermove', mm);
    document.addEventListener('pointerup', mu);
    return () => {
      document.removeEventListener('pointermove', mm);
      document.removeEventListener('pointerup', mu);
    };
  }, []);

  const lifted = drag.current?.moved ? drag.current.id : null;
  let k = 0;
  return (
    <div className={area === 'fridge' ? 'fbox' : undefined}>
      {shown.map((s) => {
        const todo = setup && !s.done;
        const next = todo && nextId === s.id;
        const anim = p.drop === 'all' || p.drop === s.id;
        const urgent = s.things.filter((t) => {
          const l = lookOf(t, s.done);
          return l === 'today' || l === 'soon';
        }).length;
        return (
          <section
            key={s.id}
            className={
              'shelf' + (todo ? ' todo' : '') + (next ? ' next' : '') + (plan?.shelf === s.id ? ' target' : '')
            }
            data-shelf={s.id}
            data-area={area}
            data-testid={`shelf-${s.id}`}
          >
            <h2>
              {s.name}
              {setup && s.done ? (
                <span className="shdone">
                  <Tick />
                  {area === 'store' ? 'Counted' : 'Done'}
                </span>
              ) : !setup && area === 'store' && urgent ? (
                <span>{urgent} to buy</span>
              ) : null}
            </h2>
            <div className="scroller">
              <div className="track" role="list">
                <div className="plank" />
                {area === 'fridge' && todo
                  ? s.things.map((t) => (
                      <div className="thing new" key={t.id} role="listitem">
                        <div className="lift">
                          <div className="pic">
                            <TubArt id={t.id} pic={t.pic} tape={6} level={0.6} />
                          </div>
                        </div>
                      </div>
                    ))
                  : null}
                {area === 'fridge'
                  ? s.tubs.map((u) => {
                      const t = s.things.find((x) => x.id === u.thing);
                      if (!t) return null;
                      const f = labelOf({ ...t, n: u.qty, perDay: null }, 'learn');
                      return (
                        <button
                          type="button"
                          role="listitem"
                          key={u.id}
                          className={'thing' + (u.word === 'use first' ? ' first' : '') + (anim ? ' drop' : '')}
                          style={anim ? { animationDelay: k++ * 40 + 'ms' } : undefined}
                          onClick={() => p.tub(u, s)}
                          data-testid={`tub-${u.id}`}
                        >
                          <div className="lift">
                            <div className="pic">
                              <TubArt id={t.id} pic={t.pic} tape={u.tape} level={levelOf({ ...t, n: u.qty })} />
                            </div>
                            <div className="name">{t.name}</div>
                            <div className="label">
                              <span className="n">{f[0]}</span>
                              <span className="u">{f[1]}</span>
                            </div>
                            <div className="why">{u.word}</div>
                          </div>
                        </button>
                      );
                    })
                  : s.things.map((t) => (
                      <Tile
                        key={t.id}
                        t={t}
                        s={s}
                        anim={anim}
                        delay={k++ * 40}
                        held={held === t.id}
                        moving={lifted === t.id}
                        open={() => (s.done ? p.open(t, s) : p.fill(s))}
                        hold={(el, x, y) => {
                          if (!s.done) return false;
                          drag.current = { id: t.id, x0: x, y0: y, moved: false, el };
                          setHeld(t.id);
                          buzz(18);
                          return true;
                        }}
                        follow={(x, y) => followRef.current(x, y)}
                        letGo={() => letGoRef.current()}
                        dragging={() => drag.current?.id === t.id}
                      />
                    ))}
                <button
                  type="button"
                  className={'thing adder' + (anim ? ' drop' : '')}
                  style={anim ? { animationDelay: k++ * 40 + 'ms' } : undefined}
                  onClick={() => (area === 'fridge' ? p.made(s) : p.add(s))}
                  data-testid={`add-${s.id}`}
                >
                  <div className="lift">
                    <div className="pic">
                      <AddPic cold={area === 'fridge'} />
                    </div>
                    <div className="name">{area === 'fridge' ? 'Add a tub' : 'Add a thing'}</div>
                  </div>
                </button>
              </div>
            </div>
            {todo && (
              <button type="button" className="shelfgo" aria-label="Fill this shelf" onClick={() => p.fill(s)}>
                {next && (
                  <span>
                    Fill this shelf
                    <Chevron />
                  </span>
                )}
              </button>
            )}
          </section>
        );
      })}
      {area === 'fridge' && !setup && v.toMake.length > 0 && (
        <button type="button" className="slip" onClick={p.makeList} data-testid="make-slip">
          <b>Make tonight</b>
          <span className="for">for tomorrow</span>
          <div className="mk">
            {v.toMake.map((id) => {
              const t = mine.flatMap((s) => s.things).find((x) => x.id === id);
              if (!t || t.get === null) return null;
              const f = labelOf({ ...t, n: t.get, perDay: null }, 'learn');
              return (
                <span key={id}>
                  {t.name} {f[0]}
                  <small>{f[1]}</small>
                </span>
              );
            })}
          </div>
        </button>
      )}
      <div className="ghost" ref={ghost} style={{ display: 'none' }} aria-hidden="true">
        {drag.current &&
          (() => {
            const t = mine.flatMap((s) => s.things).find((x) => x.id === drag.current!.id);
            return t ? <Art id={t.id} pic={t.pic} name={t.name} level={levelOf(t)} /> : null;
          })()}
      </div>
    </div>
  );
}

// One thing on a shelf. Press shows at once; a sideways swipe scrolls the shelf and opens nothing.
function Tile(p: {
  t: ThingView;
  s: ShelfView;
  anim: boolean;
  delay: number;
  held: boolean;
  moving: boolean;
  open: () => void;
  hold: (el: HTMLElement, x: number, y: number) => boolean;
  follow: (x: number, y: number) => void;
  letGo: () => void;
  dragging: () => boolean;
}) {
  const { t, s } = p;
  const el = useRef<HTMLButtonElement>(null);
  const [pressed, setPressed] = useState(false);
  const st = useRef({ x0: 0, y0: 0, moved: false, timer: 0 as unknown as ReturnType<typeof setTimeout>, held: false });
  const props = useRef(p);
  props.current = p;
  const look = lookOf(t, s.done);
  const [n, u] = labelOf(t, look);

  useEffect(() => {
    const b = el.current!;
    // a finger that holds and drags: the page must not scroll under it
    const tm = (e: TouchEvent) => {
      if (!props.current.dragging()) return;
      e.preventDefault();
      props.current.follow(e.touches[0].clientX, e.touches[0].clientY);
    };
    const te = (e: TouchEvent) => {
      if (!props.current.dragging()) return;
      e.preventDefault(); // no tap after a hold: it would land on the sheet's backdrop
      props.current.letGo();
    };
    const menu = (e: Event) => e.preventDefault();
    b.addEventListener('touchmove', tm, { passive: false });
    b.addEventListener('touchend', te, { passive: false });
    b.addEventListener('contextmenu', menu);
    return () => {
      b.removeEventListener('touchmove', tm);
      b.removeEventListener('touchend', te);
      b.removeEventListener('contextmenu', menu);
    };
  }, []);

  return (
    <button
      ref={el}
      type="button"
      role="listitem"
      data-thing={t.id}
      data-testid={`thing-${t.id}`}
      className={
        'thing ' +
        look +
        (p.anim ? ' drop' : '') +
        (pressed ? ' pressed' : '') +
        (p.held ? ' held' : '') +
        (p.moving ? ' moving' : '')
      }
      style={p.anim ? { animationDelay: p.delay + 'ms' } : undefined}
      onPointerDown={(e) => {
        const x = st.current;
        x.x0 = e.clientX;
        x.y0 = e.clientY;
        x.moved = false;
        x.held = false;
        setPressed(true);
        clearTimeout(x.timer);
        const target = e.currentTarget;
        x.timer = setTimeout(() => {
          x.held = props.current.hold(target, x.x0, x.y0);
          if (x.held) setPressed(false);
        }, HOLD_MS);
      }}
      onPointerMove={(e) => {
        const x = st.current;
        if (Math.abs(e.clientX - x.x0) > 8 || Math.abs(e.clientY - x.y0) > 8) {
          x.moved = true;
          clearTimeout(x.timer);
          setPressed(false);
        }
      }}
      onPointerUp={() => {
        clearTimeout(st.current.timer);
        setPressed(false);
      }}
      onPointerCancel={() => {
        st.current.moved = true;
        clearTimeout(st.current.timer);
        setPressed(false);
      }}
      onPointerLeave={() => setPressed(false)}
      onClick={(e) => {
        const x = st.current;
        if (x.moved || x.held) {
          e.preventDefault();
          x.held = false;
          return;
        }
        p.open();
      }}
    >
      <div className="lift">
        <div className="pic">
          <div className="halo" />
          <Art id={t.id} pic={t.pic} name={t.name} level={levelOf(t)} />
        </div>
        <div className="name">{t.name}</div>
        <div className="label">
          {n && <span className="n">{n}</span>}
          <span className="u">{u}</span>
        </div>
      </div>
    </button>
  );
}
