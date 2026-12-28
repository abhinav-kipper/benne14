// The staff's counter app (/counter, docs/counter.md): card and cash orders waiting at the counter,
// confirmed with the kitchen PIN, marked "Counter app" for the owner. Own server (port 3114).
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const STAFF_PIN = '2468';
const OWNER_PIN = '246810';
const STAFF = { 'x-staff-pin': STAFF_PIN };
const OWNER = { 'x-staff-pin': OWNER_PIN };
let k = 0;
const order = async (r: APIRequestContext, itemId: string, payMethod = 'cash', name: string | null = null) =>
  (
    await r.post('/api/orders', {
      data: {
        key: `ctr-${Date.now()}-${k++}`,
        type: 'takeaway',
        name,
        payMethod,
        lines: [{ itemId, qty: 1, choices: {}, notes: [] }],
      },
    })
  ).json() as Promise<{ id: string; token: string; total: number; status: string }>;
const status = async (r: APIRequestContext, id: string) => (await (await r.get(`/api/orders/${id}`)).json()).status;

async function counter(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/counter');
}

test('staff confirm cash and card at the counter; the owner sees who did it', async ({ page, request }) => {
  const cash = await order(request, 'medu-vada', 'cash', 'Harry');
  const card = await order(request, 'masala-tea', 'card');
  const upi = await order(request, 'masala-tea', 'upi'); // UPI is never the counter's
  expect([cash.status, card.status, upi.status]).toEqual(['awaiting_cash', 'awaiting_cash', 'pending_payment']);

  await counter(page);
  // the kitchen PIN, asked once
  for (const d of '1111') await page.getByTestId('counter-pin').getByRole('button', { name: d, exact: true }).click();
  await expect(page.getByTestId('counter-pin-msg')).toHaveText('Wrong PIN. Try again.');
  for (const d of STAFF_PIN)
    await page.getByTestId('counter-pin').getByRole('button', { name: d, exact: true }).click();

  const c = page.getByTestId(`counter-${cash.token}`);
  await expect(c).toBeVisible();
  await expect(c).toContainText('Harry');
  await expect(c).toContainText('Cash');
  await expect(c).toContainText(`₹${cash.total}`);
  await expect(page.getByTestId(`counter-${card.token}`)).toContainText('Card');
  await expect(page.getByTestId(`counter-${upi.token}`)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Medu Vada'); // no dishes, no prices of dishes

  // the button names the amount; the check asks once more, and "Not yet" changes nothing
  const go = page.getByTestId(`counter-confirm-${cash.token}`);
  await expect(go).toContainText(`Got ₹${cash.total} cash`);
  await go.click();
  await expect(page.getByTestId('counter-sheet')).toContainText(`Got ₹${cash.total} in cash?`);
  await page.getByTestId('counter-no').click();
  expect(await status(request, cash.id)).toBe('awaiting_cash');
  await go.click();
  await page.getByTestId('counter-yes').click();
  await expect(page.getByTestId('counter-done')).toContainText(`Order ${cash.token} · ₹${cash.total} cash confirmed`);
  await expect(c).toHaveCount(0);
  expect(await status(request, cash.id)).toBe('new'); // in the kitchen

  // card: same, with the card's words
  await expect(page.getByTestId(`counter-confirm-${card.token}`)).toContainText(`Card paid ₹${card.total}`);
  await page.getByTestId(`counter-confirm-${card.token}`).click();
  await expect(page.getByTestId('counter-sheet')).toContainText(`Card payment of ₹${card.total} approved?`);
  await page.getByTestId('counter-yes').click();
  await expect(page.getByTestId('counter-empty')).toBeVisible();

  // the owner app: each order says the counter app confirmed it, and so does its history
  const events = await (await request.get(`/api/admin/orders/${cash.id}/events`, { headers: OWNER })).json();
  expect(events[1]).toMatchObject({ from: 'awaiting_cash', to: 'new', note: 'Counter app' });
  const owner = await page.context().newPage();
  await owner.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), OWNER_PIN);
  await owner.setViewportSize({ width: 390, height: 844 });
  await owner.goto('/admin');
  await owner.getByTestId('tab-orders').click();
  await expect(owner.getByTestId(`ord-by-${cash.token}`)).toHaveText('Counter app');
  await expect(owner.getByTestId(`ord-by-${card.token}`)).toHaveText('Counter app');
  await owner.getByTestId(`ord-${cash.token}`).click();
  await expect(owner.getByTestId('order-by')).toContainText('confirmed in the counter app');

  // an order the owner marks paid says so
  const mine = await order(request, 'medu-vada');
  expect((await request.post(`/api/orders/${mine.id}/status`, { data: { to: 'new' }, headers: OWNER })).ok()).toBe(
    true,
  );
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10); // today in IST
  const rep = (await (await request.get(`/api/admin/report?from=${day}&to=${day}`, { headers: OWNER })).json()).current;
  expect(rep.confirmed.counter).toEqual({ cash: cash.total, card: card.total, orders: 2 });
  expect(rep.confirmed.owner).toEqual({ cash: mine.total, card: 0, orders: 1 });
  // and Reports shows it under How people paid
  await owner.goto('/admin');
  await owner.getByTestId('tab-reports').click();
  const head = owner.getByTestId('fold-pay');
  if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
  await expect(owner.getByTestId('confirmed-by')).toContainText('Cash · counter app');
});

