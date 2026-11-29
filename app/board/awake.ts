'use client';
// Keeping the TV awake, and noting what happens to it. A TV box is the one screen nobody touches,
// and some of them let the screen or the Wi-Fi doze under a page that "only" shows numbers:
//  - the browser's wake lock is asked for (as on every screen);
//  - a tiny silent video plays on a loop as well: devices treat playing video as "in use", and it
//    works on old TV browsers that have no wake lock;
//  - how that went, and how often the page was away, travels with the TV's "I'm here" as a short
//    code, so the owner app's technical report shows what the TV saw instead of a guess.
import { useEffect, useRef, useState } from 'react';

export interface BoardHealth {
  chrome: number | null; // the browser's Chrome version, when it says
  lock: boolean; // the wake lock is held
  video: boolean; // the keep-awake video is playing
  away: number; // times the page stopped for a minute or more (covered, frozen, asleep, reloaded by its shell)
  awayMs: number; // how long, added up
  offline: number; // times the browser said the network was gone
}

// The code sent as the TV's "showing" field, which holds 24 characters:
//   c120 LV a3/12m o2  = Chrome 120, wake lock held, video playing, away 3 times for 12 minutes
//   in all, network lost twice. A small l or v means that one is not working.
export function boardCode(h: BoardHealth): string {
  const n = (x: number, max: number) => Math.min(max, Math.max(0, Math.round(x)));
  return `c${h.chrome ?? '?'} ${h.lock ? 'L' : 'l'}${h.video ? 'V' : 'v'} a${n(h.away, 999)}/${n(h.awayMs / 60_000, 9999)}m o${n(h.offline, 999)}`.slice(
    0,
    24,
  );
}

const TICK_MS = 5000;
const AWAY_MS = 60_000; // a gap this long between ticks means the page was not running

export function useBoardAwake(): string {
  const h = useRef<BoardHealth>({ chrome: null, lock: false, video: false, away: 0, awayMs: 0, offline: 0 });
  const [code, setCode] = useState('');
  useEffect(() => {
    const s = h.current;
    const m = /Chrom(?:e|ium)\/(\d+)/.exec(navigator.userAgent);
    s.chrome = m ? Number(m[1]) : null;

    type Lock = { addEventListener: (t: 'release', f: () => void) => void };
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Lock> } };
    const hold = () => {
      if (document.hidden || s.lock || !nav.wakeLock) return;
      nav.wakeLock
        .request('screen')
        .then((l) => {
          s.lock = true;
          l.addEventListener('release', () => (s.lock = false));
        })
        .catch(() => {});
    };

    // 2 × 2 pixels in a corner, all but invisible; it must be on the page for a device to count it
    const v = document.createElement('video');
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('aria-hidden', 'true');
    v.dataset.keepawake = '1';
    v.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
    for (const [src, type] of [
      ['/keepawake.mp4', 'video/mp4'],
      ['/keepawake.webm', 'video/webm'],
    ]) {
      const el = document.createElement('source');
      el.src = src;
      el.type = type;
      v.appendChild(el);
    }
    document.body.appendChild(v);
    const play = () => {
      if (!document.hidden && v.paused) v.play().catch(() => {});
    };

    const wake = () => {
      hold();
      play();
    };
    wake();
    document.addEventListener('visibilitychange', wake);
    const lost = () => s.offline++;
    window.addEventListener('offline', lost);

    let last = Date.now();
    const t = setInterval(() => {
      const now = Date.now();
      if (now - last >= AWAY_MS) {
        s.away++;
        s.awayMs += now - last;
      }
      last = now;
      s.video = !v.paused && v.readyState >= 2;
      wake(); // a lock the device took back, or a video it stopped, is started again
      setCode(boardCode(s));
    }, TICK_MS);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('offline', lost);
      v.pause();
      v.remove();
    };
  }, []);
  return code;
}
