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
  await page.addInitScript((pin) => {
    localStorage.setItem('benne14.ownerPin', pin);
    // one phone for all these tests: the server lists only so many devices, and the owner-app
    // tests beside these need room for the kiosk and kitchen they open
    localStorage.setItem('benne14.device', 'moneyphone01');
  }, PIN);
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

const back = (n: number) => new Date(Date.parse(today() + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
const trip = (key: string, day: string, lines: object[], paidWith = 'upi', buyer: string | null = null) => ({
  trip: { key, day, paidWith, buyer, lines },
});
// purchases taken out again: each test leaves the store as it found it
const removeFrom = async (r: APIRequestContext, keys: string[]) => {
  for (const key of keys) expect((await change(r, { removeTrip: key })).ok()).toBe(true);
};

test('a nightly amount takes three actions: open, type the rupees, save', async ({ page, request }) => {
  // vegetables bought on three of the last days, by Papa in cash: an everyday row
  const stamp = Date.now();
  const keys = [1, 2, 3].map((b) => `veg-${b}-${stamp}`);
  for (const [i, key] of keys.entries())
    expect(
      (await change(request, trip(key, back(i + 1), [{ itemId: 'vegetables', amount: 170 + i }], 'cash', 'Papa'))).ok(),
    ).toBe(true);
  const before = (await money(request)).summary.spent;
  await owner(page);
  await page.getByTestId('money-add').click(); // 1
  const sheet = page.getByTestId('money-sheet');
  await expect(sheet.locator('.ttl')).toHaveText('What did you buy?');
  await expect(sheet.locator('.eyebrow')).toHaveCount(0);
  await expect(sheet).toContainText('Bought most days');
  await expect(sheet).toContainText('Anything else');
  await expect(page.getByTestId('mn-save')).toHaveText('Nothing added yet');
  await expect(page.getByTestId('mn-save')).toBeDisabled();
  await expect(sheet.locator('.mn-usual').filter({ hasText: 'Vegetables & leaves' })).toContainText('Last: ₹170 on');
  await expect(page.getByTestId('mn-usual-vegetables')).toHaveValue(''); // never filled in: it differs every night
  await page.getByTestId('mn-usual-vegetables').fill('720'); // 2
  await expect(page.getByTestId('mn-save')).toHaveText('Save Vegetables & leaves · ₹720');
  await expect(page.getByTestId('mn-paid')).toHaveText('Paid by Cash · Papa bought it');
  await page.getByTestId('mn-save').click(); // 3
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId('money-saved')).toContainText('Saved: Vegetables & leaves ₹720');
  const d = await money(request);
  expect(d.summary.spent).toBe(before + 720);
  const t = d.trips.find((x: { day: string; total: number }) => x.day === today() && x.total === 720);
  expect(t).toMatchObject({ paidWith: 'cash', buyer: 'Papa' });
  expect(t.lines).toHaveLength(1);
  await removeFrom(request, [...keys, t.key]);
});

test('an everyday amount stays on screen when a new name is typed beside it', async ({ page, request }) => {
  const stamp = Date.now();
  const keys = [1, 2, 3].map((b) => `veg-show-${b}-${stamp}`);
  for (const [i, key] of keys.entries())
    expect((await change(request, trip(key, back(i + 1), [{ itemId: 'vegetables', amount: 170 }]))).ok()).toBe(true);
  await owner(page);
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-usual-vegetables').fill('720');
  await expect(page.getByTestId('mn-slip')).toHaveCount(0); // the opening layout, just the everyday row
  await page.getByTestId('mn-find').fill('Curry leaves');
  await page.getByTestId('mn-new').fill('60');
  // the everyday rows are hidden while a name is typed, so what Save saves is on the slip
  await expect(page.getByTestId('mn-slip')).toBeVisible();
  await expect(page.getByTestId('mn-row-0')).toContainText('Vegetables & leaves');
  await expect(page.getByTestId('mn-row-0-amount')).toHaveValue('720');
  await expect(page.getByTestId('mn-row-new')).toContainText('New: Curry leaves');
  await expect(page.getByTestId('mn-trip-total')).toHaveText('₹780');
  await expect(page.getByTestId('mn-save')).toHaveText('Save bill · ₹780');
  await removeFrom(request, keys);
});

test('an everyday row given a unit from the list shows its quantity box, and waits for it', async ({
  page,
  request,
}) => {
  const stamp = Date.now();
  const keys = [1, 2, 3].map((b) => `veg-unit-${b}-${stamp}`);
  for (const [i, key] of keys.entries())
    expect((await change(request, trip(key, back(i + 1), [{ itemId: 'vegetables', amount: 170 }]))).ok()).toBe(true);
  await owner(page);
  await page.getByTestId('money-add').click();
  const sheet = page.getByTestId('money-sheet');
  await page.getByTestId('mn-usual-vegetables').fill('720');
  await page.getByTestId('mn-arrange').click();
  await page.getByTestId('mn-tile-vegetables').click();
  await page.getByTestId('mn-new-unit-kg').click();
  await page.getByTestId('mn-new-save').click();
  await page.getByTestId('mn-arrange').click(); // "Done changing the list"
  await expect(page.getByTestId('mn-row-0-qty')).toBeVisible();
  await expect(page.getByTestId('mn-row-0-qty')).toBeFocused();
  await expect(page.getByTestId('mn-save')).toBeDisabled();
  await page.keyboard.type('3');
  await expect(page.getByTestId('mn-save')).toBeEnabled();
  await page.getByTestId('mn-save').click();
  await expect(sheet).toHaveCount(0);
  const d = await money(request);
  const saved = d.trips.find(
    (t: { day: string; key: string; lines: { itemId: string }[] }) =>
      t.day === today() && !keys.includes(t.key) && t.lines.some((l) => l.itemId === 'vegetables'),
  );
  expect(saved.lines).toEqual([expect.objectContaining({ itemId: 'vegetables', qty: 3, unit: 'kg', amount: 720 })]);
  await removeFrom(request, [...keys, saved.key]);
  const veg = { id: 'vegetables', name: 'Vegetables & leaves', kind: 'food', unit: null };
  expect((await change(request, { item: veg })).ok()).toBe(true);
});

test('a row taken out does not pull the cursor back when the slip shows again', async ({ page, request }) => {
  const stamp = Date.now();
  const keys = [1, 2, 3].map((b) => `veg-cursor-${b}-${stamp}`);
  for (const [i, key] of keys.entries())
    expect((await change(request, trip(key, back(i + 1), [{ itemId: 'vegetables', amount: 170 }]))).ok()).toBe(true);
  await owner(page);
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-tile-potatoes').click(); // its rupee box takes the cursor
  await page.getByTestId('mn-row-0-x').click();
  await page.getByTestId('mn-usual-vegetables').fill('720');
  await page.getByTestId('mn-find').click();
  await page.keyboard.type('Curry leaves'); // the slip appears on the first letter
  await expect(page.getByTestId('mn-find')).toHaveValue('Curry leaves');
  await expect(page.getByTestId('mn-row-0-amount')).toHaveValue('720');
  await removeFrom(request, keys);
});

test('an item given a unit from the slip waits for its quantity: none is made up', async ({ page, request }) => {
  await owner(page);
  await page.getByTestId('money-add').click();
  const sheet = page.getByTestId('money-sheet');
  await page.getByTestId('mn-tile-cleaning').click();
  await page.getByTestId('mn-row-0-amount').fill('400');
  await expect(page.getByTestId('mn-save')).toBeEnabled();
  await page.getByTestId('mn-row-0').getByRole('button', { name: 'Cleaning supplies', exact: true }).click();
  await page.getByTestId('mn-new-unit-packet').click();
  await page.getByTestId('mn-new-save').click();
  await expect(page.getByTestId('mn-row-0-qty')).toHaveValue('');
  await expect(page.getByTestId('mn-row-0-qty')).toBeFocused();
  await expect(page.getByTestId('mn-save')).toBeDisabled();
  await page.keyboard.type('5');
  await expect(page.getByTestId('mn-save')).toBeEnabled();
  await page.getByTestId('mn-save').click();
  await expect(sheet).toHaveCount(0);
  const d = await money(request);
  const saved = d.trips.find(
    (t: { day: string; lines: { itemId: string }[] }) =>
      t.day === today() && t.lines.some((l) => l.itemId === 'cleaning'),
  );
  expect(saved.lines).toEqual([expect.objectContaining({ itemId: 'cleaning', qty: 5, unit: 'packet', amount: 400 })]);
  await removeFrom(request, [saved.key]);
  const back0 = { id: 'cleaning', name: 'Cleaning supplies', kind: 'cleaning', unit: null };
  expect((await change(request, { item: back0 })).ok()).toBe(true);
});

test('a five-line bill on a day picked from the calendar is one purchase and comes off what was kept', async ({
  page,
  request,
}) => {
  await owner(page);
  const day = back(3);
  // the figures from that day to today, whichever month it falls in
  const since = async () =>
    (await (await request.get(`/api/admin/money?from=${day}&to=${today()}`, { headers: H })).json()).summary;
  const before = await since();
  expect(page.getByTestId('money-not-ready')).toHaveCount(0);
  // until rent and salaries are entered the slip says so, and offers to set them up
  await expect(page.getByTestId('money-setup')).toBeVisible();
  await page.getByTestId('money-add').click();
  const sheet = page.getByTestId('money-sheet');
  await pickDay(page, day);
  // butter: 5 kg for ₹2,800 is ₹560 a kg
  await page.getByTestId('mn-tile-butter').click();
  await expect(sheet.locator('.ttl')).toHaveText('1 item');
  await expect(page.getByTestId('mn-row-0-amount')).toBeFocused(); // the cursor goes to its rupees
  await page.getByTestId('mn-row-0-qty').fill('5');
  await page.getByTestId('mn-row-0-amount').fill('2800');
  await expect(page.getByTestId('mn-row-0').getByTestId('mn-per')).toContainText('₹560 a kg');
  // the next ones, from the box under the slip; what is on the slip is no longer a tile
  await expect(page.getByTestId('mn-find')).toHaveAttribute('placeholder', 'Add the next item');
  await expect(page.getByTestId('mn-tile-butter')).toHaveCount(0);
  const lines = [
    ['potatoes', '10', '300'],
    ['onions', '5', '250'],
    ['sugar', '2', '90'],
    ['vegetables', null, '120'],
  ] as const;
  for (const [i, [id, qty, amount]] of lines.entries()) {
    await page.getByTestId('mn-find').fill(id.slice(0, 4));
    await page.getByTestId(`mn-tile-${id}`).click();
    if (qty) await page.getByTestId(`mn-row-${i + 1}-qty`).fill(qty);
    else await expect(page.getByTestId(`mn-row-${i + 1}-qty`)).toHaveCount(0); // just an amount
    await page.getByTestId(`mn-row-${i + 1}-amount`).fill(amount);
  }
  await expect(sheet.locator('.eyebrow')).toHaveCount(0);
  await expect(sheet.locator('.ttl')).toHaveText('5 items');
  await expect(page.getByTestId('mn-trip-total')).toHaveText(inr(3560));
  // who paid how: changed by hand
  await page.getByTestId('mn-paid-change').click();
  await page.getByTestId('mn-paid-cash').click();
  await sheet.getByTestId('mn-new-buyer').click();
  await page.getByTestId('mn-buyer-name').fill('Ravi');
  await page.getByTestId('mn-buyer-name').blur();
  await expect(page.getByTestId('mn-paid')).toHaveText('Paid by Cash · Ravi bought it');
  await expect(page.getByTestId('mn-save')).toHaveText('Save bill · ₹3,560');
  await page.getByTestId('mn-save').click();
  await expect(sheet).toHaveCount(0);

  const r = await (await request.get(`/api/admin/money?from=${day}&to=${day}`, { headers: H })).json();
  const bill = r.trips.find((x: { total: number; lines: unknown[] }) => x.lines.length === 5 && x.total === 3560);
  expect(bill).toMatchObject({ day, paidWith: 'cash', buyer: 'Ravi' });
  expect(bill.lines.map((l: { itemId: string }) => l.itemId)).toEqual([
    'butter',
    'potatoes',
    'onions',
    'sugar',
    'vegetables',
  ]);
  const row = page.getByTestId('money-trip').filter({ hasText: 'Bill · 5 items' });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Ravi · Cash');
  const after = await since();
  expect(after.spent - before.spent).toBe(3560);
  expect(after.kept).toBe(after.takings - after.out.food - after.out.staff - after.out.rent - after.out.other);
  expect(after.kept).toBeLessThan(before.kept);
  if (day.slice(0, 7) === today().slice(0, 7))
    await expect(page.getByTestId('money-used')).toContainText(inr((await money(request)).summary.out.food));
  // butter remembers its price
  expect((await money(request)).tiles.find((t: { id: string }) => t.id === 'butter').last.per).toEqual({
    price: 560,
    unit: 'kg',
  });
  expect((await money(request)).buyers).toContain('Ravi');
  // a mistake is taken out again, whole
  await row.locator('.mn-it').click();
  await page.getByTestId('money-remove').click();
  await page.getByTestId('money-remove').click();
  await expect(row).toHaveCount(0);
  await expect.poll(async () => (await since()).spent).toBe(before.spent);
  expect(
    await page.evaluate(() =>
      [document.documentElement, document.querySelector('.adm-page')].every(
        (el) => !el || el.scrollWidth <= el.clientWidth + 1,
      ),
    ),
  ).toBe(true);
});

test('a bill is repeated with its rows grey until looked at, and grey rows are asked about once', async ({
  page,
  request,
}) => {
  const key = `rep-${Date.now()}`;
  const lines = [
    { itemId: 'urad-dal', qty: 30, unit: 'kg', amount: 4350 },
    { itemId: 'idli-rice', qty: 90, unit: 'kg', amount: 3360 },
    { itemId: 'oil', qty: 40, unit: 'litre', amount: 5480 },
    { itemId: 'cups', qty: 600, unit: 'piece', amount: 418 },
  ];
  expect((await change(request, trip(key, today(), lines, 'upi', 'Aditya'))).ok()).toBe(true);
  // cups were taken off the list since: the bill still repeats, cups and all
  expect((await change(request, { hideItem: 'cups' })).ok()).toBe(true);
  await owner(page);
  await page.getByTestId('money-add').click();
  const sheet = page.getByTestId('money-sheet');
  await expect(page.getByTestId('mn-repeat')).toContainText(
    '4 items, ₹13,608. Opens filled in; change what is different.',
  );
  await page.getByTestId('mn-repeat').click();
  await expect(sheet.locator('.ttl')).toHaveText('4 items');
  for (const i of [0, 1, 2, 3]) {
    await expect(page.getByTestId(`mn-row-${i}`)).toHaveClass(/mn-was/);
    await expect(page.getByTestId(`mn-row-${i}`)).toContainText('From last time. Tap to change.');
  }
  await expect(page.getByTestId('mn-row-1-qty')).toHaveValue('90');
  await expect(page.getByTestId('mn-row-1-amount')).toHaveValue('3,360');
  // rice went up: that row is black now, the others still grey
  await page.getByTestId('mn-row-1-amount').fill('3600');
  await expect(page.getByTestId('mn-row-1')).not.toHaveClass(/mn-was/);
  await expect(page.getByTestId('mn-row-1').getByTestId('mn-per')).toContainText('₹40 a kg');
  await expect(page.getByTestId('mn-save')).toHaveText('Save bill · ₹13,848');
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('mn-grey-ask')).toContainText(
    "3 rows still have last time's figures. Save them as they are?",
  );
  await page.getByTestId('mn-grey-check').click(); // back to the slip, nothing saved
  await expect(page.getByTestId('mn-grey-ask')).toHaveCount(0);
  await expect(page.getByTestId('mn-row-3')).toContainText('Cups');
  // a finger landing to scroll the slip leaves a row grey; a tap makes it black
  await page.getByTestId('mn-row-2').dispatchEvent('pointerdown');
  await page.getByTestId('mn-row-2').dispatchEvent('touchstart');
  await expect(page.getByTestId('mn-row-2')).toHaveClass(/mn-was/);
  // its name opens the item to rename it: that is not looking at its figures, so it stays grey
  await page.getByTestId('mn-row-2').getByRole('button', { name: 'Oil', exact: true }).click();
  await expect(sheet.locator('.ttl')).toHaveText('Change item');
  await sheet.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByTestId('mn-row-2')).toHaveClass(/mn-was/);
  await page.getByTestId('mn-row-0').locator('small').click();
  await expect(page.getByTestId('mn-row-0')).not.toHaveClass(/mn-was/);
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('mn-grey-ask')).toContainText("2 rows still have last time's figures.");
  await page.getByTestId('mn-grey-save').click();
  await expect(sheet).toHaveCount(0);
  const d = await money(request);
  const saved = d.trips.filter((t: { day: string; total: number }) => t.day === today() && t.total === 13848);
  expect(saved).toHaveLength(1);
  expect(saved[0].lines.map((l: { itemId: string; amount: number }) => [l.itemId, l.amount])).toEqual([
    ['urad-dal', 4350],
    ['idli-rice', 3600],
    ['oil', 5480],
    ['cups', 418],
  ]);
  expect(saved[0].paidWith).toBe('upi');
  expect((await change(request, { hideItem: 'cups', on: false })).ok()).toBe(true);
  await removeFrom(request, [key, saved[0].key]);
});

