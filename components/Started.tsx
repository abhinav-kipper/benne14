'use client';
// Says "the app has started" to the page's own watchdog (components/StartWatch.tsx).
import { useEffect } from 'react';

export function Started() {
  useEffect(() => {
    (window as Window & { __b14started?: boolean }).__b14started = true;
  }, []);
  return null;
}
