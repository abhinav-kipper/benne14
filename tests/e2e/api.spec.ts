import { expect, test, type APIRequestContext } from '@playwright/test';

// The order API against bad, repeated and racing requests. Own server (memory store), so the
// orders made here never show up in the other suites.
const PIN = '2468';
const NIL = '00000000-0000-0000-0000-000000000000';

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});

let k = 0;
const key = () => `api-${Date.now()}-${k++}`;
const line = (itemId = 'masala-dosa', qty = 1) => ({ itemId, qty, choices: {}, notes: [] });
const place = (r: APIRequestContext, data: Record<string, unknown>) =>
  r.post('/api/orders', {
    data: { key: key(), type: 'dine_in', name: null, payMethod: 'cash', lines: [line()], ...data },
  });
const status = (r: APIRequestContext, id: string, data: unknown, pin = PIN, ip = '127.0.0.1') =>
  r.post(`/api/orders/${id}/status`, { data: data as object, headers: { 'x-staff-pin': pin, 'x-forwarded-for': ip } });

test('bad requests get a clear 400, never a server error', async ({ request }) => {
  const raw = (path: string, body: string, headers: Record<string, string> = {}) =>
    request.post(path, { data: body, headers: { 'Content-Type': 'application/json', ...headers } });
  for (const body of ['{bad', '', 'null', '[]', '"x"']) {
    expect((await raw('/api/orders', body)).status(), `order body ${body}`).toBe(400);
    expect((await raw(`/api/orders/${NIL}/claim`, body)).status(), `claim body ${body}`).toBe(400);
    expect((await raw(`/api/orders/${NIL}/status`, body, { 'x-staff-pin': PIN })).status(), `status body ${body}`).toBe(
      400,
    );
  }
  const bad: Record<string, unknown>[] = [
    { key: 'short' },
    { type: 'delivery' },
    { payMethod: 'bitcoin' },
    { lines: [] },
    { lines: 'x' },
    { lines: [null] },
    { lines: [line('pizza')] },
    { lines: [line('masala-dosa', 0)] },
    { lines: [line('masala-dosa', 21)] },
    { lines: [{ ...line(), notes: { a: 1 } }] },
    { lines: [{ ...line(), choices: { dosaExtras: 'benne' } }] },
    { lines: Array.from({ length: 41 }, () => line()) },
    { lines: [line('test-1')] }, // ₹1 item: test mode is off here
  ];
  for (const b of bad) {
    const r = await place(request, b);
    expect(r.status(), JSON.stringify(b).slice(0, 80)).toBe(400);
    expect((await r.json()).error).toBeTruthy();
  }
});

test('the server sets every price; whatever the client sends is ignored', async ({ request }) => {
  const r = await request.post('/api/orders', {
    data: {
      key: key(),
      type: 'takeaway',
      name: null,
      payMethod: 'cash',
      total: 1,
      subtotal: 1,
      lines: [
        {
          itemId: 'masala-dosa',
          qty: 1,
          choices: { dosaExtras: ['benne'] },
          notes: [],
          price: 1,
          unitPrice: 1,
          lineTotal: 1,
        },
      ],
    },
  });
  const o = await r.json();
  expect(o.lines[0].unitPrice).toBe(234); // 209 + 25 extra benne
  expect(o.lines[0].pack).toBeUndefined(); // a takeaway is charged no packaging (owner, 2026-12-04)
  expect(o.subtotal).toBe(234);
  expect(o.total).toBe(246); // 234 + ₹11.70 GST = 245.70
});

test('names are cleaned before they reach the TV', async ({ request }) => {
  const o = await (await place(request, { name: '  Ra\u0000hul‮   Kumar Sharma from Indirapuram' })).json();
  expect(o.customerName).toBe('Rahul Kumar Sharma from');
});

test('checkout is idempotent: retries and racing double-taps make one order', async ({ request }) => {
  const k1 = key();
  const body = { key: k1, type: 'takeaway', name: 'Asha', payMethod: 'cash', lines: [line()] };
  const results = await Promise.all(Array.from({ length: 8 }, () => request.post('/api/orders', { data: body })));
  const ids = new Set(await Promise.all(results.map(async (r) => (await r.json()).id)));
  expect(ids.size).toBe(1);
  const today = await (await request.get('/api/orders?view=today', { headers: { 'x-staff-pin': '2468' } })).json();
  expect(today.filter((o: { customerName: string }) => o.customerName === 'Asha')).toHaveLength(1);
});

test('order numbers stay unique when many kiosks order at once', async ({ request }) => {
  const rs = await Promise.all(Array.from({ length: 25 }, () => place(request, {})));
  const tokens = await Promise.all(rs.map(async (r) => (await r.json()).token as string));
  expect(new Set(tokens).size).toBe(25);
});

test('staff actions need the PIN; unknown or malformed ids are 404', async ({ request }) => {
  const o = await (await place(request, {})).json();
  expect((await status(request, o.id, { to: 'new' }, '0000', '10.1.1.1')).status()).toBe(401);
  expect((await request.post(`/api/orders/${o.id}/status`, { data: { to: 'new' } })).status()).toBe(401);
  expect((await status(request, NIL, { to: 'new' })).status()).toBe(404);
  for (const id of ['abc', "1'or'1'='1", NIL + 'x']) {
    expect((await status(request, id, { to: 'new' })).status()).toBe(404);
    expect((await request.get(`/api/orders/${encodeURIComponent(id)}`)).status()).toBe(404);
    expect((await request.get(`/api/orders/${encodeURIComponent(id)}/upi`)).status()).toBe(404);
  }
  // kitchen ticks: PIN, a real order, whole numbers within what was ordered, and only once it is paid
  const given = (id: string, data: unknown, pin = PIN) =>
    request.post(`/api/orders/${id}/given`, { data: data as object, headers: { 'x-staff-pin': pin } });
  expect((await request.post(`/api/orders/${o.id}/given`, { data: { line: 0, count: 1 } })).status()).toBe(401);
  expect((await given(NIL, { line: 0, count: 1 })).status()).toBe(404);
  expect((await given('abc', { line: 0, count: 1 })).status()).toBe(404);
  for (const bad of [
    {},
    { line: 0 },
    { line: '0', count: 1 },
    { line: 0, count: 1.5 },
    { line: -1, count: 1 },
    { line: 0, count: 1e9 },
    { line: 0, count: 1, from: '0' },
    { line: 0, count: 1, from: -1 },
    { line: 0, count: 1, from: 0.5 },
  ])
    expect((await given(o.id, bad)).status(), JSON.stringify(bad)).toBe(400);
  expect((await given(o.id, { line: 0, count: 1 })).status()).toBe(409); // not paid yet
  expect((await status(request, o.id, { to: 'pending_payment' })).status()).toBe(400); // staff can't "unpay"
  expect((await status(request, o.id, { to: 'cooking' })).status()).toBe(409); // must be paid first
});

