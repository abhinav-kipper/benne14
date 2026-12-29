import { expect, test, type Page, type Route } from '@playwright/test';
import { counterPaid } from '../support/kiosk';

// What happens when the shop's Wi-Fi drops, a request fails half-way, or a customer walks away.
const PIN = '2468';
const staff = async (page: Page) => page.addInitScript((pin) => localStorage.setItem('benne14.staffPin', pin), PIN);
const kioskTo = async (page: Page, itemId = 'masala-tea') => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await page.getByTestId('start').click();
  await page.getByTestId(`item-${itemId}`).click();
  await page.getByTestId('add-to-order').click();
  await page.getByTestId('cartbar').click();
};
const todayCount = async (page: Page) =>
  (await (await page.request.get('/api/orders?view=today', { headers: { 'x-staff-pin': '2468' } })).json())
    .length as number;

test('kitchen shows when it is offline and recovers by itself', async ({ page }) => {
  await staff(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/kitchen');
  await expect(page.getByText('No internet, reconnecting')).toHaveCount(0);
  await page.route('**/api/orders', (r) => r.abort('internetdisconnected'));
  await expect(page.getByText('No internet, reconnecting')).toBeVisible({ timeout: 5000 });
  await page.unroute('**/api/orders');
  await expect(page.getByText('No internet, reconnecting')).toHaveCount(0, { timeout: 5000 });
});

test('counter app: shows when it is offline, recovers by itself, and a confirm that did not go through changes nothing', async ({
  page,
  request,
}) => {
  const o = await (
    await request.post('/api/orders', {
      data: {
        key: `res-ctr-${Date.now()}`,
        type: 'takeaway',
        name: null,
        payMethod: 'cash',
        lines: [{ itemId: 'medu-vada', qty: 1, choices: {}, notes: [] }],
      },
    })
  ).json();
  await page.addInitScript((pin) => localStorage.setItem('benne14.counterPin', pin), '2468');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/counter');
  await expect(page.getByTestId(`counter-${o.token}`)).toBeVisible();
  await page.route('**/api/counter', (r) => r.abort('internetdisconnected'));
  await expect(page.getByTestId('counter-offline')).toBeVisible({ timeout: 10_000 });
  await page.unroute('**/api/counter');
  await expect(page.getByTestId('counter-offline')).toHaveCount(0, { timeout: 10_000 });
  // the confirm itself is lost on the way: the sheet says so and the order still waits
  await page.route(`**/api/counter/${o.id}`, (r) => r.abort('internetdisconnected'));
  await page.getByTestId(`counter-confirm-${o.token}`).click();
  await page.getByTestId('counter-yes').click();
  await expect(page.getByTestId('counter-error')).toContainText('No internet');
  expect((await (await request.get(`/api/orders/${o.id}`)).json()).status).toBe('awaiting_cash');
  await page.unroute(`**/api/counter/${o.id}`);
  await page.getByTestId('counter-yes').click();
  await expect(page.getByTestId('counter-done')).toBeVisible();
  expect((await (await request.get(`/api/orders/${o.id}`)).json()).status).toBe('new');
  for (const to of ['cooking', 'ready', 'handed_over'])
    await request.post(`/api/orders/${o.id}/status`, { data: { to }, headers: { 'x-staff-pin': '2468' } });
});

test('kiosk: a menu that did not load is asked for again while the kiosk stands at its start', async ({ page }) => {
  let asked = 0;
  await page.route('**/api/menu', (r) => (asked++ < 1 ? r.abort('internetdisconnected') : r.fallback()));
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await expect(page.getByTestId('start')).toBeDisabled();
  // nobody touches it: the second ask, a few seconds on, brings the menu and the wall of photos
  await expect(page.locator('.k-home .mosaic img')).toHaveCount(9, { timeout: 10_000 });
  await expect(page.getByTestId('start')).toBeEnabled();
  expect(asked).toBeGreaterThan(1);
});

test('kiosk: a tablet that has never had the menu and cannot get it sends customers to the counter, then comes back', async ({
  page,
}) => {
  let down = true;
  const fromCode: string[] = [];
  page.on('request', (r) => {
    if (/\/food\/[\w-]+\.jpg/.test(r.url())) fromCode.push(r.url());
  });
  await page.route('**/api/menu', (r) => (down ? r.abort('internetdisconnected') : r.fallback()));
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  // first it waits: no photos from the code, no order
  await expect(page.getByTestId('start')).toBeDisabled();
  await expect(page.getByTestId('counter-please')).toHaveCount(0);
  // …and when the menu has not come, it says where to order; the menu in code is never sold from
  await expect(page.getByTestId('counter-please')).toBeVisible({ timeout: 12_000 });
  await expect(page.getByTestId('start')).toBeDisabled();
  expect(fromCode).toEqual([]);
  // the menu loads again: the kiosk is back by itself, nobody touched it
  down = false;
  await expect(page.getByTestId('counter-please')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId('start')).toBeEnabled();
  await page.getByTestId('start').click();
  await expect(page.getByTestId('item-masala-dosa')).toBeVisible();
});

test('TV board shows when it is offline and recovers by itself', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/board');
  // one or two missed answers, as on a Wi-Fi that drops for a moment, show nothing
  let dropped = 0;
  await page.route('**/api/orders?view=board', (r) => (dropped++ < 2 ? r.abort('internetdisconnected') : r.fallback()));
  let shown = 0;
  for (let i = 0; i < 60 && dropped <= 2; i++) {
    shown += await page.getByText('reconnecting').count();
    await page.waitForTimeout(200);
  }
  expect(dropped).toBeGreaterThan(2); // the third answer got through
  await page.waitForTimeout(1000);
  shown += await page.getByText('reconnecting').count();
  expect(shown).toBe(0); // and the sign was never on screen
  await page.unroute('**/api/orders?view=board');
  // really gone: the sign shows after a few seconds, and leaves with the first answer
  await page.route('**/api/orders?view=board', (r) => r.abort('internetdisconnected'));
  await page.waitForTimeout(3000);
  await expect(page.getByText('reconnecting')).toHaveCount(0); // not yet
  await expect(page.getByText('reconnecting')).toBeVisible({ timeout: 12_000 });
  await page.unroute('**/api/orders?view=board');
  await expect(page.getByText('reconnecting')).toHaveCount(0, { timeout: 5000 });
});

// On a failing connection something in between (a router's "no internet" page, a sign-in page, a TV
// box's own offline screen) can answer 200 in the shop's place. The screens must read that as "no
// connection", keep what they were showing, and carry on when the real server is back.
for (const [what, body, type] of [
  ['a web page', '<html><body>No internet connection</body></html>', 'text/html'],
  ['an answer of the wrong shape', '{"status":"offline"}', 'application/json'],
] as const) {
  test(`TV board and kitchen survive ${what} sent in the server’s place`, async ({ page, browser }) => {
    const crashes: string[] = [];
    const foreign = (p: typeof page) =>
      p.route('**/api/orders**', (r) => r.fulfill({ status: 200, contentType: type, body }));
    await page.setViewportSize({ width: 1920, height: 1080 });
    page.on('pageerror', (e) => crashes.push(e.message));
    await page.goto('/board');
    await expect(page.getByTestId('board-ready')).toBeVisible();
    await foreign(page);
    await expect(page.getByText('reconnecting')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => window.dispatchEvent(new Event('focus'))); // every poll runs now, the Collected row's too
    await page.waitForTimeout(3000);
    await expect(page.getByTestId('board-ready')).toBeVisible(); // still the board, not a crash screen
    await page.unroute('**/api/orders**');
    await expect(page.getByText('reconnecting')).toHaveCount(0, { timeout: 5000 });

    const kitchen = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    kitchen.on('pageerror', (e) => crashes.push(e.message));
    await staff(kitchen);
    await kitchen.goto('/kitchen');
    await expect(kitchen.getByTestId('pass')).toBeVisible();
    await foreign(kitchen);
    await expect(kitchen.getByText('No internet, reconnecting')).toBeVisible({ timeout: 5000 });
    await expect(kitchen.getByTestId('pass')).toBeVisible();
    await kitchen.unroute('**/api/orders**');
    await expect(kitchen.getByText('No internet, reconnecting')).toHaveCount(0, { timeout: 5000 });
    await kitchen.close();
    expect(crashes).toEqual([]);
  });
}