test('a bill of 30 rows still has its Save button on screen, and no box for a 31st', async ({ page, request }) => {
  const ids = ['butter', 'milk', 'potatoes', 'onions', 'oil', 'ghee', 'sugar', 'idli-rice', 'urad-dal', 'tea-leaves'];
  const key = `thirty-${Date.now()}`;
  const lines = Array.from({ length: 30 }, (_, i) => ({ itemId: ids[i % 10], amount: 10 + i }));
  expect((await change(request, trip(key, today(), lines))).ok()).toBe(true);
  await owner(page);
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-repeat').click();
  await expect(page.getByTestId('money-sheet').locator('.ttl')).toHaveText('30 items');
  await expect(page.getByTestId('mn-find')).toHaveCount(0);
  await page.getByTestId('mn-row-29').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('mn-save')).toBeInViewport();
  await expect(page.getByTestId('mn-save')).toHaveText(`Save bill · ${inr(lines.reduce((a, l) => a + l.amount, 0))}`);
  await removeFrom(request, [key]);
});

test('something new is added in one go, and a name like one on the list offers that one', async ({ page, request }) => {
  const made = await change(request, { item: { name: 'Besan', kind: 'food', unit: 'kg' } });
  await owner(page);
  await page.getByTestId('money-add').click();
  const sheet = page.getByTestId('money-sheet');
  await page.getByTestId('mn-find').fill('Curd');
  await expect(sheet.locator('.mn-newrow')).toContainText('New: Curd');
  await expect(sheet.locator('.mn-newrow')).toContainText('Food · just the amount');
  await expect(sheet).toContainText('Curd is new. It is added to your list when you save.');
  await page.getByTestId('mn-new').fill('240');
  await expect(page.getByTestId('mn-save')).toHaveText('Save Curd · ₹240');
  await page.getByTestId('mn-save').click();
  await expect(sheet).toHaveCount(0);
  let d = await money(request);
  const curd = d.tiles.filter((t: { name: string }) => t.name === 'Curd');
  expect(curd).toHaveLength(1);
  expect(curd[0]).toMatchObject({ kind: 'food', unit: null });
  const t = d.trips.find((x: { lines: { itemId: string }[] }) => x.lines[0].itemId === curd[0].id);
  expect(t).toMatchObject({ total: 240, day: today() });

  // "Besann" when Besan is on the list: Besan is offered, and tapping it puts Besan on the slip with
  // the amount typed; last time's 5 kg came from last time, so the row stays grey
  const besan = made.ok()
    ? (await made.json()).item
    : (await money(request)).tiles.find((x: { name: string }) => x.name === 'Besan');
  const bought = `besan-${Date.now()}`;
  expect(
    (await change(request, trip(bought, back(2), [{ itemId: besan.id, qty: 5, unit: 'kg', amount: 500 }]))).ok(),
  ).toBe(true);
  await page.reload();
  await page.getByTestId('tab-money').click();
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-find').fill('Besann');
  await page.getByTestId('mn-new').fill('600');
  await expect(sheet).toContainText('Did you mean');
  await page.getByTestId(`mn-similar-${besan.id}`).click();
  await expect(page.getByTestId('mn-row-0')).toContainText('Besan');
  await expect(page.getByTestId('mn-row-0-amount')).toHaveValue('600');
  await expect(page.getByTestId('mn-row-0-qty')).toHaveValue('5');
  await expect(page.getByTestId('mn-row-0')).toHaveClass(/mn-was/);
  await expect(sheet.locator('.mn-newrow')).toHaveCount(0);
  await sheet.locator('.hd .mn-x').click();
  d = await money(request);
  expect(d.tiles.filter((x: { name: string }) => /besann/i.test(x.name))).toHaveLength(0);
  await removeFrom(request, [t.key, bought]);
  for (const id of [curd[0].id, besan.id]) expect((await change(request, { hideItem: id })).ok()).toBe(true);
});

