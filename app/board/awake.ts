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
  sound?: '' | 'S' | 's'; // S: sound is on; s: still off ten minutes after the page opened; '': neither yet
}

// The code sent as the TV's "showing" field, which holds 24 characters:
//   c120 LVS a3/12m o2 = Chrome 120, wake lock held, video playing, sound on, away 3 times for 12
//   minutes in all, network lost twice. A small l or v means that one is not working; a small s that
//   sound is still off ten minutes after the page opened (lib/system.ts warns the owner).
export function boardCode(h: BoardHealth): string {
  const n = (x: number, max: number) => Math.min(max, Math.max(0, Math.round(x)));
  return `c${h.chrome ?? '?'} ${h.lock ? 'L' : 'l'}${h.video ? 'V' : 'v'}${h.sound ?? ''} a${n(h.away, 999)}/${n(h.awayMs / 60_000, 999)}m o${n(h.offline, 999)}`.slice(
    0,
    24,
  );
}

const TICK_MS = 5000;
const AWAY_MS = 60_000; // hidden, or not running, for this long counts as a spell away
const DAY_MS = 24 * 3600_000;

export function useBoardAwake(sound: BoardHealth['sound'] = ''): string {
  const h = useRef<BoardHealth>({ chrome: null, lock: false, video: false, away: 0, awayMs: 0, offline: 0 });
  h.current.sound = sound;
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
    // WebM first: it is decoded in software at any size, where a TV chip's hardware decoder can
    // refuse a tiny H.264 picture after it was already chosen. MP4 is for browsers without WebM.
    for (const [src, type] of [
      ['/keepawake.webm', 'video/webm'],
      ['/keepawake.mp4', 'video/mp4'],
    ]) {
      const el = document.createElement('source');
      el.src = src;
      el.type = type;
      v.appendChild(el);
    }
    document.body.appendChild(v);
    const play = () => {
      if (document.hidden) return;
      // never loaded (the network blinked as the page opened) or broke since: fetch it again
      if (v.error || v.networkState === 3 || (v.readyState === 0 && !v.paused)) v.load();
      if (v.paused || v.readyState === 0) {
        const p = v.play() as Promise<void> | undefined; // very old browsers return nothing
        if (p && p.catch) p.catch(() => {});
      }
    };

    const wake = () => {
      hold();
      play();
    };
    wake();
    // Away, counted once per spell: a page that was covered or hidden (from when it was hidden to
    // when it showed again), or one that simply stopped running while showing (a gap between ticks).
    // A gap of a day or more is the box's clock being set, not the page being away.
    const spell = (ms: number) => {
      if (ms < AWAY_MS || ms > DAY_MS) return;
      s.away++;
      s.awayMs += ms;
    };
    let hiddenAt = document.hidden ? Date.now() : 0;
    let wasHidden = document.hidden; // since the last tick
    const seen = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        wasHidden = true;
      } else if (hiddenAt) {
        spell(Date.now() - hiddenAt);
        hiddenAt = 0;
      }
      wake();
    };
    document.addEventListener('visibilitychange', seen);
    const lost = () => s.offline++;
    window.addEventListener('offline', lost);

    let last = Date.now();
    const t = setInterval(() => {
      const now = Date.now();
      if (!wasHidden) spell(now - last); // hidden spells are measured by `seen`, not twice
      wasHidden = document.hidden;
      last = now;
      s.video = !v.paused && v.readyState >= 2;
      wake(); // a lock the device took back, or a video it stopped, is started again
      setCode(boardCode(s));
    }, TICK_MS);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('offline', lost);
      v.pause();
      v.remove();
    };
  }, []);
  return code;
}