test('kiosk: a stray answer while waiting for a UPI payment is never taken for "paid"', async ({ page }) => {
  await kioskTo(page);
  await page.getByTestId('takeaway').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-upi').click();
  await expect(page.locator('.k-upi')).toBeVisible();
  const before = await todayCount(page);
  // something in between answers every question about this order with JSON of its own
  await page.route('**/api/orders/*', (r) =>
    r.request().method() === 'GET'
      ? r.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"offline"}' })
      : r.fallback(),
  );
  await page.waitForTimeout(6000); // several checks have come back with the stray answer
  await expect(page.locator('.k-upi')).toBeVisible(); // still waiting for the payment
  await expect(page.getByTestId('token')).toHaveCount(0); // no order number for an unpaid order
  await page.unroute('**/api/orders/*');
  expect(await todayCount(page)).toBe(before);
  await page.getByRole('button', { name: 'Cancel order' }).click();
});

test('kiosk: a web page sent in the server’s place counts as the shop being unreachable, not as "all is well"', async ({
  page,
}) => {
  test.setTimeout(120_000); // real seconds: the kiosk waits about half a minute before it calls it an outage
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await expect(page.getByTestId('start')).toBeVisible();
  await page.route('**/api/ping', (r) =>
    r.fulfill({ status: 200, contentType: 'text/html', body: '<html>Sign in to Wi-Fi</html>' }),
  );
  await expect(page.getByTestId('counter-please')).toBeVisible({ timeout: 60_000 });
  await page.unroute('**/api/ping');
  await expect(page.getByTestId('counter-please')).toHaveCount(0, { timeout: 20_000 });
});

test('kiosk: a failed checkout shows a calm message, and trying again makes one order', async ({ page }) => {
  await kioskTo(page);
  await page.getByTestId('takeaway').click();
  await page.getByTestId('continue-to-pay').click();
  const before = await todayCount(page);
  await page.route(
    '**/api/orders',
    (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 500, body: '{"error":"boom"}' }) : r.continue()),
    { times: 1 },
  );
  await page.getByTestId('pay-cash').click();
  await expect(page.getByText("Your order didn't go through")).toBeVisible();
  await expect(page.getByText('boom')).toHaveCount(0); // no technical text for customers
  await page.getByTestId('pay-cash').click();
  await counterPaid(page);
  await expect(page.getByTestId('token')).toBeVisible();
  expect(await todayCount(page)).toBe(before + 1);
});

test('kiosk: if the reply is lost after the order was saved, retrying gives the same order number', async ({
  page,
}) => {
  await kioskTo(page);
  await page.getByTestId('takeaway').click();
  await page.getByTestId('continue-to-pay').click();
  const before = await todayCount(page);
  // The server receives and saves the order, but the answer never reaches the tablet
  await page.route(
    '**/api/orders',
    async (r) => {
      if (r.request().method() !== 'POST') return r.continue();
      await r.fetch();
      await r.abort('connectionreset');
    },
    { times: 1 },
  );
  await page.getByTestId('pay-cash').click();
  await expect(page.getByText("Your order didn't go through")).toBeVisible();
  expect(await todayCount(page)).toBe(before + 1);
  await page.getByTestId('pay-cash').click();
  await counterPaid(page);
  await expect(page.getByTestId('token')).toBeVisible();
  expect(await todayCount(page)).toBe(before + 1); // same checkout key → same order, not a duplicate
});

test('kiosk: while the QR is being fetched there is no "I\'ve paid" button to tap by mistake', async ({ page }) => {
  await kioskTo(page);
  await page.getByTestId('takeaway').click();
  await page.getByTestId('continue-to-pay').click();
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/orders/*/gateway', async (r) => {
    await held;
    await r.continue();
  });
  await page.getByTestId('pay-upi').click();
  await expect(page.locator('.k-upi .qrwait')).toBeVisible(); // "Getting your QR…"
  await expect(page.getByTestId('pay-loading')).toBeVisible();
  await expect(page.getByTestId('i-paid')).toHaveCount(0);
  await expect(page.locator('.k-upi')).not.toContainText('soundbox');
  await expect(page.locator('.k-upi .qrcard')).not.toContainText('Order');
  release();
  await expect(page.getByTestId('pay-loading')).toHaveCount(0);
  await expect(page.locator('.k-upi .qrcard img')).toBeVisible(); // this server uses the shop's own QR
  await expect(page.getByTestId('i-paid')).toBeEnabled();
});

test('kiosk: a double tap on a payment button places one order', async ({ page }) => {
  await kioskTo(page);
  await page.getByTestId('takeaway').click();
  await page.getByTestId('continue-to-pay').click();
  const before = await todayCount(page);
  await page.getByTestId('pay-cash').dblclick();
  await counterPaid(page);
  await expect(page.getByTestId('token')).toBeVisible();
  expect(await todayCount(page)).toBe(before + 1);
});

test('kitchen: a tap that fails offline says so, and the chit stays where it was', async ({ page }) => {
  const o = await (
    await page.request.post('/api/orders', {
      data: {
        key: `res-${Date.now()}`,
        type: 'takeaway',
        name: null,
        payMethod: 'cash',
        lines: [{ itemId: 'plain-dosa', qty: 1, choices: {}, notes: [] }],
      },
    })
  ).json();
  await page.request.post(`/api/orders/${o.id}/status`, { data: { to: 'new' }, headers: { 'x-staff-pin': PIN } });
  await staff(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/kitchen');
  const go = page.getByTestId(`go-${o.token}`);
  await expect(go).toContainText('Start', { timeout: 5000 });
  await page.route('**/status', (r) => r.abort('internetdisconnected'));
  await go.click();
  await expect(page.locator('.toast.err')).toContainText('No internet');
  await expect(go).toContainText('Start', { timeout: 5000 }); // back to the real state after the next poll
  expect((await (await page.request.get(`/api/orders/${o.id}`)).json()).status).toBe('new');
  await page.unroute('**/status');
  await go.click();
  await expect(go).toContainText('Packed'); // a takeaway's last button
});

test('kiosk: a customer who walks away mid-order is asked, then the kiosk starts fresh', async ({ page }) => {
  await page.clock.install();
  await kioskTo(page);
  await page.clock.runFor(122_000);
  await expect(page.getByText('Still there?')).toBeVisible();
  await page.clock.runFor(16_000);
  await expect(page.getByTestId('start')).toBeVisible();
  await page.getByTestId('start').click();
  await expect(page.getByTestId('cartbar')).toHaveCount(0); // cart was cleared
});

test('kiosk: an unpaid UPI QR expires after 5 minutes and frees the order', async ({ page }) => {
  await page.clock.install();
  await kioskTo(page);
  await page.getByTestId('takeaway').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-upi').click();
  const token = (await page.locator('.k-upi').getAttribute('data-token'))!; // not shown to the customer before paying
  await page.clock.runFor(301_000);
  await expect(page.getByTestId('start')).toBeVisible();
  const o = (
    await (await page.request.get('/api/orders?view=today', { headers: { 'x-staff-pin': '2468' } })).json()
  ).find((x: { token: string }) => x.token === token);
  expect(o.status).toBe('cancelled');
});