test('a figure from last time is replaced by what is typed, not added to', async ({ page, request }) => {
  const key = `typed-${Date.now()}`;
  const lines = [
    { itemId: 'ghee', qty: 3, unit: 'kg', amount: 2363 },
    { itemId: 'oil', qty: 40, unit: 'litre', amount: 5480 },
  ];
  expect((await change(request, trip(key, back(1), lines))).ok()).toBe(true);
  await owner(page);
  await page.getByTestId('money-add').click();
  // a tile tapped: the cursor is in its rupees with last time's figure selected, so typing replaces it
  await page.getByTestId('mn-tile-ghee').click();
  await expect(page.getByTestId('mn-row-0-amount')).toBeFocused();
  await page.keyboard.type('2400');
  await expect(page.getByTestId('mn-row-0-amount')).toHaveValue('2,400');
  // tapped by hand: the quantity box of a grey row is selected the same way
  await page.getByTestId('mn-tile-oil').click();
  await page.getByTestId('mn-row-1-qty').click();
  await page.keyboard.type('35');
  await expect(page.getByTestId('mn-row-1-qty')).toHaveValue('35');
  await expect(page.getByTestId('mn-row-1')).not.toHaveClass(/mn-was/);
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('money-sheet')).toHaveCount(0);
  const d = await money(request);
  const saved = d.trips.find((t: { day: string; total: number }) => t.day === today() && t.total === 2400 + 5480);
  expect(saved.lines.map((l: { itemId: string; qty: number; amount: number }) => [l.itemId, l.qty, l.amount])).toEqual([
    ['ghee', 3, 2400],
    ['oil', 35, 5480],
  ]);
  await removeFrom(request, [key, saved.key]);
});

