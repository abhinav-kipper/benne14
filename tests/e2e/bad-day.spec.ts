import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

// A bad day, all of it in one sitting: the Wi-Fi drops every few seconds, the host answers the
// screens with its "verify your browser" page, a new version is released mid-service, the payment
// provider stops answering, and a customer walks off and pays late. Each of those has its own test
// elsewhere; this one runs them over the same kitchen screen and TV while orders keep coming, and
// then counts: every order that was paid for was cooked, shown and handed over, once, and nothing
// that was not paid for reached the kitchen.
//
// Same server as the InstaCollect suite (port 3108, the stand-in Easebuzz on 3199), after that suite
// has finished: both switch the stand-in "down", so they must not run side by side.
const FAKE = 'http://localhost:3199';
const PIN = '2468';
const H = { 'x-staff-pin': PIN };
const NAME = 'Badday';

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
  if (h.payments !== 'instacollect') throw new Error(`This suite needs PAYMENTS=instacollect, got ${h.payments}`);
});

interface O {
  id: string;
  token: string;
  status: string;
  total: number;
  given?: number[];
  lines: { qty: number }[];
  payRef?: string | null;
  customerName?: string | null;
}
let k = 0;
const place = async (r: APIRequestContext): Promise<O> =>
  (
    await r.post('/api/orders', {
      data: {
        key: `badday-${Date.now()}-${k++}`,
        type: k % 2 ? 'dine_in' : 'takeaway',
        name: NAME,
        payMethod: 'upi',
        lines: [{ itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] }],
      },
    })
  ).json();
const order = async (r: APIRequestContext, id: string): Promise<O> => (await r.get(`/api/orders/${id}`)).json();
const gateway = async (r: APIRequestContext, id: string, action: 'start' | 'check') =>
  (await r.post(`/api/orders/${id}/gateway`, { data: { action } })).json();
const pays = (r: APIRequestContext, id: string) => r.post(`${FAKE}/__ic/pay`, { data: { urn: id.replace(/-/g, '') } });
// A customer at the kiosk: order, QR, pays, and the kiosk hears it is paid.
const paidOrder = async (r: APIRequestContext): Promise<O> => {
  const o = await place(r);
  expect((await gateway(r, o.id, 'start')).kind).toBe('qr');
  expect((await pays(r, o.id)).ok()).toBe(true);
  await expect.poll(async () => (await gateway(r, o.id, 'check')).state, { timeout: 20_000 }).toBe('paid');
  return order(r, o.id);
};
const problems = async (r: APIRequestContext) =>
  ((await (await r.get('/api/admin/system', { headers: H })).json()).problems as { key: string }[]).map((p) => p.key);

// The cook, who does not give up: looks at the order, does the one next thing on the kitchen screen,
// and looks again, through whatever the screen is going through. One action per look, because a
// second tap on a dish that did get ticked would take the tick back.
const tap = (kitchen: Page, testId: string) =>
  kitchen
    .getByTestId(testId)
    .click({ timeout: 2500 })
    .catch(() => {});
async function cook(kitchen: Page, r: APIRequestContext, o: O) {
  await expect(async () => {
    const now = await order(r, o.id);
    if (now.status === 'ready' || now.status === 'handed_over') return;
    const ticked = (now.given ?? [])[0] === now.lines[0].qty;
    await tap(kitchen, now.status === 'cooking' && ticked ? `go-${o.token}` : `ln-${o.token}-0`);
    await kitchen.waitForTimeout(1200);
    expect((await order(r, o.id)).status).toBe('ready');
  }).toPass({ timeout: 90_000, intervals: [300, 800, 1500] });
}
async function handOver(kitchen: Page, r: APIRequestContext, o: O) {
  await expect(async () => {
    if ((await order(r, o.id)).status === 'handed_over') return;
    await kitchen
      .getByTestId(`ready-${o.token}`)
      .getByRole('button', { name: /handed over/i })
      .click({ timeout: 2500 })
      .catch(() => {});
    await kitchen.waitForTimeout(1200);
    expect((await order(r, o.id)).status).toBe('handed_over');
  }).toPass({ timeout: 90_000, intervals: [300, 800, 1500] });
}
// The customer's side of it: their number comes up on the TV as ready, at some point, however late.
const onTv = (tv: Page, o: O) =>
  expect(
    tv
      .locator(`[data-testid="board-hero"], [data-testid="board-ready-${o.token}"]`)
      .filter({ has: tv.locator('.num', { hasText: new RegExp(`^${o.token}$`) }) }),
  ).toBeVisible({ timeout: 60_000 });

const challenge = {
  status: 403,
  contentType: 'text/html',
  headers: { 'x-vercel-mitigated': 'challenge' },
  body: '<html>Security Checkpoint</html>',
};

