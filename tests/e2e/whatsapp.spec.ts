import { expect, test, type APIRequestContext } from '@playwright/test';
import { counterPaid, ownerPaid } from '../support/kiosk';

// WhatsApp messages to customers (lib/whatsapp.ts). A server of its own (port 3110) with made-up keys,
// both switches on, and a stand-in for Meta's API (tests/support/fake-easebuzz.mjs, /wa/…) that keeps
// every message it is asked to send. Here a review request goes at once after hand-over (30 or 45
// minutes in the shop), and the sweep runs on every poll.
const OWNER = '246810';
const H = { 'x-staff-pin': OWNER };
const META = 'http://localhost:3199';

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
  expect(h.whatsapp).toBe('keys set');
});
test.describe.configure({ mode: 'serial' });

let k = 0;
const number = () => `97${String(Date.now()).slice(-6)}${String(10 + k++).slice(-2)}`; // a fresh mobile number each time
interface Sent {
  to: string;
  template: { name: string; components?: { type: string; parameters: { text: string }[] }[] };
}
// What WhatsApp was asked to send to one number, after one more poll of the kitchen's list (the
// poll is what sends anything that is due).
const sentTo = async (r: APIRequestContext, phone: string) => {
  await r.get('/api/orders', { headers: { 'x-staff-pin': '2468' } });
  const all = (await (await r.get(`${META}/__wa/sent`)).json()) as Sent[];
  return all.filter((m) => m.to === `91${phone}`).map((m) => m.template.name);
};
const place = (r: APIRequestContext, data: Record<string, unknown> = {}) =>
  r.post('/api/orders', {
    data: {
      key: `wa-${Date.now()}-${k++}`,
      type: 'dine_in',
      name: null,
      payMethod: 'cash',
      lines: [{ itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] }],
      ...data,
    },
  });
const move = async (r: APIRequestContext, id: string, ...to: string[]) => {
  for (const s of to)
    expect((await r.post(`/api/orders/${id}/status`, { data: { to: s }, headers: H })).ok()).toBe(true);
};
const customer = async (r: APIRequestContext, phone: string) =>
  ((await (await r.get('/api/admin/customers', { headers: H })).json()) as { phone: string; offers: boolean }[]).find(
    (c) => c.phone === phone,
  );

test('kiosk: the number box is for the bill; the bill comes once paid and the review request after the food', async ({
  page,
  request,
}) => {
  const phone = number();
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await page.getByTestId('start').click();
  await page.getByTestId('item-masala-dosa').click();
  await page.getByTestId('add-to-order').click();
  await page.getByTestId('cartbar').click();
  const box = page.getByTestId('phone-box');
  await expect(box).toContainText('Get your bill on WhatsApp');
  await expect(box).toContainText('We will send the bill, and one message later to ask how it was.');
  await expect(box).not.toContainText('Get offers and discounts');
  // offers are the customer's own tick: it starts unticked
  await expect(page.getByTestId('offers-tick')).not.toBeChecked();
  await expect(box).toContainText('Send me offers and discounts too. If you want them, tick this.');
  await page.getByPlaceholder('Your name').fill('Rahul');
  await page.getByTestId('phone-input').fill(phone);
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  const id = (await page.getByTestId('at-counter').getAttribute('data-order'))!;
  // not paid yet: no bill
  expect(await sentTo(request, phone)).toEqual([]);
  await counterPaid(page);
  await expect.poll(() => sentTo(request, phone)).toEqual(['benne14_bill_named']);

  const all = (await (await request.get(`${META}/__wa/sent`)).json()) as Sent[];
  const bill = all.find((m) => m.to === `91${phone}`)!;
  const order = await (await request.get(`/api/orders/${id}`)).json();
  expect(Number(order.token)).toBeGreaterThanOrEqual(10); // this server numbers as the shop does: a day starts at 10
  expect(bill.template.components).toEqual([
    {
      type: 'body',
      parameters: [order.token, 'Rahul', String(order.total), 'cash', '1 item · Dine in', order.token].map((text) => ({
        type: 'text',
        text,
      })),
    },
    { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: id }] },
  ]);

  // cooked and handed over: the review request follows, once
  await move(request, id, 'cooking', 'ready');
  expect(await sentTo(request, phone)).toEqual(['benne14_bill_named']);
  await move(request, id, 'handed_over');
  await expect.poll(() => sentTo(request, phone)).toEqual(['benne14_bill_named', 'benne14_review_named']);
  // the box was not ticked: the number is not on the offers list
  expect(await customer(request, phone)).toMatchObject({ offers: false });

  // the same number orders again: a bill, and no second review request
  const again = await (await place(request, { phone, bill: true })).json();
  await ownerPaid(request, again.id);
  await move(request, again.id, 'cooking', 'ready', 'handed_over');
  await expect
    .poll(() => sentTo(request, phone))
    .toEqual(['benne14_bill_named', 'benne14_review_named', 'benne14_bill']);
  for (let i = 0; i < 3; i++) await sentTo(request, phone);
  expect(await sentTo(request, phone)).toHaveLength(3);
});