test('wrong PINs lock that device out for a while (no guessing all 10,000)', async ({ request }) => {
  const ip = '203.0.113.7';
  const o = await (await place(request, {})).json();
  for (let i = 0; i < 30; i++)
    expect((await status(request, o.id, { to: 'new' }, String(1000 + i), ip)).status()).toBe(401);
  expect((await status(request, o.id, { to: 'new' }, PIN, ip)).status()).toBe(429);
  expect((await request.post('/api/staff', { headers: { 'x-staff-pin': PIN, 'x-forwarded-for': ip } })).status()).toBe(
    429,
  );
  expect((await status(request, o.id, { to: 'new' }, PIN, '203.0.113.8')).status()).toBe(200); // other devices unaffected
});

test('two kitchen tablets: a stale tap is refused instead of undoing the other one', async ({ request }) => {
  const o = await (await place(request, {})).json();
  for (const [from, to] of [
    ['awaiting_cash', 'new'],
    ['new', 'cooking'],
    ['cooking', 'ready'],
  ])
    expect((await status(request, o.id, { to, from })).status()).toBe(200);
  // Tablet B hasn't refreshed: it still shows "new" and taps Start
  const stale = await status(request, o.id, { to: 'cooking', from: 'new' });
  expect(stale.status()).toBe(409);
  expect((await stale.json()).error).toContain('another screen');
  expect((await (await request.get(`/api/orders/${o.id}`)).json()).status).toBe('ready');
  // Racing taps on the same move: both succeed or are no-ops, and the order ends where they meant
  const both = await Promise.all([
    status(request, o.id, { to: 'handed_over', from: 'ready' }),
    status(request, o.id, { to: 'handed_over', from: 'ready' }),
  ]);
  expect(both.map((r) => r.status()).sort()).toEqual([200, 200]);
});

test('UPI: claim and QR only work while the QR is open', async ({ request }) => {
  const o = await (await place(request, { payMethod: 'upi' })).json();
  expect(o.status).toBe('pending_payment');
  const qr = await request.get(`/api/orders/${o.id}/upi`);
  expect(qr.headers()['content-type']).toContain('image/svg+xml');
  expect((await request.post(`/api/orders/${o.id}/claim`, { data: { action: 'steal' } })).status()).toBe(400);
  expect((await (await request.post(`/api/orders/${o.id}/claim`, { data: { action: 'paid' } })).json()).status).toBe(
    'awaiting_cash',
  );
  // a second claim (e.g. "cancel" from an expiring timer) can't undo it
  expect((await (await request.post(`/api/orders/${o.id}/claim`, { data: { action: 'cancel' } })).json()).status).toBe(
    'awaiting_cash',
  );
  expect((await request.get(`/api/orders/${o.id}/upi`)).status()).toBe(409);
});

test("the bill QR only encodes this site's own bill links", async ({ request, baseURL }) => {
  expect((await request.get(`/api/qr?u=${encodeURIComponent(`${baseURL}/r/${NIL}`)}`)).status()).toBe(200);
  for (const u of [`https://evil.example/r/${NIL}`, `${baseURL}/kitchen`, 'javascript:alert(1)', '']) {
    expect((await request.get(`/api/qr?u=${encodeURIComponent(u)}`)).status(), u).toBe(400);
  }
});

test("the TV's collected feed carries order numbers only", async ({ request }) => {
  const o = await (await place(request, { name: 'Private Name' })).json();
  for (const [from, to] of [
    ['awaiting_cash', 'new'],
    ['new', 'cooking'],
    ['cooking', 'ready'],
    ['ready', 'handed_over'],
  ])
    await status(request, o.id, { to, from });
  const list = await (await request.get('/api/orders?view=collected')).json();
  expect(list.length).toBeLessThanOrEqual(8);
  expect(list[0]).toEqual({ id: expect.stringMatching(/^w[a-f0-9]{20}$/), token: o.token, auto: false }); // handed over by a person
  expect(JSON.stringify(list)).not.toContain('Private Name');
  expect(JSON.stringify(list)).not.toContain(o.id); // the real id opens the bill: the wall never carries it
});

test('health reports setup without leaking secrets', async ({ request }) => {
  const r = await request.get('/api/health');
  expect(r.status()).toBe(200);
  const text = await r.text();
  expect(text).not.toContain(PIN);
  expect(JSON.parse(text)).toMatchObject({ ok: true, staffPin: 'set', database: 'ok' });
});

test('a paid order cannot be cancelled, only refunded', async ({ request }) => {
  const o = await (await place(request, {})).json();
  expect((await status(request, o.id, { to: 'new' })).status()).toBe(200); // paid at the counter
  const r = await status(request, o.id, { to: 'cancelled' });
  expect(r.status()).toBe(409);
  expect((await (await request.get(`/api/orders/${o.id}`)).json()).status).toBe('new'); // still in the takings
  // an unpaid one still can be
  const u = await (await place(request, {})).json();
  expect((await status(request, u.id, { to: 'cancelled' })).status()).toBe(200);
});

test('same checkout key, changed order: the new cart is placed, never the old one handed back', async ({ request }) => {
  const k = key();
  const first = await (await place(request, { key: k, lines: [line('masala-dosa')] })).json();
  const retry = await (await place(request, { key: k, lines: [line('masala-dosa')] })).json();
  expect(retry.id).toBe(first.id); // an exact retry is the same order
  // the reply was lost, the customer went back, changed the cart and the payment type, and paid again
  const r = await place(request, { key: k, payMethod: 'upi', lines: [line('masala-tea', 2)] });
  expect(r.status()).toBe(201);
  const second = await r.json();
  expect(second.id).not.toBe(first.id);
  expect(second).toMatchObject({ payMethod: 'upi', status: 'pending_payment', itemCount: 2 });
  expect(second.lines[0].itemId).toBe('masala-tea');
  expect((await (await request.get(`/api/orders/${first.id}`)).json()).status).toBe('cancelled'); // withdrawn, not left for the kitchen
  // and a retry of the changed order is again the same order
  expect((await (await place(request, { key: k, payMethod: 'upi', lines: [line('masala-tea', 2)] })).json()).id).toBe(
    second.id,
  );
  // once the earlier order is paid, a different cart under its key is refused instead of replacing it
  await status(request, second.id, { to: 'new' });
  const late = await place(request, { key: k, lines: [line('plain-dosa')] });
  expect(late.status()).toBe(409);
  expect((await late.json()).error).toContain('already placed and paid');
});

