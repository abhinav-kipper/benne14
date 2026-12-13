import { expect, test } from '@playwright/test';

// Test mode (pre-launch): cash counts as paid at once, and the ₹1 payment test item can be ordered.
test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
  expect(h.testMode).toContain('on');
});

const order = (lines: { itemId: string; qty: number }[], payMethod: string, key: string) => ({
  key,
  type: 'takeaway',
  name: 'Test',
  payMethod,
  lines: lines.map((l) => ({ ...l, choices: {}, notes: [] })),
});

test('cash goes straight to the kitchen in test mode', async ({ request }) => {
  const r = await request.post('/api/orders', {
    data: order([{ itemId: 'medu-vada', qty: 1 }], 'cash', 'tm-cash-0001'),
  });
  expect(r.status()).toBe(201);
  const o = await r.json();
  expect(o.status).toBe('new'); // not awaiting_cash
  const live = await (await request.get('/api/orders', { headers: { 'x-staff-pin': '2468' } })).json();
  expect(live.find((x: { id: string }) => x.id === o.id)?.status).toBe('new');
});

test('the ₹1 payment test item can be ordered and costs ₹1', async ({ request }) => {
  const r = await request.post('/api/orders', { data: order([{ itemId: 'test-1', qty: 1 }], 'upi', 'tm-rupee-0001') });
  expect(r.status()).toBe(201);
  const o = await r.json();
  expect(o.total).toBe(1);
  expect(o.status).toBe('pending_payment'); // UPI stays real: waits for "I've paid" / the counter
});

// This server moves ready orders to Collected after 4 seconds (AUTO_COLLECT_S); the shop waits 15 minutes.
test('a ready order nobody hands over moves to Collected by itself, marked; a part-ready one stays', async ({
  page,
  request,
}) => {
  const H = { 'x-staff-pin': '2468' };
  const make = async (key: string, lines: { itemId: string; qty: number }[]) => {
    const o = await (await request.post('/api/orders', { data: order(lines, 'cash', key) })).json();
    expect(o.status).toBe('new');
    return o;
  };
  const to = (id: string, status: string) =>
    request.post(`/api/orders/${id}/status`, { data: { to: status }, headers: H });
  const left = await make(`auto-left-${Date.now()}`, [{ itemId: 'medu-vada', qty: 1 }]);
  const handed = await make(`auto-hand-${Date.now()}`, [{ itemId: 'masala-dosa', qty: 1 }]);
  const part = await make(`auto-part-${Date.now()}`, [
    { itemId: 'plain-dosa', qty: 1 },
    { itemId: 'filter-coffee', qty: 1 },
  ]);
  for (const o of [left, handed]) for (const s of ['cooking', 'ready']) await to(o.id, s);
  await to(handed.id, 'handed_over'); // staff handed this one over themselves
  await request.post(`/api/orders/${part.id}/given`, { data: { line: 0, count: 1 }, headers: H });

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/board');
  const done = page.getByTestId('board-done');
  const chip = (token: string) => done.locator('.dn', { hasText: new RegExp(`^${token}$`) });
  await expect(chip(handed.token)).toBeVisible({ timeout: 15_000 });
  await expect(chip(handed.token)).not.toHaveAttribute('data-auto', '1');
  // the one left on the counter: collected by the clock, and shown differently
  await expect(chip(left.token)).toHaveAttribute('data-auto', '1', { timeout: 20_000 });
  expect((await (await request.get(`/api/orders/${left.id}`)).json()).status).toBe('handed_over');
  await expect(page.getByTestId('board-ready')).not.toContainText('Udupi Medu Vada');
  // part ready is still being made: it stays where it is, however long
  await page.waitForTimeout(6000);
  expect((await (await request.get(`/api/orders/${part.id}`)).json()).status).toBe('cooking');
  await expect(page.locator('.board .ready .tag').first()).toContainText('Part ready');
  // a mistake is undone the usual way: back to the counter, and the clock starts again
  await to(left.id, 'ready');
  expect((await (await request.get(`/api/orders/${left.id}`)).json()).status).toBe('ready');
});
