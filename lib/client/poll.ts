'use client';
// Polling, and the live-order hooks built on it.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Order } from '../orders';
import { api } from './api';
import { ApiError, net } from './http';

// Runs `fn` now and then every `ms`, one call at a time. It pauses while the page is hidden (a
// sleeping tablet or a phone in a pocket makes no requests) and catches up at once when it shows
// again or the device comes back online. After a failure it waits longer, up to MAX_BACKOFF_MS.
// `fn` returns false (or throws) to report a failed attempt. Returns a function that polls right now.
// `ms` may be a function: the gap is then read afresh before each wait, so a screen can ask less
// often while there is nothing to see without the polling being torn down and started again.
const MAX_BACKOFF_MS = 4000;
// Longer than any single request may take (12 s, lib/client/http.ts): a call still out after this is lost.
const STUCK_MS = 20_000;
const CHALLENGED_STREAK = 3; // the same count lib/client/screen.ts heals at
const CHALLENGED_RETRY_MS = 20_000;
const FROZEN_MS = 2000; // a call out this long when the page shows again was probably frozen with the page
const KEEP_PACE_MS = 15_000;
export function usePoll(fn: () => Promise<boolean | void>, ms: number | (() => number), on = true) {
  const latest = useRef(fn);
  latest.current = fn;
  const pace = useRef(ms);
  pace.current = ms;
  const fixed = typeof ms === 'number' ? ms : 0;
  const kick = useRef<() => void>(() => {});
  useEffect(() => {
    if (!on) return;
    let stop = false,
      timer: ReturnType<typeof setTimeout> | undefined,
      watchdog: ReturnType<typeof setTimeout> | undefined,
      running = false,
      again = false,
      fails = 0,
      doneAt = 0, // when the last call came back
      startedAt = 0, // when the call now out was sent
      turn = 0; // which call is the current one: an abandoned call's late answer is not acted on
    const every = () => {
      const p = pace.current;
      return typeof p === 'function' ? p() : p;
    };
    const run = async () => {
      if (stop) return;
      if (running) {
        again = true;
        return;
      } // asked while busy: go once more straight after
      clearTimeout(timer);
      if (document.hidden) return; // visibilitychange restarts it
      running = true;
      startedAt = Date.now();
      const mine = ++turn;
      // A call that never comes back must not stop the polling for good. It happens on phones: the
      // app is put away mid-request, the request is frozen with it, and its time limit never fires.
      // Without this, "running" stayed true and the screen showed "Loading…" until it was reloaded.
      clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        if (stop || turn !== mine || !running) return;
        turn++; // give up on that call
        running = false;
        again = false;
        fails++;
        run();
      }, STUCK_MS);
      let ok = true;
      try {
        ok = (await latest.current()) !== false;
      } catch {
        ok = false;
      }
      if (turn !== mine) return; // given up on meanwhile: a newer call has taken over
      clearTimeout(watchdog);
      running = false;
      doneAt = Date.now();
      fails = ok ? 0 : fails + 1;
      if (again && !stop) {
        again = false;
        run();
        return;
      }
      // fast polls back off up to MAX_BACKOFF_MS; slow ones retry sooner than their interval (15 s at most)
      const ms = every();
      const retry = Math.min(ms * 2 ** fails, ms > MAX_BACKOFF_MS ? Math.min(ms, 15_000) : MAX_BACKOFF_MS);
      // The host is challenging this screen (several such answers in a row): every further request
      // only feeds the check that is keeping it out, so it asks rarely until a real answer comes.
      const shut = !ok && net.streak >= CHALLENGED_STREAK;
      if (!stop) timer = setTimeout(run, ok ? ms : shut ? Math.max(retry, CHALLENGED_RETRY_MS) : retry);
    };
    // The page showed again, or the connection came back. A browser often says so three or four
    // times at once (visible, pageshow, focus, online), and on a Wi-Fi that drops all day that was
    // a small burst of requests from every screen each time. So: nothing extra while a call that
    // was only just sent is still out, and if the last answer is fresher than one interval, just
    // keep to the timetable. Three limits keep that from ever costing a screen its freshness:
    // a call out for a while (a phone put away mid-request) is followed by another at once, as
    // before; a poll slower than KEEP_PACE_MS (the owner's reports, refreshed on coming back to
    // them) always asks at once; and a wait longer than one interval (the device's clock was set
    // back) is not believed.
    const wake = () => {
      if (stop || document.hidden) return;
      if (running) {
        if (Date.now() - startedAt > FROZEN_MS) again = true;
        return;
      }
      const ms = every();
      const wait = ms - (Date.now() - doneAt);
      if (fails === 0 && doneAt && ms <= KEEP_PACE_MS && wait > 0 && wait <= ms) {
        clearTimeout(timer);
        timer = setTimeout(run, wait);
        return;
      }
      run();
    };
    kick.current = run;
    run();
    // pageshow and focus too: a phone bringing an installed app back does not always say "visible"
    const signs = ['online', 'pageshow', 'focus'] as const;
    document.addEventListener('visibilitychange', wake);
    for (const s of signs) window.addEventListener(s, wake);
    return () => {
      stop = true;
      clearTimeout(timer);
      clearTimeout(watchdog);
      document.removeEventListener('visibilitychange', wake);
      for (const s of signs) window.removeEventListener(s, wake);
    };
  }, [fixed, on]);
  return useCallback(() => kick.current(), []);
}

// Nothing a screen is waiting on: no order being paid for, cooked or waiting to be picked up.
// (Orders handed over a moment ago stay in the list for a while; they do not make the shop busy.)
export const isQuiet = (orders: Pick<Order, 'status'>[]) =>
  orders.every((o) => o.status === 'handed_over' || o.status === 'cancelled');