test('the total the customer saw must be the total charged', async ({ request }) => {
  const seen = 219; // masala dosa ₹209 + ₹10 GST
  expect((await place(request, { expectTotal: seen })).status()).toBe(201);
  const r = await place(request, { expectTotal: seen - 10 });
  expect(r.status()).toBe(409);
  expect((await r.json()).error).toContain('the total is now ₹219');
  for (const bad of ['219', 219.5, null, 1e99])
    expect((await place(request, { expectTotal: bad })).status(), String(bad)).toBe(400);
  for (const k of ['has spaces in it', 'semi;colon;key', 'per%cent%key', 'a:b:c:d:e'])
    expect((await place(request, { key: k })).status(), k).toBe(400);
});

// The stamp card's endpoints. The card is off on this server (as it ships), so every one of them
// must refuse bad input with a 400 and otherwise say "off": nothing here may change an order.
test('stamp card API: bad input is a 400, and with the card off nothing is told or kept', async ({
  request,
  playwright,
  baseURL,
}) => {
  expect(await (await request.get('/api/kiosk')).json()).toMatchObject({ stamps: false });
  // the kiosk's card lookup: kiosk key first, then a whole number, then "off"
  const stranger = await playwright.request.newContext({ baseURL, extraHTTPHeaders: {} });
  expect((await stranger.get('/api/card?phone=9876543210')).status()).toBe(401);
  await stranger.dispose();
  for (const bad of ['', '12345', '1234567890', 'call me', '98765432101', '%00'])
    expect((await request.get(`/api/card?phone=${bad}`)).status(), `phone "${bad}"`).toBe(400);
  expect((await request.get('/api/card')).status()).toBe(400);
  expect((await request.get('/api/card?phone=9876543210')).status()).toBe(404);

  // an order's card: a bad id is "not found", and with the card off the answer is just "off"
  expect((await request.get('/api/orders/not-an-id/card')).status()).toBe(404);
  expect((await request.get(`/api/orders/${NIL}/card`)).status()).toBe(404);
  const o = await (await place(request, {})).json();
  await status(request, o.id, { to: 'new' });
  expect(await (await request.get(`/api/orders/${o.id}/card`)).json()).toEqual({ state: 'off' });
  const keep = (id: string, body: string) =>
    request.post(`/api/orders/${id}/card`, { data: body, headers: { 'Content-Type': 'application/json' } });
  for (const body of ['{bad', '', 'null', '[]', '"x"', '{}', '{"phone":"12345"}', '{"phone":9876543210}'])
    expect((await keep(o.id, body)).status(), `keep body ${body}`).toBe(400);
  expect((await keep(o.id, '{"phone":"9876543210","offers":"yes"}')).status()).toBe(400);
  expect((await keep('not-an-id', '{"phone":"9876543210"}')).status()).toBe(404);
  expect((await keep(NIL, '{"phone":"9876543210"}')).status()).toBe(404);
  expect((await keep(o.id, '{"phone":"9876543210","offers":true}')).status()).toBe(409); // the card is off
  expect(await (await request.get(`/api/orders/${o.id}/card`)).json()).toEqual({ state: 'off' });
  // (this server's TV board is shared with busy.spec.ts: the paid order is seen out of the kitchen)
  for (const to of ['cooking', 'ready', 'handed_over']) await status(request, o.id, { to });

  // placing an order: the two new fields are checked, a free dish is never added, and an order
  // sent with them (card off) is the order it would have been without them
  for (const data of [{ offers: 'yes' }, { offers: 1 }, { reward: 'yes' }, { reward: 1 }])
    expect((await place(request, data)).status(), JSON.stringify(data)).toBe(400);
  expect((await place(request, { phone: '9876543210', reward: true })).status()).toBe(409);
  const plain = await (await place(request, { phone: '9876543210' })).json();
  const ticked = await (await place(request, { phone: '9876543210', offers: true, reward: false })).json();
  expect(ticked.lines).toEqual(plain.lines);
  expect([ticked.total, ticked.itemCount]).toEqual([plain.total, plain.itemCount]);
  // a retry of the same request is still the same order, tick and all
  const key = `api-stamp-${Date.now()}`;
  const a = await (await place(request, { key, phone: '9876543210', offers: true })).json();
  const again = await (await place(request, { key, phone: '9876543210', offers: true })).json();
  expect(again.id).toBe(a.id);
});

// The open offer (a code the kiosk applies by itself). None is ever made on this server: these are
// the refusals, and the proof that without one nothing about an order changes.
test('open offer API: a bad "auto" is a 400, and with no offer the kiosk and the order say nothing new', async ({
  request,
}) => {
  const save = (code: object) => request.post('/api/admin/offers', { data: { code }, headers: { 'x-staff-pin': PIN } });
  for (const auto of ['yes', 1, null, 'true', []])
    expect(
      (await save({ code: 'APIOFFER', kind: 'flat', value: 30, minOrder: 250, auto })).status(),
      `auto ${JSON.stringify(auto)}`,
    ).toBe(400);
  const codes = (await (await request.get('/api/admin/offers', { headers: { 'x-staff-pin': PIN } })).json()).codes;
  expect(codes.some((c: { code: string }) => c.code === 'APIOFFER')).toBe(false); // none of them was saved
  expect(
    (
      await request.post('/api/admin/offers', {
        data: { code: { code: 'APIOFFER', kind: 'flat', value: 30, minOrder: 250, auto: true } },
      })
    ).status(),
  ).toBe(401);
  expect((await (await request.get('/api/kiosk')).json()).offer).toBeNull();
  const o = await (await place(request, { lines: [line('masala-dosa', 3)] })).json();
  expect(o).toMatchObject({ savings: 0, discountCode: null });
});