test('a ticked box puts the number on the offers list; a number typed under other words gets no message', async ({
  page,
  request,
}) => {
  const phone = number();
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await page.getByTestId('start').click();
  await page.getByTestId('item-masala-dosa').click();
  await page.getByTestId('add-to-order').click();
  await page.getByTestId('cartbar').click();
  await page.getByTestId('phone-input').fill(phone);
  await page.locator('.wa-tick').click(); // the customer taps the words or the box
  await expect(page.getByTestId('offers-tick')).toBeChecked();
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  await counterPaid(page);
  await expect.poll(() => sentTo(request, phone)).toEqual(['benne14_bill']);
  expect(await customer(request, phone)).toMatchObject({ offers: true });

  // an order that does not say the number was typed under "Get your bill on WhatsApp": nothing is sent
  const other = number();
  const o = await (await place(request, { phone: other })).json();
  await ownerPaid(request, o.id);
  await move(request, o.id, 'cooking', 'ready', 'handed_over');
  for (let i = 0; i < 3; i++) await sentTo(request, other);
  expect(await sentTo(request, other)).toEqual([]);

  // a cancelled order gets none either
  const gone = number();
  const c = await (await place(request, { phone: gone, bill: true })).json();
  await move(request, c.id, 'cancelled');
  for (let i = 0; i < 3; i++) await sentTo(request, gone);
  expect(await sentTo(request, gone)).toEqual([]);

  expect((await place(request, { phone: number(), bill: 'yes' })).status()).toBe(400);
});

test('WhatsApp refusing a message never touches the order: it is noted as not sent, and not tried again', async ({
  page,
  request,
}) => {
  const phone = number();
  await request.post(`${META}/__wa/fail`, { data: { on: true } });
  try {
    const o = await (await place(request, { phone, bill: true, name: 'Asha' })).json();
    await ownerPaid(request, o.id);
    await expect
      .poll(async () => {
        await request.get('/api/orders', { headers: { 'x-staff-pin': '2468' } });
        return (await (await request.get('/api/admin/whatsapp', { headers: H })).json()).day.failed;
      })
      .toBeGreaterThan(0);
    const live = (await (await request.get('/api/orders', { headers: { 'x-staff-pin': '2468' } })).json()) as {
      id: string;
      status: string;
    }[];
    expect(live.find((x) => x.id === o.id)).toMatchObject({ status: 'new' }); // the kitchen has it as always
  } finally {
    await request.post(`${META}/__wa/fail`, { data: { on: false } });
  }
  for (let i = 0; i < 3; i++) await sentTo(request, phone);
  expect(await sentTo(request, phone)).toEqual([]);

  // the owner app says so
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), OWNER);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await page.getByTestId('tab-offers').click();
  await expect(page.getByTestId('wa-foot')).toContainText('not sent');
  await expect(page.getByTestId('wa-last-error')).toContainText('Template name does not exist');
  // …as a note, not an alarm: a refused message is not an order failing
  const sys = await (await request.get('/api/admin/system', { headers: H })).json();
  expect((sys.problems as { key: string }[]).some((p) => p.key === 'errors')).toBe(false);
});

test('the owner’s switches: bill off puts the kiosk’s box back to offers; the review request needs the bill', async ({
  page,
  request,
}) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), OWNER);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await page.getByTestId('tab-offers').click();
  const bill = page.getByTestId('wa-bill');
  await expect(bill).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('wa-foot')).toContainText('The kiosk’s number box reads “Get your bill on WhatsApp”.');
  expect(await (await request.get('/api/kiosk')).json()).toMatchObject({ waBill: true, waReview: true });

  await bill.click();
  await expect(bill).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('wa-review-why')).toBeVisible();
  await expect.poll(async () => (await (await request.get('/api/kiosk')).json()).waBill).toBe(false);
  expect((await (await request.get('/api/kiosk')).json()).waReview).toBe(false);
  const events = await (await request.get('/api/admin/events', { headers: H })).json();
  expect(events[0]).toMatchObject({ kind: 'setting', subject: 'Bill on WhatsApp', before: 'On', after: 'Off' });

  // the kiosk's box is the old one, and a number typed there gets no bill
  const kiosk = await page.context().newPage();
  await kiosk.setViewportSize({ width: 800, height: 1280 });
  await kiosk.goto('/kiosk');
  await kiosk.getByTestId('start').click();
  await kiosk.getByTestId('item-masala-dosa').click();
  await kiosk.getByTestId('add-to-order').click();
  await kiosk.getByTestId('cartbar').click();
  await expect(kiosk.getByTestId('phone-box')).toContainText('Get offers and discounts');
  await expect(kiosk.getByTestId('offers-tick')).toHaveCount(0);
  await kiosk.close();
  const phone = number();
  const o = await (await place(request, { phone, bill: true })).json(); // an old kiosk screen still saying "bill"
  await ownerPaid(request, o.id);
  for (let i = 0; i < 3; i++) await sentTo(request, phone);
  expect(await sentTo(request, phone)).toEqual([]);
  // a number typed under "Get offers and discounts" has agreed to offers, and that is written down
  const offers = number();
  await ownerPaid(request, (await (await place(request, { phone: offers })).json()).id);
  expect(await customer(request, offers)).toMatchObject({ offers: true });
  expect(await customer(request, phone)).toMatchObject({ offers: false }); // it said "bill" and ticked nothing

  await bill.click();
  await expect(bill).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('wa-review-why')).toHaveCount(0);
  await expect.poll(async () => (await (await request.get('/api/kiosk')).json()).waBill).toBe(true);

  // only the owner, and only true or false
  expect((await request.get('/api/admin/whatsapp')).status()).toBe(401);
  expect((await request.post('/api/admin/whatsapp', { data: { bill: 'yes' }, headers: H })).status()).toBe(400);
  expect((await request.post('/api/admin/whatsapp', { data: {}, headers: H })).status()).toBe(400);
});