test("a new name typed under the slip is on the slip, and its total is the button's", async ({ page, request }) => {
  await owner(page);
  await page.getByTestId('money-add').click();
  const sheet = page.getByTestId('money-sheet');
  await page.getByTestId('mn-tile-potatoes').click();
  await page.getByTestId('mn-row-0-amount').fill('300');
  await page.getByTestId('mn-find').fill('Curry leaves');
  await page.getByTestId('mn-new').fill('40');
  await expect(page.getByTestId('mn-row-new')).toContainText('New: Curry leaves');
  await expect(page.getByTestId('mn-trip-total')).toHaveText('₹340');
  await expect(page.getByTestId('mn-save')).toHaveText('Save bill · ₹340');
  await expect(sheet.locator('.ttl')).toHaveText('2 items');
  // another name does not take that amount with it; the same name, corrected, keeps it
  await page.getByTestId('mn-find').fill('Curry leave');
  await expect(page.getByTestId('mn-new')).toHaveValue('40');
  await page.getByTestId('mn-find').fill('Tamarind');
  await expect(page.getByTestId('mn-new')).toHaveValue('');
  await expect(page.getByTestId('mn-row-new')).toHaveCount(0);
  await expect(page.getByTestId('mn-trip-total')).toHaveText('₹300');
  await expect(page.getByTestId('mn-save')).toHaveText('Save Potatoes · ₹300');
  // a new item given a unit from the add sheet: its name opens the item form
  await page.getByTestId('mn-new').fill('90');
  await page.getByTestId('mn-new-item').click();
  await expect(page.getByTestId('mn-new-name')).toHaveValue('Tamarind');
  await page.getByTestId('mn-new-unit-kg').click();
  await page.getByTestId('mn-new-save').click();
  await expect(page.getByTestId('mn-row-1')).toContainText('Tamarind');
  await expect(page.getByTestId('mn-row-1-amount')).toHaveValue('90');
  // no quantity is made up for it: the box is empty, holds the cursor, and Save waits for it
  await expect(page.getByTestId('mn-row-1-qty')).toHaveValue('');
  await expect(page.getByTestId('mn-row-1-qty')).toBeFocused();
  await expect(page.getByTestId('mn-save')).toBeDisabled();
  await page.getByTestId('mn-row-1-qty').fill('2');
  await expect(page.getByTestId('mn-row-1').getByTestId('mn-per')).toContainText('₹45 a kg');
  await expect(page.getByTestId('mn-trip-total')).toHaveText('₹390');
  await expect(page.getByTestId('mn-save')).toHaveText('Save bill · ₹390');
  await page.getByTestId('mn-save').click();
  await expect(sheet).toHaveCount(0);
  const d = await money(request);
  const tamarind = d.tiles.find((t: { name: string }) => t.name === 'Tamarind');
  expect(tamarind).toMatchObject({ kind: 'food', unit: 'kg' });
  const saved = d.trips.find((t: { day: string; total: number }) => t.day === today() && t.total === 390);
  expect(saved.lines[1]).toMatchObject({ itemId: tamarind.id, qty: 2, unit: 'kg', amount: 90 });
  expect(d.tiles.filter((t: { name: string }) => t.name === 'Curry leaves')).toHaveLength(0);
  await removeFrom(request, [saved.key]);
  expect((await change(request, { hideItem: tamarind.id })).ok()).toBe(true);
});

