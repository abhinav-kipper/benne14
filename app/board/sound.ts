'use client';
// The TV's sound (owner's pick, 2026-12-02): when a whole order is ready, a ding-dong, then "Order 23,
// ready" said twice; when only part of it is (a dish ticked), one soft note. The voice is recorded
// clips where the shop has put them in public/voice (voice.ts), else the box's own voice, else nothing
// but the ding-dong.
import { useEffect, useRef, useState } from 'react';
import { allGiven, isPartReady, parts, type Order } from '@/lib/orders';
import { announce, makeVoice, type Voice } from './voice';

// How much of each order can be collected: its ready lines, and one more once the whole order is ready.
export function collectable(orders: Order[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of orders) {
    // every dish ticked is about to be "ready": the same news, so the same count (one chime, not two)
    if (o.status === 'ready' || (isPartReady(o) && allGiven(o))) m.set(o.id, o.lines.length + 1);
    else if (isPartReady(o)) m.set(o.id, parts(o).ready.length);
  }
  return m;
}
// Did any order gain something to collect? Taking a tick back, or handing an order over, is not news.
export const rose = (before: Map<string, number>, now: Map<string, number>) =>
  [...now].some(([id, n]) => n > (before.get(id) ?? 0));

// What is news since last time: the numbers of orders that just became wholly ready (called out), and
// whether any other order gained a dish (a soft note).
export function news(before: Map<string, number>, orders: Order[]): { whole: string[]; part: boolean } {
  const now = collectable(orders);
  const whole: string[] = [];
  let part = false;
  for (const o of orders) {
    const n = now.get(o.id) ?? 0;
    if (n <= (before.get(o.id) ?? 0)) continue;
    if (n === o.lines.length + 1) whole.push(o.token);
    else part = true;
  }
  return { whole, part };
}

// A sound plays once someone has clicked or pressed a key on the page, after every (re)start, unless
// the box's browser is set to allow it from the start (docs/state.md, Gotchas). `on` is null where the
// browser has no audio. `quietLong`: sound has been off for ten minutes since the page opened, which the
// owner app is told about (lib/system.ts).
export const QUIET_WARN_MS = 10 * 60_000;
export function useBoardSound(orders: Order[] | null): { on: boolean | null; quietLong: boolean } {
  const audio = useRef<AudioContext | null>(null);
  const voice = useRef<Voice | null>(null);
  const [on, setOn] = useState<boolean | null>(null);
  const [quietLong, setQuietLong] = useState(false);
  useEffect(() => {
    const AC =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    let ctx: AudioContext;
    try {
      ctx = new AC();
    } catch {
      return;
    }
    audio.current = ctx;
    voice.current = makeVoice(ctx);
    const sync = () => setOn(ctx.state === 'running');
    const wake = () => {
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    };
    sync();
    ctx.addEventListener('statechange', sync);
    // every kind of press a box might send: a key, a mouse or touch, a click made by a remote's cursor
    const kinds = ['keydown', 'pointerdown', 'mousedown', 'touchstart', 'click'] as const;
    for (const k of kinds) window.addEventListener(k, wake, true);
    return () => {
      ctx.removeEventListener('statechange', sync);
      for (const k of kinds) window.removeEventListener(k, wake, true);
      audio.current = null;
      voice.current = null;
      ctx.close().catch(() => {});
    };
  }, []);
  // off for ten minutes in a row, whether since the page opened or since the box cut it later
  useEffect(() => {
    setQuietLong(false);
    if (on !== false) return;
    const t = setTimeout(() => setQuietLong(true), QUIET_WARN_MS);
    return () => clearTimeout(t);
  }, [on]);
  const seen = useRef<Map<string, number> | null>(null);
  const latest = useRef<Order[]>([]);
  useEffect(() => {
    if (!orders) return;
    latest.current = orders;
    // not on the first load: what was already waiting when the TV started is not news
    if (seen.current && audio.current?.state === 'running') {
      const n = news(seen.current, orders);
      // a number is called only while its order is still waiting to be collected
      const still = (t: string) => latest.current.some((o) => o.token === t && collectable([o]).size > 0);
      if (n.whole.length || n.part) announce(audio.current, voice.current, n.whole, n.part, still);
    }
    seen.current = collectable(orders);
  }, [orders]);
  return { on, quietLong };
}