test('a bad day: flaky Wi-Fi, the host’s check, a release, the payment provider down and a late payer, and no order is lost', async ({
  browser,
  request,
}) => {
  test.setTimeout(420_000);
  const state = { shut: false, released: false };
  const crashes: string[] = [];
  const screen = async (path: string, size: { width: number; height: number }) => {
    const ctx: BrowserContext = await browser.newContext({ viewport: size });
    const page = await ctx.newPage();
    await page.addInitScript((pin) => localStorage.setItem('benne14.staffPin', pin), PIN);
    page.on('pageerror', (e) => crashes.push(`${path}: ${e.message}`));
    await page.route('**/api/**', (r) => {
      const url = r.request().url();
      // (the two a screen only tells things through are let by: kinder than the real host, which
      // would answer those with its page too, but nothing on a screen waits for them)
      if (state.shut && !/\/api\/(beat|log)$/.test(url)) return r.fulfill(challenge);
      if (state.released && url.endsWith('/api/version')) return r.fulfill({ json: { build: 'the-next-build' } });
      return r.fallback();
    });
    await page.goto(path);
    return { ctx, page };
  };
  const kitchen = await screen('/kitchen', { width: 1280, height: 800 });
  const tv = await screen('/board', { width: 1920, height: 1080 });
  let kitchenLoads = 1;
  kitchen.page.on('load', () => kitchenLoads++);
  // payments the suite before this one left flagged on purpose: this day must add none
  const flagged = async () => (await problems(request)).filter((p) => p.startsWith('pay:')).length;
  const flaggedBefore = await flagged();
  const served: O[] = [];
  const serve = async (o: O) => {
    await cook(kitchen.page, request, o);
    await onTv(tv.page, o);
    await handOver(kitchen.page, request, o);
    served.push(o);
  };

  await test.step('a calm start', async () => {
    await serve(await paidOrder(request));
  });

  await test.step('the Wi-Fi drops every few seconds on both screens', async () => {
    const orders = [await paidOrder(request), await paidOrder(request)];
    let flapping = true;
    const flap = (async () => {
      while (flapping) {
        await Promise.all([kitchen.ctx.setOffline(true), tv.ctx.setOffline(true)]);
        await kitchen.page.waitForTimeout(2500);
        await Promise.all([kitchen.ctx.setOffline(false), tv.ctx.setOffline(false)]);
        await kitchen.page.waitForTimeout(3500);
      }
    })();
    try {
      for (const o of orders) await serve(o);
    } finally {
      flapping = false;
      await flap;
    }
  });

  await test.step('the host challenges both screens for a while', async () => {
    state.shut = true;
    const o = await paidOrder(request); // paid while the screens are shut out
    const before = kitchenLoads;
    await expect.poll(() => kitchenLoads, { timeout: 45_000 }).toBeGreaterThan(before); // the kitchen reloads to pass the check
    await expect(tv.page.getByText('reconnecting')).toBeVisible({ timeout: 30_000 }); // the TV waits where it is
    state.shut = false;
    await serve(o);
  });

  await test.step('a new version is released in the middle of service', async () => {
    const o = await paidOrder(request);
    const before = kitchenLoads;
    state.released = true;
    await kitchen.page.evaluate(() => window.dispatchEvent(new Event('focus'))); // its next version check, now
    await expect.poll(() => kitchenLoads, { timeout: 60_000 }).toBeGreaterThan(before);
    state.released = false;
    await serve(o);
  });

  let turnedAway: O;
  await test.step('the payment provider stops answering, then comes back', async () => {
    await request.post(`${FAKE}/__ic/down`, { data: { on: true } });
    try {
      turnedAway = await place(request);
      expect((await gateway(request, turnedAway.id, 'start')).kind).toBe('down');
      // what the kiosk does next: lets that order go, and offers the other ways to pay
      await request.post(`/api/orders/${turnedAway.id}/claim`, { data: { action: 'cancel' } });
      expect((await order(request, turnedAway.id)).status).toBe('cancelled');
      await expect.poll(() => problems(request), { timeout: 20_000 }).toContain('upi-down');
    } finally {
      await request.post(`${FAKE}/__ic/down`, { data: { on: false } });
    }
    await serve(await paidOrder(request));
    await expect.poll(() => problems(request), { timeout: 20_000 }).not.toContain('upi-down');
  });

  await test.step('a customer walks off and pays late: the screens find the payment', async () => {
    const o = await place(request);
    expect((await gateway(request, o.id, 'start')).kind).toBe('qr');
    expect((await pays(request, o.id)).ok()).toBe(true); // …and nobody at the kiosk to ask "is it paid?"
    await expect.poll(async () => (await order(request, o.id)).status, { timeout: 45_000 }).toBe('new');
    await serve(await order(request, o.id));
  });

  // ---- the count at closing time ----
  const mine = (
    (await (await request.get('/api/orders?view=today', { headers: { 'x-staff-pin': '2468' } })).json()) as O[]
  ).filter((o) => o.customerName === NAME);
  expect(served).toHaveLength(7);
  expect(mine).toHaveLength(8); // the seven served and the one the provider turned away
  const paid = mine.filter((o) => o.status !== 'cancelled');
  expect(paid.map((o) => o.status)).toEqual(Array(7).fill('handed_over'));
  expect(new Set(paid.map((o) => o.token)).size).toBe(7); // seven different numbers
  expect(new Set(paid.map((o) => o.payRef)).size).toBe(7); // each with its own payment
  expect(paid.every((o) => !!o.payRef)).toBe(true);
  expect(mine.filter((o) => o.status === 'cancelled').map((o) => o.id)).toEqual([turnedAway!.id]);
  // the kitchen has nothing of this day's left to do, and neither screen ever fell over
  for (const o of paid) {
    await expect(kitchen.page.getByTestId(`chit-${o.token}`)).toHaveCount(0);
    await expect(kitchen.page.getByTestId(`ready-${o.token}`)).toHaveCount(0);
  }
  await expect(kitchen.page.getByTestId('recover')).toHaveCount(0);
  await expect(tv.page.getByTestId('recover')).toHaveCount(0);
  expect(crashes).toEqual([]);
  expect(await flagged()).toBe(flaggedBefore); // no payment left to look into
  await kitchen.ctx.close();
  await tv.ctx.close();
});