test('a name taken off the list says so, and is put back from there', async ({ page, request }) => {
  expect((await change(request, { hideItem: 'tea-leaves' })).ok()).toBe(true);
  await owner(page);
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-find').fill('tea leaves');
  await expect(page.getByTestId('mn-off-list')).toContainText('Tea leaves was taken off the list.');
  await expect(page.getByTestId('mn-new')).toHaveCount(0);
  await page.getByTestId('mn-off-list').getByRole('button', { name: 'Put back' }).click();
  await expect(page.getByTestId('mn-off-list')).toHaveCount(0);
  await page.getByTestId('mn-tile-tea-leaves').click();
  await expect(page.getByTestId('mn-row-0')).toContainText('Tea leaves');
  expect((await money(request)).tiles.some((t: { id: string }) => t.id === 'tea-leaves')).toBe(true);
});

test('a price that went up is said as it is typed, against last time', async ({ page, request }) => {
  await owner(page);
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-tile-milk').click();
  await page.getByTestId('mn-row-0-qty').fill('20');
  await page.getByTestId('mn-row-0-amount').fill('1100');
  await page.getByTestId('mn-save').click();
  await expect(page.getByTestId('money-sheet')).toHaveCount(0);
  await page.getByTestId('money-add').click();
  await page.getByTestId('mn-tile-milk').click();
  await expect(page.getByTestId('mn-row-0-qty')).toHaveValue('20'); // last time's quantity
  await page.getByTestId('mn-row-0-amount').fill('1200');
  await expect(page.getByTestId('mn-per')).toContainText('₹60 a litre');
  await expect(page.getByTestId('mn-per')).toContainText('₹5 a litre more than on');
  // 20 litres is 20,000 ml: the unit is tapped, the price a litre stays
  await page.getByRole('button', { name: 'In ml instead' }).click();
  await expect(page.getByTestId('mn-row-0-qty')).toHaveValue('20000');
  await expect(page.getByTestId('mn-per')).toContainText('₹60 a litre');
  await page.getByTestId('money-sheet').locator('.hd .mn-x').click();
  const d = await money(request);
  const milk = d.trips.filter(
    (x: { total: number; lines: { itemId: string }[] }) => x.lines[0].itemId === 'milk' && x.total === 1100,
  );
  await removeFrom(
    request,
    milk.map((x: { key: string }) => x.key),
  );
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
  await page
    .getByTestId('mn-hidden')
    .locator('div', { hasText: 'Cups' })
    .getByRole('button', { name: 'Put back' })
    .click();
  await expect(page.getByTestId('mn-tile-cups')).toBeVisible();
  d = await money(request);
  expect(d.tiles.find((t: { id: string }) => t.id === 'cups')).toBeTruthy();
  // a name on the slip opens the same form, so a wrong unit is fixed on the item
  await page.getByTestId('mn-arrange').click(); // "Done changing the list"
  await page.getByTestId('mn-tile-cups').click();
  await page.getByTestId('mn-row-0').getByRole('button', { name: 'Cups', exact: true }).click();
  await expect(page.getByTestId('mn-new-name')).toHaveValue('Cups');
  await page.getByTestId('mn-new-unit-packet').click();
  await page.getByTestId('mn-new-save').click();
  await expect(page.getByTestId('mn-row-0')).toContainText('Cups');
  await expect(page.getByTestId('mn-row-0-qty')).toHaveValue('');
  expect((await money(request)).tiles.find((t: { id: string }) => t.id === 'cups').unit).toBe('packet');
  expect((await change(request, { item: { id: 'cups', name: 'Cups', kind: 'packaging', unit: 'piece' } })).ok()).toBe(
    true,
  );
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
  // the slip opens filled in and black; 250 was a typo for 205
  await expect(page.getByTestId('mn-row-0')).not.toHaveClass(/mn-was/);
  await expect(page.getByTestId('mn-row-0-qty')).toHaveValue('5');
  await page.getByTestId('mn-row-0-amount').fill('205');
  await expect(page.getByTestId('mn-save')).toHaveText('Save the correction · ₹205');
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
  await page.getByTestId('mn-row-0-amount').fill('310');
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
    await page.getByTestId('mn-row-0-amount').fill(String(amount));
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

// ---------- food used, and the owner's count of food left ----------

const figure = async (page: Page, id: string) =>
  Number(((await page.getByTestId(id).locator('.i-v').textContent()) ?? '').replace(/[^\d]/g, ''));
const short = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

test('food bought by the kilo counts as it is used, and a count of what is left changes what was kept', async ({
  page,
  request,
}) => {
  const key = `dal-${Date.now()}`;
  const start = (await money(request)).summary;
  expect(
    (await change(request, trip(key, today(), [{ itemId: 'urad-dal', qty: 25, unit: 'kg', amount: 3000 }]))).ok(),
  ).toBe(true);
  const before = (await money(request)).summary;
  expect(before.bought.food - start.bought.food).toBe(3000);
  await owner(page);
  // ₹3,000 of dal bought today is not all used today: some of it is still in the store
  await expect(page.getByTestId('money-used')).toContainText('Food & gas used');
  await expect(page.getByTestId('money-used')).toContainText('Counted as it is used up. Tap to see how.');
  expect(await figure(page, 'money-used')).toBe(before.out.food);
  expect(before.out.food - start.out.food).toBeLessThan(3000);
  expect(await figure(page, 'money-store')).toBe(before.stock.end);
  expect(before.stock.end).toBeGreaterThan(0);
  await expect(page.getByTestId('money-store')).toContainText('The app worked this out. Tap if you have counted.');
  await expect(page.getByText('Biggest purchases')).toBeVisible();

  // the slip: the three figures that make "used", and how the app estimates
  await page.getByTestId('money-used').click();
  const slip = page.getByTestId('money-used-slip');
  await expect(slip).toContainText(`In the store on ${short(monthStart())}`);
  await expect(slip).toContainText(`+ ${inr(before.bought.food)}`);
  await expect(slip).toContainText(`In the store now− ${inr(before.stock.end)}`);
  await expect(slip).toContainText(`Used${inr(before.out.food)}`);
  await expect(slip.locator('p').first()).toHaveText(
    before.stock.startCounted
      ? `The store figures are your count of ${short(new Date(Date.parse(monthStart() + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10))} and the app's estimate since.`
      : "The store figures are the app's estimate.",
  );
  await expect(slip.locator('h3')).toHaveText('How the app estimates');
  await expect(slip).toContainText('Your own count replaces the estimate for that night.');

  // the count: the box holds the app's estimate; a figure above all that was bought is refused in words
  // before Save, and one above a crore never reaches the server
  await page.getByTestId('money-store').click();
  const sheet = page.getByTestId('mn-count-sheet');
  await expect(sheet).toContainText('Only if you want to');
  await expect(sheet.locator('.ttl')).toHaveText('Food left in the store');
  await page.getByTestId('mn-day-today').click();
  await expect(sheet).toContainText('About how much food was in the store on the night of');
  const box = page.getByTestId('mn-count-amount');
  const cslip = page.getByTestId('mn-count-slip');
  const save = page.getByTestId('mn-count-save');
  await expect(box).toHaveValue(before.stock.end.toLocaleString('en-IN'));
  await expect(sheet).toContainText(`${inr(before.stock.end)} is the app's estimate`);
  await expect(save).toHaveText(`Save ${inr(before.stock.end)}`);
  await expect(save).toBeEnabled();
  // the slip is the server's figures for the estimate as a count: the tab's own
  await expect(cslip).not.toHaveClass(/mn-wait/);
  await expect(cslip).toContainText('Food used');
  await box.fill('9999999');
  await expect(page.getByTestId('mn-count-err')).toHaveText(
    'That is more than everything bought since the last count. Check the figure.',
  );
  await expect(save).toBeDisabled();
  await box.fill('10000001');
  await expect(save).toBeDisabled();
  await expect(page.getByTestId('mn-count-err')).toHaveCount(0);
  // a tap selects the figure in the box, so what is typed replaces it
  await box.blur();
  await box.click();
  await page.keyboard.type('1000');
  await expect(box).toHaveValue('1,000');
  await expect(cslip).toContainText(`Still in the store on ${short(today())}− ₹1,000`);
  await expect(cslip).not.toHaveClass(/mn-wait/);
  await expect(page.getByTestId('mn-count-err')).toHaveCount(0);
  await expect(page.getByTestId('mn-count-next')).toContainText('This ₹1,000 is counted in ');
  const preview = (await cslip.locator('.mn-tot b').textContent()) ?? '';
  await expect(save).toHaveText('Save ₹1,000');
  // What the tab was last given to show. Other tests sell on this server while this one measures, so
  // "kept" read from the API a moment later can hold a sale the tab has not fetched yet.
  let shownKept: number | undefined;
  page.on('response', async (r) => {
    if (r.request().method() !== 'GET' || !/\/api\/admin\/money\?from=/.test(r.url()) || r.url().includes('countDay'))
      return;
    const k = await r
      .json()
      .then((j) => j?.summary?.kept)
      .catch(() => undefined);
    if (typeof k === 'number') shownKept = k;
  });
  await save.click();
  await expect(sheet).toHaveCount(0);

  // "Kept" moves by exactly what food used moved by
  const after = (await money(request)).summary;
  expect(after.stock).toMatchObject({ end: 1000, endCounted: true });
  expect(after.out.food).toBe(after.stock.start + after.bought.food - 1000);
  expect(preview).toBe(inr(after.out.food)); // the slip said what the tab now shows
  // (sales taken out of both sides: other tests sell on this server while this one measures)
  expect(after.kept - after.takings - (before.kept - before.takings)).toBe(before.out.food - after.out.food);
  const asShown = (k: number) => (k < 0 ? `−${inr(-k)}` : inr(k));
  await expect
    .poll(
      async () =>
        shownKept !== undefined && (await page.getByTestId('money-kept').textContent()) === asShown(shownKept),
    )
    .toBe(true);
  expect(await figure(page, 'money-used')).toBe(after.out.food);
  await expect(slip.locator('p').first()).toContainText(`your count of ${short(today())}.`);
  await expect(page.getByTestId('money-store')).toContainText('₹1,000, your count. Tap to change it.');

  // the count is taken away from the same sheet, and the figure is the app's again
  await page.getByTestId('money-store').click();
  await page.getByTestId('mn-day-today').click();
  await expect(sheet).toContainText('₹1,000 is your count for this night.');
  await expect(box).toHaveValue('1,000');
  await expect(save).toBeDisabled(); // the count as it is saved: nothing to save
  await box.fill('1001');
  await expect(save).toBeEnabled();
  await box.fill('1000');
  await expect(save).toBeDisabled();
  await page.getByTestId('mn-count-remove').click();
  await page.getByTestId('mn-count-remove').click();
  await expect(sheet).toHaveCount(0);
  await expect.poll(async () => (await money(request)).summary.out.food).toBe(before.out.food);
  expect(await figure(page, 'money-used')).toBe(before.out.food);
  await removeFrom(request, [key]);
});

test('before the database update, the count sheet says so and has no Save', async ({ page }) => {
  await page.route('**/api/admin/money?*', async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...(await r.json()), stockReady: false } });
  });
  await owner(page);
  await page.getByTestId('money-store').click();
  await expect(page.getByTestId('mn-count-update')).toHaveText(
    'Counts need a one-time database update (0026_stock_counts) before one can be saved.',
  );
  await expect(page.getByTestId('mn-count-save')).toHaveCount(0);
  await expect(page.getByTestId('mn-count-ask')).toHaveCount(0);
});