test('a customer who left is cancelled; a second phone and a wrong amount are turned away', async ({
  page,
  request,
}) => {
  const left = await order(request, 'medu-vada', 'cash', 'Priya');
  const twice = await order(request, 'masala-tea', 'card');
  await page.addInitScript((pin) => localStorage.setItem('benne14.counterPin', pin), STAFF_PIN);
  await counter(page);

  await page.getByTestId(`counter-left-${left.token}`).click();
  await expect(page.getByTestId('counter-sheet')).toContainText('Customer left without paying?');
  await page.getByTestId('counter-yes').click();
  await expect(page.getByTestId('counter-done')).toContainText(`Order ${left.token} cancelled`);
  expect(await status(request, left.id)).toBe('cancelled');

  // another phone confirms the same order first: this one is told, and nothing changes twice
  await expect(page.getByTestId(`counter-${twice.token}`)).toBeVisible();
  await page.getByTestId(`counter-confirm-${twice.token}`).click();
  const first = await request.post(`/api/counter/${twice.id}`, {
    data: { action: 'paid', total: twice.total },
    headers: STAFF,
  });
  expect(first.ok()).toBe(true);
  await page.getByTestId('counter-yes').click();
  await expect(page.getByTestId('counter-error')).toContainText('no longer waiting at the counter');
  expect(await status(request, twice.id)).toBe('new');

  // the amount the staff saw must be the order's
  const wrong = await order(request, 'medu-vada');
  const r = await request.post(`/api/counter/${wrong.id}`, {
    data: { action: 'paid', total: wrong.total + 1 },
    headers: STAFF,
  });
  expect(r.status()).toBe(409);
  expect((await r.json()).error).toContain(`₹${wrong.total}`);
  expect(await status(request, wrong.id)).toBe('awaiting_cash');
  // tidy up
  await request.post(`/api/counter/${wrong.id}`, { data: { action: 'left', total: wrong.total }, headers: STAFF });
});

test('the counter list carries nothing but what it shows, and needs the kitchen PIN', async ({ request }) => {
  const o = await order(request, 'medu-vada');
  expect((await request.get('/api/counter')).status()).toBe(401);
  expect(
    (await request.get('/api/counter', { headers: { 'x-staff-pin': '0000', 'x-forwarded-for': '10.9.9.1' } })).status(),
  ).toBe(401);
  const list = (await (await request.get('/api/counter', { headers: STAFF })).json()) as Record<string, unknown>[];
  const row = list.find((x) => x.id === o.id)!;
  expect(Object.keys(row).sort()).toEqual(
    ['createdAt', 'customerName', 'id', 'itemCount', 'payMethod', 'token', 'total', 'type'].sort(),
  );
  await request.post(`/api/counter/${o.id}`, { data: { action: 'left', total: o.total }, headers: STAFF });
});
