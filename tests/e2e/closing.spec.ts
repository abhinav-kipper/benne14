import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Owner app → Today → Closing: the nightly checklist. A server of its own (port 3111): the
// checklist's "Every order handed over" needs a kitchen no other suite is using, and the costs line
// needs a purchase no Money test is adding up. The tests run in order and build on each other.
const PIN = '246810';
const H = { 'x-staff-pin': PIN };

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});
test.describe.configure({ mode: 'serial' });

type View = {
  night: {
    day: string;
    done: number;
    total: number;
    lines: { id: string; name: string; grp: string; done: boolean }[];
  };
  deleted: { id: string }[];
};
const view = async (r: APIRequestContext) => (await (await r.get('/api/admin/closing', { headers: H })).json()) as View;
const change = (r: APIRequestContext, data: object) => r.post('/api/admin/closing', { data, headers: H });
const kitchen = async (r: APIRequestContext) =>
  (await view(r)).night.lines.filter((l) => l.grp === 'kitchen').map((l) => l.id);
// `name` is who ticks on this phone; `buyer` the name it uses in Money (offered when it has none)
const owner = async (page: Page, name: string | null = 'Papa', buyer: string | null = null) => {
  await page.addInitScript(
    ([pin, name, buyer]) => {
      localStorage.setItem('benne14.ownerPin', pin!);
      for (const [k, v] of [
        ['benne14.closingName', name],
        ['benne14.buyer', buyer],
      ])
        if (v) localStorage.setItem(k!, v);
        else localStorage.removeItem(k!);
    },
    [PIN, name, buyer],
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
};
const open = async (page: Page) => {
  await page.getByTestId('today-closing').click();
  await expect(page.getByTestId('closing')).toBeVisible();
};
const box = (page: Page, id: string) => page.getByTestId(`closing-${id}`).getByRole('checkbox');

test('opens from Today; a tap ticks a line by name, and another tap unticks it', async ({ page }) => {
  await owner(page, null, 'Papa');
  await expect(page.getByTestId('today-closing')).toContainText('Not started');
  await open(page);
  await expect(page.getByTestId('closing-of')).toHaveText('of 12 done');
  await expect(page.getByTestId('closing')).toContainText(/closes 1[01] pm/);
  // the app's own two: no orders in the kitchen, no costs yet
  await expect(page.getByTestId('closing-auto-orders')).toContainText('Nothing left in the kitchen');
  await expect(page.getByTestId('closing-auto-costs')).toContainText('Nothing added for today yet');
  await expect(page.getByTestId('closing-done')).toHaveText('1');

  // this phone has no name yet: the first tick asks for one, once, offering the one it uses in Money
  await expect(page.getByTestId('closing-as')).toHaveCount(0);
  await box(page, 'gas').click();
  await expect(page.getByTestId('closing-who')).toBeVisible();
  await expect(page.getByTestId('closing-who-name')).toHaveValue('Papa');
  await page.getByTestId('closing-who-name').fill('Aditya');
  await page.getByTestId('closing-who-ok').click();
  await expect(box(page, 'gas')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('closing-gas')).toContainText(/Aditya · \d{1,2}:\d\d [ap]m/);
  await expect(page.getByTestId('closing-done')).toHaveText('2');
  await box(page, 'fridges').click(); // remembered: no question this time
  await expect(page.getByTestId('closing-who')).toHaveCount(0);
  await expect(page.getByTestId('closing-fridges')).toContainText('Aditya ·');
  await expect(page.getByTestId('closing-as')).toHaveText('Ticking as Aditya · change');
  // every phone sees the same list
  expect((await view(page.request)).night.done).toBe(3);

  await box(page, 'fridges').click();
  await expect(box(page, 'fridges')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('closing-done')).toHaveText('2');
  await page.getByTestId('closing-back').click();
  await expect(page.getByTestId('today-closing')).toContainText('2 of 12');
});

test('the name on a tick can be changed from the page', async ({ page }) => {
  await owner(page, 'Aditya');
  await open(page);
  await page.getByTestId('closing-as-change').click();
  await expect(page.getByTestId('closing-who-name')).toHaveValue('Aditya');
  await page.getByTestId('closing-who-name').fill('Papa');
  await page.getByTestId('closing-who-ok').click();
  await expect(page.getByTestId('closing-as')).toHaveText('Ticking as Papa · change');
  await expect(box(page, 'water')).toHaveAttribute('aria-checked', 'false'); // a name change ticks nothing
  expect(await page.evaluate(() => localStorage.getItem('benne14.closingName'))).toBe('Papa');
});

test('a new line is added to Kitchen for every night; a name already there is refused', async ({ page, request }) => {
  await owner(page);
  await open(page);
  await page.getByTestId('closing-new-kitchen').click();
  await page.getByTestId('closing-name-kitchen').fill('Chimney off');
  await expect(page.getByTestId('closing-add-note-kitchen')).toHaveText('Added lines stay on the list every night.');
  await page.getByTestId('closing-name-kitchen').press('Enter');
  await expect(page.getByTestId('closing-kitchen')).toContainText('Chimney off');
  await expect(page.getByTestId('closing-of')).toHaveText('of 13 done');
  await page.getByTestId('closing-name-kitchen').fill('gas off at the CYLINDER');
  await page.getByTestId('closing-save-kitchen').click();
  await expect(page.getByTestId('closing-add-note-kitchen')).toHaveText('That is already on the list.');
  const after = await view(request);
  expect(after.night.lines.filter((l) => l.name === 'Chimney off')).toHaveLength(1);
  // and it is there after a reload
  await page.goto('/admin?open=closing');
  await expect(page.getByTestId('closing-kitchen')).toContainText('Chimney off');
});

test('a line swiped left is deleted with its Delete button, and can be put back', async ({ page, request }) => {
  await owner(page);
  await open(page);
  const row = box(page, 'tawa');
  await row.scrollIntoViewIfNeeded();
  const b = (await row.boundingBox())!;
  const y = b.y + b.height / 2;
  // a short swipe: it stays open on its red Delete
  await page.mouse.move(b.x + b.width - 30, y);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 150, y, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('closing-delete-tawa')).toBeVisible();
  await expect(box(page, 'tawa')).toHaveAttribute('aria-checked', 'false'); // a swipe is not a tick
  await page.getByTestId('closing-delete-tawa').click();
  const ask = page.getByTestId('closing-ask-delete');
  await expect(ask).toContainText('Take ‘Tawa and counters cleaned’ off the list?');
  await expect(ask).toContainText('It goes from every night’s list.');
  await page.getByTestId('closing-delete-yes').click();
  await expect(page.getByTestId('closing-tawa')).toHaveCount(0);
  await expect(page.getByTestId('closing-of')).toHaveText('of 12 done');
  expect((await view(request)).deleted.map((l) => l.id)).toContain('tawa');
  // its name typed again: the server's words say where it went, not "already on the list"
  await page.getByTestId('closing-new-kitchen').click();
  await page.getByTestId('closing-name-kitchen').fill('tawa and counters cleaned');
  await page.getByTestId('closing-save-kitchen').click();
  await expect(page.getByTestId('closing-add-note-kitchen')).toHaveText(
    'That was deleted. Put it back from Deleted lines.',
  );

  await page.getByTestId('closing-deleted').click();
  await page.getByTestId('closing-put-back-tawa').click();
  await expect(page.getByTestId('closing-tawa')).toBeVisible();
  await expect(page.getByTestId('closing-of')).toHaveText('of 13 done');
  expect((await view(request)).deleted).toEqual([]);
});