test('the card about food counted when used shows once on a phone', async ({ page }) => {
  await owner(page);
  const card = page.getByTestId('money-intro');
  await expect(card).toContainText('Food now counts when it is used.');
  await expect(card).toContainText('Figures for past months have changed because of this.');
  await page.getByTestId('money-intro-ok').click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await page.getByTestId('tab-money').click();
  await expect(page.getByTestId('money-slip')).toBeVisible();
  await expect(card).toHaveCount(0);
});

test('"Add more" on the saved line reopens the sheet on the same day', async ({ page, request }) => {
  await owner(page);
  const day = back(2);
  await page.getByTestId('money-add').click();
  await pickDay(page, day);
  await page.getByTestId('mn-tile-sugar').click();
  await page.getByTestId('mn-row-0-amount').fill('45');
  await page.getByTestId('mn-save').click();
  await page.getByTestId('money-add-more').click();
  await expect(page.getByTestId('money-sheet')).toBeVisible();
  await expect(page.getByTestId('mn-pickday')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('mn-pickday').click();
  await expect(page.getByTestId(`mn-cal-${day}`)).toHaveAttribute('aria-pressed', 'true');
  const r = await (await request.get(`/api/admin/money?from=${day}&to=${day}`, { headers: H })).json();
  await removeFrom(
    request,
    r.trips.filter((x: { total: number }) => x.total === 45).map((x: { key: string }) => x.key),
  );
});

test('the yellow add button never covers the last purchase', async ({ page, request }) => {
  const stamp = Date.now();
  const keys = Array.from({ length: 6 }, (_, i) => `low-${i}-${stamp}`);
  for (const [i, key] of keys.entries())
    expect((await change(request, trip(key, today(), [{ itemId: 'cleaning', amount: 10 + i }]))).ok()).toBe(true);
  await owner(page);
  const last = page.getByTestId('money-trip').last();
  await expect(last).toBeVisible();
  await page.mouse.wheel(0, 20_000);
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    for (const el of document.querySelectorAll('*'))
      if (el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== 'visible')
        el.scrollTop = el.scrollHeight;
  });
  const row = (await last.boundingBox())!;
  const fab = (await page.getByTestId('money-add').boundingBox())!;
  expect(row.y + row.height).toBeLessThanOrEqual(fab.y);
  await removeFrom(request, keys);
});

