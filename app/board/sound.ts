'use client';
// The TV's sound: a ding-dong each time an order has more to collect (a plate given, or the whole order ready).
import { useEffect, useRef, useState } from 'react';
import { allGiven, isPartReady, parts, type Order } from '@/lib/orders';

// How much of each order can be collected: the plates given, and one more once the whole order is ready.
export function collectable(orders: Order[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of orders) {
    // every plate given is about to be "ready": the same news, so the same count (one chime, not two)
    if (o.status === 'ready' || (isPartReady(o) && allGiven(o))) m.set(o.id, parts(o).total + 1);
    else if (isPartReady(o)) m.set(o.id, parts(o).given);
  }
  return m;
}
// Did any order gain something to collect? Taking a tick back, or handing an order over, is not news.
export const rose = (before: Map<string, number>, now: Map<string, number>) =>
  [...now].some(([id, n]) => n > (before.get(id) ?? 0));

// The ding-dong (owner's pick, 2026-12-03): two bells, the second lower, drawn here so there is
// nothing to download. A bell is a note with a few higher partials that die away sooner.
const RING_S = 1.7; // from the ding to where the dong has mostly faded
function bell(c: AudioContext, f: number, t: number, len: number, vol: number) {
  for (const [m, v] of [
    [1, 1],
    [2.76, 0.5],
    [5.4, 0.25],
    [8.93, 0.12],
  ]) {
    const o = c.createOscillator(),
      g = c.createGain();
    o.type = 'sine';
    o.frequency.value = f * m;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol * v, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len / Math.sqrt(m));
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + len / Math.sqrt(m) + 0.05);
  }
}
// When the next ding-dong may start, in the audio clock's seconds: now, or when the one ringing ends.
// With one already waiting behind it there is nothing to add (null): plates given a second apart
// are one piece of news to the room, not a peal.
export const ringAt = (now: number, busyUntil: number): number | null =>
  busyUntil - now > RING_S ? null : Math.max(now, busyUntil);
function dingDong(c: AudioContext, busyUntil: number): number {
  const at = ringAt(c.currentTime, busyUntil);
  if (at === null) return busyUntil;
  bell(c, 659, at + 0.05, 1.6, 0.3);
  bell(c, 523, at + 0.6, 2.0, 0.3);
  return at + RING_S;
}

// A browser plays no sound until someone presses a key or taps the page, so the TV asks for one
// press of OK on the remote after every (re)start. `on` is null where the browser has no audio.
export function useBoardSound(orders: Order[] | null): boolean | null {
  const audio = useRef<AudioContext | null>(null);
  const [on, setOn] = useState<boolean | null>(null);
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
    const sync = () => setOn(ctx.state === 'running');
    const wake = () => {
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    };
    sync();
    ctx.addEventListener('statechange', sync);
    document.addEventListener('keydown', wake);
    document.addEventListener('pointerdown', wake);
    return () => {
      ctx.removeEventListener('statechange', sync);
      document.removeEventListener('keydown', wake);
      document.removeEventListener('pointerdown', wake);
      audio.current = null;
      ctx.close().catch(() => {});
    };
  }, []);
  const seen = useRef<Map<string, number> | null>(null);
  const busyUntil = useRef(0);
  useEffect(() => {
    if (!orders) return;
    const now = collectable(orders);
    // not on the first load: what was already waiting when the TV started is not news
    if (seen.current && rose(seen.current, now) && audio.current?.state === 'running')
      busyUntil.current = dingDong(audio.current, busyUntil.current);
    seen.current = now;
  }, [orders]);
  return on;
}