test('press and hold lifts a line, and it is dropped lower down', async ({ page, request }) => {
  await owner(page);
  await open(page);
  const before = await kitchen(request);
  expect(before[0]).toBe('gas');
  const row = box(page, 'gas');
  await row.scrollIntoViewIfNeeded();
  const b = (await row.boundingBox())!;
  await page.mouse.move(b.x + 150, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(600); // held: it lifts
  await page.mouse.move(b.x + 150, b.y + b.height * 1.6, { steps: 10 }); // a little past the next line
  await page.mouse.up();
  await expect.poll(() => kitchen(request)).toEqual([before[1], 'gas', ...before.slice(2)]);
  await expect(page.locator('[data-grp="kitchen"] .ck-sw').first()).toHaveAttribute('data-id', before[1]);
  await expect(box(page, 'gas')).toHaveAttribute('aria-checked', 'true'); // still ticked: a move is not a tap
  await change(request, { order: [{ grp: 'kitchen', ids: before }] }); // as it was
});

test('a lifted line whose touch is taken away (a call comes in) goes back, and nothing is saved', async ({
  page,
  request,
}) => {
  await owner(page);
  await open(page);
  const before = await kitchen(request);
  const row = box(page, before[0]);
  await row.scrollIntoViewIfNeeded();
  const b = (await row.boundingBox())!;
  let sent = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/admin/closing')) sent++;
  });
  await page.evaluate(() => {
    const w = window as unknown as { pid: number };
    addEventListener('pointerdown', (e) => (w.pid = e.pointerId), true);
  });
  await page.mouse.move(b.x + 150, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(600); // held: it lifts
  await page.mouse.move(b.x + 150, b.y + b.height * 1.6, { steps: 10 }); // past the next line
  await page.evaluate((id) => {
    const el = document.querySelector(`[data-testid="closing-${id}"] .ck-row`)!;
    const pointerId = (window as unknown as { pid: number }).pid;
    el.dispatchEvent(new PointerEvent('pointercancel', { pointerId, pointerType: 'mouse', bubbles: true }));
  }, before[0]);
  await page.mouse.up();
  await expect(page.locator('.ck-float .ck-row')).toHaveCount(0); // the lifted copy is gone
  await expect(page.locator('[data-grp="kitchen"] .ck-sw').first()).toHaveAttribute('data-id', before[0]);
  await page.waitForTimeout(500);
  expect(sent).toBe(0);
  expect(await kitchen(request)).toEqual(before);
});

