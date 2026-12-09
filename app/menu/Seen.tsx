'use client';
// Tells the shop "a menu was opened", once per phone per day, so the owner can see whether the
// table cards are used (lib/seen.ts). Nothing about the phone is sent. Shows nothing, and whatever
// goes wrong here the menu stays as it is.
import { useEffect } from 'react';

const KEY = 'benne14.seen.menu';

export function Seen() {
  useEffect(() => {
    try {
      const day = new Date().toDateString();
      let told = false;
      try {
        told = localStorage.getItem(KEY) === day;
      } catch {
        // no storage: this phone is counted on every visit
      }
      if (told) return;
      const from = new URLSearchParams(window.location.search).get('from');
      void fetch('/api/seen', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ what: 'menu', from }),
      })
        .then((r) => {
          if (r.ok) localStorage.setItem(KEY, day);
        })
        .catch(() => {});
    } catch {
      // counting must never be what breaks the menu
    }
  }, []);
  return null;
}
