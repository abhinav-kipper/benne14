'use client';
// The kiosk's idle watch. Moved out of Kiosk.tsx as it was.
import { useEffect, useRef } from 'react';
import { IDLE_MS, type Screen } from './screens/shared';

// Idle watch: anything the customer does resets the timer (a tap, a finger moving, the menu
// scrolling, typing a name); on non-home screens ask "Still there?" before clearing.
// Gives back when the customer last did something, so "I'm still here" can reset it too.
export function useIdleWatch(screen: Screen, idle: boolean, setIdle: (v: boolean) => void) {
  const lastTouch = useRef(Date.now());
  useEffect(() => {
    const touch = () => {
      lastTouch.current = Date.now();
    };
    // scroll does not bubble, so it is caught on the way down; passive: never slows the scroll itself
    const acts = ['pointerdown', 'pointermove', 'touchstart', 'touchmove', 'wheel', 'keydown', 'input', 'scroll'];
    for (const a of acts) window.addEventListener(a, touch, { capture: true, passive: true });
    const t = setInterval(() => {
      if (
        screen !== 'home' &&
        screen !== 'done' &&
        screen !== 'upi' &&
        screen !== 'counter' &&
        !idle &&
        Date.now() - lastTouch.current > IDLE_MS
      )
        setIdle(true);
    }, 1000);
    return () => {
      for (const a of acts) window.removeEventListener(a, touch, { capture: true });
      clearInterval(t);
    };
  }, [screen, idle, setIdle]);
  return lastTouch;
}
