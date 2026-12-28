import type { Viewport } from 'next';
import Counter from './Counter';
import './counter.css';

// A phone at the counter: it may be pinch-zoomed, like the owner app.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  themeColor: '#FBF7EF',
};

export const metadata = { title: 'benne 14 — Counter', manifest: '/counter.webmanifest' };

export default function CounterPage() {
  return <Counter />;
}
