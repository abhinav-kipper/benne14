'use client';
// The dial (owner app → Store): a picture with a ruler beside it. Drag anywhere on it and the ruler
// goes with the finger, as a real ruler would: down brings up the bigger numbers, up the smaller,
// one mark every 16 px. Let go with a flick and it runs on, then a spring settles it on a mark. Past
// 0 or the top it gives like a rubber band. Each mark clicks (clicker.ts) and buzzes the phones that
// can, and the picture fills to the figure as it goes. Arrow keys move it one mark. Under reduced
// motion it stops where it is let go.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Unit } from '@/lib/shelf';
import { click, wake } from './clicker';
import { dialFigure, MARK_PX, project, rubber } from './dial';

export interface DialProps {
  value: number;
  step: number;
  max: number;
  unit: Unit | 'rs';
  word?: string; // said after a count in pieces, as "60 left"
  label: string; // what the figure is, for a screen reader
  onChange?: (v: number) => void; // each mark passed, while it moves
  onSettle: (v: number) => void; // once it has stopped
  children?: ReactNode | ((v: number) => ReactNode); // the picture, drawn at the figure the ruler is on
  className?: string;
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const buzz = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // no buzz on this phone
  }
};

export function Dial(p: DialProps) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const big = useRef<HTMLElement>(null);
  const small = useRef<HTMLElement>(null);
  const props = useRef(p);
  props.current = p;
  // the ruler's state lives outside React: it changes every frame while the finger is down
  const s = useRef({ pos: 0, vel: 0, target: 0, on: false, raf: 0, mark: -1, w: 0, h: 0 });
  const api = useRef<{ draw: () => void; set: (v: number) => void } | null>(null);
  // the figure under the needle, for the picture: it changes once a mark, never every frame
  const [live, setLive] = useState(p.value);

  useEffect(() => {
    const el = root.current!;
    const cv = canvas.current!;
    const ctx = cv.getContext('2d');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const st = s.current;
    const marks = () => Math.round(props.current.max / props.current.step);
    const size = () => {
      const r = cv.getBoundingClientRect();
      const d = window.devicePixelRatio || 1;
      if (!r.width) return;
      st.w = r.width;
      st.h = r.height;
      cv.width = r.width * d;
      cv.height = r.height * d;
      ctx?.setTransform(d, 0, 0, d, 0, 0);
    };
    const show = (i: number) => {
      const f = dialFigure(i * props.current.step, props.current.unit);
      if (big.current) big.current.textContent = f.n;
      const u = f.u || props.current.word || '';
      if (small.current) small.current.textContent = u;
      el.setAttribute('aria-valuenow', String(i * props.current.step));
      el.setAttribute('aria-valuetext', `${f.n} ${u}`.trim());
      setLive(i * props.current.step);
    };
    const draw = () => {
      if (!st.w) size();
      if (!ctx) return;
      const { step, unit } = props.current;
      const n = marks();
      ctx.clearRect(0, 0, st.w, st.h);
      const c = st.h / 2;
      const lo = Math.floor(st.pos - c / MARK_PX) - 1;
      const hi = Math.ceil(st.pos + c / MARK_PX) + 1;
      ctx.font = '600 13px "Familjen Grotesk", system-ui';
      ctx.textBaseline = 'middle';
      for (let m = Math.max(0, lo); m <= Math.min(n, hi); m++) {
        const y = c - (m - st.pos) * MARK_PX;
        const major = m % 5 === 0;
        ctx.fillStyle = major ? '#1c1a15' : '#bfb29b';
        ctx.fillRect(0, y - (major ? 1.25 : 0.75), major ? 20 : 11, major ? 2.5 : 1.5);
        if (major && Math.abs(y - c) > 30) {
          const f = dialFigure(m * step, unit);
          ctx.fillStyle = '#8a8173';
          ctx.fillText(`${f.n}${f.u && unit !== 'pc' ? ' ' + f.u : ''}`, 30, y);
        }
      }
      const i = clamp(Math.round(st.pos), 0, n);
      if (i !== st.mark) {
        const first = st.mark < 0;
        st.mark = i;
        show(i);
        if (!first) {
          click(i % 5 === 0);
          buzz(3);
          props.current.onChange?.(i * step);
        }
      }
    };
    const settle = () => props.current.onSettle(clamp(Math.round(st.target), 0, marks()) * props.current.step);
    const spring = () => {
      cancelAnimationFrame(st.raf);
      let last = performance.now();
      const frame = (now: number) => {
        const dt = Math.min(0.032, (now - last) / 1000);
        last = now;
        const w = (2 * Math.PI) / 0.42; // critically damped: no overshoot
        st.vel += (-w * w * (st.pos - st.target) - 2 * w * st.vel) * dt;
        st.pos += st.vel * dt;
        draw();
        if (Math.abs(st.pos - st.target) < 0.004 && Math.abs(st.vel) < 0.05) {
          st.pos = st.target;
          st.vel = 0;
          draw();
          settle();
          return;
        }
        st.raf = requestAnimationFrame(frame);
      };
      st.raf = requestAnimationFrame(frame);
    };
    let y0 = 0;
    let p0 = 0;
    let hist: [number, number][] = [];
    const down = (e: PointerEvent) => {
      if (e.button > 0) return;
      wake();
      el.setPointerCapture(e.pointerId);
      cancelAnimationFrame(st.raf);
      st.on = true;
      el.classList.add('on');
      y0 = e.clientY;
      p0 = st.pos;
      hist = [[e.timeStamp, e.clientY]];
    };
    const move = (e: PointerEvent) => {
      if (!st.on) return;
      const n = marks();
      const raw = p0 + (e.clientY - y0) / MARK_PX; // the ruler goes with the finger
      st.pos = raw < 0 ? -rubber(-raw, 6) : raw > n ? n + rubber(raw - n, 6) : raw;
      hist.push([e.timeStamp, e.clientY]);
      if (hist.length > 5) hist.shift();
      draw();
    };
    const up = () => {
      if (!st.on) return;
      st.on = false;
      el.classList.remove('on');
      const a = hist[0];
      const b = hist[hist.length - 1];
      let v = (b[1] - a[1]) / Math.max(1, b[0] - a[0]) / MARK_PX; // marks per ms, down is more
      if (performance.now() - b[0] > 80) v = 0; // the finger stopped before it lifted
      st.target = clamp(Math.round(st.pos + (calm ? 0 : project(v))), 0, marks());
      st.vel = calm ? 0 : v * 1000;
      if (calm) {
        st.pos = st.target;
        draw();
        settle();
        return;
      }
      spring();
    };
    const key = (e: KeyboardEvent) => {
      const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      st.target = clamp(Math.round(st.pos) + d, 0, marks());
      st.vel = 0;
      if (calm) {
        st.pos = st.target;
        draw();
        settle();
      } else spring();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('keydown', key);
    const resize = () => {
      size();
      draw();
    };
    window.addEventListener('resize', resize);
    api.current = {
      draw,
      set: (v: number) => {
        cancelAnimationFrame(st.raf);
        st.pos = st.target = v / props.current.step;
        st.vel = 0;
        st.mark = -1;
        size();
        draw();
      },
    };
    return () => {
      cancelAnimationFrame(st.raf);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('keydown', key);
      window.removeEventListener('resize', resize);
    };
  }, []);

  // a new figure from outside (a save came back, another thing opened) puts the ruler there,
  // unless the finger is on it
  useEffect(() => {
    if (!s.current.on) {
      api.current?.set(p.value);
      setLive(p.value);
    }
  }, [p.value, p.step, p.max, p.unit]);

  return (
    <div
      ref={root}
      className={'dial' + (p.className ? ' ' + p.className : '')}
      role="slider"
      tabIndex={0}
      aria-label={p.label}
      aria-valuemin={0}
      aria-valuemax={p.max}
      aria-valuenow={p.value}
      data-testid="dial"
    >
      <div className="dpic">{typeof p.children === 'function' ? p.children(live) : p.children}</div>
      <div className="ruler">
        <canvas ref={canvas} />
        <div className={'dval' + (p.unit === 'rs' ? ' money' : '')}>
          <b ref={big} />
          <small ref={small} />
        </div>
      </div>
    </div>
  );
}
