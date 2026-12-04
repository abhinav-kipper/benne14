'use client';
// The menu: categories on the left, the house special, then every dish with its quick + / − stepper.
import { useLayoutEffect, useRef, useState } from 'react';
import { useCatalog } from '@/components/Catalog';
import { roomFor, visibleItems, type MenuItem } from '@/lib/menu';
import { lowStock } from '@/lib/stock';
import { Chevron, Photo, StartOverIcon, type Line } from './shared';

export function MenuScreen(p: {
  qtyOf: (id: string) => number;
  onOpen: (id: string) => void;
  lines: Line[];
  setQty: (uid: string, q: number) => void;
  count: number;
  total: number;
  nudge?: string; // the open offer in a line: how much more to add, then that it is on the bill
  onCart: () => void;
  testMode: boolean;
  onStartOver: () => void; // back to the start screen with nothing chosen
  // where the customer was (scroll position and lit section), kept while they visit the cart
  scrollMemo: { current: { top: number; cat: string | null } };
}) {
  const catalog = useCatalog();
  const items = visibleItems(p.testMode, catalog);
  // One house special heads the menu and is also listed in its own section, like any other dish:
  // the same dish shown twice, so either place adds to the same line of the order.
  const cats = catalog.cats.filter((c) => items.some((i) => i.cat === c.id));
  const [active, setActiveState] = useState(cats.find((c) => c.id === p.scrollMemo.current.cat)?.id ?? cats[0]?.id);
  const setActive = (id: typeof active) => {
    p.scrollMemo.current.cat = id;
    setActiveState(id);
  };
  const main = useRef<HTMLElement>(null);
  const sp = items.find((i) => i.hero); // none when the owner has hidden it; other specials only wear the tag

  // + opens the dish's sheet (extras, notes), so every dish is added the same way and each customised dish is
  // its own line. Once a dish is in the order, the − 1 + stepper adjusts its latest line.
  const stepper = (i: MenuItem) => {
    if (i.soldOut) return <span className="soldout">Sold out</span>;
    const q = p.qtyOf(i.id);
    if (!q)
      return (
        <button
          className="add"
          aria-label={`Add ${i.name}`}
          onClick={(e) => {
            e.stopPropagation();
            p.onOpen(i.id);
          }}
        >
          +
        </button>
      );
    const last = [...p.lines].reverse().find((l) => l.itemId === i.id)!;
    return (
      <div className="step" onClick={(e) => e.stopPropagation()}>
        <button aria-label="less" onClick={() => p.setQty(last.uid, last.qty - 1)}>
          −
        </button>
        <span>{q}</span>
        <button
          aria-label="more"
          onClick={() => p.setQty(last.uid, last.qty + 1)}
          disabled={roomFor(i, q) === 0}
          data-testid={`more-${i.id}`}
        >
          +
        </button>
      </div>
    );
  };

  // A section the customer tapped (or came back to) stays lit until they move the list by hand: the glide
  // towards it must not re-light sections on the way, however slowly a busy tablet draws it.
  const tapped = useRef(false);
  // Back from the cart: the menu is where the customer left it, not at the top again.
  useLayoutEffect(() => {
    const m = main.current;
    if (!m || !p.scrollMemo.current.top) return;
    // the section that was lit stays lit: don't let this jump's own scroll event re-read it
    tapped.current = true;
    m.style.scrollBehavior = 'auto';
    m.scrollTop = p.scrollMemo.current.top;
    m.style.scrollBehavior = '';
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the menu comes back
  }, []);

  // Which section is showing. A tapped section lights up at once and stays lit while the list glides to it
  // (the last section is too short to reach the top, so position alone would never light it).
  const onScroll = () => {
    const m = main.current;
    if (!m) return;
    p.scrollMemo.current.top = m.scrollTop;
    if (tapped.current) return;
    if (!cats.length) return;
    // A section lights when its heading passes a line 120px below the top. Short sections at the
    // end can never get that high, so over the last screenful the line slides down to the bottom
    // edge: each of them still lights in turn instead of being skipped for the very last one.
    const left = m.scrollHeight - m.clientHeight - m.scrollTop;
    const max = m.scrollHeight - m.clientHeight;
    const slide = max > 0 ? Math.min(1, Math.max(0, 1 - left / Math.min(m.clientHeight, max))) : 0;
    const line = m.scrollTop + 120 + (m.clientHeight - 120) * slide;
    let cur = cats[0].id;
    for (const c of cats) {
      const el = m.querySelector<HTMLElement>(`#cat-${c.id}`);
      if (el && el.offsetTop <= line) cur = c.id;
    }
    if (left <= 2) cur = cats[cats.length - 1].id; // at the very end
    setActive(cur);
  };
  const goTo = (id: typeof active) => {
    const m = main.current;
    if (!m) return;
    tapped.current = true;
    setActive(id);
    // the first section starts at the very top, with the house special
    if (id === cats[0]?.id) m.scrollTo({ top: 0, behavior: 'smooth' });
    else m.querySelector(`#cat-${id}`)?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="screen k-menu">
      <aside>
        <div className="brand">
          <img src="/brand/benne14-logo.webp" alt="benne 14 — Authentic Bangalore Dosa" draggable={false} />
        </div>
        <div className="cats">
          {cats.map((c) => (
            <button key={c.id} className={`cat ${active === c.id ? 'on' : ''}`} onClick={() => goTo(c.id)}>
              <div className="n disp">{c.name}</div>
            </button>
          ))}
        </div>
        <button className="over" onClick={p.onStartOver} data-testid="start-over">
          <StartOverIcon />
          Start over
        </button>
      </aside>
      <main
        ref={main}
        data-testid="menu-list"
        onScroll={onScroll}
        onPointerDown={() => (tapped.current = false)}
        onWheel={() => (tapped.current = false)}
      >
        {sp && (
          <section
            className={`hero ${sp.soldOut ? 'out' : ''}`}
            onClick={() => {
              if (!sp.soldOut) p.onOpen(sp.id);
            }}
            data-testid="hero"
          >
            <Photo item={sp} />
            <div className="txt">
              <span className="chip">House special</span>
              <h1 className="disp">{sp.name}</h1>
              <div className="meta">
                <p className="hdesc">{sp.desc}</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexShrink: 0 }}>
                  <div>
                    <span className="price">₹{sp.price}</span>
                  </div>
                  {stepper(sp)}
                </div>
              </div>
            </div>
          </section>
        )}
        <section className="list">
          {cats.map((c, n) => (
            <div key={c.id}>
              <div className="sec" id={`cat-${c.id}`}>
                <h3 className="disp">{c.name}</h3>
                {/* said once, where prices start, so the total with GST is no surprise */}
                {n === 0 && <span className="gst">Prices + 5% GST</span>}
              </div>
              {items
                .filter((i) => i.cat === c.id)
                .map((i) => (
                  <div
                    className={`item ${i.soldOut ? 'out' : ''}`}
                    key={i.id}
                    role="button"
                    aria-disabled={i.soldOut}
                    onClick={() => {
                      if (!i.soldOut) p.onOpen(i.id);
                    }}
                    data-testid={`item-${i.id}`}
                  >
                    <div className="ph">
                      <Photo item={i} />
                    </div>
                    <div>
                      {/* the same tag as at the top of the menu, so it is plainly the same dish */}
                      {i.special && <span className="chip">House special</span>}
                      <h4>{i.name}</h4>
                      <p className="hdesc">{i.desc}</p>
                      <span className="price">₹{i.price}</span>
                      {lowStock(i) && (
                        <span className="left" data-testid={`left-${i.id}`}>
                          Only {i.left} left
                        </span>
                      )}
                    </div>
                    {stepper(i)}
                  </div>
                ))}
            </div>
          ))}
        </section>
      </main>
      <div className="shade" />
      {p.count > 0 && (
        <button className="cartbar" key={p.count} onClick={p.onCart} data-testid="cartbar">
          <div className="count">
            <b>{p.count}</b>
            {p.count === 1 ? 'item' : 'items'}
          </div>
          {/* the open offer, while the order is short of it: one line in the bar's own free middle */}
          {p.nudge && (
            <div className="ot-bar" data-testid="cartbar-offer">
              {p.nudge}
            </div>
          )}
          <div className="go">
            <small>VIEW ORDER</small>
            <span className="tot">
              ₹{p.total}
              <small>incl. GST</small>
            </span>
            <span className="arrow">
              <Chevron />
            </span>
          </div>
        </button>
      )}
    </div>
  );
}
