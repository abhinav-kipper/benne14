'use client';
// Screens that look after themselves (docs/go-live.md stage 2): reload after a deploy and at night,
// stay awake, know when the server is unreachable, restart on a long press of the logo.
import { useCallback, useEffect, useRef, useState } from 'react';
import { BUILD_ID, SCREENS_ID } from '../version';
import { call, endStreak, mitigated, net, timeLimit } from './http';
import { usePoll } from './poll';
import { reloadFor } from './why';

// After a deploy, open screens are still running the old code. This asks the server once a minute
// which build it runs and reloads the page when it differs, but only while `safe` is true (the
// kiosk passes "on the start screen", so a customer's order is never interrupted).
//
// The shop's screens share one internet address, and the host answers a sudden burst from one
// address with its "verify your browser" check (2026-11-30: a deploy reloaded every screen in the
// same second, and the TV, which cannot pass that check, was shut out for the evening). So each
// screen waits its own while after noticing a new build: `wait` is [shortest, longest] in ms and the
// moment is picked at random between them. (Each screen also notices the build on its own minute's
// check, so this spreads them out without promising an order; the nightly restart has fixed minutes.) A `wary` screen (the TV) also puts a reload off while
// the host has been challenging it: loading a page then is exactly what it cannot do.
export type Wait = readonly [min: number, max: number];
export const pickWait = ([min, max]: Wait, random = Math.random()) => Math.round(min + (max - min) * random);
// Has the host challenged this screen's requests in the last quarter of an hour?
const WARY_MS = 15 * 60_000;
export const challengedLately = (now = Date.now()) => !!net.lastChallenge && now - net.lastChallenge < WARY_MS;

// Is the shop's own server answering this screen, right now? Asked before any reload a screen
// decides on by itself. A reload with the Wi-Fi down leaves the browser's "No internet" page where
// the screen was, with nobody at the shop who knows to press anything; one while the host is
// challenging leaves the TV on the host's error page. The shop's Wi-Fi drops many times an hour,
// so "it answered a minute ago" is not enough.
const ASK_AGAIN_MS = 30_000;
export async function serverAnswers(): Promise<boolean> {
  if (navigator.onLine === false) return false;
  try {
    const r = await fetch('/api/ping', { cache: 'no-store', signal: timeLimit(6000) });
    return r.ok && !mitigated(r) && (r.headers.get('content-type') ?? '').includes('json');
  } catch {
    return false;
  }
}

export function useAutoReload(safe = true, wait: Wait = [0, 0], wary = false) {
  const target = useRef<string | null>(null);
  const dueAt = useRef(0);
  const asking = useRef(false);
  const askAgainAt = useRef(0);
  const ok = useRef(safe);
  ok.current = safe;
  const range = useRef(wait);
  range.current = wait;
  usePoll(async () => {
    // The screens' own version where the server gives one (lib/version.ts): a release of the owner
    // app alone then changes nothing here. A server from before that says only `build`.
    const v = await call<{ build: string; screens?: string }>('/api/version');
    const build = v.screens ?? v.build;
    const mine = v.screens ? SCREENS_ID : BUILD_ID;
    if (build && build !== mine && target.current !== build) {
      target.current = build;
      dueAt.current = Date.now() + pickWait(range.current);
    }
  }, 60_000);
  const maybeReload = useCallback(() => {
    const to = target.current;
    if (!to || Date.now() < dueAt.current) return;
    if (wary && challengedLately()) return;
    // Reload once per new build. If the page still isn't on that build afterwards (a misconfigured
    // build id), it must not reload again and again: remember which build we already reloaded for.
    try {
      if (sessionStorage.getItem(RELOADED_FOR) === to) return;
    } catch {
      return;
    }
    if (asking.current || Date.now() < askAgainAt.current) return;
    asking.current = true;
    void serverAnswers().then((up) => {
      asking.current = false;
      // no answer: ask again in half a minute, not at every look (each ask is a request from the
      // shop's one address, and that is the thing the host counts)
      if (!up) askAgainAt.current = Date.now() + ASK_AGAIN_MS;
      if (!up || !ok.current) return; // not reachable, or a customer began meanwhile: a later look tries again
      try {
        sessionStorage.setItem(RELOADED_FOR, to);
      } catch {
        return;
      }
      reloadFor('version');
    });
  }, [wary]);
  useEffect(() => {
    if (safe) maybeReload();
  });
  // also check at the moment it becomes safe, between two polls
  useEffect(() => {
    if (!safe) return;
    const t = setInterval(maybeReload, 5000);
    return () => clearInterval(t);
  }, [safe, maybeReload]);
}
const RELOADED_FOR = 'benne14.reloadedFor';

