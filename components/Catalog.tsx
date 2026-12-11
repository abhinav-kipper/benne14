'use client';
// The menu a screen shows: the dishes in code plus the owner's changes from the dashboard
// (prices, names, sold out). One screen owns it (useMenu) and hands it to its parts through
// context (useCatalog), so nothing reads a hidden global and every render sees one consistent menu.
import { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';
import { api } from '@/lib/client';
import { BASE_CATALOG, mergeCatalog, type Catalog, type Overrides } from '@/lib/menu';

const CatalogContext = createContext<Catalog>(BASE_CATALOG);
export const CatalogProvider = CatalogContext.Provider;
export const useCatalog = () => useContext(CatalogContext);

export const KEPT_MENU = 'benne14.menu'; // where the kiosk keeps its copy (app/kiosk/menu.ts)

// The owner's changes as a screen last had them, read back from what it kept (`raw`). Null when
// there is no copy or it cannot be used: a copy is a convenience, and a bad one is simply not there.
export function savedMenu(raw: string | null, all = false): Catalog | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Overrides | null;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const cat = mergeCatalog(o, all);
    return cat.items.length ? cat : null;
  } catch {
    return null;
  }
}

// Starts from the menu in code and replaces it each time `reload` succeeds (it answers whether it
// did). If the request fails the screen keeps the last menu it had, so a network blip never empties
// the kiosk.
// `all`: hidden dishes too (the kitchen and the dashboard still show orders and sales of them).
// `keepAs`: a storage key. The screen then keeps the owner's changes on the device and starts from
// that copy after a reload, so a page that has just loaded shows the owner's menu and photos at once
// instead of the ones in code (seen on the kiosk on slow Wi-Fi, 2026-12-11). `known` says the menu
// showing is the owner's, from the copy or from the server; until then it is the one in code.
export function useMenu(all = false, keepAs?: string) {
  const [catalog, setCatalog] = useState<Catalog>(BASE_CATALOG);
  const [known, setKnown] = useState(false);
  // (a layout effect: the copy is in place before the browser draws the first frame, and the server's
  // HTML, which cannot know it, matches the first render)
  useLayoutEffect(() => {
    if (!keepAs) return;
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(keepAs);
    } catch {
      return; // no storage: the server's answer is the first menu
    }
    const cat = savedMenu(raw, all);
    if (!cat) return;
    setCatalog(cat);
    setKnown(true);
  }, [all, keepAs]);
  const reload = useCallback(
    () =>
      api
        .menu()
        .then((o) => {
          setCatalog(mergeCatalog(o, all));
          setKnown(true);
          if (keepAs)
            try {
              localStorage.setItem(keepAs, JSON.stringify(o));
            } catch {
              // full or refused: the next load starts from the menu in code, as it always did
            }
          return true;
        })
        .catch(() => false),
    [all, keepAs],
  );
  return { catalog, known, reload };
}
