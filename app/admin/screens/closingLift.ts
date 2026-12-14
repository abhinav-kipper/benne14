// Press and hold a line of the closing checklist to move it (Closing.tsx). A copy of the line is
// lifted over the page and follows the finger exactly; the other lines make room where it would land,
// within its group or across to the other one; letting go drops it there. The page scrolls by
// itself when the finger is near the top or bottom edge. Everything here writes transforms straight
// onto the elements (no React state per move): React only hears the new order at the end.
import type { Group } from '@/lib/closing';
import { pageScroller } from '../scroller';

interface Slot {
  el: HTMLElement;
  id: string;
  grp: Group;
  top: number; // in page coordinates, measured once at the lift (only transforms move after that)
  h: number;
}
export type Order = { grp: Group; ids: string[] }[];

const EDGE = 90; // px from the screen's edge where the page starts to scroll
const MAX_SPEED = 14; // px a frame
const SHIFT = 'transform 200ms cubic-bezier(0.32, 0.72, 0, 1)';

export class Lift {
  private rows: Slot[];
  private me: Slot;
  private adds: { el: HTMLElement; grp: Group }[];
  private cards: { grp: Group; top: number; bottom: number }[];
  private ghost: HTMLElement;
  private grab: number; // where on the line the finger is
  private y: number; // the finger, on screen
  private tgt: { grp: Group; at: number };
  private frame = 0;
  private calm: boolean;
  private ended = false;
  private up = new Map<Slot, number>(); // how far each line moved up to close the hole
  private home: { grp: Group; at: number }; // where the line was lifted from

  constructor(
    private root: HTMLElement,
    private layer: HTMLElement,
    id: string,
    clientY: number,
  ) {
    const top = (el: Element) => el.getBoundingClientRect().top + pageScroller().scrollTop;
    this.rows = [...root.querySelectorAll<HTMLElement>('.ck-sw[data-grp]')].map((el) => ({
      el,
      id: el.dataset.id!,
      grp: el.dataset.grp as Group,
      top: top(el),
      h: el.offsetHeight,
    }));
    this.me = this.rows.find((r) => r.id === id)!;
    this.adds = [...root.querySelectorAll<HTMLElement>('.ck-new[data-grp]')].map((el) => ({
      el,
      grp: el.dataset.grp as Group,
    }));
    this.cards = [...root.querySelectorAll<HTMLElement>('.ck-card[data-grp]')].map((el) => ({
      grp: el.dataset.grp as Group,
      top: top(el),
      bottom: top(el) + el.offsetHeight,
    }));
    this.calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.y = clientY;
    const box = this.me.el.getBoundingClientRect();
    this.grab = clientY - box.top;
    // the copy that floats: the line as it is, lifted (a little larger, with a shadow)
    const row = this.me.el.querySelector<HTMLElement>('.ck-row')!;
    this.ghost = row.cloneNode(true) as HTMLElement;
    this.ghost.classList.remove('press');
    this.ghost.classList.add('moving');
    // the grip: this line is held, and moves up and down
    this.ghost.insertAdjacentHTML(
      'beforeend',
      '<svg class="ck-grip" width="14" height="20" viewBox="0 0 14 20" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="4" r="1.6"/><circle cx="11" cy="4" r="1.6"/><circle cx="3" cy="10" r="1.6"/><circle cx="11" cy="10" r="1.6"/><circle cx="3" cy="16" r="1.6"/><circle cx="11" cy="16" r="1.6"/></g></svg>',
    );
    Object.assign(this.ghost.style, { left: `${box.left}px`, top: '0px', width: `${box.width}px`, transform: '' });
    this.ghost.style.transform = `translateY(${box.top}px)`;
    layer.appendChild(this.ghost);
    this.me.el.classList.add('hole');
    for (const r of this.rows) if (r !== this.me) r.el.style.transition = this.calm ? '' : SHIFT;
    for (const a of this.adds) a.el.style.transition = this.calm ? '' : SHIFT;
    this.tgt = { grp: this.me.grp, at: this.index(this.me.grp, this.me.top + this.me.h / 2) };
    this.home = this.tgt;
    this.place();
    this.tick();
  }

  // the page went away mid-move: leave nothing behind
  destroy() {
    this.ended = true;
    cancelAnimationFrame(this.frame);
    this.ghost.remove();
  }

  move(clientY: number) {
    this.y = clientY;
    this.place();
  }

