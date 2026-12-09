// Identifies one build. Set in next.config.ts (the git commit on Vercel, the build time elsewhere) and
// inlined into both the browser bundle and the server, so a screen can tell when the server is newer.
export const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? 'dev';

// The shop's screens (kiosk, kitchen, TV) have a version of their own: it changes only when code they
// run changes. A release that touches only the owner app, the notes or the tests leaves it as it was,
// so no screen in the shop reloads for it. (Every reload is a burst of requests from the shop's one
// internet address, which the host has answered with its "verify your browser" check: three times on
// 2026-11-30, each a few minutes after a release.) Worked out in next.config.ts from the files below.
export const SCREENS_ID = process.env.NEXT_PUBLIC_SCREENS_ID ?? BUILD_ID;

// Is this file part of what a shop screen runs or is served by? Everything is, unless it is plainly
// the owner app's alone, or never shipped at all. When in doubt a file counts: a needless reload is
// the old behaviour, a missed one would leave a screen running old code against a changed server.
const NOT_THE_SCREENS = [
  'app/admin/',
  'app/api/admin/',
  'lib/client/admin.ts',
  'lib/reports.ts',
  'app/menu/', // the customers' menu page on their own phones: no shop screen opens it
  'lib/menupage.ts',
  'docs/',
  'tests/',
  'prototype/',
  'scripts/',
  '.github/',
  '.claude/',
];
export function isShopCode(path: string): boolean {
  if (NOT_THE_SCREENS.some((p) => path.startsWith(p))) return false;
  if (
    !path.includes('/') &&
    /\.md$|^playwright.*\.ts$|^vitest.*\.ts$|^\.gitignore$|^\.prettier|^eslint\.config/.test(path)
  )
    return false;
  return true;
}