// A short two-note chime made in the browser (no audio files). Browsers only allow sound after a tap.
export function chime(ctx: AudioContext | null, notes = [880, 1320]) {
  if (!ctx) return;
  notes.forEach((f, i) => {
    const o = ctx.createOscillator(),
      g = ctx.createGain();
    o.frequency.value = f;
    o.type = 'sine';
    const t = ctx.currentTime + i * 0.16;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + 0.55);
  });
}

// Can the shop take an order right now (server reachable, database answering)? Asked every 10 s.
// A shop's Wi-Fi drops for a few seconds many times a day, and sending a customer to the counter
// for each of those costs more orders than it saves: the kiosk waits for three failed checks in a
// row over at least 25 seconds (about half a minute without the server) before it says so. A
// shorter gap is survived by the retry at checkout. The first good answer means up again.
const DOWN_AFTER_FAILS = 3;
const DOWN_AFTER_MS = 25_000;
export function useServerUp(on = true): [up: boolean, seen: () => void] {
  const [up, setUp] = useState(true);
  const fails = useRef(0);
  const firstFail = useRef(0);
  // Anything else that just got an answer from the server may say so: it is up.
  const seen = useCallback(() => {
    fails.current = 0;
    setUp(true);
  }, []);
  usePoll(
    async () => {
      try {
        await call<{ ok: boolean }>('/api/ping', { timeoutMs: 6000 });
        seen();
      } catch {
        if (!fails.current) firstFail.current = Date.now();
        // Several failures, and spread out: a tablet that has just woken up can fail a few times
        // within a second before its Wi-Fi is back, and that is not the shop being down.
        if (++fails.current >= DOWN_AFTER_FAILS && Date.now() - firstFail.current >= DOWN_AFTER_MS) setUp(false);
        return false;
      }
    },
    10_000,
    on,
  );
  return [up, seen];
}

// Keep the screen on: a kiosk, kitchen display or TV that dims or sleeps is a screen out of service.
// The browser drops the lock whenever the page is hidden, so it is asked for again each time it shows.
export function useAwake() {
  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<unknown> } };
    const hold = () => {
      if (!document.hidden) nav.wakeLock?.request('screen').catch(() => {});
    };
    hold();
    document.addEventListener('visibilitychange', hold);
    return () => document.removeEventListener('visibilitychange', hold);
  }, []);
}

// Start fresh once a night: a browser left running for weeks slows down and collects odd state.
// Between 4 and 5 am, once per night, and only when `safe` (nobody is in the middle of anything).
// Each screen from its own minute past four (`fromMinute`), so the shop's screens do not all load
// at once; a `wary` screen waits out a host challenge here too (see useAutoReload).
const NIGHTLY = 'benne14.nightly';
export function useNightlyReload(safe = true, fromMinute = 0, wary = false) {
  const ok = useRef(safe);
  ok.current = safe;
  useEffect(() => {
    let asking = false;
    const t = setInterval(() => {
      const now = new Date();
      if (now.getHours() !== 4 || now.getMinutes() < fromMinute || !ok.current) return;
      if (wary && challengedLately()) return;
      const night = now.toDateString();
      try {
        if (sessionStorage.getItem(NIGHTLY) === night) return;
      } catch {
        return;
      }
      if (asking) return;
      asking = true;
      void serverAnswers().then((up) => {
        asking = false;
        if (!up || !ok.current) return; // tried again next minute, for the rest of that hour
        try {
          sessionStorage.setItem(NIGHTLY, night);
        } catch {
          return;
        }
        reloadFor('nightly');
      });
    }, 60_000);
    return () => clearInterval(t);
  }, [fromMinute, wary]);
}