test('the test run’s two doors refuse bad requests, and nothing is placed while no run is on', async ({ request }) => {
  const ip = { 'x-forwarded-for': '10.7.7.7' };
  const staffed = { 'x-staff-pin': PIN, ...ip };
  const good = { key: key(), type: 'dine_in', name: null, lines: [line()] };
  // the checkout: the staff PIN first, then a well-formed cart, then a run that is on
  expect((await request.post('/api/test-orders', { data: good, headers: ip })).status()).toBe(403);
  // wrong PINs on that pad (it stands where customers can reach it) are counted apart: thirty of
  // them lock the pad, and the kitchen's own PIN from the same address works as ever
  const fumble = { 'x-forwarded-for': '10.7.7.9' };
  for (let i = 0; i < 30; i++)
    expect(
      (await request.post('/api/test-orders', { data: good, headers: { 'x-staff-pin': '0000', ...fumble } })).status(),
    ).toBe(403);
  expect(
    (await request.post('/api/test-orders', { data: good, headers: { 'x-staff-pin': PIN, ...fumble } })).status(),
  ).toBe(429);
  expect((await request.post('/api/staff', { headers: { 'x-staff-pin': PIN, ...fumble } })).status()).toBe(200);
  for (const bad of [
    { ...good, key: 'short' },
    { ...good, type: 'picnic' },
    { ...good, lines: 'dosa' },
    { ...good, lines: Array(41).fill(line()) },
    { ...good, code: '!!' },
    { ...good, expectTotal: 1.5 },
  ])
    expect(
      (await request.post('/api/test-orders', { data: bad, headers: staffed })).status(),
      JSON.stringify(bad).slice(0, 60),
    ).toBe(400);
  expect(
    (
      await request.post('/api/test-orders', {
        data: '{bad',
        headers: { ...staffed, 'Content-Type': 'application/json' },
      })
    ).status(),
  ).toBe(400);
  const refused = await request.post('/api/test-orders', { data: good, headers: staffed });
  expect(refused.status()).toBe(409);
  expect((await refused.json()).error).toContain('test run has ended');
  // the owner's switch: a PIN to read it, on or off said plainly, and the staff PIN to start
  expect((await request.get('/api/admin/testrun', { headers: ip })).status()).toBe(401);
  expect(await (await request.get('/api/admin/testrun', { headers: staffed })).json()).toEqual({
    until: null,
    orders: 0,
  });
  for (const bad of [{}, { on: 'yes' }, { on: 1 }])
    expect((await request.post('/api/admin/testrun', { data: bad, headers: staffed })).status()).toBe(400);
  for (const pin of ['0000', '', 2468, null])
    expect((await request.post('/api/admin/testrun', { data: { on: true, pin }, headers: staffed })).status()).toBe(
      403,
    );
  // ten tries from one address, then it waits
  const tries = { 'x-staff-pin': PIN, 'x-forwarded-for': '10.7.7.8' };
  for (let i = 0; i < 10; i++)
    await request.post('/api/admin/testrun', { data: { on: true, pin: '0000' }, headers: tries });
  expect((await request.post('/api/admin/testrun', { data: { on: true, pin: PIN }, headers: tries })).status()).toBe(
    429,
  );
  expect((await (await request.get('/api/kiosk')).json()).test).toBe(false); // none of it started a run
  await request.post('/api/admin/testrun', { data: { on: false }, headers: staffed }); // and none is left on, whatever happened above
});

test('WhatsApp messages with no account keys (as the shop is until set up): nothing to switch on, nothing queued', async ({
  request,
}) => {
  const owner = { 'x-staff-pin': PIN };
  expect((await (await request.get('/api/health')).json()).whatsapp).toBe('off: no keys');
  expect(await (await request.get('/api/kiosk')).json()).toMatchObject({ waBill: false, waReview: false });
  // the owner's switches: a PIN to read them, true or false only, and no switching on without the keys
  expect((await request.get('/api/admin/whatsapp')).status()).toBe(401);
  expect(await (await request.get('/api/admin/whatsapp', { headers: owner })).json()).toMatchObject({
    settings: { bill: false, review: false, since: null },
    ready: false,
  });
  for (const bad of [{}, { bill: 'yes' }, { review: 1 }])
    expect((await request.post('/api/admin/whatsapp', { data: bad, headers: owner })).status()).toBe(400);
  const on = await request.post('/api/admin/whatsapp', { data: { bill: true }, headers: owner });
  expect(on.status()).toBe(409);
  expect((await on.json()).error).toContain('keys');
  expect((await (await request.get('/api/admin/whatsapp', { headers: owner })).json()).settings.since).toBeNull();
  // an order saying "bill" is an order like any other, and a wrong value is said out loud
  const order = (bill: unknown) =>
    request.post('/api/orders', {
      data: {
        key: `wa-off-${Date.now()}-${String(bill)}`,
        type: 'dine_in',
        name: null,
        payMethod: 'cash',
        phone: '9876501234',
        bill,
        lines: [{ itemId: 'masala-tea', qty: 1, choices: {}, notes: [] }],
      },
    });
  expect((await order('yes')).status()).toBe(400);
  expect((await order(true)).ok()).toBe(true);
  expect((await (await request.get('/api/admin/whatsapp', { headers: owner })).json()).day).toMatchObject({
    bills: 0,
    waiting: 0,
  });
});

test('Money: a count of food left and the month calendar refuse bad input in words', async ({ request }) => {
  const owner = { 'x-staff-pin': PIN, 'x-forwarded-for': '10.21.3.1' };
  expect(
    (
      await request.get('/api/admin/money/days?month=2026-12', { headers: { 'x-forwarded-for': '10.21.3.2' } })
    ).status(),
  ).toBe(401);
  for (const month of ['', '2026-13', '2026-00', '2026-1', '26-12', '2026-12-01', 'x']) {
    const r = await request.get(`/api/admin/money/days?month=${month}`, { headers: owner });
    expect(r.status(), `month ${month}`).toBe(400);
    expect((await r.json()).error).toBe('Bad month');
  }
  expect(await (await request.get('/api/admin/money/days?month=2000-02', { headers: owner })).json()).toEqual({
    added: [],
    missed: [],
  });
  for (const bad of [
    { count: null },
    { count: { day: '2026-12-01' } },
    { count: { day: '2026-12-01', amount: 1.5 } },
    { count: { day: '2026-12-01', amount: -1 } },
    { count: { day: '2026-12-01', amount: '900' } },
    { count: { day: 'yesterday', amount: 0 } },
    { count: { day: '2999-01-01', amount: 0 } },
    { uncount: 7 },
    { uncount: '2026-02-30' },
    { uncount: '2999-01-01' },
  ]) {
    const r = await request.post('/api/admin/money', { data: bad, headers: owner });
    expect(r.status(), JSON.stringify(bad)).toBe(400);
    expect((await r.json()).error).toBeTruthy();
  }
  // the count sheet's dry run: the same checks as saving, and an answer in words
  for (const [q, error] of [
    ['countDay=2026-12-01', 'The amount is whole rupees'],
    ['countAmount=50', 'Pick a day up to today'],
    ['countDay=2026-12-01&countAmount=x', 'The amount is whole rupees'],
    ['countDay=2026-12-01&countAmount=1.5', 'The amount is whole rupees'],
    ['countDay=2026-12-01&countAmount=-1', 'The amount is whole rupees'],
    ['countDay=2026-12-01&countAmount=100000001', 'The amount is whole rupees'],
    ['countDay=yesterday&countAmount=0', 'Pick a day up to today'],
    ['countDay=2999-01-01&countAmount=0', 'Pick a day up to today'],
    [
      'countDay=2026-12-01&countAmount=9999999',
      'That is more than everything bought since the last count. Check the figure.',
    ],
  ]) {
    const r = await request.get(`/api/admin/money?from=2026-12-01&to=2026-12-01&${q}`, { headers: owner });
    expect(r.status(), q).toBe(400);
    expect((await r.json()).error, q).toBe(error);
  }
});

