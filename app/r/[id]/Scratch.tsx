'use client';
// A silver panel to scratch with a finger. What is underneath (the children) shows once about two
// fifths of the foil is gone, or at once from the "Tap to reveal" line below it, which is always there
// for anyone who cannot or would rather not scratch.
import { useCallback, useEffect, useRef, type ReactNode } from 'react';

const BRUSH = 46; // px: about a fingertip
const ENOUGH = 0.42; // this much of the foil gone reveals the rest

export function Scratch(p: { done: boolean; onDone: () => void; party?: boolean; children: ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const down = useRef(false);
  const strokes = useRef(0);
  const { done, onDone } = p;

  const paint = useCallback(() => {
    const cv = canvas.current;
    const cx = cv?.getContext('2d');
    if (!cv || !cx) return;
    const r = cv.getBoundingClientRect();
    const d = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(r.width * d);
    cv.height = Math.round(r.height * d);
    cx.setTransform(d, 0, 0, d, 0, 0);
    cx.globalCompositeOperation = 'source-over';
    const g = cx.createLinearGradient(0, 0, r.width, r.height);
    g.addColorStop(0, '#d9dde3');
    g.addColorStop(0.45, '#f1f3f6');
    g.addColorStop(0.55, '#c3c8d0');
    g.addColorStop(1, '#e3e6eb');
    cx.fillStyle = g;
    cx.fillRect(0, 0, r.width, r.height);
    cx.fillStyle = 'rgba(28,26,21,0.07)';
    for (let y = 14; y < r.height; y += 30)
      for (let x = (y / 30) % 2 ? 14 : 30; x < r.width; x += 34) {
        cx.beginPath();
        cx.arc(x, y, 7, Math.PI, 0);
        cx.closePath();
        cx.fill();
      }
    cx.fillStyle = '#1c1a15';
    cx.textAlign = 'center';
    cx.textBaseline = 'middle';
    cx.font = "900 34px 'Big Shoulders', 'Arial Narrow', sans-serif";
    cx.fillText('SCRATCH ME', r.width / 2, r.height / 2 - 12);
    cx.font = "600 15px 'Familjen Grotesk', system-ui, sans-serif";
    cx.fillStyle = '#5c5649';
    cx.fillText('Go on. Use your finger.', r.width / 2, r.height / 2 + 22);
  }, []);

  // The foil is painted once the page's own fonts are in, and again if the phone is turned.
  useEffect(() => {
    if (done) return;
    paint();
    let live = true;
    document.fonts?.ready.then(() => live && paint()).catch(() => {});
    window.addEventListener('resize', paint);
    return () => {
      live = false;
      window.removeEventListener('resize', paint);
    };
  }, [done, paint]);

  const check = () => {
    const cv = canvas.current;
    const cx = cv?.getContext('2d');
    if (!cv || !cx || !cv.width || !cv.height) return;
    const step = 16;
    let clear = 0;
    let all = 0;
    const data = cx.getImageData(0, 0, cv.width, cv.height).data;
    for (let y = 0; y < cv.height; y += step)
      for (let x = 0; x < cv.width; x += step) {
        all++;
        if (data[(y * cv.width + x) * 4 + 3] < 40) clear++;
      }
    if (all && clear / all > ENOUGH) onDone();
  };
  const rub = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cv = canvas.current;
    const cx = cv?.getContext('2d');
    if (!cv || !cx) return;
    const r = cv.getBoundingClientRect();
    const at = { x: e.clientX - r.left, y: e.clientY - r.top };
    cx.globalCompositeOperation = 'destination-out';
    cx.lineWidth = BRUSH;
    cx.lineCap = 'round';
    cx.lineJoin = 'round';
    cx.beginPath();
    cx.moveTo((last.current ?? at).x, (last.current ?? at).y);
    cx.lineTo(at.x + 0.01, at.y + 0.01);
    cx.stroke();
    last.current = at;
    if (++strokes.current % 6 === 0) check();
  };
  const lift = () => {
    down.current = false;
    last.current = null;
    if (!done) check();
  };

  return (
    <>
      <div className={`gang-scratch ${done ? 'gang-done' : ''}`} data-testid="scratch" data-done={done}>
        <div className="gang-under" aria-hidden={!done}>
          {p.children}
        </div>
        <canvas
          ref={canvas}
          aria-label="Scratch panel"
          onPointerDown={(e) => {
            if (done) return;
            down.current = true;
            last.current = null;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // an older browser: scratching still works while the finger stays on the panel
            }
            rub(e);
          }}
          onPointerMove={(e) => down.current && !done && rub(e)}
          onPointerUp={lift}
          onPointerCancel={lift}
        />
      </div>
      {!done && (
        <button className="gang-skip" onClick={onDone} data-testid="scratch-skip">
          Can’t scratch? Tap to reveal
        </button>
      )}
      {p.party && <Party />}
    </>
  );
}

// A handful of paper bits for the full card. Not for anyone who asked their phone for less motion (gang.css hides it).
const BITS = ['#f5c542', '#e8553a', '#3e7c51', '#1c1a15', '#ff8fa3'];
function Party() {
  return (
    <div className="gang-bits" aria-hidden="true">
      {Array.from({ length: 44 }, (_, i) => (
        <i
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            background: BITS[i % BITS.length],
            animationDelay: `${((i * 13) % 50) / 100}s`,
            borderRadius: i % 3 ? '3px' : '50%',
          }}
        />
      ))}
    </div>
  );
}
