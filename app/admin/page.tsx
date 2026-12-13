import type { Viewport } from 'next';
import Admin from './Admin';
import './admin.css';
import './ios.css';
import './closing.css';
import './store.css';
import './closing-sheets.css';
import './kiosk.css';

// Phone screens may be pinch-zoomed (the kiosk, kitchen and TV stay locked: see app/layout.tsx).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  themeColor: '#FBF7EF',
  // Android: the page shrinks to the space above the keyboard, so a sheet's Save button stays in
  // sight while an amount is typed (without this the keyboard lies over the bottom of the page)
  interactiveWidget: 'resizes-content',
};

export const metadata = { title: 'benne 14 — Owner', manifest: '/admin.webmanifest' };

export default function AdminPage() {
  return <Admin />;
}
