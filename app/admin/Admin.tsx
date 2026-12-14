'use client';
// Owner dashboard (phone). Design: prototype/admin.html. Behind the owner PIN. This file holds the
// PIN gate and the tabs; each tab's screen lives in ./screens.
import { useCallback, useEffect, useRef, useState } from 'react';
import { CatalogProvider, useMenu } from '@/components/Catalog';
import { PinGate, OWNER_PIN_KEY as PIN_KEY } from '@/components/PinGate';
import { admin, api, ApiError, useLiveOrders, usePoll, useWatch, type SystemReport } from '@/lib/client';
import { Closing } from './screens/Closing';
import { Store } from './screens/Store';
import { System } from './screens/System';
import { Tech } from './screens/Tech';
import { History } from './screens/History';
import { KioskPage } from './screens/KioskPage';
import { Menu } from './screens/Menu';
import { Money } from './screens/Money';
import { Offers } from './screens/Offers';
import { Orders } from './screens/Orders';
import { Reports } from './screens/Reports';
import type { Tab } from './screens/shared';
import { Today } from './screens/Today';
import { Update } from './Update';
import { onBack } from './back';

export default function Admin() {
  const [pin, setPin] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('today');
  const [digits, setDigits] = useState(4);
  useEffect(() => {
    setPin(localStorage.getItem(PIN_KEY));
    setReady(true);
    api
      .pinDigits()
      .then((d) => setDigits(d.ownerDigits))
      .catch(() => {}); // offline: the pad takes four, and says so if that is wrong
  }, []);
  // A PIN the server stops accepting (changed in Vercel) sends the owner back to the PIN pad.
  const onAuthError = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) {
      localStorage.removeItem(PIN_KEY);
      setNote('The PIN was changed. Enter the new PIN.');
      setPin(null);
    }
  }, []);
  const pinRefused = useCallback(() => {
    localStorage.removeItem(PIN_KEY);
    setNote('The PIN was changed. Enter the new PIN.');
    setPin(null);
  }, []);
  const live = useLiveOrders(5000, 5000, pin, pinRefused); // the full list needs the PIN
  useWatch('owner', tab);
  // The shop's screens and anything that needs a look, for the line on Today and the System page.
  const [sys, setSys] = useState<SystemReport | null>(null);
  // Two reads can be out at once (the regular one, and the one straight after the owner changes
  // something); an older read that comes back last must not put the old picture back on screen.
  const sysRead = useRef(0);
  const loadSys = useCallback(async () => {
    if (!pin) return;
    try {
      const mine = ++sysRead.current;
      const report = await admin.system(pin);
      if (mine === sysRead.current) setSys(report);
    } catch (e) {
      onAuthError(e);
      return false;
    }
  }, [pin, onAuthError]);
  usePoll(loadSys, tab === 'system' ? 10_000 : 30_000, !!pin);
  // Dish photos for the reports, owner-made dishes included. Refreshed when the owner changes tab.
  const { catalog, reload } = useMenu(true);
  useEffect(() => {
    reload();
  }, [reload, tab]);
  // Android's Back on a page that opened from another goes to that page, not out of the app.
  // Technical and Kiosk sit on top of System, so each has its own step: Back never has to add one.
  const under =
    tab === 'system' || tab === 'tech' || tab === 'kiosk' || tab === 'closing' || tab === 'store'
      ? 'today'
      : tab === 'history'
        ? 'menu'
        : null;
  useEffect(() => {
    if (under) return onBack(() => setTab(under));
  }, [under]);
  const onTech = tab === 'tech' || tab === 'kiosk';
  useEffect(() => {
    if (onTech) return onBack(() => setTab('system'));
  }, [onTech]);
  // A notification opens a page: /admin?open=closing when the app was closed, or a word from the
  // service worker (public/sw.js) when it was open already. The address is put back to /admin.
  useEffect(() => {
    const show = (url: unknown) => {
      const open = typeof url === 'string' ? new URL(url, location.origin).searchParams.get('open') : null;
      if (open === 'closing' || open === 'store') setTab(open);
    };
    show(location.href);
    if (location.search) history.replaceState(history.state, '', location.pathname);
    const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
    const heard = (e: MessageEvent) => show((e.data as { open?: unknown } | null)?.open);
    sw?.addEventListener('message', heard);
    return () => sw?.removeEventListener('message', heard);
  }, []);
  const toConfirm = (live.orders ?? []).filter((o) => o.status === 'awaiting_cash').length;

  if (!ready) return null;
  if (!pin)
    return (
      <div className="adm">
        <PinGate
          who="owner"
          digits={digits}
          title="Owner"
          note={note}
          onPin={(p) => {
            localStorage.setItem(PIN_KEY, p);
            setNote(null);
            setPin(p);
          }}
        />
      </div>
    );
  const ctx = { pin, onAuthError };
  return (
    <CatalogProvider value={catalog}>
      <div className="adm-page">
        <div className="adm">
          {tab === 'today' && (
            <Today
              {...ctx}
              live={(live.orders ?? []).filter((o) => !o.test)}
              refreshLive={live.refresh}
              go={setTab}
              sys={sys}
            />
          )}
          {tab === 'system' && (
            <System
              {...ctx}
              sys={sys}
              reload={loadSys}
              back={() => setTab('today')}
              openTech={() => setTab('tech')}
              openKiosk={() => setTab('kiosk')}
            />
          )}
          {tab === 'tech' && <Tech {...ctx} back={() => setTab('system')} />}
          {tab === 'kiosk' && <KioskPage {...ctx} back={() => setTab('system')} />}
          {tab === 'closing' && <Closing {...ctx} back={() => setTab('today')} />}
          {tab === 'store' && <Store {...ctx} back={() => setTab('today')} />}
          {tab === 'orders' && <Orders {...ctx} refreshLive={live.refresh} />}
          {tab === 'menu' && <Menu {...ctx} openHistory={() => setTab('history')} />}
          {tab === 'offers' && <Offers {...ctx} />}
          {tab === 'money' && <Money {...ctx} />}
          {tab === 'reports' && <Reports {...ctx} />}
          {tab === 'history' && <History {...ctx} back={() => setTab('menu')} />}
          <Update />
          <nav className="tabs">
            {(['today', 'orders', 'menu', 'offers', 'money', 'reports'] as const).map((t) => (
              <button
                key={t}
                className={
                  tab === t ||
                  (t === 'menu' && tab === 'history') ||
                  (t === 'today' &&
                    (tab === 'system' || tab === 'tech' || tab === 'kiosk' || tab === 'closing' || tab === 'store'))
                    ? 'on'
                    : ''
                }
                onClick={() => setTab(t)}
                data-testid={`tab-${t}`}
              >
                {ICONS[t]}
                {t[0].toUpperCase() + t.slice(1)}
                {t === 'orders' && toConfirm > 0 && <span className="dot">{toConfirm}</span>}
              </button>
            ))}
          </nav>
        </div>
      </div>
    </CatalogProvider>
  );
}

const ICONS: Record<'today' | 'orders' | 'menu' | 'offers' | 'money' | 'reports', React.ReactNode> = {
  money: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18M16 15h2" />
    </svg>
  ),
  today: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 4h14v16l-2.3-1.5L14.3 20 12 18.5 9.7 20l-2.4-1.5L5 20z" />
      <path d="M9 9h6M9 13h4" />
    </svg>
  ),
  orders: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M8 6h12M8 12h12M8 18h12" />
      <circle cx="4" cy="6" r="1" fill="currentColor" />
      <circle cx="4" cy="12" r="1" fill="currentColor" />
      <circle cx="4" cy="18" r="1" fill="currentColor" />
    </svg>
  ),
  menu: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="13" r="7" />
      <circle cx="12" cy="13" r="3.5" />
      <path d="M12 3v3" />
    </svg>
  ),
  // a price tag
  offers: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 12V4h8l10 10-8 8z" />
      <circle cx="8" cy="9" r="1.4" fill="currentColor" />
    </svg>
  ),
  reports: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M5 20V11M10 20V5M15 20v-7M20 20V9" />
    </svg>
  ),
};