test('phone bill: when the stamp card cannot be fetched, the bill is the bill it always was', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const o = await (
    await page.request.post('/api/orders', {
      data: {
        key: `res-card-${Date.now()}`,
        type: 'dine_in',
        name: 'Asha',
        payMethod: 'cash',
        lines: [{ itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] }],
      },
    })
  ).json();
  const bill = async () => {
    await page.goto(`/r/${o.id}`);
    await expect(page.getByTestId('bill-total')).toContainText(String(o.total), { timeout: 8000 });
    await expect(page.getByTestId('bill')).toContainText('Masala Dosa');
    await expect(page.getByTestId('receipt-status')).toBeVisible();
    await expect(page.getByTestId('stamps')).toHaveCount(0);
    await expect(page.getByTestId('stamps-keep')).toHaveCount(0);
    return page.locator('.rcpt').innerText();
  };
  const asUsual = await bill(); // the card is off on this server: this is the bill as it has always been
  let asked = 0;
  for (const fail of [
    (r: Route) => r.abort(),
    (r: Route) => r.fulfill({ status: 500, json: { error: 'Something went wrong' } }),
    (r: Route) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>Just a moment…</html>' }),
    (r: Route) => r.fulfill({ status: 200, json: { state: 'card' } }), // an answer of the wrong shape
    (r: Route) => r.fulfill({ status: 200, json: null }),
  ]) {
    await page.unroute('**/api/orders/*/card');
    await page.route('**/api/orders/*/card', (r) => {
      asked++;
      return fail(r);
    });
    expect(await bill()).toBe(asUsual);
  }
  expect(asked).toBeGreaterThanOrEqual(5); // the card was asked for each time, and each failure was swallowed
  expect(errors).toEqual([]);
});

test('kiosk: if it cannot read its settings (the owner’s switches, the open offer), ordering still works', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const fail of [
    (r: Route) => r.abort(),
    (r: Route) => r.fulfill({ status: 500, json: { error: 'Something went wrong' } }),
    // an answer from before the open offer existed, or a mangled one: no `offer` in it
    (r: Route) =>
      r.fulfill({ status: 200, json: { codes: false, phone: false, cash: false, card: false, enrolled: true } }),
    (r: Route) =>
      r.fulfill({
        status: 200,
        json: { codes: false, phone: false, cash: false, card: false, enrolled: true, offer: 'x' },
      }),
  ]) {
    await page.unroute('**/api/kiosk');
    await page.route('**/api/kiosk', fail);
    const before = await todayCount(page);
    await kioskTo(page, 'masala-dosa');
    await expect(page.getByTestId('cart-total')).toHaveText('₹219');
    await expect(page.getByTestId('offer-trail')).toHaveCount(0);
    await page.getByTestId('dine-in').click();
    await page.getByTestId('continue-to-pay').click();
    await page.getByTestId('pay-upi').click();
    // the order is placed and its QR is up (left unpaid: this server's kitchen and TV are shared)
    await expect(page.getByTestId('simulate-paid')).toBeVisible();
    expect(await todayCount(page)).toBe(before + 1);
  }
  expect(errors).toEqual([]);
});

test('phone bill: a wrong link says so instead of loading forever', async ({ page }) => {
  await page.goto('/r/00000000-0000-0000-0000-000000000000');
  await expect(page.getByTestId('bill-missing')).toBeVisible({ timeout: 8000 });
});

test('kiosk: if a discount code can’t be checked, the cart says so and the order still goes through', async ({
  page,
}) => {
  await page.route('**/api/kiosk', (r) => r.fulfill({ json: { codes: true, phone: true, cash: true } }));
  await page.route('**/api/discounts/check', (r) => r.abort());
  await kioskTo(page);
  const before = await todayCount(page);
  await page.getByTestId('code-input').fill('WELCOME10');
  await page.getByTestId('code-apply').click();
  await expect(page.getByTestId('code-error')).toContainText('Couldn’t check the code');
  await expect(page.getByTestId('discount-row')).toHaveCount(0);
  await page.getByTestId('takeaway').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  await counterPaid(page);
  await expect(page.getByTestId('token')).toBeVisible();
  expect(await todayCount(page)).toBe(before + 1);
});

test('kiosk: reply lost, then the customer changes the order: the kitchen gets the new one only', async ({ page }) => {
  await kioskTo(page);
  await page.getByTestId('takeaway').click();
  await page.getByTestId('continue-to-pay').click();
  const before = await todayCount(page);
  await page.route(
    '**/api/orders',
    async (r) => {
      if (r.request().method() !== 'POST') return r.continue();
      await r.fetch(); // saved on the server…
      await r.abort('connectionreset'); // …but the tablet never hears
    },
    { times: 1 },
  );
  await page.getByTestId('pay-upi').click();
  await expect(page.getByText("Your order didn't go through")).toBeVisible();
  // back to the cart: one more tea, and cash instead of UPI
  await page.locator('.k-pay .back').click();
  await page.locator('.k-cart .step button').last().click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  await counterPaid(page);
  await expect(page.getByTestId('token')).toBeVisible();
  const today = await (await page.request.get('/api/orders?view=today', { headers: { 'x-staff-pin': '2468' } })).json();
  expect(today.length).toBe(before + 2);
  expect(today[0]).toMatchObject({ payMethod: 'cash', itemCount: 2 }); // what the customer finally ordered
  expect(today[1]).toMatchObject({ payMethod: 'upi', itemCount: 1, status: 'cancelled' }); // the lost one is withdrawn
  await expect(page.locator('.k-done .token .num')).toHaveText(today[0].token);
});

test('kiosk: a price changed while the customer was paying is shown before anything is charged', async ({ page }) => {
  await kioskTo(page);
  await page.getByTestId('takeaway').click();
  await page.getByTestId('continue-to-pay').click();
  const before = await todayCount(page);
  // the kiosk believes an older, cheaper menu: the server's total differs from what the screen shows
  await page.route('**/api/orders', async (r) => {
    if (r.request().method() !== 'POST') return r.continue();
    const body = r.request().postDataJSON();
    await r.continue({ postData: JSON.stringify({ ...body, expectTotal: body.expectTotal - 5 }) });
  });
  await page.getByTestId('pay-cash').click();
  await expect(page.locator('.k-pay .err')).toContainText('Prices just changed');
  expect(await todayCount(page)).toBe(before); // nothing was placed at the unseen price
});

// ---- Screens that look after themselves ----
test('kiosk: when the shop cannot take orders, customers are sent to the counter; it comes back by itself', async ({
  page,
}) => {
  await page.clock.install();
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await expect(page.getByTestId('start')).toBeVisible();
  await expect(page.getByTestId('counter-please')).toHaveCount(0);
  await page.route('**/api/ping', (r) => r.abort('internetdisconnected'));
  await page.clock.runFor(11_000); // one failed answer could be a blip
  await expect(page.getByTestId('counter-please')).toHaveCount(0);
  await page.clock.runFor(10_000); // a second: the Wi-Fi dropping for a moment, which it does many times a day
  await expect(page.getByTestId('counter-please')).toHaveCount(0);
  await page.clock.runFor(25_000); // about half a minute without the server: now customers are told
  await expect(page.getByTestId('counter-please')).toContainText('at the counter');
  // the database being down looks the same as no Wi-Fi
  await page.unroute('**/api/ping');
  await page.route('**/api/ping', (r) => r.fulfill({ status: 503, json: { ok: false } }));
  await page.clock.runFor(20_000);
  await expect(page.getByTestId('counter-please')).toBeVisible();
  await page.unroute('**/api/ping');
  await page.clock.runFor(20_000);
  await expect(page.getByTestId('counter-please')).toHaveCount(0);
  await page.getByTestId('start').click(); // and ordering works again
  await expect(page.getByTestId('item-masala-tea')).toBeVisible();
});

