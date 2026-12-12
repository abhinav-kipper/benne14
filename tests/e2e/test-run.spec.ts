import { expect, test, type Page } from '@playwright/test';

// The test run (owner app → System → Technical detail). On the stamp card's server (port 3109), after
// its suites: while a run is on, every kiosk there places test orders. This server has an owner PIN
// of its own, so "the staff PIN starts it, the owner PIN alone does not" can be told apart.
const OWNER = '246810';
const STAFF = '2468';
const H = { 'x-staff-pin': OWNER };
const TV_WAIT = 14_000; // the TV says good news seven seconds after the kitchen

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});
test.afterAll(async ({ request }) => {
  await request.post('/api/admin/testrun', { data: { on: false }, headers: H }); // never leave a run on
});
test.describe.configure({ mode: 'serial' });

const type = async (page: Page, pad: string, pin: string) => {
  for (const d of pin) await page.getByTestId(pad).getByRole('button', { name: d, exact: true }).click();
};
const today = async (page: Page) =>
  (await (await page.request.get('/api/orders?view=today', { headers: { 'x-staff-pin': '2468' } })).json()) as {
    id: string;
    token: string;
    test?: boolean;
  }[];

test('a test run: PIN to start, test orders through kiosk, kitchen and TV, and nothing in the day’s orders', async ({
  browser,
  request,
}) => {
  test.setTimeout(120_000);
  const before = (await (await request.get('/api/orders?view=today', { headers: { 'x-staff-pin': '2468' } })).json())
    .length as number;

  // Off: the kiosk is as it always is, and a test checkout is refused.
  const kiosk = await browser.newPage({ viewport: { width: 800, height: 1280 } });
  await kiosk.goto('/kiosk');
  await expect(kiosk.getByTestId('start')).toBeVisible();
  await expect(kiosk.getByTestId('test-banner')).toHaveCount(0);

  // The owner starts it from the Technical page: nothing happens without the staff PIN.
  const owner = await browser.newPage({ viewport: { width: 420, height: 900 } });
  await owner.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), OWNER);
  await owner.goto('/admin');
  await owner.getByTestId('sysline').click();
  await owner.getByTestId('open-tech').click();
  await owner.getByTestId('testrun-start').click();
  await owner.getByTestId('testrun-cancel').click(); // a way out
  await expect(owner.getByTestId('testrun-pin')).toHaveCount(0);
  await expect(owner.getByTestId('testrun-on')).toHaveCount(0);
  await owner.getByTestId('testrun-start').click();
  await type(owner, 'testrun-pin', '1111');
  await expect(owner.getByTestId('testrun-pin').getByTestId('pin-msg')).toHaveText('Wrong PIN. Try again.');
  expect((await (await request.get('/api/kiosk')).json()).test).toBe(false);
  await type(owner, 'testrun-pin', STAFF);
  await expect(owner.getByTestId('testrun-on')).toContainText('The kiosk is not taking real orders');
  await expect(owner.getByTestId('testrun-on')).toContainText(/Off by itself in (29|30) min/);

  // The kiosk says so on every screen, also one that was standing idle (it asks every 20 s).
  await expect(kiosk.getByTestId('test-banner')).toBeVisible({ timeout: 30_000 });
  await kiosk.getByTestId('start').click();
  await kiosk.getByTestId('item-masala-dosa').click();
  await kiosk.getByTestId('sheet').getByRole('button', { name: '+' }).last().click(); // two dosas
  await kiosk.getByTestId('add-to-order').click();
  await kiosk.getByTestId('cartbar').click();
  await expect(kiosk.getByTestId('test-banner')).toBeVisible();
  await kiosk.getByPlaceholder('Your name').fill('Tester');
  await kiosk.getByTestId('dine-in').click();
  const total = await kiosk.getByTestId('cart-total').textContent();
  await kiosk.getByTestId('continue-to-pay').click();
  // The pay step: the staff PIN in place of a QR. Back leaves the pay screen as it was.
  await kiosk.getByTestId('pay-upi').click();
  await expect(kiosk.getByTestId('test-pin')).toContainText('No money is taken');
  await kiosk.getByTestId('test-pin-back').click();
  await expect(kiosk.getByTestId('test-pin')).toHaveCount(0);
  await expect(kiosk.getByTestId('pay-upi')).toBeEnabled();
  await kiosk.getByTestId('pay-upi').click();
  await type(kiosk, 'test-pin', '1111'); // a wrong PIN: nothing is placed, and the pay screen says so
  await expect(kiosk.locator('.k-pay .err')).toContainText('Wrong staff PIN');
  await expect(kiosk.getByTestId('test-pin')).toHaveCount(0);
  await kiosk.getByTestId('pay-upi').click();
  await type(kiosk, 'test-pin', STAFF);
  await expect(kiosk.getByTestId('token').locator('.num')).toHaveText('T1');
  await expect(kiosk.getByTestId('done-test')).toContainText('no payment taken');
  await expect(kiosk.getByTestId('gateway-qr')).toHaveCount(0);

  // Kitchen: the same chit, stamped, worked like any other, one plate at a time.
  const kitchen = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await kitchen.addInitScript((pin) => localStorage.setItem('benne14.staffPin', pin), STAFF);
  await kitchen.goto('/kitchen');
  await expect(kitchen.getByTestId('chit-T1')).toContainText('Masala Dosa');
  await expect(kitchen.getByTestId('test-T1')).toHaveText('Test');
  await expect(kitchen.getByTestId('kitchen-testbar')).toBeVisible();
  await kitchen.getByTestId('ln-T1-0').click();
  await expect(kitchen.getByTestId('ln-T1-0')).toHaveAttribute('data-left', '1');

  // TV: part ready with the plate count, then ready, each marked as a test.
  const tv = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await tv.goto('/board');
  await expect(tv.getByTestId('board-hero')).toContainText('T1', { timeout: TV_WAIT });
  await expect(tv.getByTestId('board-hero')).toContainText('Test order');
  await expect(tv.getByTestId('board-hero-lines')).toContainText('1 of 2 Masala Dosa');
  await expect(tv.getByTestId('board-testbar')).toBeVisible();
  await kitchen.getByTestId('go-T1').click(); // Ready
  await expect(tv.locator('[data-testid="board-hero"]:not(.part)')).toContainText('T1', { timeout: TV_WAIT });

  // The phone bill says what it is, with no invoice number.
  const live = (await (await request.get('/api/orders', { headers: { 'x-staff-pin': '2468' } })).json()) as {
    id: string;
    token: string;
    test?: boolean;
  }[];
  const t1 = live.find((o) => o.token === 'T1')!;
  expect(t1.test).toBe(true);
  const bill = await browser.newPage({ viewport: { width: 400, height: 800 } });
  await bill.goto(`/r/${t1.id}`);
  await expect(bill.getByText('Test order, not a bill')).toBeVisible();
  await expect(bill.getByTestId('bill-invoice')).toHaveCount(0);
  await expect(bill.getByTestId('bill-total')).toContainText(total!.replace('₹', '')); // what the kiosk showed

  // Counted nowhere: not in the day's orders, the owner's lists or the takings.
  expect((await today(kiosk)).length).toBe(before);
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const rep0 = await (await request.get(`/api/admin/report?from=${day}&to=${day}`, { headers: H })).json();

  // A real order placed while the run is on (another tablet, the API) is as real as ever.
  const real = await (
    await request.post('/api/orders', {
      data: {
        key: `testrun-real-${Date.now()}`,
        type: 'dine_in',
        name: 'Real',
        payMethod: 'cash',
        lines: [{ itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] }],
      },
    })
  ).json();
  expect(real).toMatchObject({ status: 'awaiting_cash' });
  expect(real.test).toBeUndefined();
  expect(real.token).toMatch(/^\d+$/);
  expect((await request.post(`/api/orders/${real.id}/status`, { data: { to: 'new' }, headers: H })).ok()).toBe(true);
  const rep1 = await (await request.get(`/api/admin/report?from=${day}&to=${day}`, { headers: H })).json();
  expect(rep1.current.orders).toBe(rep0.current.orders + 1); // the real one counts, the test one never did
  expect(rep1.current.takings).toBe(rep0.current.takings + real.total);
  expect((await today(kiosk)).some((o) => o.token === 'T1' || o.test)).toBe(false);

  // The owner stops it: the kiosk is back to real orders, and the test order stays until it is done.
  await owner.getByTestId('testrun-count').scrollIntoViewIfNeeded();
  await expect(owner.getByTestId('testrun-count')).toContainText('1 test order today');
  await owner.getByTestId('testrun-stop').click();
  await expect(owner.getByTestId('testrun-start')).toBeVisible();
  expect((await (await request.get('/api/kiosk')).json()).test).toBe(false);
  expect(
    (
      (await (await request.get('/api/orders', { headers: { 'x-staff-pin': '2468' } })).json()) as { token: string }[]
    ).some((o) => o.token === 'T1'),
  ).toBe(true);
  const again = await browser.newPage({ viewport: { width: 800, height: 1280 } });
  await again.goto('/kiosk');
  await expect(again.getByTestId('start')).toBeVisible();
  await expect(again.getByTestId('test-banner')).toHaveCount(0);
  await again.getByTestId('start').click();
  await again.getByTestId('item-masala-tea').click();
  await again.getByTestId('add-to-order').click();
  await again.getByTestId('cartbar').click();
  await again.getByTestId('dine-in').click();
  await again.getByTestId('continue-to-pay').click();
  await again.getByTestId('pay-cash').click();
  await expect(again.getByTestId('at-counter')).toBeVisible(); // a real order: it waits for the money
  await expect(again.getByTestId('test-pin')).toHaveCount(0);

  // Handed over, the test order is off the rail and the TV, and the "Test run" bar goes with it
  // (it used to stay ten more minutes on an empty screen).
  await expect(kitchen.getByTestId('kitchen-testbar')).toBeVisible();
  const done = await request.post(`/api/orders/${t1.id}/status`, { data: { to: 'handed_over' }, headers: H });
  expect(done.ok()).toBe(true);
  await expect(kitchen.getByTestId('ready-T1')).toHaveCount(0, { timeout: TV_WAIT });
  await expect(kitchen.getByTestId('kitchen-testbar')).toHaveCount(0);
  await expect(tv.getByTestId('board-testbar')).toHaveCount(0, { timeout: TV_WAIT });
});

