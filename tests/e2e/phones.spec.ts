import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// What people open on their own phones: the owner app and the customer's bill. This file runs
// twice, as a Pixel in Chrome and as an iPhone (Chrome on an iPhone is Safari's engine underneath,
// which is the one that differs). Real taps on a phone-sized screen; the checks are the things
// that break on phones: a screen that scrolls sideways, a button under the tab bar, a page that
// never updates, a feature the browser does not have.
const OWNER = '246810';
const H = { 'x-staff-pin': OWNER };

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});

let k = 0;
const order = async (r: APIRequestContext, name: string | null = null) =>
  (
    await r.post('/api/orders', {
      data: {
        key: `phone-order-${Date.now()}-${k++}`,
        type: 'dine_in',
        name,
        payMethod: 'card',
        lines: [
          { itemId: 'masala-dosa', qty: 2, choices: { dosaExtras: ['benne'] }, notes: ['potato-side'] },
          { itemId: 'filter-coffee', qty: 1, choices: { sugar: ['less'] }, notes: [] },
        ],
      },
    })
  ).json();
const move = (r: APIRequestContext, id: string, to: string) =>
  r.post(`/api/orders/${id}/status`, { data: { to }, headers: H });

// Nothing may stick out past the side of the screen: on a phone that makes the whole page wobble.
// The owner app scrolls inside its own frame (.adm-page), so that is measured too.
const fitsTheScreen = async (page: Page, where: string) =>
  expect(
    await page.evaluate(() =>
      Math.max(
        ...[document.documentElement, document.querySelector('.adm-page')]
          .filter((el): el is Element => !!el)
          .map((el) => el.scrollWidth - el.clientWidth),
      ),
    ),
    `${where} scrolls sideways`,
  ).toBeLessThanOrEqual(1);