test('kiosk: a slow moment while an order is being placed never flashes "order at the counter"', async ({ page }) => {
  await page.clock.install();
  await kioskTo(page);
  await page.getByTestId('takeaway').click();
  await page.getByTestId('continue-to-pay').click();
  // the server answers nothing for a while: the order is held, and the "are you there?" checks fail
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/orders', async (r) => {
    if (r.request().method() !== 'POST') return r.continue();
    await held;
    await r.continue();
  });
  await page.route('**/api/ping', (r) => r.abort('internetdisconnected'));
  await page.getByTestId('pay-cash').click();
  await page.clock.runFor(11_000); // well under the 12 s an order may take, long enough for the checks to fail
  await expect(page.getByTestId('counter-please')).toHaveCount(0); // the customer still sees their own order going through
  await expect(page.getByTestId('pay-cash')).toBeDisabled();
  // the way they chose stays at full strength while it works; the other two step back
  await expect(page.getByTestId('pay-cash')).toHaveClass(/going/);
  await expect(page.getByTestId('pay-cash')).toHaveCSS('opacity', '1');
  await expect(page.getByTestId('pay-upi')).not.toHaveClass(/going/);
  await expect(page.getByTestId('pay-upi')).toHaveCSS('opacity', '0.55');
  release();
  await expect(page.getByTestId('at-counter')).toBeVisible(); // straight on to paying, no detour
  await expect(page.getByTestId('counter-please')).toHaveCount(0);
});

test('kiosk: two failed checks in the same second (a tablet waking up) are not an outage', async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 800, height: 1280 });
  // the kiosk's first check, on opening, gets its answer before anything goes wrong
  const firstCheck = page.waitForResponse('**/api/ping');
  await page.goto('/kiosk');
  await expect(page.getByTestId('start')).toBeVisible();
  await firstCheck;
  let pings = 0;
  await page.route('**/api/ping', (r) => {
    pings++;
    return r.abort('internetdisconnected');
  });
  // the tablet wakes: the browser says "online" twice before the Wi-Fi really is
  await page.evaluate(() => {
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('online'));
  });
  // (having just had an answer, the kiosk keeps to its ten seconds instead of asking twice at once)
  await page.clock.runFor(10_000);
  await expect.poll(() => pings).toBeGreaterThanOrEqual(1);
  await page.clock.runFor(1000);
  await expect(page.getByTestId('counter-please')).toHaveCount(0);
  await page.clock.runFor(15_000); // nor is a quarter of a minute without an answer
  await expect(page.getByTestId('counter-please')).toHaveCount(0);
  await page.clock.runFor(30_000); // still nothing after that: now it is an outage
  await expect(page.getByTestId('counter-please')).toBeVisible();
});

test('kiosk: a customer mid-order keeps their cart through an outage', async ({ page }) => {
  await page.clock.install();
  await kioskTo(page);
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
  await page.route('**/api/ping', (r) => r.abort('internetdisconnected'));
  await page.clock.runFor(46_000);
  await expect(page.getByTestId('counter-please')).toBeVisible();
  await page.unroute('**/api/ping');
  await page.clock.runFor(20_000);
  await expect(page.getByTestId('counter-please')).toHaveCount(0);
  await expect(page.getByTestId('cart-line')).toHaveCount(1);
});

test('the ping answers plainly and says nothing else', async ({ request }) => {
  const r = await request.get('/api/ping');
  expect(r.status()).toBe(200);
  expect(await r.json()).toEqual({ ok: true });
});

test('kitchen: twenty seconds without a connection says loudly that orders are not arriving', async ({ page }) => {
  await staff(page);
  await page.clock.install();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/kitchen');
  await page.route('**/api/orders', (r) => r.abort('internetdisconnected'));
  await page.clock.runFor(8_000);
  await expect(page.getByText('No internet, reconnecting')).toBeVisible();
  await expect(page.getByTestId('netdown')).toHaveCount(0); // a short blip stays a small note
  await page.clock.runFor(22_000);
  await expect(page.getByTestId('netdown')).toContainText('new orders are NOT arriving');
  await page.unroute('**/api/orders');
  await page.clock.runFor(10_000);
  await expect(page.getByTestId('netdown')).toHaveCount(0);
});

test('kitchen: a new order nobody has started for three minutes flashes; starting it stops that', async ({
  page,
  request,
}) => {
  const o = await (
    await request.post('/api/orders', {
      data: {
        key: `unstarted-${Date.now()}`,
        type: 'takeaway',
        name: null,
        payMethod: 'cash',
        lines: [{ itemId: 'masala-tea', qty: 1, choices: {}, notes: [] }],
      },
    })
  ).json();
  await request.post(`/api/orders/${o.id}/status`, { data: { to: 'new' }, headers: { 'x-staff-pin': PIN } });
  await staff(page);
  await page.clock.install();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/kitchen');
  const chit = page.getByTestId(`chit-${o.token}`);
  await expect(chit).toBeVisible();
  await expect(chit).not.toHaveClass(/waiting/);
  await page.clock.runFor(3 * 60_000 + 20_000);
  await expect(chit).toHaveClass(/waiting/);
  await page.getByTestId(`go-${o.token}`).click();
  await expect(chit).not.toHaveClass(/waiting/);
});

test('staff can restart any screen by holding the logo for five seconds', async ({ page }) => {
  await staff(page);
  for (const [path, size] of [
    ['/kiosk', { width: 800, height: 1280 }],
    ['/kitchen', { width: 1280, height: 800 }],
    ['/board', { width: 1920, height: 1080 }],
  ] as const) {
    await page.setViewportSize(size);
    await page.goto(path);
    const logo = page.locator('.logo').first();
    await expect(logo).toBeVisible();
    await page.evaluate(() => ((window as unknown as { mark?: boolean }).mark = true));
    await logo.dispatchEvent('pointerdown');
    await page.waitForTimeout(1500);
    await logo.dispatchEvent('pointerup'); // a short press does nothing
    expect(await page.evaluate(() => (window as unknown as { mark?: boolean }).mark)).toBe(true);
    await logo.dispatchEvent('pointerdown');
    // The page reloads under us: a look that lands mid-reload throws, so count it as "not yet".
    await expect
      .poll(
        () => page.evaluate(() => (window as unknown as { mark?: boolean }).mark).catch(() => 'reloading' as const),
        { timeout: 9000 },
      )
      .toBeUndefined();
  }
});

test('a screen that crashes says "One moment" and starts again by itself, but never loops', async ({ page }) => {
  await page.goto('/crash-test');
  await expect(page.getByTestId('crash-ok')).toBeVisible();
  // a kiosk's kept copy of the menu may be what crashed it: a crash drops the copy
  await page.evaluate(() => localStorage.setItem('benne14.menu', '{"items":{},"options":{}}'));
  await page.clock.install();
  await page.goto('/crash-test?boom=1');
  await expect(page.getByTestId('recover')).toContainText('One moment');
  expect(await page.evaluate(() => localStorage.getItem('benne14.menu'))).toBeNull();
  await page.clock.runFor(4500); // it reloads itself…
  await expect(page.getByTestId('recover')).toContainText('One moment'); // …into the same crash
  await page.clock.runFor(4500);
  // third crash within a minute: stop reloading and ask for staff
  await expect(page.getByTestId('recover')).toContainText('needs a hand');
  await expect(page.getByTestId('recover-reload')).toBeVisible();
});

