import { defineConfig, devices } from '@playwright/test';
import { makeKioskKey } from './lib/kioskkey';

// Runs against a production build on the in-memory store (no Supabase needed).
// Two servers from the same build: the normal flow (test mode off) and test mode on.
const safeEnv = {
  STAFF_PIN: '2468',
  PAYMENTS: 'mock',
  MEMORY_CASH: '1', // tests place orders by cash; the switch itself is tested in admin.spec.ts
  MEMORY_FIRST_TOKEN: '1', // the specs name orders 1, 2, 3; the shop's day starts at 10 (whatsapp.spec.ts checks that)
  // Blank the Supabase vars so tests never write to the real database, even on a machine that has
  // them set (the specs check /api/health before anything else runs).
  NEXT_PUBLIC_SUPABASE_URL: '',
  SUPABASE_SECRET_KEY: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
};

// Made-up credentials shared by the stand-in Easebuzz and the server that talks to it. Not real keys.
const fakeGateway = { EASEBUZZ_KEY: 'FAKEKEY01', EASEBUZZ_SALT: 'FAKESALT01', FAKE_EASEBUZZ_PORT: '3199' };

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  forbidOnly: !!process.env.CI, // a stray test.only must not silently skip the rest in CI
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }], ['list']] : 'list',
  use: {
    trace: 'retain-on-failure',
    // Every test browser and API call acts as a tablet staff have set up as the kiosk (lib/kioskkey.ts).
    // The tests of the lock itself drop this header.
    extraHTTPHeaders: { 'x-kiosk-key': makeKioskKey(safeEnv.STAFF_PIN, '', 'e2etests0001') },
    // Machines with a preinstalled Chromium (e.g. cloud sessions) can point at it; CI downloads its own.
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  projects: [
    { name: 'flow', testMatch: 'order-flow.spec.ts', use: { baseURL: 'http://localhost:3100' } },
    { name: 'test-mode', testMatch: 'test-mode.spec.ts', use: { baseURL: 'http://localhost:3101' } },
    // API abuse + network failures: own server so its orders never disturb the flow suite's board checks.
    {
      name: 'robustness',
      testMatch: ['api.spec.ts', 'resilience.spec.ts', 'busy.spec.ts', 'clock.spec.ts', 'visits.spec.ts'],
      use: { baseURL: 'http://localhost:3102' },
    },
    // Owner dashboard: changes prices and sold-out state, so it gets a server of its own.
    {
      name: 'admin',
      testMatch: /\/(admin|money|kiosk-page)\.spec\.ts$/,
      use: { baseURL: 'http://localhost:3103' },
    },
    // The closing checklist: a server of its own, so its "every order handed over" line sees no other
    // suite's orders and its costs line adds no purchase to the Money tests' sums.
    { name: 'closing', testMatch: 'closing.spec.ts', use: { baseURL: 'http://localhost:3111' } },
    // The store and the fridge: a server of its own, so its counts and tubs start from nothing.
    { name: 'shelf', testMatch: 'shelf.spec.ts', use: { baseURL: 'http://localhost:3112' } },
    // Thanking customers on WhatsApp: a server of its own, because it sells orders and makes a code,
    // which would move the Money tests' figures and the owner app's latest change while they measure.
    { name: 'thanks', testMatch: 'thanks.spec.ts', use: { baseURL: 'http://localhost:3113' } },
    // The staff's counter app: a server of its own, so its cash and card orders never move the owner
    // app's or the Money tests' figures.
    { name: 'counter', testMatch: 'counter.spec.ts', use: { baseURL: 'http://localhost:3114' } },
    // SPARE mode, not what the shop runs: UPI through Easebuzz's payment page. A server with
    // PAYMENTS=easebuzz, talking to a stand-in Easebuzz. Kept green so the spare stays usable.
    { name: 'gateway', testMatch: 'gateway.spec.ts', use: { baseURL: 'http://localhost:3104' } },
    // What the shop runs: InstaCollect (PAYMENTS=instacollect), against the same stand-in Easebuzz.
    { name: 'instacollect', testMatch: 'instacollect.spec.ts', use: { baseURL: 'http://localhost:3108' } },
    // A bad day: every kind of trouble over the same screens while orders keep coming. On the
    // InstaCollect server once that suite is done (both switch the stand-in Easebuzz "down").
    {
      name: 'badday',
      testMatch: 'bad-day.spec.ts',
      dependencies: ['instacollect'],
      use: { baseURL: 'http://localhost:3108' },
    },
    // The stamp card: switching it on changes the kiosk's cart and the phone bill, so a server of its own.
    { name: 'stamps', testMatch: 'stamp-card.spec.ts', use: { baseURL: 'http://localhost:3109' } },
    // WhatsApp messages to customers: a server with made-up keys, talking to a stand-in for Meta.
    { name: 'whatsapp', testMatch: 'whatsapp.spec.ts', use: { baseURL: 'http://localhost:3110' } },
    // The open offer: it changes every cart on its server, so it runs on the stamp card's server once
    // that suite is done (and leaves no offer behind).
    {
      name: 'offer',
      testMatch: 'offer-trail.spec.ts',
      dependencies: ['stamps'],
      use: { baseURL: 'http://localhost:3109' },
    },
    // The test run: while one is on, every kiosk on its server places test orders. So it too waits
    // its turn on the stamp card's server (which has an owner PIN of its own, apart from the staff PIN).
    {
      name: 'testrun',
      testMatch: 'test-run.spec.ts',
      dependencies: ['offer'],
      use: { baseURL: 'http://localhost:3109' },
    },
    // One whole day, checked from every screen: a server to itself, so the day's totals are exactly its own.
    { name: 'day', testMatch: 'shop-day.spec.ts', use: { baseURL: 'http://localhost:3105' } },
    // A lunch rush and a long shift: hundreds of orders, so again a server of its own.
    { name: 'load', testMatch: 'rush.spec.ts', use: { baseURL: 'http://localhost:3106' } },
    // The owner app and the customer's bill as phones see them. An iPhone's browsers (Chrome included)
    // all run on Safari's engine, WebKit, so that is the second run. A machine pointed at its own
    // preinstalled Chromium (PW_CHROMIUM) has no WebKit and runs the Android half only; CI runs both.
    {
      name: 'android',
      testMatch: 'phones.spec.ts',
      use: { ...devices['Pixel 7'], baseURL: 'http://localhost:3107' },
    },
    ...(process.env.PW_CHROMIUM
      ? []
      : [
          {
            name: 'iphone',
            testMatch: 'phones.spec.ts',
            use: { ...devices['iPhone 14'], baseURL: 'http://localhost:3107', launchOptions: {} },
          },
        ]),
  ],
  // Servers start in order, so the second reuses the first one's build. reuseExistingServer: false keeps
  // every run on a fresh in-memory store, so leftover orders never leak between runs.
  webServer: [
    {
      command: 'npm run build && npx next start -p 3100',
      url: 'http://localhost:3100',
      timeout: 240_000,
      reuseExistingServer: false,
      env: { ...safeEnv, TEST_MODE: '0' },
    },
    {
      command: 'npx next start -p 3101',
      url: 'http://localhost:3101',
      timeout: 60_000,
      reuseExistingServer: false,
      // ready orders move to Collected after 4 s here (15 minutes in the shop), so a test can watch it
      env: { ...safeEnv, TEST_MODE: '1', AUTO_COLLECT_S: '4' },
    },
    {
      command: 'npx next start -p 3103',
      url: 'http://localhost:3103',
      timeout: 60_000,
      reuseExistingServer: false,
      // the owner's server has an owner PIN of its own; the others fall back to the staff PIN
      env: { ...safeEnv, TEST_MODE: '0', OWNER_PIN: '246810' },
    },
    {
      command: 'node tests/support/fake-easebuzz.mjs',
      url: 'http://localhost:3199/__txns',
      timeout: 30_000,
      reuseExistingServer: false,
      env: fakeGateway,
    },
    {
      command: 'npx next start -p 3111',
      url: 'http://localhost:3111',
      timeout: 60_000,
      reuseExistingServer: false,
      env: { ...safeEnv, TEST_MODE: '0', OWNER_PIN: '246810' },
    },
    {
      command: 'npx next start -p 3112',
      url: 'http://localhost:3112',
      timeout: 60_000,
      reuseExistingServer: false,
      env: { ...safeEnv, TEST_MODE: '0', OWNER_PIN: '246810' },
    },
    {
      command: 'npx next start -p 3113',
      url: 'http://localhost:3113',
      timeout: 60_000,
      reuseExistingServer: false,
      env: { ...safeEnv, TEST_MODE: '0', OWNER_PIN: '246810' },
    },
    {
      command: 'npx next start -p 3114',
      url: 'http://localhost:3114',
      timeout: 60_000,
      reuseExistingServer: false,
      env: { ...safeEnv, TEST_MODE: '0', OWNER_PIN: '246810' },
    },
    {
      command: 'npx next start -p 3104',
      url: 'http://localhost:3104',
      timeout: 60_000,
      reuseExistingServer: false,
      env: {
        ...safeEnv,
        ...fakeGateway,
        TEST_MODE: '0',
        PAYMENTS: 'easebuzz', // the spare payment-page gateway (the shop runs instacollect, port 3108)
        EASEBUZZ_PAY_URL: 'http://localhost:3199',
        EASEBUZZ_DASH_URL: 'http://localhost:3199',
      },
    },
    {
      command: 'npx next start -p 3105',
      url: 'http://localhost:3105',
      timeout: 60_000,
      reuseExistingServer: false,
      env: { ...safeEnv, TEST_MODE: '0', OWNER_PIN: '246810' },
    },
    {
      command: 'npx next start -p 3106',
      url: 'http://localhost:3106',
      timeout: 60_000,
      reuseExistingServer: false,
      env: { ...safeEnv, TEST_MODE: '0' },
    },
    {
      command: 'npx next start -p 3107',
      url: 'http://localhost:3107',
      timeout: 60_000,
      reuseExistingServer: false,
      env: { ...safeEnv, TEST_MODE: '0', OWNER_PIN: '246810' },
    },
    {
      command: 'npx next start -p 3108',
      url: 'http://localhost:3108',
      timeout: 60_000,
      reuseExistingServer: false,
      env: {
        ...safeEnv,
        ...fakeGateway,
        TEST_MODE: '0',
        PAYMENTS: 'instacollect',
        EASEBUZZ_WIRE_URL: 'http://localhost:3199',
      },
    },
    {
      command: 'npx next start -p 3109',
      url: 'http://localhost:3109',
      timeout: 60_000,
      reuseExistingServer: false,
      // STAMPS_CARD=1: the stamp card is held back everywhere else (lib/loyalty.ts); this server tries it
      env: { ...safeEnv, TEST_MODE: '0', OWNER_PIN: '246810', STAMPS_CARD: '1' },
    },
    {
      command: 'npx next start -p 3110',
      url: 'http://localhost:3110',
      timeout: 60_000,
      reuseExistingServer: false,
      // WhatsApp messages against the stand-in (made-up keys); both switches start on, a review
      // request goes at once after hand-over, and the sweep runs on every poll
      env: {
        ...safeEnv,
        TEST_MODE: '0',
        OWNER_PIN: '246810',
        WHATSAPP_TOKEN: 'FAKEWATOKEN',
        WHATSAPP_PHONE_ID: '1234567890',
        WHATSAPP_API_URL: 'http://localhost:3199/wa',
        MEMORY_WA: '1',
        MEMORY_FIRST_TOKEN: '', // as in the shop: the day's first order is number 10
        WA_REVIEW_MIN: '0',
        WA_EVERY_MS: '1',
      },
    },
    {
      command: 'npx next start -p 3102',
      url: 'http://localhost:3102',
      timeout: 60_000,
      reuseExistingServer: false,
      env: { ...safeEnv, TEST_MODE: '0' },
    },
  ],
});