test('Closing: the checklist refuses bad input in words, and strangers', async ({ request }) => {
  const owner = { 'x-staff-pin': PIN, 'x-forwarded-for': '10.21.4.1' };
  const post = (data: unknown, headers: Record<string, string> = owner) =>
    request.post('/api/admin/closing', { data, headers });
  expect((await request.get('/api/admin/closing', { headers: { 'x-forwarded-for': '10.21.4.2' } })).status()).toBe(401);
  expect((await post({ tick: 'gas', by: 'Papa' }, { 'x-forwarded-for': '10.21.4.3' })).status()).toBe(401);
  for (const [bad, said] of [
    [{}, 'Nothing to do'],
    [{ tick: 'no-such-line', by: 'Papa' }, 'That line is not on the list'],
    [{ tick: 'gas' }, 'Say who is ticking, up to 24 letters'],
    [{ tick: 'gas', by: '' }, 'Say who is ticking, up to 24 letters'],
    [{ tick: 'gas', by: 'x'.repeat(25) }, 'Say who is ticking, up to 24 letters'],
    [{ tick: 'auto-orders', by: 'Papa' }, 'That line is not on the list'], // the app ticks its own lines
    [{ tick: 7, by: 'Papa' }, 'That line is not on the list'],
    [{ untick: 'GAS OFF' }, 'That line is not on the list'],
    [{ tick: 'gas', by: 'Papa', day: 'monday' }, 'day must be YYYY-MM-DD'],
    [{ untick: 'gas', day: 20261205 }, 'day must be YYYY-MM-DD'],
    [{ line: { name: '', grp: 'kitchen' } }, 'Write the line, up to 60 letters'],
    [{ line: { name: 'x'.repeat(61), grp: 'kitchen' } }, 'Write the line, up to 60 letters'],
    [{ line: { name: 'Chimney off', grp: 'roof' } }, 'Pick Kitchen or Shop'],
    [{ line: { name: 'GAS OFF AT THE CYLINDER', grp: 'shop' } }, 'That is already on the list.'],
    [{ line: { id: 'nope', name: 'Chimney off', grp: 'shop' } }, 'That line is not on the list'],
    [{ hide: 'nope' }, 'That line is not on the list'],
    [{ hide: 'gas', on: 'yes' }, 'on must be true or false'],
    [{ order: 'gas' }, 'The list changed on another phone. Try again.'],
    [{ order: [{ grp: 'kitchen', ids: ['gas', 'gas'] }] }, 'The list changed on another phone. Try again.'],
    [{ order: [{ grp: 'roof', ids: ['gas'] }] }, 'The list changed on another phone. Try again.'],
  ] as const) {
    const r = await post(bad);
    expect(r.status(), JSON.stringify(bad)).toBe(400);
    expect((await r.json()).error, JSON.stringify(bad)).toBe(said);
  }
  expect((await request.post('/api/admin/closing', { data: 'not json', headers: owner })).status()).toBe(400);
  // a page still showing another night's list does not tick tonight's
  const stale = await post({ tick: 'gas', by: 'Papa', day: '2020-01-01' });
  expect(stale.status()).toBe(409);
  expect((await stale.json()).error).toBe('A new night has started. Try again on its list.');
  // and the good ones answer with the night's list
  const ok = await post({ tick: 'gas', by: 'Papa' });
  expect(ok.status()).toBe(200);
  expect((await ok.json()).night.lines.find((l: { id: string }) => l.id === 'gas')).toMatchObject({
    done: true,
    by: 'Papa',
  });
  expect((await post({ untick: 'gas' })).status()).toBe(200);
});

test('menu opens: one short word is taken, anything else is refused, and a flood is slowed', async ({ request }) => {
  // its own address: the brake counts per address
  const from = { 'x-forwarded-for': '10.9.9.1' };
  const seen = (data: unknown) => request.post('/api/seen', { data: data as object, headers: from });
  for (const bad of [{}, { what: 'bill' }, { what: 7 }, { what: ['menu'] }, { from: 'google' }])
    expect((await seen(bad)).status(), JSON.stringify(bad)).toBe(400);
  // not JSON at all: refused quietly, never a server error
  const junk = await request.post('/api/seen', {
    data: 'not json',
    headers: { ...from, 'Content-Type': 'text/plain' },
  });
  expect(junk.status()).toBeLessThan(500);
  // where it came from is one of a few known words; anything else counts as the card
  for (const ok of [{ what: 'menu' }, { what: 'menu', from: 'google' }, { what: 'menu', from: '<script>'.repeat(200) }])
    expect((await seen(ok)).status(), JSON.stringify(ok).slice(0, 60)).toBe(200);
  // nothing here is readable without the owner PIN
  expect((await request.get('/api/seen')).status()).toBeGreaterThanOrEqual(400);
  let refused = 0;
  for (let n = 0; n < 40; n++) if ((await seen({ what: 'menu' })).status() === 429) refused++;
  expect(refused).toBeGreaterThan(0);
});

// The kiosk's visit diaries (lib/visit.ts). Only the shop's kiosk may send one; what is not a visit
// is dropped; and nothing sent here can reach an order.
test("the owner app's kiosk visits: owner only, and a made-up day or number of days is today, never an error", async ({
  request,
}) => {
  const H = { 'x-staff-pin': '2468' }; // no owner PIN on this server: the staff PIN is the owner's
  const noPin = await request.get('/api/admin/visits?days=7', { headers: { 'x-forwarded-for': '203.0.113.78' } });
  expect(noPin.status()).toBe(401);
  for (const q of [
    'days=abc',
    'days=-7',
    'days=7000',
    'day=rubbish',
    "day=2026-12-10'%3B--&days=7",
    'day=9999-99-99',
  ]) {
    const r = await request.get(`/api/admin/visits?${q}`, { headers: H });
    expect(r.status(), q).toBe(200);
    const d = await r.json();
    expect([1, 7], q).toContain(d.days);
    expect(d.day, q).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Array.isArray(d.visits) && Array.isArray(d.paid), q).toBe(true);
  }
});

