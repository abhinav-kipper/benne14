import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { makeKioskKey } from '../../lib/kioskkey';

// Rush hour and long-running screens: every ready order visible on the TV, a full kitchen rail says
// how many orders are out of view, new orders flash, sound is remembered, screens reload after a deploy.
const PIN = '2468';
const H = { 'x-staff-pin': PIN };
test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});

let k = 0;
// Orders are limited to 120 a minute for one kiosk. The suites that share this test server place
// theirs at the same time, so this one orders as a kiosk of its own and none of them can use up
// another's allowance (seen when the suites began running on a machine to themselves, and faster).
const OWN_KIOSK = { 'x-kiosk-key': makeKioskKey('2468', '', 'busyspec0001') };
const paidOrder = async (r: APIRequestContext, upTo: 'new' | 'ready') => {
  const o = await (
    await r.post('/api/orders', {
      headers: OWN_KIOSK,
      data: {
        key: `busy-${Date.now()}-${k++}`,
        type: 'takeaway',
        name: null,
        payMethod: 'cash',
        lines: [{ itemId: 'masala-tea', qty: 1, choices: {}, notes: [] }],
      },
    })
  ).json();
  for (const to of upTo === 'new' ? ['new'] : ['new', 'cooking', 'ready'])
    await r.post(`/api/orders/${o.id}/status`, { data: { to }, headers: H });
  return o as { id: string; token: string };
};
const finish = async (r: APIRequestContext, orders: { id: string }[]) => {
  for (const o of orders)
    for (const to of ['cooking', 'ready', 'handed_over'])
      await r.post(`/api/orders/${o.id}/status`, { data: { to }, headers: H });
};
const kitchen = async (page: Page) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.staffPin', pin), PIN);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/kitchen');
};

