import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import type { Visit } from '../../lib/visit';

// The kiosk's diary of each visit (lib/visit.ts, app/kiosk/visit.ts): what it says after real
// visits, and that it holds nothing about the customer. That ordering does not depend on it is
// in resilience.spec.ts; what the server refuses is in api.spec.ts.
const OWNER = { 'x-staff-pin': '2468' }; // no owner PIN on this server: the staff PIN is the owner's

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});

const open = async (page: Page) => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await page.getByTestId('start').click();
};
const addTea = async (page: Page) => {
  await page.getByTestId('item-masala-tea').click();
  await page.getByTestId('add-to-order').click();
};
// The visit under way, as the kiosk holds it.
const draft = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('benne14.visit')!) as { id: string; orders: string[] });
// The visit that placed this order, once the server has it.
async function visitOf(request: APIRequestContext, has: (v: Visit) => boolean): Promise<Visit> {
  let found: Visit | undefined;
  await expect
    .poll(
      async () => {
        const day = await (await request.get('/api/admin/visits', { headers: OWNER })).json();
        found = (day.visits as Visit[]).find(has);
        return !!found;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  return found!;
}
const kinds = (v: Visit) => v.steps.map((s) => (s.v === undefined || s.k === 'qr' ? s.k : `${s.k}:${s.v}`));
// (this server's TV board is shared with busy.spec.ts: a paid order is seen out of the kitchen)
const clear = async (request: APIRequestContext, id: string) => {
  for (const to of ['cooking', 'ready', 'handed_over'])
    await request.post(`/api/orders/${id}/status`, { data: { to }, headers: OWNER });
};

test('a paid visit: every screen in turn, the wait for the QR, the order it placed, and no name', async ({
  page,
  request,
}) => {
  await open(page);
  await addTea(page);
  await page.getByTestId('cartbar').click();
  await page.getByPlaceholder('Your name').fill('Zebediah');
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-upi').click();
  await page.getByTestId('simulate-paid').click();
  await expect(page.getByTestId('token')).toBeVisible();
  const orderId = (await draft(page)).orders[0];
  await page.getByTestId('new-order').click();
  await expect(page.getByTestId('start')).toBeVisible();

  const v = await visitOf(request, (x) => x.orders.includes(orderId));
  expect(v).toMatchObject({ end: 'paid', reached: 'done', orders: [orderId], items: 1 });
  expect(v.total).toBeGreaterThan(0);
  expect(kinds(v)).toEqual([
    'screen:menu',
    'add:menu',
    'screen:cart',
    'row:more',
    'screen:pay',
    'method:upi',
    'screen:upi',
    'qr',
    'screen:done',
  ]);
  const qr = v.steps.find((s) => s.k === 'qr')!;
  expect(qr.v).toBeGreaterThanOrEqual(0);
  expect(qr.v).toBeLessThan(10_000);
  expect(v.secs).toBeLessThan(60);
  for (let i = 1; i < v.steps.length; i++) expect(v.steps[i].t).toBeGreaterThanOrEqual(v.steps[i - 1].t);
  expect(JSON.stringify(v)).not.toContain('Zebediah');
  // nothing of it stays on the kiosk once the server has it
  await expect
    .poll(() => page.evaluate(() => [localStorage.getItem('benne14.visit'), localStorage.getItem('benne14.visits')]))
    .toEqual([null, null]);
  await clear(request, orderId);
});

test('a QR left for "Other ways to pay", then paid on a second: one visit, two orders, and why', async ({
  page,
  request,
}) => {
  await open(page);
  await addTea(page);
  await page.getByTestId('cartbar').click();
  await page.getByPlaceholder('Your name').fill('Quillon');
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-upi').click();
  await expect(page.getByTestId('simulate-paid')).toBeVisible();
  await page.getByRole('button', { name: 'Other ways to pay' }).click();
  await page.getByTestId('pay-upi').click();
  await page.getByTestId('simulate-paid').click();
  await expect(page.getByTestId('token')).toBeVisible();
  const placed = (await draft(page)).orders;
  await page.getByTestId('new-order').click();

  expect(placed).toHaveLength(2);
  const status = async (id: string) => (await (await request.get(`/api/orders/${id}`)).json()).status as string;
  expect([await status(placed[0]), await status(placed[1])]).toEqual(['cancelled', 'new']);
  const paid = { id: placed[1] };
  const v = await visitOf(request, (x) => x.orders.includes(paid.id));
  expect(v.orders).toHaveLength(2);
  expect(v.orders[1]).toBe(paid.id);
  expect(v.end).toBe('paid');
  expect(kinds(v).filter((k) => k === 'leave:other' || k === 'method:upi' || k === 'qr')).toEqual([
    'method:upi',
    'qr',
    'leave:other',
    'method:upi',
    'qr',
  ]);
  const day = await (await request.get('/api/admin/visits', { headers: OWNER })).json();
  expect(day.road.again).toBeGreaterThanOrEqual(1);
  expect(day.road.leaves.other).toBeGreaterThanOrEqual(1);
  await clear(request, paid.id);
});

test('a customer who starts over, and one cut short by a reload: both are told apart from a sale', async ({
  page,
  request,
}) => {
  // the visit under way, by the id the kiosk gave it (other tests' kiosks are on this server too)
  const underWay = async () => (await draft(page)).id;
  await open(page);
  await addTea(page);
  await page.getByTestId('cartbar').click();
  await expect(page.getByTestId('cart-total')).toBeVisible();
  const first = await underWay();
  await page
    .locator('.k-cart')
    .getByRole('button', { name: /Start over/ })
    .click();
  await page.getByTestId('start-over-yes').click();
  await expect(page.getByTestId('start')).toBeVisible();
  const over = await visitOf(request, (x) => x.id === first);
  expect(over).toMatchObject({ end: 'over', reached: 'cart', orders: [], items: 1 });

  // the next customer is half-way through when the kiosk reloads (a new version, a crash)
  await page.getByTestId('start').click();
  await addTea(page);
  await page.getByTestId('cartbar').click();
  await expect(page.getByTestId('cart-total')).toBeVisible();
  const second = await underWay();
  expect(second).not.toBe(first);
  await page.reload();
  await expect(page.getByTestId('start')).toBeVisible();
  const cut = await visitOf(request, (x) => x.id === second);
  expect(cut).toMatchObject({ end: 'reload', reached: 'cart', orders: [], items: 1 });
  const day = await (await request.get('/api/admin/visits', { headers: OWNER })).json();
  expect(day.road.cutShort).toBeGreaterThanOrEqual(1);
});

test('the day of visits is the owner’s to read: PIN needed, a bad day asked for is today', async ({
  request,
  playwright,
  baseURL,
}) => {
  const stranger = await playwright.request.newContext({ baseURL, extraHTTPHeaders: {} });
  expect((await stranger.get('/api/admin/visits')).status()).toBe(401);
  await stranger.dispose();
  const today = (await (await request.get('/api/admin/visits', { headers: OWNER })).json()).day;
  for (const bad of ['yesterday', '2026-13-45', '%00', "2026-12-10'; drop table orders; --"]) {
    const r = await request.get(`/api/admin/visits?day=${encodeURIComponent(bad)}`, { headers: OWNER });
    expect(r.status(), bad).toBe(200);
    expect((await r.json()).day, bad).toBe(today);
  }
  const old = await (await request.get('/api/admin/visits?day=2026-01-05', { headers: OWNER })).json();
  expect(old).toMatchObject({ day: '2026-01-05', visits: [], road: { visits: 0 } });
});
