import { describe, expect, it } from 'vitest';
import { isShopCode } from '@/lib/version';

describe('what counts towards the shop screens’ own version', () => {
  it('is everything a screen runs or is served by', () => {
    for (const path of [
      'app/kiosk/Kiosk.tsx',
      'app/kitchen/kitchen.css',
      'app/board/Board.tsx',
      'app/layout.tsx',
      'app/globals.css',
      'app/api/orders/route.ts',
      'app/api/version/route.ts',
      'components/Fit.tsx',
      'lib/client/poll.ts',
      'lib/menu.ts',
      'lib/pricing.ts',
      'public/fonts/big-shoulders-latin.woff2',
      'package-lock.json',
      'package.json',
      'next.config.ts',
      'supabase/migrations/0001_init.sql',
      'vercel.json',
      'lib/version.ts',
      'lib/tech.ts',
      'lib/system.ts',
      'lib/watch.ts',
      'lib/client/keep.ts',
      'app/api/beat/route.ts',
    ])
      expect(isShopCode(path), path).toBe(true);
  });
  it('is not the owner app, the notes, the tests or the tooling', () => {
    for (const path of [
      'app/admin/Admin.tsx',
      'app/admin/screens/Reports.tsx',
      'app/admin/admin.css',
      'app/api/admin/tech/route.ts',
      'lib/client/admin.ts',
      'lib/reports.ts',
      'app/menu/page.tsx',
      'app/menu/menu.css',
      'lib/menupage.ts',
      'app/menu/Seen.tsx',
      'app/api/seen/route.ts',
      'lib/seen.ts',
      'lib/notscreens.ts', // the list itself: a new customer page is added without reloading the shop
      'lib/opnames.ts',
      'docs/state.md',
      'tests/e2e/busy.spec.ts',
      'CLAUDE.md',
      'README.md',
      'playwright.config.ts',
      'vitest.config.ts',
      '.github/workflows/ci.yml',
      'scripts/serve-local.sh',
      'prototype/admin.html',
    ])
      expect(isShopCode(path), path).toBe(false);
  });
  it('counts a file when in doubt: a needless reload is safer than a missed one', () => {
    expect(isShopCode('lib/admin.ts')).toBe(true); // input cleaning the order route shares
    expect(isShopCode('app/administrator/page.tsx')).toBe(true);
    expect(isShopCode('lib/notes.md')).toBe(true); // only a note at the top level is known to be a note
  });
});