test('the test checkout is locked: kiosk key, staff PIN and a run that is on, all three', async ({
  request,
  playwright,
}) => {
  const body = {
    key: `testrun-lock-${Date.now()}`,
    type: 'dine_in',
    name: null,
    lines: [{ itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] }],
  };
  const ip = { 'x-forwarded-for': '10.9.9.1' };
  // no run on
  expect(
    (await request.post('/api/test-orders', { data: body, headers: { 'x-staff-pin': STAFF, ...ip } })).status(),
  ).toBe(409);
  // the owner PIN alone does not start one, nor does a wrong PIN
  for (const pin of [OWNER, '0000', undefined])
    expect(
      (await request.post('/api/admin/testrun', { data: { on: true, pin }, headers: { ...H, ...ip } })).status(),
    ).toBe(403);
  expect((await request.post('/api/admin/testrun', { data: { on: true, pin: STAFF }, headers: ip })).status()).toBe(
    401,
  );
  const on = await request.post('/api/admin/testrun', { data: { on: true, pin: STAFF }, headers: { ...H, ...ip } });
  expect(on.status()).toBe(200);
  expect(Date.parse((await on.json()).until) - Date.now()).toBeGreaterThan(29 * 60_000);
  // on: still nothing without the PIN, or from a screen that is not the kiosk
  expect((await request.post('/api/test-orders', { data: body, headers: ip })).status()).toBe(403);
  const stranger = await playwright.request.newContext({ baseURL: 'http://localhost:3109', extraHTTPHeaders: {} });
  expect(
    (await stranger.post('/api/test-orders', { data: body, headers: { 'x-staff-pin': STAFF, ...ip } })).status(),
  ).toBe(401);
  await stranger.dispose();
  // with all three: placed once per checkout key
  const a = await request.post('/api/test-orders', { data: body, headers: { 'x-staff-pin': STAFF, ...ip } });
  expect(a.status()).toBe(201);
  const again = await request.post('/api/test-orders', { data: body, headers: { 'x-staff-pin': STAFF, ...ip } });
  expect((await again.json()).id).toBe((await a.json()).id);
  expect(await a.json()).toMatchObject({ test: true, status: 'new' });
  // stopped: refused again
  expect((await request.post('/api/admin/testrun', { data: { on: false }, headers: H })).status()).toBe(200);
  expect(
    (
      await request.post('/api/test-orders', {
        data: { ...body, key: `${body.key}-2` },
        headers: { 'x-staff-pin': STAFF, ...ip },
      })
    ).status(),
  ).toBe(409);
});
