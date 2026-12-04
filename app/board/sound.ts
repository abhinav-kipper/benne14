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
// What the TV remembers having announced. An order that is handed over keeps its count: if the
// kitchen takes the hand-over back it returns as ready, and that was already called. An order still
// being made is counted afresh, so one sent back to the tawa is called again. A hand-over taken back
// much later, once the order has left the TV's list (ten minutes), is called again: hold.ts shows it
// as new to the TV, and by then the customer has walked away.
export function remember(before: Map<string, number> | null, orders: Order[]): Map<string, number> {
  const m = new Map(before ?? []);
  const now = collectable(orders);
  for (const o of orders) if (o.status !== 'handed_over') m.set(o.id, now.get(o.id) ?? 0);
  return m;
}

// The ding-dong (owner's pick, 2026-12-03): two bells, the second lower, drawn here so there is
// nothing to download. A bell is a note with a few higher partials that die away sooner.
const LEAD_S = 0.7; // the quiet hum before the bells, to wake the speaker
const GAP_S = 8; // from one ding-dong to the next: a busy counter is called now and then, not rung at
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
// When the next ding-dong may start, in the audio clock's seconds, given when the last one started
// (`last`, null before the first): now, or GAP_S after the last. If the last one has not started yet
// it is already waiting for its turn and will speak for this news too (null): however fast orders
// come ready, the room hears one ding-dong every GAP_S at most.
export const ringAt = (now: number, last: number | null): number | null =>
  last === null ? now : last > now ? null : Math.max(now, last + GAP_S);
function dingDong(c: AudioContext, last: number | null): number | null {
  const at = ringAt(c.currentTime, last);
  if (at === null) return last;
  // The "ding" was sometimes lost and only the "dong" heard (owner, 2026-12-04). The suspected cause:
  // a TV's speaker goes to sleep in a silence and swallows the first moment of the next sound. A hum
  // too quiet to hear plays first to wake it. Not proven on the shop's TV: if the ding still goes
  // missing, make the hum louder or longer before trying anything else.
  const o = c.createOscillator(),
    g = c.createGain();
  o.frequency.value = 110;
  g.gain.value = 0.002;
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + LEAD_S + 0.1);
  bell(c, 659, at + LEAD_S, 1.6, 0.3);
  bell(c, 523, at + LEAD_S + 0.55, 2.0, 0.3);
  return at;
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
  const lastRing = useRef<number | null>(null);
  useEffect(() => {
    if (!orders) return;
    const now = collectable(orders);
    // not on the first load: what was already waiting when the TV started is not news
    if (seen.current && rose(seen.current, now) && audio.current?.state === 'running')
      lastRing.current = dingDong(audio.current, lastRing.current);
    seen.current = remember(seen.current, orders);
  }, [orders]);
  return on;
}
