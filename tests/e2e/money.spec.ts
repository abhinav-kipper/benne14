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
// Another day → the calendar, back month by month to the day, and tap it.
const pickDay = async (page: Page, day: string) => {
  await page.getByTestId('mn-pickday').click();
  for (let i = 0; i < 13 && !(await page.getByTestId(`mn-cal-${day}`).count()); i++)
    await page.getByTestId('mn-cal-prev').click();
  await page.getByTestId(`mn-cal-${day}`).click();
  await expect(page.getByTestId('mn-cal')).toHaveCount(0);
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
  await expect(page.getByTestId('mn-qty')).toHaveValue('5');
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
  await expect(page.getByTestId('mn-qty')).toHaveValue('20'); // last time's quantity
  await page.getByTestId('mn-amount').fill('1200');
  await expect(page.getByTestId('mn-per')).toContainText('₹60 a litre');
  await expect(page.getByTestId('mn-per')).toContainText('₹5 a litre more than on');
});

test('rent and salaries are entered once, and a day is told what it needs to take', async ({ page, request }) => {
  await owner(page);
  await page.getByTestId('money-setup').click();
  await page.getByTestId('mn-add-rent').click();
  await expect(page.getByTestId('mn-cost-name')).toHaveValue('Rent');
  await page.getByTestId('mn-cost-amount').fill('32000');
  await expect(page.getByTestId('mn-cost-amount')).toHaveValue('32,000');
  await page.getByTestId('mn-cost-save').click();
  // staff, a person at a time, totalled under one heading
  await page.getByTestId('mn-add-staff').click();
  await page.getByTestId('mn-cost-name').fill('Cook');
  await page.getByTestId('mn-cost-amount').fill('18000');
  await page.getByTestId('mn-cost-save').click();
  await page.getByTestId('mn-add-staff').click();
  await page.getByTestId('mn-cost-name').fill('Helper');
  await page.getByTestId('mn-cost-amount').fill('12000');
  await page.getByTestId('mn-cost-save').click();
  await expect(page.getByTestId('mn-group-total-staff')).toHaveText('2 people · ₹30,000');
  await expect(page.getByTestId('mn-cost-Rent')).toContainText('₹32,000');
  // a person leaves: deleted in two taps, the total follows
  await page.getByTestId('mn-cost-Helper').click();
  await page.getByTestId('mn-cost-remove').click();
  await expect(page.getByTestId('mn-cost-remove')).toHaveText(/Yes, delete Helper/);
  await page.getByTestId('mn-cost-remove').click();
  await expect(page.getByTestId('mn-group-total-staff')).toHaveText('1 person · ₹18,000');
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

  // the owner's count of food left: owner PIN, whole rupees, a day up to today, no more than was bought
  const tomorrow = new Date(Date.parse(today() + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
  expect((await change(request, { count: { day: today(), amount: 50 } }, ip)).status()).toBe(401);
  for (const [count, error] of [
    [{ day: today(), amount: 1.5 }, 'The amount is whole rupees'],
    [{ day: today(), amount: -1 }, 'The amount is whole rupees'],
    [{ day: tomorrow, amount: 50 }, 'Pick a day up to today'],
    [
      { day: today(), amount: 10_000_000 },
      'That is more than everything bought since the last count. Check the figure.',
    ],
  ] as const) {
    const r = await change(request, { count });
    expect(r.status(), JSON.stringify(count)).toBe(400);
    expect((await r.json()).error).toBe(error);
  }
  // a second count for the same day replaces the first (the cap is against the other counts, not itself)
  expect((await change(request, { count: { day: today(), amount: 40 } })).ok()).toBe(true);
  expect(await (await change(request, { count: { day: today(), amount: 50 } })).json()).toEqual({
    count: { day: today(), amount: 50 },
  });
  let d = await money(request);
  expect(d.counts.filter((c: { day: string }) => c.day === today())).toEqual([{ day: today(), amount: 50 }]);
  expect(d.summary.stock).toMatchObject({ end: 50, endCounted: true });
  expect(d).toMatchObject({ stockReady: true });
  // the month's calendar has the day of the purchase
  const days = await (await request.get(`/api/admin/money/days?month=${today().slice(0, 7)}`, { headers: H })).json();
  expect(days.added).toContain(today());
  expect(days.missed).not.toContain(today());
  // and the count is taken back
  expect(await (await change(request, { uncount: today() })).json()).toEqual({ uncounted: today() });
  expect((await change(request, { uncount: today() })).ok()).toBe(true); // nothing there: still fine
  d = await money(request);
  expect(d.counts.filter((c: { day: string }) => c.day === today())).toEqual([]);
  expect(d.summary.stock.endCounted).toBe(false);
  expect((await change(request, { removeTrip: trip.key })).ok()).toBe(true);

  // the add sheet's offers: an item with no unit bought on 3 days is a usual row; the latest bill of
  // 4 or more lines is the one to repeat
  const day = (back: number) => new Date(Date.parse(today() + 'T00:00:00Z') - back * 864e5).toISOString().slice(0, 10);
  const stamp = Date.now();
  const keys = [0, 1, 2].map((back) => `e2e-usual-${back}-${stamp}`);
  for (const [i, key] of keys.entries())
    expect(
      (
        await change(request, {
          trip: {
            key,
            day: day(i),
            paidWith: 'cash',
            buyer: 'Papa',
            lines: [{ itemId: 'vegetables', amount: 300 + i }],
          },
        })
      ).ok(),
    ).toBe(true);
  const bill = `e2e-bill-${stamp}`;
  const lines = ['sugar', 'oil', 'ghee', 'onions'].map((itemId) => ({
    itemId,
    qty: 1,
    unit: itemId === 'oil' ? 'litre' : 'kg',
    amount: 100,
  }));
  expect((await change(request, { trip: { key: bill, day: day(1), paidWith: 'upi', lines } })).ok()).toBe(true);
  d = await money(request);
  expect(d.usual.map((u: { tile: { id: string } }) => u.tile.id)).toContain('vegetables');
  expect(d.usual[0].tile.last).toMatchObject({ amount: 300, paidWith: 'cash', buyer: 'Papa' });
  expect(d.repeat).toMatchObject({ key: bill, paidWith: 'upi' });
  expect(d.repeat.lines).toHaveLength(4);
  for (const key of [...keys, bill]) expect((await change(request, { removeTrip: key })).ok()).toBe(true);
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
  // a slip of the finger is undone from the line that says it
  await page.getByTestId('money-unquiet').click();
  await expect.poll(async () => (await money(request)).summary.gap).toBe(d.summary.gap);
});

test('items on the list can be renamed, taken off and put back; past purchases keep their name', async ({
  page,
  request,
}) => {
  await owner(page);
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-arrange').click();
  await page.getByTestId('mn-tile-sugar').click();
  await page.getByTestId('mn-new-name').fill('Sugar (sulphurless)');
  await page.getByTestId('mn-new-save').click();
  await expect(page.getByTestId('mn-tile-sugar')).toContainText('Sugar (sulphurless)');
  // taken off the list: two taps, and it waits under "Taken off the list"
  await page.getByTestId('mn-tile-cups').click();
  await page.getByTestId('mn-item-hide').click();
  await page.getByTestId('mn-item-hide').click();
  await expect(page.getByTestId('mn-tile-cups')).toHaveCount(0);
  await expect(page.getByTestId('mn-hidden')).toContainText('Cups');
  let d = await money(request);
  expect(d.tiles.find((t: { id: string }) => t.id === 'cups')).toBeUndefined();
  expect(d.tiles.find((t: { id: string }) => t.id === 'sugar').name).toBe('Sugar (sulphurless)');
  // and put back
  await page.getByTestId('mn-hidden').getByRole('button', { name: 'Put back' }).click();
  await expect(page.getByTestId('mn-tile-cups')).toBeVisible();
  d = await money(request);
  expect(d.tiles.find((t: { id: string }) => t.id === 'cups')).toBeTruthy();
  expect((await change(request, { item: { id: 'sugar', name: 'Sugar', kind: 'food', unit: 'kg' } })).ok()).toBe(true);
});

test('a saved purchase is corrected in place: the old one goes, the new one stays, never both', async ({
  page,
  request,
}) => {
  const key = `fix-${Date.now()}`;
  expect(
    (
      await change(request, {
        trip: {
          key,
          day: today(),
          paidWith: 'cash',
          buyer: 'Anil',
          lines: [{ itemId: 'onions', qty: 5, unit: 'kg', amount: 250 }],
        },
      })
    ).ok(),
  ).toBe(true);
  const spent = (await money(request)).summary.spent;
  await owner(page);
  const row = page.getByTestId('money-trip').filter({ hasText: 'Onions' }).first();
  await row.locator('.mn-it').click();
  await row.getByTestId('money-edit').click();
  await expect(page.getByTestId('money-sheet')).toContainText('Correct a purchase');
  // 250 was a typo for 205
  await page.getByTestId('money-sheet').getByRole('button', { name: 'Take out Onions' }).click();
  await page.getByTestId('mn-tile-onions').click();
  await page.getByTestId('mn-amount').fill('205');
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('money-sheet')).toHaveCount(0);
  const d = await money(request);
  expect(d.summary.spent).toBe(spent - 45);
  const onions = d.trips.filter((t: { lines: { itemId: string }[] }) => t.lines.some((l) => l.itemId === 'onions'));
  expect(onions).toHaveLength(1);
  expect(onions[0]).toMatchObject({ total: 205, buyer: 'Anil', paidWith: 'cash' });
  expect((await change(request, { removeTrip: onions[0].key })).ok()).toBe(true);
  // a bad "replaces" is refused before anything is saved
  expect(
    (
      await change(request, {
        trip: { key: `x-${Date.now()}`, day: today(), paidWith: 'upi', lines: [{ itemId: 'oil', amount: 5 }] },
        replaces: 'NO!',
      })
    ).status(),
  ).toBe(400);
  expect((await change(request, { item: { id: 'nosuch', name: 'X', kind: 'food', unit: null } })).status()).toBe(404);
  expect((await change(request, { hideItem: 'nosuch' })).status()).toBe(404);
  expect((await change(request, { hideItem: 'oil', on: 'yes' })).status()).toBe(400);
});

test('"Another day" opens a calendar in the sheet, marks the days, and the day picked is the one saved', async ({
  page,
  request,
}) => {
  const t = today();
  const lastMonth = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 2, 13)).toISOString().slice(0, 10);
  const short = new Date(lastMonth + 'T12:00:00Z')
    .toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .replace(',', '');
  await owner(page);
  await page.getByTestId('money-add').click();
  // the day comes first: today, yesterday, or another day from the calendar
  await expect(page.getByTestId('mn-day-today')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('mn-pickday')).toContainText('Another day');
  await expect(page.getByTestId('mn-pickday')).toContainText('open the calendar');
  await expect(page.getByTestId('mn-cal')).toHaveCount(0);
  await page.getByTestId('mn-pickday').click();
  const cal = page.getByTestId('mn-cal');
  await expect(cal).toContainText('Something added');
  await expect(cal).toContainText('Shop was open, nothing added');
  // nothing later than this month, and no day after today
  await expect(page.getByTestId('mn-cal-next')).toBeDisabled();
  const tomorrow = new Date(Date.parse(t + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
  if (tomorrow.slice(0, 7) === t.slice(0, 7)) await expect(page.getByTestId(`mn-cal-${tomorrow}`)).toBeDisabled();
  await page.getByTestId('mn-cal-prev').click();
  await page.getByTestId(`mn-cal-${lastMonth}`).click();
  // picking a day closes the calendar, and the third segment reads that day
  await expect(cal).toHaveCount(0);
  await expect(page.getByTestId('mn-pickday')).toContainText(short);
  await expect(page.getByTestId('mn-pickday')).toContainText('tap to change');
  await expect(page.getByTestId('mn-pickday')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('mn-tile-oil').click();
  await page.getByTestId('mn-amount').fill('310');
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('money-sheet')).toHaveCount(0);
  const r = await (await request.get(`/api/admin/money?from=${lastMonth}&to=${lastMonth}`, { headers: H })).json();
  const trip = r.trips.find((x: { lines: { itemId: string }[] }) => x.lines[0].itemId === 'oil');
  expect(trip).toMatchObject({ day: lastMonth, total: 310 });

  // the day with a purchase carries the dot; a day older than a year back cannot be picked
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-pickday').click();
  await page.getByTestId('mn-cal-prev').click();
  await expect(page.getByTestId(`mn-cal-${lastMonth}`)).toHaveAttribute('data-mark', 'added');
  await expect(page.getByTestId(`mn-cal-${lastMonth}`)).toHaveAttribute('aria-label', /, something added$/);
  const oldest = new Date(Date.parse(t + 'T00:00:00Z') - 365 * 864e5).toISOString().slice(0, 10);
  const tooOld = new Date(Date.parse(oldest + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
  for (let i = 0; i < 13 && (await page.getByTestId('mn-cal-prev').isEnabled()); i++)
    await page.getByTestId('mn-cal-prev').click();
  await expect(page.getByTestId('mn-cal-prev')).toBeDisabled();
  await expect(page.getByTestId(`mn-cal-${oldest}`)).toBeEnabled();
  if (tooOld.slice(0, 7) === oldest.slice(0, 7)) await expect(page.getByTestId(`mn-cal-${tooOld}`)).toBeDisabled();
  // Today closes the calendar again
  await page.getByTestId('mn-day-today').click();
  await expect(page.getByTestId('mn-cal')).toHaveCount(0);
  expect((await change(request, { removeTrip: trip.key })).ok()).toBe(true);
});

test('a purchase dated in an earlier month shows straight away, in its month, and older months can be opened', async ({
  page,
  request,
}) => {
  const t = today();
  const lastMonth = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 2, 15)).toISOString().slice(0, 10);
  const twoBack = new Date(Date.UTC(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 3, 10)).toISOString().slice(0, 10);
  await owner(page);
  for (const [day, amount] of [
    [lastMonth, 444],
    [twoBack, 333],
  ] as const) {
    await page.getByTestId('money-month').click();
    await page.getByTestId('money-add').click();
    await page.getByTestId('mn-tile-ghee').click();
    await pickDay(page, day);
    await page.getByTestId('mn-amount').fill(String(amount));
    await page.getByTestId('mn-save').click();
    await expect(page.getByTestId('money-saved')).toContainText(`Ghee ₹${amount}`);
    // the tab moved to that month, and the purchase is in its list
    await expect(page.getByTestId('money-trips')).toContainText(`₹${amount}`);
    await expect(page.getByTestId('money-month-name')).toBeVisible();
  }
  // and the months can be stepped through
  await page.getByTestId('money-later').click();
  await expect(page.getByTestId('money-trips')).toContainText('₹444');
  await page.getByTestId('money-earlier').click();
  await expect(page.getByTestId('money-trips')).toContainText('₹333');
  await page.getByTestId('money-month').click();
  await expect(page.getByTestId('money-month-name')).toHaveCount(0);
  for (const day of [lastMonth, twoBack]) {
    const r = await (await request.get(`/api/admin/money?from=${day}&to=${day}`, { headers: H })).json();
    for (const x of r.trips) expect((await change(request, { removeTrip: x.key })).ok()).toBe(true);
  }
});