test('visit diaries: kiosk key needed, junk dropped without an error, and never a name kept', async ({
  request,
  playwright,
  baseURL,
}) => {
  const good = (id: string, over: object = {}) => ({
    id,
    startedAt: new Date(Date.now() - 1000).toISOString(),
    secs: 40,
    end: 'over',
    orders: [],
    total: 0,
    items: 0,
    steps: [{ t: 0, k: 'screen', v: 'menu' }],
    ...over,
  });
  const stranger = await playwright.request.newContext({ baseURL, extraHTTPHeaders: {} });
  expect((await stranger.post('/api/visit', { data: { visits: [good('1765375200000-stranger')] } })).status()).toBe(
    401,
  );
  const forged = await stranger.post('/api/visit', {
    data: { visits: [good('1765375200000-forged')] },
    headers: { 'x-kiosk-key': 'k1.e2etests0001.' + 'A'.repeat(32) },
  });
  expect(forged.status()).toBe(401);
  await stranger.dispose();

  for (const bad of [{}, { visits: 'all of them' }, { visits: { id: 'x' } }])
    expect((await request.post('/api/visit', { data: bad })).status(), JSON.stringify(bad)).toBe(400);
  const junk = await request.post('/api/visit', { data: 'not json', headers: { 'Content-Type': 'text/plain' } });
  expect(junk.status()).toBeLessThan(500);

  const tag = `${Date.now()}`; // ids as an old tablet makes them: a time and a few letters
  const r = await request.post('/api/visit', {
    data: {
      visits: [
        good(`${tag}-a`, {
          name: 'Zebediah',
          phone: '9876543210',
          steps: [
            { t: 0, k: 'screen', v: 'menu' },
            { t: 1, k: 'typed', v: 'Zebediah' },
            { t: 2, k: 'add', v: '9876543210' },
          ],
        }),
        null,
        'a visit',
        good('no'),
        good('Zebediah-9876543210'), // an id is only ever what the kiosk itself makes
        good(`${tag}-c`, { secs: 1 }),
        good(`${tag}-b`, { end: 'exploded' }),
        good(`${tag}-c`, { orders: ['not-an-order', "x'; drop table orders; --"] }),
      ],
    },
  });
  expect(await r.json()).toEqual({ ok: true, kept: 2 });
  const day = await (await request.get('/api/admin/visits', { headers: { 'x-staff-pin': '2468' } })).json();
  const mine = (day.visits as { id: string }[]).filter((v) => v.id.startsWith(tag));
  expect(mine.map((v) => v.id).sort()).toEqual([`${tag}-a`, `${tag}-c`]);
  expect(JSON.stringify(mine)).not.toMatch(/Zebediah|9876543210|drop table/);
  // the same visit again is the same visit
  await request.post('/api/visit', { data: { visits: [good(`${tag}-a`)] } });
  const again = await (await request.get('/api/admin/visits', { headers: { 'x-staff-pin': '2468' } })).json();
  expect((again.visits as { id: string }[]).filter((v) => v.id === `${tag}-a`)).toHaveLength(1);
  // far too many at once: the first few are taken, the rest dropped, no error
  const flood = Array.from({ length: 300 }, (_, i) => good(`${tag}-f${i}`));
  expect(await (await request.post('/api/visit', { data: { visits: flood } })).json()).toEqual({ ok: true, kept: 20 });
});

// ---- What a stranger can reach (a customer who changes the menu's address, or anyone on the internet) ----
test('orders are not for strangers: the full lists need the PIN, and the wall’s list has no ids or amounts', async ({
  request,
  playwright,
  baseURL,
}) => {
  const o = await (await place(request, { name: 'Wall Name', payMethod: 'upi' })).json();
  expect(o.status).toBe('pending_payment');
  const ip = { 'x-forwarded-for': '10.7.7.1' };
  const stranger = await playwright.request.newContext({ baseURL, extraHTTPHeaders: ip }); // no kiosk key, no PIN
  for (const path of ['/api/orders', '/api/orders?view=today']) {
    const r = await stranger.get(path);
    expect(r.status(), path).toBe(401);
    expect(await r.text()).not.toContain(o.id);
    expect((await stranger.get(path, { headers: { 'x-staff-pin': '0000' } })).status(), `${path}, wrong PIN`).toBe(401);
  }
  // asking without a PIN is nobody's wrong guess: forty of them lock no one out
  for (let i = 0; i < 40; i++) await stranger.get('/api/orders');
  const mine = await stranger.get('/api/orders', { headers: { 'x-staff-pin': PIN } });
  expect(mine.status()).toBe(200);
  expect(((await mine.json()) as { id: string }[]).some((x) => x.id === o.id)).toBe(true);

  // the wall's list is open, and says only what the wall shows
  const wall = await stranger.get('/api/orders?view=board');
  expect(wall.status()).toBe(200);
  const text = await wall.text();
  expect(text).not.toContain(o.id);
  const shown = (JSON.parse(text) as Record<string, unknown>[]).find((x) => x.token === o.token)!;
  expect(shown).toMatchObject({ customerName: 'Wall Name', status: 'pending_payment', total: 0, subtotal: 0 });
  expect(shown.id).toMatch(/^w[a-f0-9]{20}$/);
  expect((shown.lines as { name: string; unitPrice: number }[])[0]).toMatchObject({
    name: 'Masala Dosa',
    unitPrice: 0,
  });
  // the stand-in id opens nothing
  expect((await stranger.get(`/api/orders/${shown.id}`)).status()).toBe(404);

  // even with the real id (a customer has their own, on their phone bill), only the kiosk cancels,
  // says "I've paid" or starts a payment
  for (const action of ['cancel', 'paid'])
    expect((await stranger.post(`/api/orders/${o.id}/claim`, { data: { action } })).status(), action).toBe(401);
  expect((await stranger.post(`/api/orders/${o.id}/gateway`, { data: { action: 'start' } })).status()).toBe(401);
  expect((await (await request.get(`/api/orders/${o.id}`)).json()).status).toBe('pending_payment'); // untouched
  // the kiosk itself still can
  expect((await (await request.post(`/api/orders/${o.id}/claim`, { data: { action: 'cancel' } })).json()).status).toBe(
    'cancelled',
  );
  // A TV still on the code from before this release asks for the plain list, saying it is the board:
  // it is given the wall's list, never the full one; any other page saying nothing gets a plain no.
  const oldTv = await stranger.get('/api/orders', { headers: { referer: `${baseURL}/board` } });
  expect(oldTv.status()).toBe(200);
  expect(await oldTv.text()).not.toContain(o.id);
  for (const x of (await oldTv.json()) as { id: string; total: number }[]) {
    expect(x.id).toMatch(/^w[a-f0-9]{20}$/);
    expect(x.total).toBe(0);
  }
  expect((await stranger.get('/api/orders', { headers: { referer: `${baseURL}/kitchen` } })).status()).toBe(401);
  expect((await stranger.get('/api/orders?view=today', { headers: { referer: `${baseURL}/board` } })).status()).toBe(
    401,
  );
  await stranger.dispose();
});