test('TV board shows up to twelve orders being made, and counts the rest', async ({ page, request }) => {
  const orders = [];
  for (let i = 0; i < 9; i++) orders.push(await paidOrder(request, 'new'));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/board');
  const grid = page.getByTestId('board-prep');
  for (const o of orders) await expect(page.getByTestId(`board-prep-${o.token}`)).toBeInViewport({ timeout: 5000 });
  // nothing spills out of the column or over the Collected row
  expect(await page.locator('.board .prep').evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  // Past twelve the last tile counts the rest. Other tests share this board, so the numbers are
  // worked out from what is really being made right now.
  const making = async () =>
    (
      (await (await request.get('/api/orders', { headers: { 'x-staff-pin': '2468' } })).json()) as {
        status: string;
        given?: number[];
      }[]
    ).filter((o) => (o.status === 'new' || o.status === 'cooking') && !(o.given ?? []).some((g) => g > 0)).length;
  for (let i = 0; i < 12 && (await making()) < 14; i++) orders.push(await paidOrder(request, 'new'));
  await expect
    .poll(
      async () => {
        const n = await making();
        const shown = await grid.locator('.pc:not(.extra)').count();
        const extra = (await grid.locator('.pc.extra').count()) ? await grid.locator('.pc.extra').innerText() : '';
        return n > 12 && shown === 11 && extra === `+${n - 11} more`;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  expect(await page.locator('.board .prep').evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await finish(request, orders);
});

test('TV board: many part-ready orders at once all fit, each marked, on any size of ticket', async ({
  page,
  request,
}) => {
  const made: { id: string; token: string }[] = [];
  const part = async () => {
    const o = await (
      await request.post('/api/orders', {
        data: {
          key: `busy-part-${Date.now()}-${k++}`,
          type: 'dine_in',
          name: 'Bengaluru Venkataraman',
          payMethod: 'cash',
          lines: [
            { itemId: 'filter-coffee', qty: 2, choices: {}, notes: [] },
            { itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] },
          ],
        },
      })
    ).json();
    await request.post(`/api/orders/${o.id}/status`, { data: { to: 'new' }, headers: H });
    await request.post(`/api/orders/${o.id}/given`, { data: { line: 0, count: 2 }, headers: H });
    made.push(o);
  };
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/board');
  // Nothing runs into anything: the big ticket's list ends above the small tickets, the small tickets
  // end inside the Ready side, and the promo strip is whole at the bottom of the screen.
  const fits = async () =>
    expect(
      await page.evaluate(() => {
        const box = (q: string) => document.querySelector(q)?.getBoundingClientRect();
        const ready = box('[data-testid="board-ready"]')!;
        const lines = box('[data-testid="board-hero-lines"]');
        const more = box('.board .more')!;
        const promo = box('.board .promo');
        return {
          list: !lines || lines.bottom <= more.top + 1,
          tickets: more.bottom <= ready.bottom + 1,
          promo: !promo || promo.bottom <= 1080 + 1,
        };
      }),
    ).toEqual({ list: true, tickets: true, promo: true });
  for (const n of [3, 7, 14]) {
    while (made.length < n) await part();
    const last = made[made.length - 1];
    await expect(page.getByTestId('board-hero')).toContainText(last.token, { timeout: 16_000 }); // the latest change is the big one, a few seconds after the kitchen's tap
    await expect(page.getByTestId('board-hero')).toContainText('Part ready');
    await expect(page.getByTestId('board-hero-lines')).toContainText('2 × Bengaluru Filter Coffee');
    await expect(page.getByTestId('board-hero-lines')).toContainText('coming');
    for (const o of made.slice(0, -1)) {
      await expect(page.getByTestId(`board-ready-${o.token}`)).toBeInViewport();
      await expect(page.getByTestId(`board-ready-${o.token}`)).toHaveAttribute('data-part', '1');
    }
    await fits();
  }
  // A long order, nearly all of it ticked, as the big ticket among fourteen others: its list is cut
  // to what fits ("+N more"), and nothing is pushed off the screen.
  const ids = [
    'ghee-podi-benne-dosa',
    'masala-dosa',
    'plain-benne-dosa',
    'plain-dosa',
    'mallige-idli',
    'thatte-idli',
    'ghee-podi-thatte-idli',
    'medu-vada',
    'filter-coffee',
  ];
  const long = await (
    await request.post('/api/orders', {
      data: {
        key: `part-long-${Date.now()}`,
        type: 'dine_in',
        name: 'A very long family order',
        payMethod: 'cash',
        lines: ids.map((itemId) => ({ itemId, qty: 2, choices: {}, notes: [] })),
      },
    })
  ).json();
  expect(long.lines.length).toBeGreaterThanOrEqual(7);
  await request.post(`/api/orders/${long.id}/status`, { data: { to: 'new' }, headers: H });
  for (let i = 0; i < long.lines.length - 1; i++)
    await request.post(`/api/orders/${long.id}/given`, { data: { line: i, count: 2 }, headers: H });
  made.push(long);
  await expect(page.getByTestId('board-hero')).toContainText(long.token, { timeout: 16_000 });
  await expect(page.getByTestId('board-hero-lines')).toContainText(`+${long.lines.length - 3} more`);
  await fits();
  for (const o of made)
    for (const to of ['ready', 'handed_over'])
      await request.post(`/api/orders/${o.id}/status`, { data: { to }, headers: H });
});

test('TV board: the Collected row shows whole numbers only, never one cut off at the edge', async ({
  page,
  request,
}) => {
  // the tests above have handed over far more orders than the row holds
  expect((await (await request.get('/api/orders?view=collected')).json()).length).toBe(8);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/board');
  const row = page.getByTestId('board-done');
  await expect(row.locator('.dn').first()).toBeVisible({ timeout: 8000 });
  const seen = await row.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll('.dn')].map((d) => {
      const r = d.getBoundingClientRect();
      const inside =
        r.left >= box.left && r.right <= box.right + 0.5 && r.top >= box.top && r.bottom <= box.bottom + 0.5;
      const outside = r.top >= box.bottom || r.left >= box.right;
      return inside ? 'whole' : outside ? 'hidden' : 'cut';
    });
  });
  expect(seen).not.toContain('cut');
  expect(seen.filter((s) => s === 'whole').length).toBeGreaterThanOrEqual(4);
  expect(await row.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(1920);
});

test('TV board keeps itself awake with a silent video, and says how it is doing with each “I’m here”', async ({
  page,
}) => {
  const beats: string[] = [];
  await page.route('**/api/beat', async (route) => {
    beats.push(route.request().postDataJSON().screen ?? '');
    await route.fulfill({ json: { ok: true } });
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/board');
  const video = page.locator('video[data-keepawake]');
  await expect(video).toHaveCount(1);
  expect(await video.evaluate((v: HTMLVideoElement) => v.muted && v.loop)).toBe(true);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0)).toBe(true);
  // nobody sees it: two pixels in a corner, and the board is laid out as before
  const box = (await video.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(2);
  expect(box.height).toBeLessThanOrEqual(2);
  await expect(page.getByTestId('board-ready')).toBeVisible();
  // its next "I'm here" carries the code: browser, wake lock, video playing, away, network
  // (the code is worked out every five seconds; the TV says "I'm here" every thirty, and at once when asked)
  await page.waitForTimeout(6000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => beats.some((b) => /^c\d+ [Ll]V a0\/0m o0$/.test(b)), { timeout: 40_000 }).toBe(true);
});

test('TV board shows every ready order, however many', async ({ page, request }) => {
  const orders = [];
  for (let i = 0; i < 9; i++) orders.push(await paidOrder(request, 'ready'));
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/board');
  await expect(page.getByTestId('board-hero')).toBeVisible({ timeout: 5000 });
  expect(Number(await page.getByTestId('board-ready').getAttribute('data-tier'))).toBeGreaterThanOrEqual(2);
  const hero = (await page.getByTestId('board-hero').locator('.num').textContent())!;
  for (const o of orders) {
    if (o.token === hero) continue;
    await expect(page.getByTestId(`board-ready-${o.token}`)).toBeInViewport();
  }
  // nothing spills out of the ready column
  expect(await page.getByTestId('board-ready').evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await finish(request, orders);
});

test('a full kitchen rail says how many orders are out of view, and a new order flashes', async ({ page, request }) => {
  const orders = [];
  for (let i = 0; i < 8; i++) orders.push(await paidOrder(request, 'new'));
  await kitchen(page);
  await expect(page.getByTestId(`chit-${orders[0].token}`)).toBeVisible({ timeout: 5000 });
  await expect(page.locator('.chits.narrow')).toBeVisible(); // narrower chits once it's busy
  const more = page.getByTestId('rail-more');
  await expect(more).toBeVisible();
  expect(Number((await more.locator('b').textContent())!.replace('+', ''))).toBeGreaterThanOrEqual(3);
  await more.click();
  await expect(page.getByTestId('rail-earlier')).toBeVisible();
  const late = await paidOrder(request, 'new');
  await expect(page.locator('.kitchen .flash')).toBeVisible({ timeout: 5000 });
  await finish(request, [...orders, late]);
  await expect(page.getByTestId('rail-more')).toHaveCount(0, { timeout: 8000 });
});

test('kitchen remembers that sound was on and asks for one tap after a reload', async ({ page }) => {
  await kitchen(page);
  await expect(page.getByTestId('soundbar')).toHaveCount(0);
  await page.getByTestId('sound').click();
  await expect(page.getByTestId('sound')).toContainText('Sound on');
  await page.reload();
  await expect(page.getByTestId('soundbar')).toBeVisible();
  await page.locator('.kitchen .top .logo').click(); // a tap anywhere
  await expect(page.getByTestId('soundbar')).toHaveCount(0);
  await expect(page.getByTestId('sound')).toContainText('Sound on');
});

test('kitchen reloads itself when a new version is deployed', async ({ page }) => {
  let loads = 0;
  page.on('load', () => loads++);
  await page.route('**/api/version', (r) => r.fulfill({ json: { build: 'a-newer-build' } }), { times: 1 });
  // each screen picks its own moment within a window, so they do not all reload together: here the earliest
  await page.addInitScript(() => (Math.random = () => 0));
  await kitchen(page);
  await expect.poll(() => loads, { timeout: 15_000 }).toBe(2); // loaded, noticed the new build, reloaded once
  await expect(page.getByText('Ready at counter')).toBeVisible();
  // If the server keeps reporting that same build (a misconfigured id), the screen must not loop.
  await page.route('**/api/version', (r) => r.fulfill({ json: { build: 'a-newer-build' } }));
  await page.reload();
  await page.waitForTimeout(8000);
  expect(loads).toBe(3); // only the reload this test did itself
});

// 2026-11-30: a release went out and the shop's kiosk went silent at the moment it was due to reload.
// A reload with the connection down leaves the browser's own error page on the tablet, so a screen
// first makes sure the shop's server answers.
test('a screen does not reload for a new version while it cannot reach the server; it does once it can', async ({
  page,
}) => {
  let loads = 0;
  page.on('load', () => loads++);
  let wifi = false;
  await page.addInitScript(() => (Math.random = () => 0));
  await page.route('**/api/version', (r) => r.fulfill({ json: { build: 'a-newer-build' } }), { times: 1 });
  await page.route('**/api/ping', (r) => (wifi ? r.fallback() : r.abort('internetdisconnected')));
  await kitchen(page);
  await page.waitForTimeout(14_000); // it has noticed the new version, and looked twice at whether to reload
  expect(loads).toBe(1);
  await expect(page.getByText('Ready at counter')).toBeVisible(); // still the kitchen screen, not an error page
  wifi = true;
  await expect.poll(() => loads, { timeout: 45_000 }).toBe(2); // it asks again half a minute after a failed ask
  await expect(page.getByText('Ready at counter')).toBeVisible();
});

test('a release of the owner app alone reloads no shop screen; one that changes the screens does', async ({
  page,
  request,
}) => {
  let loads = 0;
  page.on('load', () => loads++);
  await page.addInitScript(() => (Math.random = () => 0));
  // what the server says of itself: the build, and the shop screens' own version
  const now = await (await request.get('/api/version')).json();
  expect(now.screens).toMatch(/^[0-9a-f]{16}$/);
  let answer = { build: 'a-newer-build-of-the-owner-app', screens: now.screens as string };
  await page.route('**/api/version', (r) => r.fulfill({ json: answer }));
  await kitchen(page);
  await page.evaluate(() => window.dispatchEvent(new Event('focus'))); // its version check, now
  await page.waitForTimeout(9000);
  expect(loads).toBe(1); // a new build, the same screens: nothing to reload for
  await expect(page.getByText('Ready at counter')).toBeVisible();
  // …and a release that does change what the screens run
  answer = { build: 'another-build', screens: 'feedfacefeedface' };
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => loads, { timeout: 20_000 }).toBe(2);
});

test('kiosk waits for the start screen before reloading for a new version', async ({ page }) => {
  let loads = 0;
  page.on('load', () => loads++);
  await page.clock.install();
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await page.getByTestId('start').click();
  await page.getByTestId('item-masala-tea').click();
  await page.getByTestId('add-to-order').click(); // a customer is mid-order
  await page.route('**/api/version', (r) => r.fulfill({ json: { build: 'a-newer-build' } }));
  await page.clock.runFor(61_000); // the version check runs and sees the new build
  await expect(page.getByTestId('cartbar')).toBeVisible();
  expect(loads).toBe(1); // …but the order is not interrupted
  await page.unroute('**/api/version');
  await page.clock.runFor(65_000); // customer walks away → "Still there?" (two quiet minutes) → back to the start screen
  await page.clock.runFor(16_000);
  await page.clock.runFor(6_000);
  await expect.poll(() => loads, { timeout: 15_000 }).toBe(2);
});

// ---- Lighter checking: a quiet shop is asked about less often ----
for (const [path, name, quietMax, quietMin] of [
  ['/board', 'TV', 2, 0],
  ['/kitchen', 'kitchen', 2, 1],
] as const)
  test(`${name}: asks rarely while the shop is quiet, and every three seconds from the first open order`, async ({
    page,
  }) => {
    let open = false;
    let asked = 0;
    let collected = 0;
    const times: string[] = []; // when it asked, for the message if a count is off
    const order = { id: '00000000-0000-4000-8000-000000000001', token: '901', status: 'new', lines: [], given: [] };
    // the TV asks for the wall's list, the kitchen for the full one
    await page.route(path === '/board' ? '**/api/orders?view=board' : '**/api/orders', async (route) => {
      asked++;
      times.push(`${Date.now() % 100_000}${open ? '+' : ''}`);
      await route.fulfill({ json: open ? [order] : [] });
    });
    await page.route('**/api/orders?view=collected', async (route) => {
      collected++;
      await route.fulfill({ json: [] });
    });
    if (path === '/kitchen') await page.addInitScript((pin) => localStorage.setItem('benne14.staffPin', pin), PIN);
    await page.goto(path);
    await expect.poll(() => asked).toBeGreaterThan(0);
    // quiet: over nine seconds the TV asks once at most (every 15 s), the kitchen about twice (every 5 s);
    // at the open-order pace it would be three times
    await page.waitForTimeout(1000);
    asked = 0;
    await page.waitForTimeout(9000);
    expect(asked).toBeLessThanOrEqual(quietMax);
    expect(asked).toBeGreaterThanOrEqual(quietMin);
    // the browser saying "visible, focused, online" all at once does not start a burst
    asked = 0;
    await page.evaluate(() => {
      for (const e of ['online', 'pageshow', 'focus']) window.dispatchEvent(new Event(e));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(400);
    expect(asked).toBeLessThanOrEqual(1);
    // an order opens: with the next answer the screen is back to every three seconds
    open = true;
    await expect.poll(() => asked, { timeout: 20_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    asked = 0;
    await page.waitForTimeout(15_000); // five at most; a quiet screen would manage three
    expect(asked, times.join(' ')).toBeGreaterThanOrEqual(4);
    expect(asked, times.join(' ')).toBeLessThanOrEqual(5);
    if (path === '/board') {
      // the Collected row is asked for when an order leaves, not every ten seconds
      const before = collected;
      open = false;
      await expect.poll(() => collected, { timeout: 5000 }).toBeGreaterThan(before);
    }
  });

test('TV: an order made ready is checked on again quickly until it is called, in case the tap is undone', async ({
  page,
}) => {
  let status = 'cooking';
  let asked = 0;
  const line = { itemId: 'medu-vada', name: 'Medu Vada', qty: 1, choices: [], notes: [] };
  await page.route('**/api/orders?view=board', async (route) => {
    asked++;
    await route.fulfill({
      json: [{ id: 'w1', token: '902', status, lines: [line], given: [0], readyAt: new Date().toISOString() }],
    });
  });
  await page.goto('/board');
  await expect(page.getByTestId('board-prep-902')).toBeVisible();
  status = 'ready';
  asked = 0;
  await expect.poll(() => asked, { timeout: 6000, intervals: [50] }).toBe(1); // the TV has heard it is ready
  await page.waitForTimeout(5500);
  expect(asked).toBeGreaterThanOrEqual(4); // three more; at the three-second pace it would be one
  status = 'cooking'; // undone within the seven seconds
  await page.waitForTimeout(4000);
  await expect(page.getByTestId('board-hero')).toHaveCount(0);
  await expect(page.getByTestId('board-prep-902')).toBeVisible();
});

// ---- The host's "verify your browser" check ----
// What the host sends in place of the shop's answer while it is challenging an address.
const challenge = {
  status: 403,
  contentType: 'text/html',
  headers: { 'x-vercel-mitigated': 'challenge' },
  body: '<html>Security Checkpoint</html>',
};
// Every question a screen asks gets that page, except the two it only tells things through.
const shutOut = (page: Page, on: () => boolean, count?: (url: string) => void) =>
  page.route('**/api/**', (r) => {
    const url = r.request().url();
    if (/\/api\/(beat|log)$/.test(url) || !on()) return r.fallback();
    count?.(url);
    return r.fulfill(challenge);
  });

test('kitchen: shut out by the host’s browser check, it reloads itself once to pass it, and never while offline', async ({
  page,
}) => {
  test.setTimeout(150_000);
  let loads = 0;
  page.on('load', () => loads++);
  const notes: string[] = [];
  await page.route('**/api/log', async (r) => {
    notes.push(r.request().postDataJSON().message);
    await r.fulfill({ json: { ok: true } });
  });
  let shut = false;
  let wifi = true;
  await shutOut(page, () => shut);
  // the one last question it asks before reloading: lost with the Wi-Fi, or answered by the host
  await page.route('**/api/ping', (r) => (wifi ? r.fallback() : r.abort('internetdisconnected')));
  await kitchen(page);
  await expect(page.getByText('Ready at counter')).toBeVisible();
  expect(loads).toBe(1);

  // Challenged, and then the Wi-Fi goes: a reload now would put the browser's "No internet" page on
  // the kitchen's wall, so it stays where it is.
  shut = true;
  wifi = false;
  await page.waitForTimeout(16_000);
  expect(loads).toBe(1);

  // Wi-Fi back and still challenged: after a few such answers the screen loads itself afresh.
  wifi = true;
  await expect.poll(() => loads, { timeout: 45_000 }).toBe(2);
  // still challenged after that (a browser that did not pass): it must not reload again and again
  await page.waitForTimeout(15_000);
  expect(loads).toBe(2);
  expect(notes.some((n) => n.includes('reloaded itself to pass'))).toBe(true); // it says what it did

  // the check lifts: the screen is answered again by itself
  shut = false;
  await page.waitForResponse((r) => r.url().endsWith('/api/orders') && r.status() === 200, { timeout: 30_000 });
  expect(loads).toBe(2);
});

test('TV: shut out by the host’s browser check, it stays on its page, asks rarely, and carries on when let back in', async ({
  page,
}) => {
  test.setTimeout(120_000);
  let loads = 0;
  page.on('load', () => loads++);
  let asked = 0;
  let shut = false;
  await page.route('**/api/orders?view=board', (r) =>
    r.fulfill({
      json: [{ id: '00000000-0000-4000-8000-000000000002', token: '902', status: 'new', lines: [], given: [] }],
    }),
  );
  await shutOut(
    page,
    () => shut,
    (url) => {
      if (url.endsWith('/api/orders?view=board')) asked++;
    },
  );
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/board');
  await expect(page.getByTestId('board-prep-902')).toBeVisible();
  shut = true;
  await expect(page.getByText('reconnecting')).toBeVisible({ timeout: 20_000 });
  // a TV's browser may not pass the check: a reload would put the host's error page on the wall
  asked = 0;
  await page.waitForTimeout(15_000);
  expect(loads).toBe(1);
  expect(asked).toBeLessThanOrEqual(2); // at the old pace it would have asked four times or more
  await expect(page.getByTestId('board-prep-902')).toBeVisible(); // what it knew is still on screen
  shut = false;
  await expect(page.getByText('reconnecting')).toHaveCount(0, { timeout: 30_000 });
  expect(loads).toBe(1);
});
