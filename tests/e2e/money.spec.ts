import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Owner app → Money: purchases, monthly costs and what the shop kept. On the owner app's server
// (port 3103) beside admin.spec.ts; it places no orders, so it never moves anybody's takings.
const PIN = '246810';
const H = { 'x-staff-pin': PIN };

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});
test.describe.configure({ mode: 'serial' });

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 8)}01`;
const money = async (r: APIRequestContext) =>
  (await r.get(`/api/admin/money?from=${monthStart()}&to=${today()}`, { headers: H })).json();
const change = (r: APIRequestContext, data: object, headers: Record<string, string> = H) =>
  r.post('/api/admin/money', { data, headers });
const owner = async (page: Page) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await page.getByTestId('tab-money').click();
  await expect(page.getByTestId('money-slip')).toBeVisible();
};
const inr = (n: number) => '₹' + n.toLocaleString('en-IN');

test('a trip of three things, typed in a few taps, is one purchase and comes off what was kept', async ({
  page,
  request,
}) => {
  await owner(page);
  const before = (await money(request)).summary;
  expect(page.getByTestId('money-not-ready')).toHaveCount(0);
  // until rent and salaries are entered the slip says so, and offers to set them up
  await expect(page.getByTestId('money-setup')).toBeVisible();

  await page.getByTestId('money-add').click();
  const sheet = page.getByTestId('money-sheet');
  await expect(sheet).toContainText('What was it?');
  // butter: 5 kg for ₹2,800 is ₹560 a kg
  await page.getByTestId('mn-tile-butter').click();
  await sheet.getByRole('button', { name: '5', exact: true }).click();
  await expect(page.getByTestId('mn-qty')).toHaveText('5');
  await page.getByTestId('mn-amount').fill('2800');
  await expect(page.getByTestId('mn-per')).toContainText('₹560 a kg');
  await page.getByTestId('mn-paid-cash').click();
  await sheet.getByTestId('mn-new-buyer').click();
  await page.getByTestId('mn-buyer-name').fill('Ravi');
  await page.getByTestId('mn-buyer-name').blur();
  await page.getByTestId('mn-another').click();
  // vegetables: just an amount
  await page.getByTestId('mn-find').fill('veg');
  await page.getByTestId('mn-tile-vegetables').click();
  await expect(page.getByTestId('mn-qty')).toHaveCount(0);
  await page.getByTestId('mn-amount').fill('120');
  await page.getByTestId('mn-another').click(); // "Add to the trip": the trip so far
  await expect(page.getByTestId('mn-trip-total')).toHaveText(inr(2920));
  // something new, added once: paneer, counted in kg
  await page.getByTestId('mn-add-more').click();
  await expect(page.getByTestId('mn-review')).toContainText('2 items · ₹2,920');
  await page.getByTestId('mn-find').fill('Paneer');
  await page.getByTestId('mn-something-else').click();
  await expect(page.getByTestId('mn-new-name')).toHaveValue('Paneer');
  await sheet.getByRole('button', { name: 'Food', exact: true }).click();
  await page.getByTestId('mn-new-unit-kg').click();
  await page.getByTestId('mn-new-save').click();
  await expect(sheet.locator('.ttl')).toHaveText('Paneer');
  await page.getByTestId('mn-amount').fill('380');
  await page.getByTestId('mn-another').click(); // "Add to the trip"
  await expect(page.getByTestId('mn-trip-total')).toHaveText(inr(3300));
  await page.getByTestId('mn-save-trip').click();
  await expect(sheet).toHaveCount(0);

  const after = (await money(request)).summary;
  expect(after.spent - before.spent).toBe(3300);
  expect(after.kept).toBe(after.takings - after.out.food - after.out.staff - after.out.rent - after.out.other);
  await expect(page.getByTestId('money-trip').first()).toContainText('Shopping trip · 3 items');
  await expect(page.getByTestId('money-trip').first()).toContainText('Ravi · Cash');
  await expect(page.getByTestId('money-food')).toContainText(inr(after.out.food));
  // paneer is a tile now, and butter remembers its price
  const d = await money(request);
  expect(d.tiles.find((t: { name: string }) => t.name === 'Paneer')).toBeTruthy();
  expect(d.tiles.find((t: { id: string }) => t.id === 'butter').last.per).toEqual({ price: 560, unit: 'kg' });
  expect(d.buyers).toContain('Ravi');

  // a mistake is taken out again, whole
  await page.getByTestId('money-trip').first().locator('.mn-it').click();
  await page.getByTestId('money-remove').click();
  await page.getByTestId('money-remove').click();
  await expect.poll(async () => (await money(request)).summary.spent).toBe(before.spent);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a single thing saves straight away, and a price that went up is said as it is typed', async ({ page }) => {
  await owner(page);
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-tile-milk').click();
  await page.getByRole('button', { name: '20', exact: true }).click();
  await page.getByTestId('mn-amount').fill('1100');
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('money-sheet')).toHaveCount(0);
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-tile-milk').click();
  await expect(page.getByTestId('mn-qty')).toHaveText('20'); // last time's quantity
  await page.getByTestId('mn-amount').fill('1200');
  await expect(page.getByTestId('mn-per')).toContainText('₹60 a litre');
  await expect(page.getByTestId('mn-per')).toContainText('₹5 a litre more than on');
});

test('rent and salaries are entered once, and a day is told what it needs to take', async ({ page, request }) => {
  await owner(page);
  await page.getByTestId('money-setup').click();
  const sheet = page.getByTestId('money-costs-sheet');
  await page.getByTestId('mn-start-rent').click();
  await page.getByTestId('mn-cost-amount').fill('32000');
  await page.getByTestId('mn-cost-save').click();
  await page.getByTestId('mn-cost-new').click();
  await page.getByTestId('mn-cost-name').fill('Cook');
  await sheet.getByRole('button', { name: 'Staff', exact: true }).click();
  await page.getByTestId('mn-cost-amount').fill('18000');
  await page.getByTestId('mn-cost-save').click();
  await expect(page.getByTestId('mn-cost-Rent')).toContainText('₹32,000');
  await expect(page.getByTestId('mn-cover')).toBeVisible();
  // a change is saved over the old one
  await page.getByTestId('mn-cost-Cook').click();
  await page.getByTestId('mn-cost-amount').fill('19000');
  await page.getByTestId('mn-cost-save').click();
  await expect(page.getByTestId('mn-cost-Cook')).toContainText('₹19,000');
  await page.getByTestId('mn-costs-done').click();
  const s = (await money(request)).summary;
  expect(s.costsSet).toBe(true);
  expect(s.out.staff).toBeGreaterThan(0);
  await expect(page.getByTestId('money-staff')).toContainText(inr(s.out.staff));
  await expect(page.getByTestId('money-costs')).toContainText('2 costs · ₹51,000 a month');
  // and taken away again
  for (const c of (await money(request)).costs) expect((await change(request, { removeCost: c.id })).ok()).toBe(true);
});

test('the Money API: owner PIN, bad input refused in words, retries saved once', async ({ request }) => {
  // (from an address of their own: the owner-app tests beside these try wrong PINs on purpose, which locks theirs out)
  const ip = { 'x-forwarded-for': '10.21.0.1' };
  expect((await request.get('/api/admin/money', { headers: ip })).status()).toBe(401);
  expect((await change(request, { quiet: today() }, ip)).status()).toBe(401);
  expect((await change(request, { quiet: today() }, { ...ip, 'x-staff-pin': '2468' })).status()).toBe(401); // the staff PIN is not enough
  expect((await request.get('/api/admin/money?from=2026-13-01&to=x', { headers: H })).status()).toBe(400);
  expect((await request.get('/api/admin/money?from=2026-12-02&to=2026-12-01', { headers: H })).status()).toBe(400);
  const trip = {
    key: `e2e-${Date.now()}`,
    day: today(),
    paidWith: 'upi',
    lines: [{ itemId: 'sugar', qty: 2, unit: 'kg', amount: 90 }],
  };
  for (const bad of [
    {},
    { trip: null },
    { trip: { ...trip, key: 'no' } },
    { trip: { ...trip, day: '2999-01-01' } },
    { trip: { ...trip, paidWith: 'gold' } },
    { trip: { ...trip, lines: [{ itemId: 'sugar', amount: -5 }] } },
    { trip: { ...trip, lines: [{ itemId: 'nothing', amount: 5 }] } },
    { trip: { ...trip, lines: [{ itemId: 'sugar', qty: 2, unit: 'litre', amount: 5 }] } },
    { item: { name: 'Butter', kind: 'food', unit: 'kg' } }, // already there
    { item: { name: 'Glue', kind: 'toys' } },
    { cost: { name: 'Rent', kind: 'rent', amount: 1.5, varies: false } },
    { removeTrip: 7 },
    { quiet: 'yesterday' },
    { quiet: today(), on: 'yes' },
  ]) {
    const r = await change(request, bad);
    expect(r.status(), JSON.stringify(bad).slice(0, 80)).toBe(400);
    expect((await r.json()).error).toBeTruthy();
  }
  expect(
    (await change(request, { cost: { id: 'm-nosuch01', name: 'X', kind: 'rent', amount: 1, varies: false } })).status(),
  ).toBe(404);
  expect((await change(request, { removeCost: 'm-nosuch01' })).status()).toBe(404);
  expect((await change(request, { removeTrip: 'nosuch-trip' })).status()).toBe(404);
  // the same trip sent twice (a lost reply, a double tap) is saved once
  const spent = (await money(request)).summary.spent;
  expect((await change(request, { trip })).ok()).toBe(true);
  expect((await change(request, { trip: { ...trip, lines: [{ ...trip.lines[0], amount: 9999 }] } })).ok()).toBe(true);
  expect((await money(request)).summary.spent).toBe(spent + 90);
  expect((await change(request, { removeTrip: trip.key })).ok()).toBe(true);
});

test('a day with orders and nothing added is asked about once, and "nothing bought" quiets it', async ({
  page,
  request,
}) => {
  const d = await money(request);
  test.skip(!d.summary.gap, 'no past day this month had orders without purchases');
  await owner(page);
  await expect(page.getByTestId('money-gap')).toBeVisible();
  await page.getByTestId('money-quiet').click();
  await expect.poll(async () => (await money(request)).summary.gap).not.toBe(d.summary.gap);
});