// A finger, not the mouse: an iPhone follows a finger by its touch events (it takes a pointer away
// as soon as the page might scroll), so the line listens to those. Chrome's own touches stand in.
test('with a finger: a swipe uncovers Delete, a hold moves the line, and the page stays put', async ({
  page,
  request,
}) => {
  await owner(page);
  await open(page);
  const before = await kitchen(request);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: y! }] });
  const row = box(page, before[1]);
  await row.scrollIntoViewIfNeeded();
  let b = (await row.boundingBox())!;
  let y = b.y + b.height / 2;
  // a swipe to the left
  await touch('touchStart', b.x + b.width - 30, y);
  for (let k = 1; k <= 8; k++) await touch('touchMove', b.x + b.width - 30 - k * 15, y);
  await touch('touchEnd');
  await expect(page.getByTestId(`closing-delete-${before[1]}`)).toBeVisible();
  // a tap on the open line closes it, and ticks nothing
  const was = await row.getAttribute('aria-checked');
  await touch('touchStart', b.x + 60, y);
  await touch('touchEnd');
  await expect(page.getByTestId(`closing-delete-${before[1]}`)).toBeHidden();
  await expect(row).toHaveAttribute('aria-checked', was!);

  // press and hold the first line, then down past the next one
  const first = box(page, before[0]);
  b = (await first.boundingBox())!;
  y = b.y + b.height / 2;
  const scrolled = await page.evaluate(() => scrollY + (document.querySelector('.adm-page')?.scrollTop ?? 0));
  await touch('touchStart', b.x + 150, y);
  await page.waitForTimeout(600); // held: it lifts
  await expect(page.locator('.ck-float .ck-row')).toHaveCount(1);
  for (let k = 1; k <= 10; k++) await touch('touchMove', b.x + 150, y + (b.height * 1.1 * k) / 10);
  expect(await page.evaluate(() => scrollY + (document.querySelector('.adm-page')?.scrollTop ?? 0))).toBe(scrolled); // the page did not scroll under it
  await touch('touchEnd');
  await expect(page.locator('.ck-float .ck-row')).toHaveCount(0);
  await expect.poll(() => kitchen(request)).toEqual([before[1], before[0], ...before.slice(2)]);
  await change(request, { order: [{ grp: 'kitchen', ids: before }] }); // as it was
});