test('kiosk: UPI down with no card or cash says "ask at the counter", and UPI is offered again after a minute', async ({
  page,
}) => {
  await page.clock.install();
  await page.route('**/api/orders/*/gateway', (r) => r.fulfill({ json: { kind: 'down' } }));
  // UPI only, whatever the tests before this one switched on at the shared server
  await page.route('**/api/kiosk', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const real = await (await r.fetch()).json();
    await r.fulfill({ json: { ...real, cash: false, card: false } });
  });
  await kioskTo(page);
  await page.getByTestId('takeaway').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-upi').click();
  const upi = page.getByTestId('pay-upi');
  await expect(upi).toBeDisabled();
  await expect(upi).toContainText('Not working right now');
  await expect(upi).toContainText('Please ask at the counter');
  await page.clock.runFor(61_000);
  await expect(upi).toBeEnabled();
});

test('owner app Money: no internet says so, keeps what was typed, and saves when it is back', async ({ page }) => {
  // (this server has no owner PIN of its own: the staff PIN opens the owner app)
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  let down = true;
  await page.route('**/api/admin/money*', (r) => (down ? r.abort() : r.fallback()));
  await page.goto('/admin');
  await page.getByTestId('tab-money').click();
  await expect(page.getByTestId('money-slip')).toContainText('Could not load');
  down = false;
  await page.getByTestId('money-week').click(); // any change of period loads again
  await expect(page.getByTestId('money-takings')).toBeVisible();
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-tile-sugar').click();
  await page.getByTestId('mn-row-0-amount').fill('90');
  down = true;
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('mn-err')).toContainText('no internet');
  await expect(page.getByTestId('mn-row-0-amount')).toHaveValue('90');
  down = false;
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('money-sheet')).toHaveCount(0);
});

test('owner app Reports: a refresh that fails leaves the report and says so; a new period that fails shows no old figures', async ({
  page,
}) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  let down = false;
  await page.route('**/api/admin/report*', (r) => (down ? r.abort() : r.fallback()));
  await page.goto('/admin');
  await page.getByTestId('tab-reports').click();
  const takings = page.getByTestId('report-takings');
  await expect(takings).toContainText('₹');
  await page.waitForTimeout(1100); // the figure counts up when it appears: past the longest a count can run
  const shown = await takings.textContent();
  // the phone comes back before its Wi-Fi has: the page asks again and is refused
  down = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('.i-reports .i-bad')).toBeVisible();
  await expect(takings).toHaveText(shown!); // the report it had is still there, and the page has not crashed
  await expect(page.getByText('One moment')).toHaveCount(0);
  // another period, still no internet: the error alone, never the last period's figures under the new date
  await page.getByTestId('range-day').click();
  await expect(page.locator('.i-reports .i-bad')).toBeVisible();
  await expect(takings).toHaveCount(0);
  down = false;
  await page.getByTestId('range-week').click();
  await expect(takings).toContainText('₹');
  await expect(page.locator('.i-reports .i-bad')).toHaveCount(0);
});

test('owner app Money: a bill whose save fails keeps its rows, and the retry saves it once', async ({
  page,
  request,
}) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  const H = { 'x-staff-pin': PIN };
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const trips = async () =>
    (await (await request.get(`/api/admin/money?from=${day}&to=${day}`, { headers: H })).json()) as {
      trips: { key: string; total: number; lines: unknown[] }[];
      tiles: { id: string; name: string }[];
    };
  // the purchase is lost once on the way; the new item made just before it is not
  let lose = 1;
  await page.route('**/api/admin/money', (r) =>
    r.request().method() === 'POST' && r.request().postData()?.includes('"trip"') && lose-- > 0
      ? r.abort()
      : r.fallback(),
  );
  await page.goto('/admin');
  await page.getByTestId('tab-money').click();
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-tile-onions').click();
  await page.getByTestId('mn-row-0-amount').fill('205');
  await page.getByTestId('mn-tile-ghee').click();
  await page.getByTestId('mn-row-1-amount').fill('790');
  await page.getByTestId('mn-find').fill('Jaggery');
  await page.getByTestId('mn-new').fill('60');
  await expect(page.getByTestId('mn-save')).toHaveText('Save bill · ₹1,055');
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('mn-err')).toContainText('no internet');
  await expect(page.getByTestId('mn-row-0-amount')).toHaveValue('205');
  await expect(page.getByTestId('mn-row-1-amount')).toHaveValue('790');
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('money-sheet')).toHaveCount(0);
  const d = await trips();
  const bills = d.trips.filter((t) => t.total === 1055);
  expect(bills).toHaveLength(1);
  expect(bills[0].lines).toHaveLength(3);
  expect(d.tiles.filter((t) => t.name === 'Jaggery')).toHaveLength(1); // made once, not again on the retry
  await request.post('/api/admin/money', { data: { removeTrip: bills[0].key }, headers: H });
});

test('owner app Money: a new item made but its answer lost is found again, not made twice, and the bill saves', async ({
  page,
  request,
}) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  const H = { 'x-staff-pin': PIN };
  // the item reaches the server and is made; its answer never comes back
  let lose = 1;
  await page.route('**/api/admin/money', async (r) => {
    if (r.request().method() === 'POST' && r.request().postData()?.includes('"item"') && lose-- > 0) {
      await r.fetch();
      return r.abort();
    }
    return r.fallback();
  });
  await page.goto('/admin');
  await page.getByTestId('tab-money').click();
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-find').fill('Palm sugar');
  await page.getByTestId('mn-new').fill('75');
  // the sheet reads the list again, finds the item it made, and saves the bill with it
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('money-sheet')).toHaveCount(0);
  expect(lose).toBe(0);
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const d = (await (await request.get(`/api/admin/money?from=${day}&to=${day}`, { headers: H })).json()) as {
    trips: { key: string; total: number; lines: { itemId: string }[] }[];
    tiles: { id: string; name: string }[];
  };
  const palm = d.tiles.filter((t) => t.name === 'Palm sugar');
  expect(palm).toHaveLength(1);
  const saved = d.trips.filter((t) => t.lines[0].itemId === palm[0].id);
  expect(saved).toHaveLength(1);
  expect(saved[0].total).toBe(75);
  await request.post('/api/admin/money', { data: { removeTrip: saved[0].key }, headers: H });
});

test('owner app Money: a new name whose item was made and then taken off the list is said, not used', async ({
  page,
}) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  const H = { 'x-staff-pin': PIN };
  // the item is made, taken off the list on another phone, and the answer to this one is lost
  let lose = 1;
  await page.route('**/api/admin/money', async (r) => {
    if (r.request().method() === 'POST' && r.request().postData()?.includes('"item"') && lose-- > 0) {
      const { item } = (await (await r.fetch()).json()) as { item: { id: string } };
      await page.request.post('/api/admin/money', { data: { hideItem: item.id }, headers: H });
      return r.abort();
    }
    return r.fallback();
  });
  let trips = 0;
  page.on('request', (q) => q.method() === 'POST' && q.postData()?.includes('"trip"') && trips++);
  await page.goto('/admin');
  await page.getByTestId('tab-money').click();
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-find').fill('Kokum');
  await page.getByTestId('mn-new').fill('65');
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('mn-off-list')).toContainText('Kokum was taken off the list.');
  await expect(page.getByTestId('mn-err')).toHaveCount(0);
  await expect(page.getByTestId('money-sheet')).toBeVisible();
  expect(lose).toBe(0);
  expect(trips).toBe(0); // nothing saved against an item taken off the list
});

