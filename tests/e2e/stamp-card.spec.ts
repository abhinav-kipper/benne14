import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { counterPaid, ownerPaid } from '../support/kiosk';

// The stamp card. A server of its own (port 3109): these tests switch the card on, which changes
// what the kiosk's cart and the phone bill show, and would upset every other suite's screens.
// The friends are known here only as "friend N of 5" (data-testids), never by name: who they are
// lives in components/Gang.tsx and is free to change.
const OWNER = '246810';
const H = { 'x-staff-pin': OWNER };

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});
test.describe.configure({ mode: 'serial' });

let k = 0;
const number = () => `98${String(Date.now()).slice(-6)}${String(10 + k++).slice(-2)}`; // a fresh mobile number each time
const place = (r: APIRequestContext, data: Record<string, unknown> = {}) =>
  r.post('/api/orders', {
    data: {
      key: `stamp-${Date.now()}-${k++}`,
      type: 'dine_in',
      name: null,
      payMethod: 'cash',
      lines: [{ itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] }], // ₹219: over the ₹150 a stamp needs
      ...data,
    },
  });
const paidOrder = async (r: APIRequestContext, data: Record<string, unknown> = {}) => {
  const o = await (await place(r, data)).json();
  await ownerPaid(r, o.id);
  return o as { id: string; token: string; total: number };
};
const cardOf = async (r: APIRequestContext, id: string) => (await r.get(`/api/orders/${id}/card`)).json();
const toCart = async (page: Page) => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await page.getByTestId('start').click();
  await page.getByTestId('item-masala-dosa').click();
  await page.getByTestId('add-to-order').click();
  await page.getByTestId('cartbar').click();
};
const phoneBill = async (page: Page, id: string) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/r/${id}`);
  await expect(page.getByTestId('bill-total')).toBeVisible();
};

test('switch off (as it ships): the cart has today’s phone row, the bill has no card, the card APIs say nothing', async ({
  page,
  request,
}) => {
  expect(await (await request.get('/api/kiosk')).json()).toMatchObject({ phone: true, stamps: false });
  await toCart(page);
  const row = page.locator('.k-cart .name', { has: page.getByTestId('phone-input') });
  await expect(row).toContainText('Get offers and discounts');
  await expect(row).toContainText(
    'Share your number and we’ll send them on WhatsApp now and then. Optional. Never shared.',
  );
  await expect(page.getByTestId('stamp-ask')).toHaveCount(0);
  await expect(page.getByTestId('gang-card')).toHaveCount(0);
  await expect(page.getByTestId('offers-tick')).toHaveCount(0);
  // a whole order with a number, exactly as before: no free line, no card on its bill
  const phone = number();
  let sent: Record<string, unknown> = {};
  page.on('request', (q) => {
    if (q.method() === 'POST' && new URL(q.url()).pathname === '/api/orders') sent = q.postDataJSON();
  });
  await page.getByTestId('phone-input').fill(phone);
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  const id = (await page.getByTestId('at-counter').getAttribute('data-order'))!;
  expect(Object.keys(sent).sort()).toEqual([
    'code',
    'expectTotal',
    'key',
    'lines',
    'name',
    'payMethod',
    'phone',
    'type',
  ]); // nothing new is sent
  await counterPaid(page);
  await expect(page.getByTestId('token')).toBeVisible();
  await expect(page.locator('.k-done .receipt')).toContainText('Scan for your bill');
  await expect(page.getByTestId('done-scratch')).toHaveCount(0);
  expect(await cardOf(request, id)).toEqual({ state: 'off' });
  expect((await request.get(`/api/card?phone=${phone}`)).status()).toBe(404);
  expect((await request.post(`/api/orders/${id}/card`, { data: { phone, offers: true } })).status()).toBe(409);
  await phoneBill(page, id);
  await expect(page.getByTestId('stamps')).toHaveCount(0);
  await expect(page.getByTestId('stamps-keep')).toHaveCount(0);
  // the number agreed to offers, as every number did before the card
  const list = await (await request.get('/api/admin/customers', { headers: H })).json();
  expect(list.find((c: { phone: string }) => c.phone === phone)).toMatchObject({ offers: true });
});

test('the owner switches the stamp card on; it needs the number box on too', async ({ page, request }) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), OWNER);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await page.getByTestId('tab-offers').click();
  const sw = page.getByTestId('set-stamps');
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => (await (await request.get('/api/kiosk')).json()).stamps).toBe(true);
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const saved = (await (await request.get('/api/admin/offers', { headers: H })).json()).settings;
  expect(saved).toMatchObject({ stamps: true, stampsSince: today });
  const events = await (await request.get('/api/admin/events', { headers: H })).json();
  expect(events[0]).toMatchObject({ kind: 'setting', subject: 'Stamp card on the kiosk', before: 'Off', after: 'On' });
  // without the number box there is no card on the kiosk, and the owner app says why
  await page.getByTestId('set-phone').click();
  await expect(page.getByTestId('stamps-why')).toBeVisible();
  await expect.poll(async () => (await (await request.get('/api/kiosk')).json()).stamps).toBe(false);
  await page.getByTestId('set-phone').click();
  await expect(page.getByTestId('stamps-why')).toHaveCount(0);
  await expect.poll(async () => (await (await request.get('/api/kiosk')).json()).stamps).toBe(true);
  // switching it off and on again never moves the day cards count from
  const post = (stamps: boolean) => request.post('/api/admin/offers', { data: { settings: { stamps } }, headers: H });
  await post(false);
  // with the card off again the number box says "Get offers and discounts": a number typed there agreed
  const typed = number();
  await paidOrder(request, { phone: typed });
  const seen: { phone: string; offers: boolean }[] = await (
    await request.get('/api/admin/customers', { headers: H })
  ).json();
  expect(seen.find((c) => c.phone === typed)).toMatchObject({ offers: true });
  expect((await (await post(true)).json()).settings).toMatchObject({ stamps: true, stampsSince: today });
  expect(
    (await request.post('/api/admin/offers', { data: { settings: { stamps: 'yes' } }, headers: H })).status(),
  ).toBe(400);
});

const PHONE = number();
let firstId = '';

test('kiosk: a number collects the first friend; the bill scratches to friend 1 of 5 and stays that way', async ({
  page,
  request,
}) => {
  await toCart(page);
  // the card takes the phone row's place, with the number box and an unticked offers box
  await expect(page.locator('.k-cart .name', { hasText: 'Get offers and discounts' })).toHaveCount(0);
  const card = page.getByTestId('stamp-ask').getByTestId('gang-card');
  await expect(card).toHaveAttribute('data-have', '0');
  await expect(card.getByTestId('gang-count')).toHaveText('0 of 5');
  await expect(card.getByTestId('gang-foot')).toContainText('5 more visits');
  for (const n of [1, 2, 3, 4, 5])
    await expect(card.getByTestId(`gang-slot-${n}`)).toHaveAttribute('data-got', 'false');
  await expect(page.getByTestId('offers-tick')).not.toBeChecked();
  await expect(page.getByTestId('stamp-ask')).toContainText('Send me offers on WhatsApp too.');
  await expect(page.getByTestId('stamp-ask')).toContainText('Optional. Never shared.');
  const total = await page.getByTestId('cart-total').innerText();
  // a half-typed number still blocks paying
  await page.getByTestId('dine-in').click();
  await page.getByTestId('phone-input').fill('98765');
  await expect(page.getByTestId('phone-error')).toBeVisible();
  await expect(page.getByTestId('continue-to-pay')).toBeDisabled();
  await page.getByTestId('phone-input').fill(PHONE);
  await expect(page.getByTestId('continue-to-pay')).toBeEnabled();
  await expect(card).toHaveAttribute('data-have', '0'); // a new number: an empty card
  await expect(page.getByTestId('free-row')).toHaveCount(0);
  await expect(page.getByTestId('cart-total')).toHaveText(total); // the card never changes the price
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  firstId = (await page.getByTestId('at-counter').getAttribute('data-order'))!;
  await counterPaid(page);
  await expect(page.getByTestId('done-scratch')).toHaveText('A new friend is waiting');
  await expect(page.locator('.k-done .receipt')).toContainText('Scan for your bill and today’s scratch');

  // nothing a screen can read carries the number
  const order = await (await request.get(`/api/orders/${firstId}`)).json();
  expect(order.lines).toHaveLength(1); // no free dish on a first visit
  const told = await cardOf(request, firstId);
  expect(told).toEqual({ state: 'card', have: 1, today: 'stamp', friend: 0, scratch: true });
  expect(JSON.stringify([order, told])).not.toContain(PHONE);

  // the phone bill: a silver panel, and the card as it was before today
  await phoneBill(page, firstId);
  const stamps = page.getByTestId('stamps');
  const scratch = page.getByTestId('scratch');
  await expect(scratch).toHaveAttribute('data-done', 'false');
  await expect(stamps.getByTestId('gang-card')).toHaveAttribute('data-have', '0');
  await expect(stamps.getByTestId('gang-say')).toContainText(/scratch/i);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(1);
  // "Can't scratch? Tap to reveal" shows today's friend, and the stamp lands on the card
  await page.getByTestId('scratch-skip').click();
  await expect(scratch).toHaveAttribute('data-done', 'true');
  await expect(page.getByTestId('scratch-of')).toHaveText('1 of 5');
  await expect(page.getByTestId('scratch-met')).not.toBeEmpty();
  await expect(page.getByTestId('scratch-skip')).toHaveCount(0);
  await expect(stamps.getByTestId('gang-card')).toHaveAttribute('data-have', '1');
  await expect(stamps.getByTestId('gang-slot-1')).toHaveAttribute('data-got', 'true');
  await expect(stamps.getByTestId('gang-slot-2')).toHaveAttribute('data-got', 'false');
  await expect(stamps.getByTestId('gang-count')).toHaveText('1 of 5');
  await expect(page.getByTestId('bill-total')).toContainText(String(order.total)); // the bill below is untouched
  // a reload keeps it revealed
  await page.reload();
  await expect(page.getByTestId('scratch')).toHaveAttribute('data-done', 'true');
  await expect(page.getByTestId('scratch-of')).toHaveText('1 of 5');
  await expect(page.getByTestId('stamps').getByTestId('gang-card')).toHaveAttribute('data-have', '1');
  await expect(page.getByTestId('scratch-skip')).toHaveCount(0);
});

test('a second order the same day adds no second stamp, on the kiosk or on its bill', async ({ page, request }) => {
  await toCart(page);
  await page.getByTestId('phone-input').fill(PHONE);
  const card = page.getByTestId('stamp-ask').getByTestId('gang-card');
  await expect(card).toHaveAttribute('data-have', '1'); // the kiosk knows the number
  await expect(card.getByTestId('gang-count')).toHaveText('1 of 5');
  await expect(card.getByTestId('gang-slot-1')).toHaveAttribute('data-got', 'true');
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  const id = (await page.getByTestId('at-counter').getAttribute('data-order'))!;
  await counterPaid(page);
  await expect(page.getByTestId('token')).toBeVisible();
  await expect(page.getByTestId('done-scratch')).toHaveCount(0); // nothing new to scratch: the usual words
  await expect(page.locator('.k-done .receipt')).toContainText('No paper bill is printed');
  expect(await cardOf(request, id)).toEqual({ state: 'card', have: 1, today: 'stamp', friend: 0, scratch: false });
  expect(await (await request.get(`/api/card?phone=${PHONE}`)).json()).toEqual({
    have: 1,
    rewardDue: false,
    today: 'stamp',
  });
  await phoneBill(page, id);
  await expect(page.getByTestId('stamps').getByTestId('gang-card')).toHaveAttribute('data-have', '1');
  await expect(page.getByTestId('scratch')).toHaveCount(0);
  // the first order's scratch is still the first order's
  expect((await cardOf(request, firstId)).scratch).toBe(true);
});

test('an order under ₹150 earns no stamp, and the kiosk says how much more would', async ({ page, request }) => {
  const phone = number();
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await page.getByTestId('start').click();
  await page.getByTestId('item-filter-coffee').click();
  await page.getByTestId('add-to-order').click();
  await page.getByTestId('cartbar').click();
  await page.getByTestId('phone-input').fill(phone);
  const total = Number((await page.getByTestId('cart-total').innerText()).replace(/\D/g, ''));
  expect(total).toBeLessThan(150);
  await expect(page.getByTestId('stamp-ask').getByTestId('gang-say')).toContainText(`₹${150 - total} more`);
  const small = await paidOrder(request, {
    phone,
    lines: [{ itemId: 'filter-coffee', qty: 1, choices: {}, notes: [] }],
  });
  expect(await cardOf(request, small.id)).toEqual({
    state: 'card',
    have: 0,
    today: 'none',
    friend: null,
    scratch: false,
  });
});

test('a real finger scratches the panel open', async ({ page, request }) => {
  const o = await paidOrder(request, { phone: number() });
  await phoneBill(page, o.id);
  const scratch = page.getByTestId('scratch');
  await expect(scratch).toHaveAttribute('data-done', 'false');
  const box = (await scratch.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 30);
  await page.mouse.down();
  for (let y = 30; y < box.height; y += 36) {
    await page.mouse.move(box.x + box.width - 20, box.y + y, { steps: 6 });
    await page.mouse.move(box.x + 20, box.y + y + 18, { steps: 6 });
  }
  await page.mouse.up();
  await expect(scratch).toHaveAttribute('data-done', 'true');
  await expect(page.getByTestId('scratch-of')).toHaveText('1 of 5');
});

test('an order placed without a number: the bill offers to keep today’s friend, and the number goes on a card', async ({
  page,
  request,
}) => {
  const o = await paidOrder(request);
  expect(await cardOf(request, o.id)).toEqual({ state: 'nophone', canAttach: true });
  await phoneBill(page, o.id);
  const keep = page.getByTestId('stamps-keep');
  await expect(keep).toContainText('Collect today’s friend? Type your number');
  await expect(page.getByTestId('keep-offers')).not.toBeChecked();
  await expect(page.getByTestId('stamps')).toHaveCount(0);
  await page.getByTestId('keep-phone').fill('12345');
  await page.getByTestId('keep-go').click();
  await expect(page.getByTestId('keep-error')).toContainText('10 digits');
  const phone = number();
  await page.getByTestId('keep-phone').fill(phone);
  await page.getByTestId('keep-offers').check();
  await page.getByTestId('keep-go').click();
  // the page turns into the scratch; the number is never shown back
  await expect(page.getByTestId('scratch')).toHaveAttribute('data-done', 'false');
  await expect(keep).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(phone);
  await page.getByTestId('scratch-skip').click();
  await expect(page.getByTestId('scratch-of')).toHaveText('1 of 5');
  await expect(page.getByTestId('stamps').getByTestId('gang-card')).toHaveAttribute('data-have', '1');
  expect(await cardOf(request, o.id)).toEqual({ state: 'card', have: 1, today: 'stamp', friend: 0, scratch: true });
  // a number is given once: a second one is refused, and so is one for an order that came with a number
  expect((await request.post(`/api/orders/${o.id}/card`, { data: { phone: number() } })).status()).toBe(409);
  expect((await request.post(`/api/orders/${firstId}/card`, { data: { phone: number() } })).status()).toBe(409);
  // not for an order that is not paid, or that earns no stamp
  const unpaid = await (await place(request)).json();
  expect(await cardOf(request, unpaid.id)).toEqual({ state: 'off' });
  expect((await request.post(`/api/orders/${unpaid.id}/card`, { data: { phone: number() } })).status()).toBe(409);
  const small = await paidOrder(request, { lines: [{ itemId: 'filter-coffee', qty: 1, choices: {}, notes: [] }] });
  expect(await cardOf(request, small.id)).toEqual({ state: 'nophone', canAttach: false });
  expect((await request.post(`/api/orders/${small.id}/card`, { data: { phone: number() } })).status()).toBe(409);

  // the owner's list says who agreed to offers: the kiosk's unticked box did not, this ticked one did
  const list: { phone: string; offers: boolean }[] = await (
    await request.get('/api/admin/customers', { headers: H })
  ).json();
  expect(list.find((c) => c.phone === PHONE)).toMatchObject({ offers: false });
  expect(list.find((c) => c.phone === phone)).toMatchObject({ offers: true });
  const csv = await (await request.get('/api/admin/customers?format=csv', { headers: H })).text();
  expect(csv.split('\r\n').find((l) => l.startsWith(`91${PHONE}`))).toMatch(/,No$/);
  expect(csv.split('\r\n').find((l) => l.startsWith(`91${phone}`))).toMatch(/,Yes$/);
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), OWNER);
  await page.goto('/admin');
  await page.getByTestId('tab-offers').click();
  await page.getByTestId('customers-open').click();
  const row = page.getByTestId('customer').filter({ hasText: `${PHONE.slice(0, 5)} ${PHONE.slice(5)}` });
  await expect(row.getByTestId('customer-offers')).toHaveText('No offers, please');
});

test('the offers tick at the kiosk is the customer’s own, and is part of the request only when ticked', async ({
  page,
  request,
}) => {
  const phone = number();
  await toCart(page);
  await page.getByTestId('phone-input').fill(phone);
  await page.getByTestId('offers-tick').check({ force: true }); // the drawn box covers the real one
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  await counterPaid(page);
  const list: { phone: string; offers: boolean }[] = await (
    await request.get('/api/admin/customers', { headers: H })
  ).json();
  expect(list.find((c) => c.phone === phone)).toMatchObject({ offers: true });
});

test('fifth visit on the kiosk: the free dish shows at ₹0.00 and the total does not move; the server refuses to pretend', async ({
  page,
  request,
}) => {
  // Four earlier days cannot be made on a running server (and there is no back door to fake them):
  // the rules over days are tested in tests/unit/stamps.test.ts. Here the kiosk is told "the fifth
  // visit" and we check what it shows, and that the server, which knows better, adds nothing.
  const phone = number();
  await page.route('**/api/card?*', (r) => r.fulfill({ json: { have: 4, rewardDue: true, today: 'none' } }));
  await toCart(page);
  const total = await page.getByTestId('cart-total').innerText();
  await page.getByTestId('phone-input').fill(phone);
  const card = page.getByTestId('stamp-ask').getByTestId('gang-card');
  await expect(card).toHaveAttribute('data-have', '4');
  await expect(card.getByTestId('gang-say')).toContainText('Fifth visit!');
  await expect(card.getByTestId('gang-foot')).toContainText('Fifth visit');
  const menu = await (await request.get('/api/menu')).json();
  const free = page.getByTestId('free-row');
  await expect(free).toContainText('5th visit, on us');
  await expect(free).toContainText('₹0.00');
  await expect(free).toContainText(menu.items?.['ghee-podi-benne-dosa']?.name ?? 'Ghee Podi Benne Dosa');
  await expect(page.getByTestId('cart-total')).toHaveText(total);
  await expect(page.locator('.k-cart .rows')).toContainText('1 item'); // the free dish is not counted as bought
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await expect(page.getByTestId('pay-free')).toContainText('free');
  // the kiosk promised a free dish this number has not earned: nothing is placed, and it says so
  const before = (await (await request.get('/api/orders?view=today', { headers: { 'x-staff-pin': '2468' } })).json())
    .length;
  await page.getByTestId('pay-cash').click();
  await expect(page.locator('.k-pay')).toContainText('The free dish can’t be added right now');
  expect(
    (await (await request.get('/api/orders?view=today', { headers: { 'x-staff-pin': '2468' } })).json()).length,
  ).toBe(before);
  // straight to the API, the same
  const r = await place(request, { phone, reward: true });
  expect(r.status()).toBe(409);
});

test('a card that cannot be fetched never gets in the way: the kiosk invites, the bill is just the bill', async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/api/card?*', (r) => r.fulfill({ status: 500, json: { error: 'Something went wrong' } }));
  await toCart(page);
  await page.getByTestId('phone-input').fill(PHONE); // a number that has a friend already
  await page.getByTestId('dine-in').click();
  const card = page.getByTestId('stamp-ask').getByTestId('gang-card');
  await expect(card).toHaveAttribute('data-have', '0'); // the invitation
  await expect(page.getByTestId('continue-to-pay')).toBeEnabled();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  await expect(page.getByTestId('at-counter')).toBeVisible(); // the order went through all the same

  const o = await paidOrder(request, { phone: number() });
  for (const answer of [
    { status: 500, json: { error: 'Something went wrong' } },
    { status: 200, json: { state: 'card' } }, // an answer of the wrong shape
    { status: 200, contentType: 'text/html', body: '<html>Just a moment…</html>' },
  ]) {
    await page.unroute('**/api/orders/*/card');
    await page.route('**/api/orders/*/card', (r) => r.fulfill(answer));
    await phoneBill(page, o.id);
    await expect(page.getByTestId('bill-total')).toContainText(String(o.total));
    await expect(page.getByTestId('receipt-status')).toBeVisible();
    await expect(page.getByTestId('stamps')).toHaveCount(0);
    await expect(page.getByTestId('stamps-keep')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('the card APIs: the kiosk’s needs the kiosk key, and none of them takes nonsense', async ({
  request,
  playwright,
}) => {
  const bare = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL, extraHTTPHeaders: {} });
  expect((await bare.get(`/api/card?phone=${PHONE}`)).status()).toBe(401); // nobody outside can look a number up
  expect((await bare.get(`/api/card?phone=${PHONE}`, { headers: { 'x-kiosk-key': 'made-up' } })).status()).toBe(401);
  await bare.dispose();
  for (const bad of ['', '12345', '1234567890', 'abc', '98765432101'])
    expect((await request.get(`/api/card?phone=${bad}`)).status(), `phone ${bad}`).toBe(400);
  expect(await (await request.get(`/api/card?phone=${number()}`)).json()).toEqual({
    have: 0,
    rewardDue: false,
    today: 'none',
  });
  expect((await request.get('/api/orders/not-an-id/card')).status()).toBe(404);
  expect((await request.get('/api/orders/00000000-0000-4000-8000-000000000000/card')).status()).toBe(404);
  const o = await paidOrder(request);
  for (const data of [{}, { phone: '12345' }, { phone: 9876543210 }, { phone: number(), offers: 'yes' }])
    expect((await request.post(`/api/orders/${o.id}/card`, { data })).status(), JSON.stringify(data)).toBe(400);
  expect(await cardOf(request, o.id)).toEqual({ state: 'nophone', canAttach: true }); // none of those stuck
  for (const data of [{ offers: 'yes' }, { reward: 'yes' }, { offers: 1 }])
    expect((await place(request, data)).status(), JSON.stringify(data)).toBe(400);
});