test("Today's costs added: Nothing bought marks the night's day quiet in Money", async ({ page, request }) => {
  await owner(page);
  await open(page);
  const costs = page.getByTestId('closing-auto-costs');
  await expect(costs.getByRole('checkbox')).toHaveAttribute('aria-checked', 'false');
  const before = Number(await page.getByTestId('closing-done').textContent());
  await page.getByTestId('closing-nothing-bought').click();
  await expect(costs.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  await expect(costs).toContainText('Nothing bought today');
  await expect(page.getByTestId('closing-done')).toHaveText(String(before + 1));
  await expect(page.getByTestId('closing-nothing-bought')).toHaveCount(0);
  await expect(page.getByTestId('closing-add-costs')).toHaveCount(0);
  const day = (await view(request)).night.day;
  expect((await view(request)).night.lines.find((l) => l.id === 'auto-costs')?.done).toBe(true);
  // the mark is Money's own quiet day: taken back there, the line is open again (and clean for the tests after)
  const off = await request.post('/api/admin/money', { data: { quiet: day, on: false }, headers: H });
  expect(await off.json()).toEqual({ quiet: day, on: false });
  expect((await view(request)).night.lines.find((l) => l.id === 'auto-costs')?.done).toBe(false);
  await page.goto('/admin?open=closing');
  await expect(costs).toContainText('Nothing added for today yet');
  await expect(page.getByTestId('closing-nothing-bought')).toBeVisible();
});

test("Today's costs added turns done after a purchase; its Add opens the Money sheet", async ({ page, request }) => {
  await owner(page);
  await open(page);
  const costs = page.getByTestId('closing-auto-costs');
  await page.getByTestId('closing-add-costs').click();
  await expect(page.getByTestId('money-sheet')).toBeVisible(); // the Money tab's own "What did you buy?"
  await page.goBack(); // Android's Back closes the sheet, not the page
  await expect(page.getByTestId('money-sheet')).toHaveCount(0);
  await expect(page.getByTestId('closing')).toBeVisible();
  const day = (await view(request)).night.day;
  const trip = { key: 'closing-e2e-milk', day, paidWith: 'cash', buyer: 'Papa', lines: [] as object[] };
  trip.lines.push({ itemId: 'milk', qty: 10, unit: 'litre', amount: 610 });
  expect((await request.post('/api/admin/money', { data: { trip }, headers: H })).ok()).toBe(true);
  await page.goto('/admin?open=closing');
  await expect(costs).toContainText('₹610 in 1 purchase');
  await expect(costs.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('closing-add-costs')).toHaveCount(0);
});

test('when every line is done: "All done. Good night." and the Today row says when', async ({ page, request }) => {
  const v = await view(request);
  const mine = v.night.lines.filter((l) => l.grp !== 'auto');
  for (const l of mine.slice(0, -1)) await change(request, { tick: l.id, by: 'Papa' });
  const last = mine.at(-1)!;
  await owner(page);
  await open(page);
  await expect(page.getByTestId('closing-all-done')).toHaveCount(0);
  await box(page, last.id).click();
  await expect(page.getByTestId('closing-all-done')).toHaveText('All done. Good night.');
  await expect(page.getByTestId('closing-done')).toHaveText(String(v.night.total));
  await expect(page.getByTestId('closing')).toContainText(/finished \d{1,2}:\d\d [ap]m/);
  // unticking a line takes the block away again
  await box(page, last.id).click();
  await expect(page.getByTestId('closing-all-done')).toHaveCount(0);
  await box(page, last.id).click();
  await expect(page.getByTestId('closing-all-done')).toBeVisible();
  await page.getByTestId('closing-back').click();
  await expect(page.getByTestId('today-closing')).toContainText(/Done \d{1,2}:\d\d [ap]m/);
});

test('a notification opens the checklist straight away, and the address goes back to /admin', async ({ page }) => {
  await owner(page);
  await page.goto('/admin?open=closing');
  await expect(page.getByTestId('closing')).toBeVisible();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goBack(); // Back goes to Today, not out of the app
  await expect(page.getByTestId('today-closing')).toBeVisible();
});