// A control the thumb can reach: inside the screen and not underneath the tab bar.
const reachable = async (page: Page, testId: string) => {
  const el = page.getByTestId(testId);
  let box = { x: 0, y: 0, width: 0, height: 0 };
  // a list that has just been asked for again may redraw the control once: look until it holds still
  await expect(async () => {
    await el.scrollIntoViewIfNeeded({ timeout: 2000 });
    box = (await el.boundingBox())!;
    expect(box).toBeTruthy();
  }).toPass({ timeout: 10_000 });
  const bar = await page.locator('.adm .tabs, .adm nav').first().boundingBox();
  const size = page.viewportSize()!;
  expect(box.x, `${testId} left edge`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${testId} right edge`).toBeLessThanOrEqual(size.width + 1);
  if (bar) expect(box.y + box.height, `${testId} is clear of the tab bar`).toBeLessThanOrEqual(bar.y + 1);
};

test('the customer’s bill: right money, fits the phone, and follows the order by itself', async ({ page, request }) => {
  const o = await order(request, 'Asha');
  await page.goto(`/r/${o.id}`);
  await expect(page.getByTestId('bill-total')).toContainText(String(o.total));
  await expect(page.getByTestId('bill')).toContainText('Masala Dosa');
  await expect(page.getByTestId('bill')).toContainText('Extra benne');
  await fitsTheScreen(page, 'the bill');
  const status = page.getByTestId('receipt-status');
  const first = await status.innerText();
  for (const to of ['new', 'cooking', 'ready']) await move(request, o.id, to);
  await expect(status).not.toHaveText(first, { timeout: 15_000 }); // no reload: the page asks by itself
  await expect(status).toContainText(/ready/i);
  await move(request, o.id, 'handed_over');
  await expect(status).not.toContainText(/ready/i, { timeout: 15_000 });
  await fitsTheScreen(page, 'the bill after the order moved');
  // a customer can pinch to zoom the bill
  expect(await page.locator('meta[name="viewport"]').getAttribute('content')).not.toMatch(
    /user-scalable=no|maximum-scale=1/,
  );
});

// The QR on the table card opens this. It is the kiosk's menu to read: the owner's "sold out" shows,
// and there is nothing on it to order with (orders need the kiosk).
test('the menu from the table card: dishes and prices, sold out said, nothing to tap to order', async ({
  page,
  request,
}, info) => {
  // the Android and iPhone runs share one server: each marks its own dish sold out
  const dish = info.project.name === 'iphone' ? 'mallige-idli' : 'thatte-idli';
  await request.post('/api/admin/menu', { data: { itemId: dish, soldOut: true }, headers: H });
  // the page tells the shop "a menu was opened", once per phone per day
  let told = 0;
  page.on('request', (r) => {
    if (r.url().endsWith('/api/seen')) told++;
  });
  const opened = async () =>
    ((await (await request.get('/api/admin/system', { headers: H })).json()).card?.today ?? 0) as number;
  const before = await opened();
  try {
    await page.goto('/menu');
    await expect(page.getByTestId('phone-menu')).toBeVisible();
    await expect.poll(opened).toBeGreaterThan(before);
    expect(told).toBe(1);
    await page.reload(); // the same phone again today: not counted twice
    await expect(page.getByTestId('phone-menu')).toBeVisible();
    await page.waitForTimeout(500);
    expect(told).toBe(1);
    await expect(page.getByTestId('menu-hero')).toContainText('Ghee Podi Benne Dosa');
    await expect(page.getByTestId('dish-masala-dosa')).toContainText(/₹\d+/);
    await expect(page.getByTestId('dish-masala-dosa')).not.toContainText('Sold out');
    await expect(page.getByTestId(`dish-${dish}`)).toContainText('Sold out');
    await expect(page.getByTestId(`dish-${dish}`)).toContainText(/₹\d+/);
    await expect(page.getByTestId('dish-test-1')).toHaveCount(0);
    await expect(page.getByTestId('menu-bar')).toContainText('Order at the kiosk');
    await expect(page.getByTestId('menu-bar')).toBeInViewport();
    await expect(page.locator('button, input')).toHaveCount(0);
    await fitsTheScreen(page, 'the menu page');
    // a section's name brings its dishes up, and the bar stays where it was
    await expect(page.getByTestId('dish-filter-coffee')).not.toBeInViewport();
    await page.getByRole('link', { name: 'Coffee & Tea' }).tap();
    await expect(page.getByTestId('dish-filter-coffee')).toBeInViewport();
    await expect(page.getByTestId('menu-bar')).toBeInViewport();
    await fitsTheScreen(page, 'the menu page after a jump');
  } finally {
    await request.post('/api/admin/menu', { data: { itemId: dish, soldOut: false }, headers: H });
  }
});

test('a wrong bill link says so on a phone', async ({ page }) => {
  await page.goto('/r/00000000-0000-4000-8000-000000000000');
  await expect(page.getByTestId('bill-missing')).toBeVisible();
  await fitsTheScreen(page, 'the missing bill page');
});

test('the owner app: PIN typed with a thumb, then every tab works and fits the phone', async ({ page, request }) => {
  const o = await order(request, 'Ravi');
  await move(request, o.id, 'new');

  await page.goto('/admin');
  const gate = page.getByTestId('pin-gate');
  await expect(gate).toBeVisible();
  await fitsTheScreen(page, 'the PIN pad');
  for (const d of '111111') await gate.getByRole('button', { name: d, exact: true }).tap();
  await expect(page.getByTestId('pin-msg')).not.toBeEmpty(); // a wrong PIN says so, and the pad stays
  for (const d of OWNER) await gate.getByRole('button', { name: d, exact: true }).tap();
  await expect(gate).toHaveCount(0);

  // Today
  await expect(page.getByTestId('today-takings')).toContainText('₹');
  await expect(page.getByTestId('sysline')).toBeVisible();
  await fitsTheScreen(page, 'Today');

  // Orders: the order is there in full, and its sheet opens and closes
  await page.getByTestId('tab-orders').tap();
  const row = page.getByTestId(`ord-${o.token}`);
  await expect(row).toContainText('Masala Dosa');
  await fitsTheScreen(page, 'Orders');
  await row.tap();
  await expect(page.getByTestId('order-sheet')).toContainText(String(o.total));
  await fitsTheScreen(page, 'the order sheet');
  await page.keyboard.press('Escape').catch(() => {});
  await page.reload(); // a reload keeps the owner signed in on this phone
  await expect(page.getByTestId('pin-gate')).toHaveCount(0);

  // Menu: a dish goes sold out and comes back with one tap each
  await page.getByTestId('tab-menu').tap();
  await fitsTheScreen(page, 'Menu');
  await reachable(page, 'sw-masala-tea');
  await page.getByTestId('sw-masala-tea').tap();
  await expect(page.getByTestId('mi-masala-tea')).toContainText('Sold out');
  expect((await (await request.get('/api/menu')).json()).items['masala-tea'].soldOut).toBe(true);
  await page.getByTestId('sw-masala-tea').tap();
  await expect(page.getByTestId('mi-masala-tea')).not.toContainText('Sold out');

  // Offers and Reports open and fit
  await page.getByTestId('tab-offers').tap();
  await fitsTheScreen(page, 'Offers');
  await page.getByTestId('tab-reports').tap();
  await page.getByTestId('fold-gst').tap();
  await expect(page.getByTestId('gst')).toContainText('Taxable value');
  await fitsTheScreen(page, 'Reports');
  for (const r of ['range-week', 'range-month', 'range-day']) await page.getByTestId(r).tap();
  await reachable(page, 'dl-bills');
});

// Since iOS 26 an iPhone can leave a bar that is fixed to the bottom of the screen floating where the
// top of the keyboard was (owner's screenshot, 2026-12-14). The owner app's bar is the foot of its own
// scrolling frame instead: after typing in a sheet, and with the page scrolled to its end, it sits on
// the bottom edge of the screen, the window itself never scrolls, and the last line is above it.
test('the owner app’s tab bar stays on the bottom edge: after typing, and scrolled to the end', async ({ page }) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), OWNER);
  await page.goto('/admin');
  await page.getByTestId('tab-offers').tap();
  const bar = page.locator('.adm .tabs');
  const size = page.viewportSize()!;
  const onTheEdge = async (where: string) => {
    const b = (await bar.boundingBox())!;
    expect(Math.abs(b.y + b.height - size.height), `${where}: the bar is on the bottom edge`).toBeLessThanOrEqual(1);
  };
  await onTheEdge('Offers');

  // type in a sheet, then close it
  await page.getByTestId('new-code').tap();
  await page.getByTestId('dc-code').tap();
  await page.keyboard.type('keys');
  await page.getByTestId('dc-code').blur();
  await page.goBack(); // Back closes the sheet
  await expect(page.getByTestId('dc-code')).toHaveCount(0);
  await onTheEdge('after typing');

  // scrolled to the end: the frame moved, the window did not, and the last line is clear of the bar
  const moved = await page.evaluate(() => {
    const f = document.querySelector('.adm-page')!;
    f.scrollTop = f.scrollHeight;
    return f.scrollTop;
  });
  expect(moved).toBeGreaterThan(0);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await onTheEdge('scrolled to the end');
  await reachable(page, 'customers-open');
  await fitsTheScreen(page, 'Offers');
});

test('the owner app’s System and Technical pages on a phone, with or without notifications and a clipboard', async ({
  page,
}) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), OWNER);
  await page.goto('/admin');
  await page.getByTestId('sysline').tap();
  const sys = page.getByTestId('system');
  await expect(sys.getByTestId('problems')).toBeVisible();
  await expect(sys.getByTestId('dev-kiosk').first()).toBeVisible();
  await fitsTheScreen(page, 'System');
  // Notifications: this phone either offers to turn them on, or says plainly why it cannot. Never a blank.
  await expect(sys.getByText(/Turn on notifications|can’t show notifications yet|blocked for this site/)).toBeVisible();

  await reachable(page, 'open-tech');
  await page.getByTestId('open-tech').tap();
  const tech = page.getByTestId('tech');
  await expect(tech.getByTestId('tech-db')).toBeVisible();
  await fitsTheScreen(page, 'Technical');
  // Copy report: copied where the phone allows it, otherwise shown as text to copy by hand
  await tech.getByTestId('copy-report').tap();
  await expect(tech.getByText('Copied').or(tech.getByTestId('report-text'))).toBeVisible();
  if (await tech.getByTestId('report-text').count())
    await expect(tech.getByTestId('report-text')).toHaveValue(/Benne 14 technical report/);
  await fitsTheScreen(page, 'Technical with the report shown');
  await tech.getByRole('button', { name: 'Back to System' }).tap();
  await expect(page.getByTestId('system')).toBeVisible();
});

// A finger on the sheet: down at its top, moved down by `by` pixels over `ms`, lifted.
const pull = (page: Page, by: number, ms: number) =>
  page.getByTestId('order-sheet').evaluate(
    async (el, [by, ms]) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      // (a plain event carrying the finger's place: Safari's engine on Linux has no `new Touch()`)
      const at = (type: string, y: number, down = true) => {
        const t = { identifier: 1, target: el, clientX: x, clientY: y };
        const e = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'touches', { value: down ? [t] : [] });
        Object.defineProperty(e, 'changedTouches', { value: [t] });
        el.dispatchEvent(e);
      };
      const y0 = r.top + 30;
      at('touchstart', y0);
      const steps = 10;
      for (let i = 1; i <= steps; i++) {
        await new Promise((f) => setTimeout(f, ms / steps));
        at('touchmove', y0 + 12 + (by * i) / steps);
      }
      at('touchend', y0 + 12 + by, false);
    },
    [by, ms],
  );

test('owner app gestures: a sheet pulls down to close, and Back closes what is open', async ({ page, request }) => {
  const o = await order(request, 'Pull');
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), OWNER);
  await page.goto('/admin');
  await page.getByTestId('tab-orders').tap();
  const row = page.getByTestId(`ord-${o.token}`);
  const sheet = page.getByTestId('order-sheet');

  // a small slow pull is not a goodbye: the sheet comes back
  await row.tap();
  await expect(sheet).toBeVisible();
  await pull(page, 50, 600);
  await page.waitForTimeout(500);
  await expect(sheet).toBeVisible();
  // a long pull closes it
  await pull(page, 420, 300);
  await expect(sheet).toHaveCount(0);
  // and so does a short quick flick
  await row.tap();
  await expect(sheet).toBeVisible();
  await pull(page, 120, 80);
  await expect(sheet).toHaveCount(0);

  // Back closes the sheet and stays in the app, on the same tab
  await row.tap();
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(row).toBeVisible();
  // closed by its own button, Back has nothing left to undo here
  await row.tap();
  await sheet.getByRole('button', { name: 'Close' }).tap();
  await expect(sheet).toHaveCount(0);

  // Back from the technical page is System, and from System is Today; the pages' own back
  // buttons and Back can be mixed without one undoing the other
  await page.getByTestId('tab-today').tap();
  await page.getByTestId('sysline').tap();
  await expect(page.getByTestId('system')).toBeVisible();
  await page.getByTestId('open-tech').tap();
  await expect(page.getByTestId('tech')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('system')).toBeVisible();
  await page.getByTestId('open-tech').tap();
  await page.getByTestId('tech').getByRole('button', { name: 'Back to System' }).tap();
  await expect(page.getByTestId('system')).toBeVisible();
  // The page's own button steps the browser's history back a moment after the page closes
  // (app/admin/back.ts). A Back pressed in that same instant, faster than any thumb, is folded into
  // that step by the browser, so wait for the step to land before pressing it.
  await page.waitForFunction(() => (history.state as { b14?: number } | null)?.b14 === 1);
  await page.goBack();
  await expect(page.getByTestId('today-takings')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/admin');
});