test('owner app Money: a count whose check cannot reach the server says so', async ({ page }) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  let down = true;
  await page.route('**/api/admin/money?*', (r) =>
    down && r.request().url().includes('countAmount') ? r.abort() : r.fallback(),
  );
  await page.goto('/admin');
  await page.getByTestId('tab-money').click();
  await page.getByTestId('money-store').click();
  await expect(page.getByTestId('mn-count-err')).toHaveText('Could not check that figure. Check the internet.');
  await expect(page.getByTestId('mn-count-next')).toHaveCount(0);
  // back on line, the next figure typed is checked
  down = false;
  await page.getByTestId('mn-count-amount').fill('');
  await page.getByTestId('mn-count-amount').fill('0');
  await expect(page.getByTestId('mn-count-err')).toHaveCount(0);
  await expect(page.getByTestId('mn-count-next')).toContainText('This ₹0 is counted in ');
});

test('owner app Money: the calendar still opens and a day is picked when its marks do not load', async ({ page }) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  let asked = 0;
  await page.route('**/api/admin/money/days*', (r) => {
    asked++;
    return r.abort();
  });
  await page.goto('/admin');
  await page.getByTestId('tab-money').click();
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-pickday').click();
  const cal = page.getByTestId('mn-cal');
  await expect(cal).toBeVisible();
  await expect.poll(() => asked).toBeGreaterThan(0);
  await expect(cal.locator('button[data-mark]')).toHaveCount(0);
  await expect(page.getByTestId('mn-err')).toHaveCount(0);
  await expect(page.getByTestId('money-sheet')).toBeVisible(); // no sign-out, no error, still here
  // a day of last month: picked, the calendar closes and the third segment reads it
  await page.getByTestId('mn-cal-prev').click();
  await cal.locator('.mn-cal-g button').nth(12).click();
  await expect(cal).toHaveCount(0);
  await expect(page.getByTestId('mn-pickday')).toContainText('tap to change');
  await expect(page.getByTestId('mn-pickday')).toHaveAttribute('aria-pressed', 'true');
});

// The cook gives plates one at a time, faster than the shop's Wi-Fi answers. Every tap must count
// once, in order, and the chit must never show a count the server does not hold.
const dosas = async (page: Page, qty: number, coffee = 0) => {
  const o = await (
    await page.request.post('/api/orders', {
      data: {
        key: `plates-${Date.now()}-${qty}`,
        type: 'dine_in',
        name: null,
        payMethod: 'cash',
        lines: [
          { itemId: 'plain-dosa', qty, choices: {}, notes: [] },
          ...(coffee ? [{ itemId: 'filter-coffee', qty: coffee, choices: {}, notes: [] }] : []),
        ],
      },
    })
  ).json();
  await page.request.post(`/api/orders/${o.id}/status`, { data: { to: 'new' }, headers: { 'x-staff-pin': PIN } });
  await staff(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/kitchen');
  return o as { id: string; token: string };
};
const givenNow = async (page: Page, id: string) =>
  ((await (await page.request.get(`/api/orders/${id}`)).json()).given ?? []) as number[];

test('kitchen: quick taps on a slow connection are sent one at a time, in order, and all count', async ({ page }) => {
  const o = await dosas(page, 5);
  const line = page.getByTestId(`ln-${o.token}-0`);
  await expect(line.locator('.qty')).toHaveText('5', { timeout: 5000 });
  let open = 0;
  let most = 0;
  const sent: number[] = [];
  await page.route('**/given', async (r) => {
    most = Math.max(most, ++open);
    sent.push((r.request().postDataJSON() as { count: number }).count);
    // the first answers are the slowest: sent together, they would arrive the wrong way round
    await new Promise((done) => setTimeout(done, sent.length === 1 ? 900 : sent.length === 2 ? 400 : 50));
    await r.continue();
    open--;
  });
  await line.click();
  await line.click();
  await line.click();
  await expect(line.locator('.qty')).toHaveText('2'); // at once, before any answer
  await expect.poll(() => givenNow(page, o.id), { timeout: 8000 }).toEqual([3]);
  expect(sent).toEqual([1, 2, 3]);
  expect(most).toBe(1);
  await page.waitForTimeout(2000); // polls come and go: the count stays
  await expect(line.locator('.qty')).toHaveText('2');
});

test('kitchen: a plate tapped while offline goes back on the chit, and nothing is counted twice', async ({ page }) => {
  const o = await dosas(page, 5);
  const line = page.getByTestId(`ln-${o.token}-0`);
  await expect(line.locator('.qty')).toHaveText('5', { timeout: 5000 });
  await line.click();
  await expect.poll(() => givenNow(page, o.id)).toEqual([1]);
  await page.route('**/given', (r) => r.abort('internetdisconnected'));
  await page.route('**/api/orders', (r) => r.abort('internetdisconnected')); // the polls fail too
  await line.click();
  await line.click();
  await expect(page.locator('.toast.err')).toContainText('No internet');
  await expect(line.locator('.qty')).toHaveText('4'); // what the server holds, though no poll got through
  expect(await givenNow(page, o.id)).toEqual([1]);
  await page.unroute('**/given');
  await page.unroute('**/api/orders');
  await line.click();
  await expect(line.locator('.qty')).toHaveText('3');
  await expect.poll(() => givenNow(page, o.id)).toEqual([2]);
});

test('kitchen: a tablet that is behind another one is refused, and shows the real count', async ({ page }) => {
  const o = await dosas(page, 5);
  const line = page.getByTestId(`ln-${o.token}-0`);
  await expect(line.locator('.qty')).toHaveText('5', { timeout: 5000 });
  await page.route('**/api/orders', (r) => r.abort('internetdisconnected')); // this tablet stops hearing
  // another tablet gives three plates
  await page.request.post(`/api/orders/${o.id}/given`, {
    data: { line: 0, count: 3 },
    headers: { 'x-staff-pin': PIN },
  });
  await line.click(); // "one given" from a tablet that still shows none
  await expect(page.locator('.toast.err')).toContainText('changed on another screen');
  expect(await givenNow(page, o.id)).toEqual([3]); // the three plates stand
  await page.unroute('**/api/orders');
  await expect(line.locator('.qty')).toHaveText('2', { timeout: 5000 });
});

test('kitchen: when one tap of several fails, nothing after it is sent and the chit shows what was saved', async ({
  page,
}) => {
  const o = await dosas(page, 5);
  const line = page.getByTestId(`ln-${o.token}-0`);
  await expect(line.locator('.qty')).toHaveText('5', { timeout: 5000 });
  let n = 0;
  await page.route('**/given', async (r) => {
    n++;
    if (n === 1) {
      await new Promise((done) => setTimeout(done, 400)); // slow enough for the next two taps to queue behind it
      return r.continue();
    }
    if (n === 2) return r.abort('internetdisconnected');
    return r.continue(); // a third request would be a plate counted on top of one that never was
  });
  await line.click();
  await line.click();
  await line.click();
  await expect(page.locator('.toast.err')).toContainText('No internet');
  await expect(line.locator('.qty')).toHaveText('4');
  await page.waitForTimeout(1500);
  expect(n).toBe(2);
  expect(await givenNow(page, o.id)).toEqual([1]);
  await expect(line.locator('.qty')).toHaveText('4');
});

test('kitchen: a tap that was saved but whose answer was lost is not counted again', async ({ page }) => {
  const o = await dosas(page, 5);
  const line = page.getByTestId(`ln-${o.token}-0`);
  await expect(line.locator('.qty')).toHaveText('5', { timeout: 5000 });
  let lost = false;
  await page.route('**/given', async (r) => {
    if (lost) return r.continue();
    lost = true;
    await r.fetch(); // the server saves it
    await r.abort('internetdisconnected'); // the tablet never hears
  });
  await line.click();
  await expect(page.locator('.toast.err')).toContainText('No internet');
  expect(await givenNow(page, o.id)).toEqual([1]);
  await expect(line.locator('.qty')).toHaveText('4', { timeout: 5000 }); // the next look at the server shows the plate
  await line.click(); // "tap again", as the message said: one more plate, not the same one twice
  await expect(line.locator('.qty')).toHaveText('3');
  await expect.poll(() => givenNow(page, o.id)).toEqual([2]);
});

test('kitchen: one tap too many on a line just finished does not take the line back', async ({ page }) => {
  const o = await dosas(page, 2, 1);
  const line = page.getByTestId(`ln-${o.token}-0`);
  await expect(line.locator('.qty')).toHaveText('2', { timeout: 5000 });
  await line.click();
  await line.click();
  await line.click(); // counted one too many
  await expect(line).toHaveClass(/given/);
  await expect.poll(() => givenNow(page, o.id)).toEqual([2, 0]);
  await page.waitForTimeout(1700);
  expect(await givenNow(page, o.id)).toEqual([2, 0]);
  await line.click(); // a tap on its own, later: the cook means it
  await expect(line.locator('.qty')).toHaveText('2');
  await expect.poll(() => givenNow(page, o.id)).toEqual([0, 0]);
});

test('kitchen: Ready pressed while taps are still on their way makes the order ready, with no error', async ({
  page,
}) => {
  const o = await dosas(page, 5); // a new order: the first tap is what starts it
  const line = page.getByTestId(`ln-${o.token}-0`);
  await expect(line.locator('.qty')).toHaveText('5', { timeout: 5000 });
  await page.route('**/given', async (r) => {
    await new Promise((done) => setTimeout(done, 700));
    await r.continue();
  });
  await line.click();
  await line.click();
  await page.getByTestId(`go-${o.token}`).click(); // it says Ready as soon as a plate is given
  await expect
    .poll(async () => (await (await page.request.get(`/api/orders/${o.id}`)).json()).status, { timeout: 8000 })
    .toBe('ready');
  await expect(page.locator('.toast', { hasText: `Order ${o.token} ready` })).toBeVisible();
  await expect(page.locator('.toast.err')).toHaveCount(0);
  await expect(page.getByTestId(`ready-${o.token}`)).toBeVisible();
  await page.waitForTimeout(1500);
  expect((await (await page.request.get(`/api/orders/${o.id}`)).json()).status).toBe('ready');
});

test('test run: a test order that cannot reach the server says so, takes nothing, and can be tried again', async ({
  page,
}) => {
  // (the kiosk is told a run is on; this server has none, so nothing here can touch the other tests)
  await page.route('**/api/kiosk', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), test: true } });
  });
  const before = await todayCount(page);
  await kioskTo(page);
  await expect(page.getByTestId('test-banner')).toBeVisible();
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await page.route('**/api/test-orders', (route) => route.abort());
  await page.getByTestId('pay-upi').click();
  for (const d of PIN) await page.getByTestId('test-pin').getByRole('button', { name: d, exact: true }).click();
  await expect(page.locator('.k-pay .err')).toContainText('go through');
  await expect(page.getByTestId('test-pin')).toHaveCount(0);
  await expect(page.getByTestId('pay-upi')).toBeEnabled();
  // the server answers again, but its run is over: the kiosk says so instead of placing anything
  await page.unroute('**/api/test-orders');
  await page.getByTestId('pay-upi').click();
  for (const d of PIN) await page.getByTestId('test-pin').getByRole('button', { name: d, exact: true }).click();
  await expect(page.locator('.k-pay .err')).toContainText('test run has ended');
  expect(await todayCount(page)).toBe(before);
  expect(
    (
      (await (await page.request.get('/api/orders', { headers: { 'x-staff-pin': '2468' } })).json()) as {
        test?: boolean;
      }[]
    ).some((o) => o.test),
  ).toBe(false);
});

