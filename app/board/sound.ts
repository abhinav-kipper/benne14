'use client';
// The TV's chime: one each time an order has more to collect (a dish ticked, or the whole order ready).
import { useEffect, useRef, useState } from 'react';
import { allGiven, isPartReady, parts, type Order } from '@/lib/orders';
import { chime } from '@/lib/client';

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
  useEffect(() => {
    if (!orders) return;
    const now = collectable(orders);
    // not on the first load: what was already waiting when the TV started is not news
    if (seen.current && rose(seen.current, now) && audio.current?.state === 'running') chime(audio.current);
    seen.current = now;
  }, [orders]);
  return on;
}