test('wrong PINs: the address is locked, a known device keeps working, and the owner is told', async ({ request }) => {
  const ip = `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const H = (pin: string, more: Record<string, string> = {}) => ({
    headers: { 'x-staff-pin': pin, 'x-forwarded-for': ip, ...more },
  });
  // the kitchen's tablet: its PIN was typed and accepted, and it was given a key
  const typed = await request.post('/api/staff', H(PIN));
  expect(typed.status()).toBe(200);
  const { key } = await typed.json();
  expect(key).toMatch(/^k1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{32}$/);
  // someone on the same Wi-Fi guesses
  for (let i = 0; i < 30; i++) expect((await request.post('/api/staff', H('0000'))).status()).toBe(401);
  expect((await request.post('/api/staff', H(PIN))).status()).toBe(429);
  expect((await request.get('/api/orders', H(PIN))).status()).toBe(429);
  expect((await request.post('/api/kiosk', H(PIN))).status()).toBe(429); // no kiosk is set up from there either
  // the kitchen's tablet still sees its orders and can still act
  expect((await request.get('/api/orders', H(PIN, { 'x-staff-key': key }))).status()).toBe(200);
  expect((await request.get('/api/orders?view=today', H(PIN, { 'x-staff-key': key }))).status()).toBe(200);
  // the key opens nothing without the right PIN, and a made-up key is no pass
  expect((await request.get('/api/orders', H('0000', { 'x-staff-key': key }))).status()).toBe(429);
  expect((await request.get('/api/orders', H(PIN, { 'x-staff-key': 'k1.abcdefgh.' + 'A'.repeat(32) }))).status()).toBe(
    429,
  );
  // …for its own PIN only: with the key, the owner's PIN (which works there when nothing is locked)
  // reads "locked" whether right or wrong, so the pass is never a way to try PINs
  expect((await request.post('/api/staff?for=owner', H(PIN, { 'x-staff-key': key }))).status()).toBe(429);
  expect((await request.post('/api/staff?for=owner', H('246810', { 'x-staff-key': key }))).status()).toBe(429);
  // the TV and the menu are untouched by the lock
  expect((await request.get('/api/orders?view=board', { headers: { 'x-forwarded-for': ip } })).status()).toBe(200);
  // and the owner's technical page has the word
  await expect
    .poll(async () =>
      JSON.stringify(
        await (
          await request.get('/api/admin/tech', { headers: { 'x-staff-pin': PIN, 'x-forwarded-for': '10.9.9.9' } })
        ).json(),
      ),
    )
    .toContain('many wrong PINs');
  // a note for the owner to read, never an error that turns the System page red
  const sys = JSON.stringify(
    await (
      await request.get('/api/admin/system', { headers: { 'x-staff-pin': PIN, 'x-forwarded-for': '10.9.9.9' } })
    ).json(),
  );
  expect(sys).not.toContain('many wrong PINs');
});

test('the TV shows numbers and names with no PIN, and is never sent an order’s id', async ({ browser, request }) => {
  const o = await (await place(request, { name: 'Board Guest' })).json();
  await status(request, o.id, { to: 'new' });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, extraHTTPHeaders: {} });
  const page = await ctx.newPage();
  const sent: string[] = [];
  const asked: string[] = [];
  page.on('response', async (r) => {
    if (!r.url().includes('/api/orders')) return;
    asked.push(new URL(r.url()).search);
    sent.push(await r.text().catch(() => ''));
  });
  await page.goto('/board');
  await expect(page.getByTestId(`board-prep-${o.token}`)).toBeVisible();
  await expect(page.getByTestId(`board-prep-name-${o.token}`)).toHaveText('Board Guest');
  await expect(page.getByText('reconnecting')).toHaveCount(0);
  expect(asked.every((q) => q === '?view=board' || q === '?view=collected')).toBe(true);
  expect(sent.join('')).toContain('Board Guest');
  expect(sent.join('')).not.toContain(o.id);
  await ctx.close();
  // off the board again: other tests count what this shared board is making
  for (const to of ['cooking', 'ready', 'handed_over']) await status(request, o.id, { to });
});

test('Store: the shelves refuse bad input in words, strangers, and a change sent twice', async ({ request }) => {
  const owner = { 'x-staff-pin': PIN, 'x-forwarded-for': '10.21.5.1' };
  const post = (data: unknown, headers: Record<string, string> = owner) =>
    request.post('/api/admin/shelf', { data, headers });
  const id = () => `shelf${Date.now()}${k++}`;
  expect((await request.get('/api/admin/shelf', { headers: { 'x-forwarded-for': '10.21.5.2' } })).status()).toBe(401);
  expect(
    (await post({ key: id(), count: [{ thing: 'bowls', qty: 1 }] }, { 'x-forwarded-for': '10.21.5.3' })).status(),
  ).toBe(401);
  for (const [bad, said] of [
    [{}, 'Nothing to do'],
    [{ key: 'short', count: [{ thing: 'bowls', qty: 1 }] }, 'Bad key'],
    [{ key: id(), count: [] }, 'Nothing to count'],
    [{ key: id(), count: [{ thing: 'bowls', qty: -1 }] }, 'Amounts are whole numbers from 0 to 1000000'],
    [{ key: id(), count: [{ thing: 'bowls', qty: 1.5 }] }, 'Amounts are whole numbers from 0 to 1000000'],
    [{ key: id(), count: [{ thing: 'rocket', qty: 1 }] }, 'That is not in the store'],
    [{ key: id(), bought: { thing: 'bowls', qty: 500, paid: -5 } }, 'Paid must be whole rupees from 0 to 1000000'],
    [{ key: id(), bought: { thing: 'batter', qty: 500 } }, 'That is made in the kitchen'],
    [{ key: id(), threw: { thing: 'bowls', qty: 5, why: 'lost' } }, 'Say why: spoiled, broken or spilled'],
    [{ key: id(), made: { thing: 'bowls', day: '2026-12-13', qty: 5 } }, 'That is not made in the kitchen'],
    [{ key: id(), made: { thing: 'batter', day: 'monday', qty: 5 } }, 'Pick the day it was made'],
    [{ key: id(), made: { thing: 'batter', day: '2020-01-01', qty: 5 } }, 'Pick the day it was made'],
    [{ key: id(), night: [{ tub: 'no-such-tub', qty: 5 }] }, 'That tub is not in the fridge'],
    [{ key: id(), empty: 'no-such-tub' }, 'That tub is not in the fridge'],
    [{ key: id(), done: 'garage' }, 'Pick a shelf'],
    [{ unmove: 'no-such-entry' }, 'That entry is not there'],
    [
      { thing: { shelf: 'packaging', name: 'x'.repeat(31), pic: 'cups', unit: 'pc' } },
      'Write the name, up to 30 letters',
    ],
    [{ thing: { shelf: 'packaging', name: 'Straws', pic: 'cups', unit: 'box' } }, 'Pick how it is counted'],
    [
      { thing: { id: 'nope', shelf: 'packaging', name: 'Straws', pic: 'cups', unit: 'pc' } },
      'That is not in the store',
    ],
    [{ hide: 'nope' }, 'That is not in the store'],
    [{ hide: 'bowls', on: 'yes' }, 'on must be true or false'],
    [{ order: [{ shelf: 'batter', ids: ['bowls'] }] }, 'The shelves changed on another phone. Try again.'],
  ] as const) {
    const r = await post(bad);
    expect(r.status(), JSON.stringify(bad)).toBe(400);
    expect((await r.json()).error, JSON.stringify(bad)).toBe(said);
  }
  expect((await request.post('/api/admin/shelf', { data: 'not json', headers: owner })).status()).toBe(400);
  // the same buy sent twice is one buy
  type V = { shelves: { things: { id: string; n: number | null; recent: { key: string }[] }[] }[] };
  const bowls = (v: V) => v.shelves.flatMap((s) => s.things).find((t) => t.id === 'bowls')!;
  expect((await post({ key: id(), count: [{ thing: 'bowls', qty: 100 }] })).status()).toBe(200);
  const buy = { key: id(), bought: { thing: 'bowls', qty: 500, paid: 450 } };
  await post(buy);
  const twice = (await (await post(buy)).json()) as V;
  expect(bowls(twice).n).toBe(600);
  // and a wrong entry can be taken back
  const back = (await (await post({ unmove: buy.key })).json()) as V;
  expect(bowls(back).n).toBe(100);
});

test('Store: the fridge keeps one tub per batch, however often it is sent', async ({ request }) => {
  const owner = { 'x-staff-pin': PIN, 'x-forwarded-for': '10.21.5.4' };
  type V = {
    night: string;
    shelves: {
      id: string;
      tubs: { id: string; thing: string; qty: number; word: string }[];
      things: { id: string; n: number | null }[];
    }[];
  };
  const post = async (data: unknown) => {
    const r = await request.post('/api/admin/shelf', { data, headers: owner });
    expect(r.status(), JSON.stringify(data)).toBe(200);
    return (await r.json()) as V;
  };
  const tubs = (v: V) => v.shelves.find((s) => s.id === 'chutney')!.tubs;
  const sambar = (v: V) => v.shelves.find((s) => s.id === 'chutney')!.things.find((t) => t.id === 'sambar')!.n;
  const night = ((await (await request.get('/api/admin/shelf', { headers: owner })).json()) as V).night;
  const made = { key: `fridgeA${Date.now()}`, made: { thing: 'sambar', day: night, qty: 8000 } };
  await post(made);
  const again = await post(made);
  expect(tubs(again).map((t) => [t.id, t.qty, t.word])).toEqual([[made.key, 8000, 'made today']]);
  expect(sambar(again)).toBe(8000);
  const fixed = await post({ key: `fridgeB${Date.now()}`, tub: { id: made.key, qty: 5000 } });
  expect(sambar(fixed)).toBe(5000);
  const refill = { key: `fridgeC${Date.now()}`, refill: { id: made.key, qty: 9000 } };
  await post(refill);
  const refilled = await post(refill);
  expect(tubs(refilled).map((t) => [t.id, t.qty])).toEqual([[refill.key, 9000]]);
  const checked = await post({ key: `fridgeD${Date.now()}`, night: [{ tub: refill.key, qty: null }] });
  expect(tubs(checked)).toEqual([]);
  expect(sambar(checked)).toBe(0);
  // emptying a tub that is gone already changes nothing
  await post({ key: `fridgeE${Date.now()}`, empty: refill.key });
});

test('the counter app: kitchen PIN only, card and cash at the counter only, and the amount the staff saw', async ({
  request,
}) => {
  const counter = (id: string, data: unknown, pin = PIN, ip = '127.0.0.1') =>
    request.post(`/api/counter/${id}`, {
      data: data as object,
      headers: { 'x-staff-pin': pin, 'x-forwarded-for': ip },
    });
  const raw = (body: string) =>
    request.post(`/api/counter/${NIL}`, {
      data: body,
      headers: { 'Content-Type': 'application/json', 'x-staff-pin': PIN },
    });
  for (const body of ['{bad', '', 'null', '[]', '"x"']) expect((await raw(body)).status(), `body ${body}`).toBe(400);
  // no PIN, a wrong PIN (from an address of its own, so the shop's is never locked out)
  expect((await request.post(`/api/counter/${NIL}`, { data: { action: 'paid', total: 1 } })).status()).toBe(401);
  expect((await counter(NIL, { action: 'paid', total: 1 }, '0000', '10.9.8.7')).status()).toBe(401);
  expect((await request.get('/api/counter')).status()).toBe(401);
  // not an order id, no such order
  expect((await counter('nope', { action: 'paid', total: 1 })).status()).toBe(404);
  expect((await counter(NIL, { action: 'paid', total: 1 })).status()).toBe(404);

  const o = await (await place(request, { payMethod: 'cash' })).json();
  for (const data of [
    {},
    { action: 'refund', total: o.total },
    { action: 'paid' },
    { action: 'paid', total: String(o.total) },
    { action: 'paid', total: o.total + 0.5 },
    { action: 'paid', total: -1 },
  ])
    expect((await counter(o.id, data)).status(), JSON.stringify(data)).toBe(400);
  expect((await counter(o.id, { action: 'paid', total: o.total + 10 })).status()).toBe(409); // a different amount
  // UPI is the gateway's to confirm, never the counter's
  const upi = await (await place(request, { payMethod: 'upi' })).json();
  expect((await counter(upi.id, { action: 'paid', total: upi.total })).status()).toBe(409);
  // once only: the second tap is told, and the order is not moved twice
  expect((await counter(o.id, { action: 'paid', total: o.total })).status()).toBe(200);
  expect((await counter(o.id, { action: 'paid', total: o.total })).status()).toBe(409);
  expect((await counter(o.id, { action: 'left', total: o.total })).status()).toBe(409); // a paid order is never cancelled
  expect((await (await request.get(`/api/orders/${o.id}`)).json()).status).toBe('new');
  // tidy up
  await status(request, upi.id, { to: 'cancelled' });
  for (const to of ['cooking', 'ready', 'handed_over']) await status(request, o.id, { to });
});