  // where the lifted line would land: the group under its middle, and how many lines come before it
  private index(grp: Group, mid: number) {
    return this.rows.filter((r) => r !== this.me && r.grp === grp && r.top + r.h / 2 < mid).length;
  }
  private place() {
    const top = this.y - this.grab;
    this.ghost.style.transform = `translateY(${top}px) scale(${this.calm ? 1 : 1.03})`;
    const mid = top + pageScroller().scrollTop + this.me.h / 2;
    const card =
      this.cards.find((c) => mid >= c.top - 20 && mid <= c.bottom + 20) ??
      this.cards.reduce((a, b) =>
        Math.abs(mid - (a.top + a.bottom) / 2) < Math.abs(mid - (b.top + b.bottom) / 2) ? a : b,
      );
    this.tgt = { grp: card.grp, at: this.index(card.grp, mid) };
    // the lines after the hole close up; the lines after the landing place open up
    const h = this.me.h;
    const src = this.rows.filter((r) => r.grp === this.me.grp);
    const mine = src.indexOf(this.me);
    for (const g of this.groups()) {
      const others = this.rows.filter((r) => r !== this.me && r.grp === g);
      others.forEach((r, j) => {
        const up = g === this.me.grp && src.indexOf(r) > mine ? -h : 0;
        this.up.set(r, up);
        const down = g === this.tgt.grp && j >= this.tgt.at ? h : 0;
        r.el.style.transform = up + down ? `translateY(${up + down}px)` : '';
      });
    }
    for (const a of this.adds) {
      const dy = (a.grp === this.me.grp ? -h : 0) + (a.grp === this.tgt.grp ? h : 0);
      a.el.style.transform = dy ? `translateY(${dy}px)` : '';
    }
  }
  // the page scrolls while the finger rests near an edge
  private tick = () => {
    if (this.ended) return;
    const near =
      this.y < EDGE
        ? -(EDGE - this.y) / EDGE
        : this.y > innerHeight - EDGE
          ? (this.y - (innerHeight - EDGE)) / EDGE
          : 0;
    if (near) {
      const sc = pageScroller();
      const before = sc.scrollTop;
      sc.scrollBy(0, Math.round(near * MAX_SPEED));
      if (sc.scrollTop !== before) this.place();
    }
    this.frame = requestAnimationFrame(this.tick);
  };

  // The new order of both groups, with the lifted line in its place; null if it did not move.
  private order(): Order | null {
    return orderAfter(this.rows, this.me.id, this.tgt, this.groups());
  }
  // every group on the page, also one with no lines left (a line can be dropped into it)
  private groups(): Group[] {
    return [...new Set([...this.cards.map((c) => c.grp), ...this.rows.map((r) => r.grp)])];
  }

  // The touch was cancelled: the copy settles back where the line was lifted from; `done` hears null.
  cancel(done: (o: Order | null) => void) {
    this.tgt = this.home;
    this.drop(done);
  }

  // Let go: the copy settles into the landing place, then the page is told the new order. `done`
  // must draw it before it returns (flushSync), so no frame shows the old order without its offsets.
  drop(done: (o: Order | null) => void) {
    this.ended = true;
    cancelAnimationFrame(this.frame);
    const order = this.order();
    const g = this.rows.filter((r) => r !== this.me && r.grp === this.tgt.grp);
    const next = g[this.tgt.at];
    const prev = g[this.tgt.at - 1];
    const up = (r: Slot) => this.up.get(r) ?? 0;
    // the landing place's top on the page: where the next line stood before it made room
    const land = next
      ? next.top + up(next)
      : prev
        ? prev.top + up(prev) + prev.h
        : this.cards.find((c) => c.grp === this.tgt.grp)!.top;
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      // the page draws the new order first (in the same frame), then the lines lose their offsets
      done(order);
      this.ghost.remove();
      this.me.el.classList.remove('hole');
      const all = [...this.rows.map((r) => r.el), ...this.adds.map((a) => a.el)];
      for (const el of all) {
        el.style.transition = 'none';
        el.style.transform = '';
      }
      requestAnimationFrame(() => {
        for (const el of all) el.style.transition = '';
      });
    };
    if (this.calm) return settle();
    this.ghost.classList.remove('moving');
    this.ghost.style.transform = `translateY(${land - pageScroller().scrollTop}px) scale(1)`;
    this.ghost.addEventListener('transitionend', settle, { once: true });
    setTimeout(settle, 260); // in case the transition never reports
  }
}

// Each group's lines after `id` is dropped at place `at` of group `grp`; null if nothing moved.
// Every group in `groups` is in the answer, an empty one too.
export function orderAfter(
  rows: { id: string; grp: Group }[],
  id: string,
  tgt: { grp: Group; at: number },
  groups: Group[],
): Order | null {
  const out: Order = groups.map((g) => {
    const ids = rows.filter((r) => r.id !== id && r.grp === g).map((r) => r.id);
    if (g === tgt.grp) ids.splice(tgt.at, 0, id);
    return { grp: g, ids };
  });
  const was = (g: Group) => rows.filter((r) => r.grp === g).map((r) => r.id);
  return out.every((o) => o.ids.join() === was(o.grp).join()) ? null : out;
}