// The host is answering this screen's requests with its "verify your browser" page. A browser gets
// past that check only by loading a page, and then for an hour; a request made from a page that is
// already open cannot. So a screen whose answers have all been that page for HEAL_AFTER_MS reloads
// itself: its browser passes the check on the way in and the screen is working again in seconds
// (before this, the kitchen and kiosk stayed shut out until somebody restarted them). Only while
// `safe`; at most HEAL_MAX times in HEAL_WINDOW_MS, so a screen that comes back still challenged
// does not reload for ever. Not for the TV: its browser fails the check, and a reload would leave it
// on the host's error page (it waits instead, and asks less often: usePoll).
export const HEAL_STREAK = 3;
const HEAL_AFTER_MS = 8000;
const HEAL_MAX = 3;
const HEAL_WINDOW_MS = 30 * 60_000;
const HEAL_GAP_MS = 3 * 60_000;
export const HEALED = 'benne14.healed';
export function healDue(n: { streak: number; since: number }, past: number[], now: number): boolean {
  if (n.streak < HEAL_STREAK || !n.since || now - n.since < HEAL_AFTER_MS) return false;
  const recent = past.filter((t) => now - t < HEAL_WINDOW_MS);
  return recent.length < HEAL_MAX && recent.every((t) => now - t >= HEAL_GAP_MS);
}
// Reloading with no connection would swap the screen for the browser's own "No internet" page, and
// the shop's Wi-Fi drops many times an hour. So one last question is asked first, and the screen
// reloads only if the answer to that, just now, is the host's check page again.
let healing = false;
async function heal() {
  if (healing || navigator.onLine === false) return;
  healing = true;
  try {
    const r = await fetch('/api/ping', { cache: 'no-store', signal: timeLimit(6000) });
    if (mitigated(r) !== 'challenge') {
      if (r.ok) endStreak(); // the shop's server answered: there is nothing to get past
      return;
    }
    const past = (JSON.parse(sessionStorage.getItem(HEALED) ?? '[]') as number[]).filter((x) => typeof x === 'number');
    if (!healDue(net, past, Date.now())) return;
    sessionStorage.setItem(HEALED, JSON.stringify([...past, Date.now()].slice(-HEAL_MAX)));
    reloadFor('check');
  } catch {
    endStreak(); // no answer: the connection is down, and a reload now would lose the screen
  } finally {
    healing = false;
  }
}
export function useChallengeHeal(safe = true) {
  const ok = useRef(safe);
  ok.current = safe;
  useEffect(() => {
    const t = setInterval(() => {
      if (!ok.current) return;
      try {
        const past = (JSON.parse(sessionStorage.getItem(HEALED) ?? '[]') as number[]).filter(
          (x) => typeof x === 'number',
        );
        if (!healDue(net, past, Date.now())) return;
      } catch {
        return; // nowhere to count the tries: better shut out than reloading for ever
      }
      void heal();
    }, 2000);
    return () => clearInterval(t);
  }, []);
}

// Staff's way to unstick a screen with no keyboard: hold the logo for five seconds and it reloads.
const HOLD_RELOAD_MS = 5000;
export function useHoldToReload() {
  const t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stop = useCallback(() => clearTimeout(t.current), []);
  useEffect(() => stop, [stop]);
  return {
    onPointerDown: () => {
      stop();
      t.current = setTimeout(() => reloadFor('held'), HOLD_RELOAD_MS);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
  };
}
