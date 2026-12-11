'use client';
// Telling the owner app this screen is alive, and what goes wrong on it.
import { useEffect, useRef } from 'react';
import { BEAT_MS } from '../system';
import { BUILD_ID, SCREENS_ID } from '../version';
import { FOREIGN_KEY, net, timeLimit } from './http';
import { keep, kept } from './keep';
import { HEALED, serverAnswers } from './screen';
import { usePoll } from './poll';
import { takeWhy } from './why';

const DEVICE_KEY = 'benne14.device';
// Which of the shop's screens this device last showed, and where each lives: the plain address
// sends a returning device back to its screen (app/Landing.tsx).
export const SCREEN_KEY = 'benne14.screen';
export const SCREEN_PATH: Record<string, string> = {
  kiosk: '/kiosk',
  kitchen: '/kitchen',
  board: '/board',
  owner: '/admin',
};
let freshDevice = false; // this page load had to make a new id: the browser kept nothing from before
let wipedStorage = false; // the storage had lost the id and the cookie gave it back (lib/client/keep.ts)
const DEVICE_COOKIE = 'b14dev';
function deviceId(): string | null {
  try {
    const was = kept(DEVICE_KEY, DEVICE_COOKIE);
    if (was.value && /^[a-z0-9]{8,24}$/.test(was.value)) {
      wipedStorage ||= was.wiped;
      return was.value;
    }
    freshDevice = true;
    const id = (
      Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join('') +
      Date.now().toString(36)
    ).slice(0, 20);
    keep(DEVICE_KEY, DEVICE_COOKIE, id);
    return id;
  } catch {
    return null; // no storage: this screen goes unlisted, and works all the same
  }
}

// Send one error report. Never throws, never waits, and a screen stuck in a loop of errors sends
// only a few: the first ones say what is wrong.
let reported = 0;
export function reportError(source: 'kiosk' | 'kitchen' | 'board' | 'owner' | 'bill', error: unknown, where = '') {
  if (++reported > 5) return;
  try {
    const e = error instanceof Error ? error : new Error(typeof error === 'string' ? error : JSON.stringify(error));
    void fetch('/api/log', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source,
        message: `${where ? `${where}: ` : ''}${e.message}`.slice(0, 300),
        detail: (e.stack ?? '').slice(0, 2000),
        build: BUILD_ID,
        device: deviceId(),
      }),
    }).catch(() => {});
  } catch {
    // reporting must never be what breaks the screen
  }
}

// A note from a screen about itself, kept with the error reports but marked so it is never counted
// as one (lib/system.ts NOTE). Never throws, never waits.
function sendNote(kind: string, what: string, detail: string) {
  try {
    void fetch('/api/log', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: kind,
        message: `NOTE: ${what}`,
        detail: detail.slice(0, 2000),
        build: BUILD_ID,
        device: deviceId(),
      }),
    }).catch(() => {});
  } catch {
    // telling us about the browser must never be what breaks the screen
  }
}

// What this browser is, in the terms that decide whether a shop screen works: can it keep a cookie
// and its storage between restarts, is its clock right, does it say a program is driving it, how big
// is the screen, what does it know about its connection. Read once, a few seconds after the page loads.
const SEEN_COOKIE = 'b14seen';
let loadedBecause = 'not read'; // why this page loaded (why.ts), read once as the screen starts
export function browserDetails(now = Date.now()): string {
  const lines: string[] = [];
  const say = (k: string, v: unknown) => lines.push(`${k}: ${String(v)}`);
  say('this page load', loadedBecause);
  try {
    const nav = navigator as Navigator & {
      connection?: { effectiveType?: string; type?: string; downlink?: number; rtt?: number; saveData?: boolean };
      deviceMemory?: number;
      wakeLock?: unknown;
    };
    say('browser', nav.userAgent);
    say('says a program drives it', nav.webdriver ? 'YES' : 'no');
    const had = /(?:^|; )b14seen=(\d+)/.exec(document.cookie);
    say('cookies', nav.cookieEnabled ? 'on' : 'OFF');
    say(
      'cookie from an earlier visit',
      had ? `yes, first ${new Date(Number(had[1])).toISOString()}` : 'NO (first visit, or cookies are wiped)',
    );
    if (!had) document.cookie = `${SEEN_COOKIE}=${now}; max-age=31536000; path=/; samesite=lax`;
    say(
      'storage from an earlier visit',
      freshDevice
        ? 'NO (first visit, or storage is wiped)'
        : wipedStorage
          ? 'NO, it was wiped (this device is still known by its cookie)'
          : 'yes',
    );
    say('clock', net.skewMs == null ? 'not compared yet' : `${Math.round(net.skewMs / 1000)} s from the server's`);
    say('time zone', Intl.DateTimeFormat().resolvedOptions().timeZone);
    say(
      'screen',
      `${screen.width}x${screen.height}, page ${window.innerWidth}x${window.innerHeight}, pixel ratio ${window.devicePixelRatio}`,
    );
    say('WebAssembly', typeof WebAssembly === 'object' ? 'yes' : 'NO');
    say('wake lock', nav.wakeLock ? 'supported' : 'not supported');
    const c = nav.connection;
    say(
      'connection',
      c
        ? `${c.type ?? '?'} / ${c.effectiveType ?? '?'}, ${c.downlink ?? '?'} Mbit/s, ${c.rtt ?? '?'} ms${c.saveData ? ', data saver' : ''}`
        : 'not told',
    );
    say('online now', nav.onLine ? 'yes' : 'no');
    say('processor threads', nav.hardwareConcurrency ?? '?');
    say('memory', nav.deviceMemory ? `${nav.deviceMemory} GB` : 'not told');
    say('language', nav.language);
    say('host challenges so far', net.challenged);
  } catch (e) {
    say('could not read everything', e instanceof Error ? e.message : String(e));
  }
  return lines.join('\n');
}
const DETAILS_AFTER_MS = 8000; // after the first answers are in, so the clock has been compared

