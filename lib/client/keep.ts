'use client';
// A few small things a shop screen must not forget: which device it is, whether the kitchen's sound
// is on. They live in the browser's storage, and a copy goes in a cookie, because the kitchen
// tablet's browser empties its storage every few hours while its cookies stay (seen 2026-12-09: one
// cookie from 30 November, five new device ids in a day, and an alert for a kitchen screen "silent
// for 38 hours" while it was cooking). A cookie travels with every request to this site, so the only
// secret kept this way is the kitchen's staff PIN, on the owner's word (2026-12-09): the tablet
// already sends that PIN with each request it makes, and without the copy the cook was asked for it
// after every wipe. The owner's PIN is never copied.
const YEAR_S = 400 * 24 * 3600; // the longest a browser will keep a cookie

// The value of one cookie in a `document.cookie` string, or null.
export function cookieValue(all: string, name: string): string | null {
  for (const part of all.split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) {
      try {
        return decodeURIComponent(part.slice(at + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

// Which copy to believe: the storage's own, else the cookie's. `wiped` says the storage had lost it.
export function pickKept(stored: string | null, cookie: string | null): { value: string | null; wiped: boolean } {
  if (stored) return { value: stored, wiped: false };
  return { value: cookie || null, wiped: !!cookie };
}

function setCookie(name: string, value: string) {
  const secure = location.protocol === 'https:' ? '; secure' : '';
  document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${YEAR_S}; path=/; samesite=lax${secure}`;
}

// Read a kept value. Throws only if the browser has no storage at all (the caller decides what then).
export function kept(key: string, cookie: string): { value: string | null; wiped: boolean } {
  const got = pickKept(localStorage.getItem(key), cookieValue(document.cookie, cookie));
  if (got.value) keep(key, cookie, got.value); // put back whichever copy was missing, and renew the cookie
  return got;
}

export function keep(key: string, cookie: string, value: string) {
  localStorage.setItem(key, value);
  try {
    setCookie(cookie, value);
  } catch {
    // cookies off: the storage copy is all there is, as before
  }
}

// Drop a kept value from both places (a PIN the server no longer accepts must not come back).
export function forget(key: string, cookie: string) {
  try {
    document.cookie = `${cookie}=; max-age=0; path=/; samesite=lax`;
  } catch {
    // cookies off: there was no copy
  }
  localStorage.removeItem(key);
}