test('owner app Closing: a tick that does not save is taken back and says so', async ({ page }) => {
  await page.addInitScript((pin) => {
    localStorage.setItem('benne14.ownerPin', pin);
    localStorage.setItem('benne14.closingName', 'Papa');
  }, PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  let down = false;
  await page.route('**/api/admin/closing', (r) =>
    down && r.request().method() === 'POST' ? r.abort('internetdisconnected') : r.fallback(),
  );
  await page.goto('/admin?open=closing');
  const line = page.getByTestId('closing-fridges');
  await expect(line.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
  down = true;
  await line.getByRole('checkbox').click();
  await expect(page.getByTestId('closing-unsaved')).toHaveText('Not saved: no internet.');
  await expect(line.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
  // back online: the same tap saves, and the line says who
  down = false;
  await line.getByRole('checkbox').click();
  await expect(line.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  await expect(line).toContainText('Papa ·');
  await expect(page.getByTestId('closing-unsaved')).toHaveCount(0);
  await line.getByRole('checkbox').click(); // leave it as it was found
  await expect(line.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
});

test('owner app Store: a count that does not save says so, and the figure goes back', async ({ page, request }) => {
  const H = { 'x-staff-pin': PIN };
  await request.post('/api/admin/shelf', { headers: H, data: { done: 'cutlery' } });
  await request.post('/api/admin/shelf', {
    headers: H,
    data: { key: 'resil-spoons-200', count: [{ thing: 'spoons', qty: 200 }] },
  });
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  let down = false;
  await page.route('**/api/admin/shelf', (r) =>
    down && r.request().method() === 'POST' ? r.abort('internetdisconnected') : r.fallback(),
  );
  await page.goto('/admin?open=store');
  await page.getByTestId('thing-spoons').click();
  const dial = page.getByTestId('card').getByTestId('dial');
  await expect(dial).toHaveAttribute('aria-valuenow', '200');
  down = true;
  await dial.focus();
  await dial.press('ArrowUp');
  await dial.press('ArrowUp');
  await expect(page.getByRole('status')).toHaveText('Not saved: no internet.');
  await expect(dial).toHaveAttribute('aria-valuenow', '200');
});

test('owner app Closing: "Nothing bought" that does not save says so, and the line stays open', async ({ page }) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  // the costs line shown open whatever other tests have bought today; the mark itself never arrives
  await page.route('**/api/admin/closing', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const res = await r.fetch();
    const v = await res.json();
    for (const l of v.night.lines) if (l.id === 'auto-costs') Object.assign(l, { done: false, at: null });
    await r.fulfill({ response: res, json: v });
  });
  let posts = 0;
  await page.route('**/api/admin/money', (r) =>
    r.request().method() === 'POST' ? (posts++, r.abort('internetdisconnected')) : r.fallback(),
  );
  await page.goto('/admin?open=closing');
  const costs = page.getByTestId('closing-auto-costs');
  await page.getByTestId('closing-nothing-bought').click();
  await expect(page.getByTestId('closing-unsaved')).toHaveText('Not saved: no internet.');
  await expect(costs.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('closing-nothing-bought')).toBeEnabled();
  expect(posts).toBe(1);
});

test('menu on a phone: if the "menu was opened" count cannot be sent, the menu is the menu it always was', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let tried = 0;
  await page.route('**/api/seen', (r) => {
    tried++;
    return r.abort();
  });
  await page.goto('/menu');
  await expect(page.getByTestId('dish-masala-dosa')).toContainText(/₹\d+/);
  await expect(page.getByTestId('menu-bar')).toBeVisible();
  await expect.poll(() => tried).toBe(1);
  // it was not counted, so the next visit tries again (and is not stuck trying on this one)
  await page.reload();
  await expect(page.getByTestId('dish-masala-dosa')).toBeVisible();
  await expect.poll(() => tried).toBe(2);
  expect(errors).toEqual([]);
});

// The kitchen tablet's browser empties its storage every few hours and keeps its cookies
// (2026-12-09). It must come back as the same screen, or the owner app watches a tablet that is gone.
test('kitchen: a browser that loses its storage is still the same screen, with its sound choice', async ({ page }) => {
  await staff(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/kitchen');
  const id = () => page.evaluate(() => localStorage.getItem('benne14.device'));
  await expect.poll(id).toMatch(/^[a-z0-9]{8,24}$/);
  const first = await id();
  await page.evaluate(() => localStorage.setItem('benne14.sound', '1'));
  await page.reload(); // the choice is copied to its cookie the next time it is read
  await expect.poll(() => page.evaluate(() => document.cookie)).toContain('b14sound=1');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect.poll(id).toBe(first);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('benne14.sound'))).toBe('1');
  // a browser that lost both is a new screen, as before (cleared from a page that is not the
  // kitchen, so nothing puts the id back between the two)
  await page.goto('/api/ping');
  await page.evaluate(() => localStorage.clear());
  await page.context().clearCookies();
  await page.goto('/kitchen');
  await expect.poll(id).toMatch(/^[a-z0-9]{8,24}$/);
  expect(await id()).not.toBe(first);
});

test('kitchen: the PIN survives a wiped storage, and a PIN the server refuses is forgotten everywhere', async ({
  page,
}) => {
  // its own address: wrong PINs are counted per address
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': '10.8.8.8' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/kitchen');
  await expect(page.getByTestId('pin-gate')).toBeVisible();
  await page.evaluate((pin) => localStorage.setItem('benne14.staffPin', pin), PIN);
  await page.reload(); // read once: the copy is made
  await expect(page.getByTestId('pin-gate')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.cookie)).toContain(`b14staff=${PIN}`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId('pin-gate')).toHaveCount(0); // the cook is not asked again
  await expect.poll(() => page.evaluate(() => localStorage.getItem('benne14.staffPin'))).toBe(PIN);
  // the PIN was changed: the old one is dropped from both places, and does not come back
  await page.goto('/api/ping');
  await page.evaluate(() => {
    localStorage.setItem('benne14.staffPin', '0000');
    document.cookie = 'b14staff=0000; path=/';
  });
  const o = await (
    await page.request.post('/api/orders', {
      data: {
        key: `res-pin-${Date.now()}`,
        type: 'takeaway',
        name: null,
        payMethod: 'cash',
        lines: [{ itemId: 'plain-dosa', qty: 1, choices: {}, notes: [] }],
      },
    })
  ).json();
  await page.request.post(`/api/orders/${o.id}/status`, { data: { to: 'new' }, headers: { 'x-staff-pin': PIN } });
  await page.goto('/kitchen');
  // the kitchen's list of orders needs the PIN, so the server says no at once, before any tap
  await expect(page.getByTestId('pin-gate')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId(`go-${o.token}`)).toHaveCount(0); // and no order was shown on a refused PIN
  await expect(page.getByTestId('pin-gate')).toContainText('The PIN was changed');
  expect(await page.evaluate(() => document.cookie)).not.toContain('b14staff');
  expect(await page.evaluate(() => localStorage.getItem('benne14.staffPin'))).toBeNull();
  await page.reload();
  await expect(page.getByTestId('pin-gate')).toBeVisible();
});

