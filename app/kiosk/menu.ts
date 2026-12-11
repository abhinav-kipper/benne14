'use client';
// When the kiosk reads the owner's menu, and whether it has it yet.
//
// A page that has just loaded knows only the menu written in code: older names, prices and photos,
// and dishes the owner has since taken off. It must not show that to a customer while the owner's
// menu is on its way (on the shop's Wi-Fi that can take seconds). So the kiosk keeps a copy of the
// owner's changes on the tablet and starts from it (components/Catalog.tsx), and a tablet with no
// copy holds its start screen back until the server has answered.
import { useEffect, useState } from 'react';
import { KEPT_MENU, useMenu } from '@/components/Catalog';
import { reportError } from '@/lib/client';
import type { Screen } from './screens/shared';

// A menu that did not load is asked for again on the start screen: soon at first, then less often,
// so a kiosk standing through a long outage adds little to what the shop's one address is asking.
const RETRY_MS = [5000, 10_000, 15_000];
const REFRESH_MS = 30_000; // a menu that did load is read again this often while a customer is choosing
// A tablet with no copy whose menu has not come after this long sends customers to the counter
// (the same screen as when the Wi-Fi is down) and comes back by itself when the menu arrives. It
// does not sell from the menu in code: that one lacks the owner's dishes and has older prices, so a
// customer would choose from the wrong menu and be refused at the pay step (owner's call, 2026-12-11).
export const NO_MENU_MS = 8000;

export function useKioskMenu(screen: Screen) {
  const { catalog, known, reload } = useMenu(false, KEPT_MENU);
  // The owner's changes (prices, names, sold out) are picked up each time the kiosk shows the start
  // screen, i.e. for every new customer. If it can't load, the kiosk keeps the last menu it had and
  // asks again while it stands there, so one lost request does not cost it the menu until the next
  // customer has come and gone.
  useEffect(() => {
    if (screen !== 'home') return;
    let over = false;
    let fails = 0;
    let t: ReturnType<typeof setTimeout> | undefined;
    const ask = () =>
      void reload().then((ok) => {
        if (!ok && !over) t = setTimeout(ask, RETRY_MS[Math.min(fails++, RETRY_MS.length - 1)]);
      });
    ask();
    return () => {
      over = true;
      clearTimeout(t);
    };
  }, [screen, reload]);
  // …and every half minute while a customer is choosing, so a price or sold-out change made on the
  // dashboard shows on the menu, the dish sheet and the cart's suggestions without waiting for the
  // next customer. (The server prices the order from the same menu at checkout either way.)
  useEffect(() => {
    if (screen !== 'menu' && screen !== 'cart') return;
    const t = setInterval(reload, REFRESH_MS);
    return () => clearInterval(t);
  }, [screen, reload]);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (known) return;
    const t = setTimeout(() => setWaited(true), NO_MENU_MS);
    return () => clearTimeout(t);
  }, [known]);
  // `known`: the menu in hand is the owner's, and an order can begin. It never goes back to false, so
  // `noMenu` can only be true on the start screen, before any order.
  const noMenu = !known && waited;
  // The kiosk still answers "I'm here, on the start screen" while it stands like this, so it says
  // what is wrong itself: otherwise the owner app would show a healthy kiosk that is taking no orders.
  useEffect(() => {
    if (noMenu)
      reportError('kiosk', new Error('customers are being sent to the counter until the menu loads'), 'no menu');
  }, [noMenu]);
  return { catalog, known, noMenu, loadMenu: reload };
}
