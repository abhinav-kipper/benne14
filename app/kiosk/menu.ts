'use client';
// When the kiosk reads the owner's menu, and whether it has it yet.
//
// A page that has just loaded knows only the menu written in code: older names, prices and photos,
// and dishes the owner has since taken off. It must not show that to a customer while the owner's
// menu is on its way (on the shop's Wi-Fi that can take seconds). So the kiosk keeps a copy of the
// owner's changes on the tablet and starts from it (components/Catalog.tsx), and a tablet with no
// copy holds its start screen back until the server has answered.
import { useEffect, useState } from 'react';
import { useMenu } from '@/components/Catalog';
import type { Screen } from './screens/shared';

const KEPT = 'benne14.menu';
const RETRY_MS = 5000; // a menu that did not load is asked for again this often, on the start screen
const REFRESH_MS = 30_000; // …and a menu that did, this often, while a customer is choosing
// A tablet with no copy whose menu will not load is not kept shut for it: after this long it takes
// orders from the menu in code, as every kiosk did before there was a copy. The server prices each
// order from the owner's menu either way, and refuses one the owner no longer offers.
export const START_ANYWAY_MS = 8000;

export function useKioskMenu(screen: Screen) {
  const { catalog, known, reload } = useMenu(false, KEPT);
  // The owner's changes (prices, names, sold out) are picked up each time the kiosk shows the start
  // screen, i.e. for every new customer. If it can't load, the kiosk keeps the last menu it had and
  // asks again while it stands there, so one lost request does not cost it the menu until the next
  // customer has come and gone.
  useEffect(() => {
    if (screen !== 'home') return;
    let over = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    const ask = () =>
      void reload().then((ok) => {
        if (!ok && !over) t = setTimeout(ask, RETRY_MS);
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
    const t = setTimeout(() => setWaited(true), START_ANYWAY_MS);
    return () => clearTimeout(t);
  }, [known]);
  // `known`: the menu showing is the owner's. `ready`: the kiosk may take an order.
  return { catalog, known, ready: known || waited, loadMenu: reload };
}