// How often the kitchen and the TV ask while an order is open. It was every 1.5 s until 2027-01-01:
// the requests are most of what the app costs to run, and an order still shows at most a second and a half later.
// (A tap on the kitchen's own screen never waits for this: it shows at once.)
export const BUSY_MS = 3000;
// The old pace is kept for two moments. After a missed answer the waits are counted up from it
// (usePoll: 3 s, then 4 s), as they always were: counted from BUSY_MS, two missed answers would put
// "reconnecting" on the TV. And while the TV holds back an order just made ready (app/board/hold.ts).
const FAST_MS = 1500;
export const paceOf = (quiet: boolean, up: boolean, busyMs: number, quietMs: number, news = false) =>
  !up || news ? FAST_MS : quiet ? quietMs : busyMs;

// Live orders for the kitchen, TV and dashboard. Polling instead of Supabase Realtime: simple,
// and fast enough for a few devices; `online` turns false after a failed fetch so screens can show it.
// With `quietMs`, a screen asks only that often while the shop is quiet (isQuiet), and goes back to
// `intervalMs` with the first answer that has an open order in it: an order appears on the pay
// screen's "pending" before it is paid, so the screens are usually back at full speed by then.
// `who`: 'wall' for the TV (the open list of what the wall shows), or the PIN of the screen asking
// (the kitchen's, the owner's). With no PIN yet (null) nothing is asked. `onDenied` is called when
// the server refuses the PIN (it was changed): the screen forgets it and asks again.
export function useLiveOrders(
  intervalMs = BUSY_MS,
  quietMs = intervalMs,
  who: 'wall' | string | null = 'wall',
  onDenied?: () => void,
  hasNews?: (orders: Order[]) => boolean, // told each answer: true while it must be checked again soon
) {
  const denied = useRef(onDenied);
  denied.current = onDenied;
  const [orders, setOrders] = useState<Order[] | null>(null);
  const quiet = useRef(false);
  quiet.current = !!orders && isQuiet(orders);
  const up = useRef(true); // did the last answer come? After a missed one the waits are the shorter ones (paceOf)
  const news = useRef(false);
  const [online, setOnline] = useState(true);
  const localAt = useRef(0);
  const refresh = usePoll(
    async () => {
      const started = Date.now();
      try {
        const data = who === 'wall' ? await api.wall() : await api.live(who!);
        // A poll that began before the latest tap on this screen carries stale state; dropping it
        // stops the order from flickering back (and replaying its animation) after a tap.
        if (started >= localAt.current) setOrders(data);
        // read by the very next wait, before React has drawn again
        quiet.current = isQuiet(data);
        news.current = hasNews?.(data) ?? false;
        up.current = true;
        setOnline(true);
      } catch (e) {
        // The server's own "no" to the PIN is not a lost connection: the screen asks for the PIN again.
        if (e instanceof ApiError && e.status === 401 && who !== 'wall') {
          denied.current?.();
          return;
        }
        up.current = false;
        setOnline(false);
        return false;
      }
    },
    quietMs === intervalMs ? intervalMs : () => paceOf(quiet.current, up.current, intervalMs, quietMs, news.current),
    who !== null,
  );
  const noteLocalChange = useCallback(() => {
    localAt.current = Date.now();
  }, []);
  return { orders, setOrders, online, refresh, noteLocalChange };
}

// Today's orders, newest first, for the history views. Polls only while `on` (e.g. the panel is open).
export function useTodayOrders(on: boolean, intervalMs = 10_000, pin: string | null = null) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  usePoll(
    async () => {
      setOrders(await api.today(pin!));
    },
    intervalMs,
    on && !!pin,
  );
  return orders;
}

// The TV's "Collected" row: the last few collected order numbers, nothing else.
// A number only joins it when an order leaves the live list, so it is fetched when `key` (the live
// list's ids) changes, and otherwise only every `intervalMs` as a safety net.
export function useCollected(intervalMs = 60_000, key = '') {
  const [list, setList] = useState<{ id: string; token: string; auto?: boolean }[]>([]);
  const refresh = usePoll(async () => {
    setList(await api.collected());
  }, intervalMs);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else refresh();
  }, [key, refresh]);
  return list;
}

// One order, polled. `missing` turns true when the server says it doesn't exist (a mistyped bill link);
// network errors keep the last known order instead.
export function useOrder(id: string | null, intervalMs = 1500) {
  return useOrderState(id, intervalMs).order;
}

export function useOrderState(id: string | null, intervalMs = 1500) {
  const [order, setOrder] = useState<Order | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    setOrder(null);
    setMissing(false);
  }, [id]);
  usePoll(
    async () => {
      try {
        setOrder(await api.order(id!));
        setMissing(false);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          setMissing(true);
          return;
        }
        return false;
      }
    },
    intervalMs,
    !!id,
  );
  return { order, missing };
}

// Ids that appeared for the first time within the last `ms`. Used so entrance animations play once
// per order, not again whenever a list re-sorts and React moves the card.
export function useFreshIds(ids: string[], ms = 1500): Set<string> {
  const firstSeen = useRef(new Map<string, number>());
  const [, tick] = useState(0);
  const now = Date.now();
  for (const id of ids) if (!firstSeen.current.has(id)) firstSeen.current.set(id, now);
  const fresh = new Set(ids.filter((id) => now - firstSeen.current.get(id)! < ms));
  useEffect(() => {
    if (!fresh.size) return;
    const t = setTimeout(() => tick((n) => n + 1), ms);
    return () => clearTimeout(t);
  });
  return fresh;
}