const addDay = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// In a month's first days the tab asks, once, about the food left on the night before it began.
test('in the first days of a month the tab asks about the food left, and "Leave it" is remembered', async ({
  page,
}) => {
  const first = monthStart();
  const eve = addDay(first, -1);
  // The question needs food in the store on the night before the month began. The browser tests'
  // shop opened today (admin.spec places orders), and nothing is in the store before opening day, so
  // the tab's figures for this month are given that food here; everything else is the server's.
  const guess = 1234;
  await page.route('**/api/admin/money?*', async (route) => {
    const r = await route.fetch();
    const body = await r.json();
    if (!route.request().url().includes(`from=${first}&`)) return route.fulfill({ response: r, json: body });
    const stock = { ...body.summary.stock, start: guess, startCounted: false };
    await route.fulfill({ response: r, json: { ...body, summary: { ...body.summary, stock } } });
  });
  // the phone's clock on the 1st, in the morning (the server's day is today: never earlier)
  await page.clock.setFixedTime(new Date(`${first}T10:00:00+05:30`));
  await owner(page);
  const ask = page.getByTestId('mn-count-ask');
  await expect(ask).toHaveText(
    new RegExp(`Know roughly what food was left on ${short(eve)}\\? The app guessed ${inr(guess)}\\.`),
  );
  await expect(page.getByTestId('mn-count-ask-go')).toHaveText('Count');
  await page.getByTestId('mn-count-ask-go').click();
  const sheet = page.getByTestId('mn-count-sheet');
  const long = new Date(eve + 'T12:00:00Z')
    .toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .replace(',', '');
  await expect(sheet).toContainText(`About how much food was in the store on the night of ${long}?`);
  await sheet.getByLabel('Close').click();
  await expect(sheet).toHaveCount(0);
  await page.getByTestId('mn-count-leave').click();
  await expect(ask).toHaveCount(0);
  await page.reload();
  await page.getByTestId('tab-money').click();
  await expect(page.getByTestId('money-store')).toBeVisible();
  await expect(ask).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), `benne14.countLeft.${eve.slice(0, 7)}`)).toBe('1');
});