// One line per screen: say "I'm here" every half minute (which screen, what it is showing, its
// version) and report any error the screen did not handle itself.
export function useWatch(kind: 'kiosk' | 'kitchen' | 'board' | 'owner', screen = '') {
  const showing = useRef(screen);
  showing.current = screen;
  const toldChallenges = useRef(0);
  usePoll(async () => {
    const id = deviceId();
    if (!id) return;
    const r = await fetch('/api/beat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // a shop screen says which screens' version it runs: that is what tells whether it is behind
      body: JSON.stringify({ id, kind, screen: showing.current, build: kind === 'owner' ? BUILD_ID : SCREENS_ID }),
      signal: timeLimit(8000),
    }).catch(() => null);
    // The host challenged some of this screen's requests: say so once a request gets through again.
    if (r?.ok && net.challenged > toldChallenges.current) {
      toldChallenges.current = net.challenged;
      sendNote(
        kind,
        'challenged by the host',
        `${net.challenged} of this screen's requests were answered with the host's "verify your browser" page since it loaded; the last at ${new Date(net.lastChallenge).toISOString()}`,
      );
    }
  }, BEAT_MS);
  // once per page load: what this browser is
  useEffect(() => {
    if (loadedBecause === 'not read') loadedBecause = takeWhy(); // (once, though a dev build runs effects twice)
    const t = setTimeout(() => sendNote(kind, 'browser', browserDetails()), DETAILS_AFTER_MS);
    // this load was the screen reloading itself to get past the host's check: say that it worked
    try {
      const healed = (JSON.parse(sessionStorage.getItem(HEALED) ?? '[]') as number[]).filter(
        (x) => typeof x === 'number',
      );
      const last = healed[healed.length - 1];
      if (last && Date.now() - last < 60_000)
        sendNote(
          kind,
          'reloaded itself to pass the host’s check',
          `shut out at ${new Date(last).toISOString()}, back ${Math.round((Date.now() - last) / 1000)} s later; ${healed.length} such reload(s) in this sitting`,
        );
    } catch {
      // no storage: nothing to say
    }
    // …and what the answers that were not the shop's looked like, from before this load or during it
    const tell = setInterval(() => {
      try {
        const kept = sessionStorage.getItem(FOREIGN_KEY);
        if (!kept) return;
        const f = JSON.parse(kept) as { n: number; last: string };
        void serverAnswers()
          .then((up) => {
            if (!up) return; // still shut out: keep it for later
            sessionStorage.removeItem(FOREIGN_KEY);
            sendNote(kind, 'answered by something that was not the shop', `${f.n} such answer(s); the last: ${f.last}`);
          })
          .catch(() => {});
      } catch {
        // unreadable: drop it
        try {
          sessionStorage.removeItem(FOREIGN_KEY);
        } catch {
          // no storage at all
        }
      }
    }, 20_000);
    return () => {
      clearTimeout(t);
      clearInterval(tell);
    };
  }, [kind]);
  useEffect(() => {
    try {
      localStorage.setItem(SCREEN_KEY, kind);
    } catch {
      // no storage: the plain address will not know this device, and that is all
    }
  }, [kind]);
  useEffect(() => {
    // The TV's "showing" is its health code, which changes: as a prefix it would split one error into many groups.
    const where = () => (kind === 'board' ? '' : showing.current);
    const onError = (e: ErrorEvent) => reportError(kind, e.error ?? e.message, where());
    const onReject = (e: PromiseRejectionEvent) => reportError(kind, e.reason, where());
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onReject);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onReject);
    };
  }, [kind]);
}