// The kiosk's diary of each visit (app/kiosk/visit.ts) is for the owner to learn from. Whatever
// happens to it, a customer must be able to order and pay exactly as before: nothing on the kiosk
// waits for it, and nothing it does is shown.
for (const [trouble, breakIt] of [
  ['its address is unreachable', (page: Page) => page.route('**/api/visit', (r) => r.abort('internetdisconnected'))],
  [
    'the server fails on it',
    (page: Page) => page.route('**/api/visit', (r) => r.fulfill({ status: 500, body: 'boom' })),
  ],
  ['its answer never comes', (page: Page) => page.route('**/api/visit', () => {})],
  [
    'the answer is not the shop’s at all',
    (page: Page) =>
      page.route('**/api/visit', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Verify</h1>' })),
  ],
  [
    'the tablet’s storage refuses every write and read of it',
    (page: Page) =>
      page.addInitScript(() => {
        const mine = (k: string) => k.startsWith('benne14.visit');
        const { getItem, setItem, removeItem } = Storage.prototype;
        Storage.prototype.setItem = function (k: string, v: string) {
          if (mine(k)) throw new DOMException('full', 'QuotaExceededError');
          return setItem.call(this, k, v);
        };
        Storage.prototype.getItem = function (k: string) {
          if (mine(k)) throw new DOMException('no', 'SecurityError');
          return getItem.call(this, k);
        };
        Storage.prototype.removeItem = function (k: string) {
          if (mine(k)) throw new DOMException('no', 'SecurityError');
          return removeItem.call(this, k);
        };
      }),
  ],
  [
    'the diary left on the tablet is rubbish',
    (page: Page) =>
      page.addInitScript(() => {
        localStorage.setItem('benne14.visit', '{"steps":"no","t0":"never"');
        localStorage.setItem('benne14.visits', '[1,null,"x",{"id":7}]');
      }),
  ],
] as const)
  test(`the visit diary cannot get in a customer's way: ${trouble}`, async ({ page }) => {
    const crashes: string[] = [];
    page.on('pageerror', (e) => crashes.push(String(e)));
    await breakIt(page);
    const before = await todayCount(page);
    // two customers, one after the other: the second proves the kiosk cleared itself properly
    for (const who of [1, 2]) {
      if (who === 1) await kioskTo(page);
      else {
        await page.getByTestId('start').click();
        await page.getByTestId('item-masala-tea').click();
        await page.getByTestId('add-to-order').click();
        await page.getByTestId('cartbar').click();
      }
      await page.getByTestId('takeaway').click();
      await page.getByTestId('continue-to-pay').click();
      await page.getByTestId('pay-upi').click();
      await page.getByTestId('simulate-paid').click();
      await expect(page.getByTestId('token').locator('.num')).toHaveText(/^\d+$/);
      await page.getByTestId('new-order').click();
      await expect(page.getByTestId('start')).toBeVisible();
      await expect(page.getByTestId('counter-please')).toHaveCount(0); // never "order at the counter"
    }
    expect(await todayCount(page)).toBe(before + 2);
    expect(crashes).toEqual([]);
    // rubbish left on the tablet costs only itself: the visits after it still reach the server
    if (trouble.includes('rubbish'))
      await expect
        .poll(() => page.evaluate(() => localStorage.getItem('benne14.visits')), { timeout: 10_000 })
        .toBeNull();
  });

test('visits made while the diary could not be sent go with the next one, and none is sent twice over', async ({
  page,
}) => {
  const visit = async () => {
    await page.getByTestId('start').click();
    await page.getByTestId('item-masala-tea').click();
    await page.getByTestId('add-to-order').click();
    await page.getByTestId('cartbar').click();
    const id = await page.evaluate(() => JSON.parse(localStorage.getItem('benne14.visit')!).id as string);
    await page
      .locator('.k-cart')
      .getByRole('button', { name: /Start over/ })
      .click();
    await page.getByTestId('start-over-yes').click();
    await expect(page.getByTestId('start')).toBeVisible();
    return id;
  };
  const waiting = () =>
    page.evaluate(() =>
      (JSON.parse(localStorage.getItem('benne14.visits') ?? '[]') as { id: string }[]).map((v) => v.id),
    );
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await page.route('**/api/visit', (r) => r.abort('internetdisconnected'));
  const a = await visit();
  const b = await visit();
  await expect.poll(waiting).toEqual([a, b]);
  await page.unroute('**/api/visit');
  const c = await visit();
  await expect.poll(waiting).toEqual([]);
  const day = await (await page.request.get('/api/admin/visits', { headers: { 'x-staff-pin': PIN } })).json();
  const got = (day.visits as { id: string }[]).map((v) => v.id).filter((id) => [a, b, c].includes(id));
  expect(got.sort()).toEqual([a, b, c].sort());
});
