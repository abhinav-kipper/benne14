import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { billFor } from '../../lib/pricing';
import { counterPaid } from '../support/kiosk';

// The open offer: one code the kiosk shows and applies by itself. It changes every cart on its
// server, so it runs on the stamp card's server (port 3109) after that suite, and takes every code
// away again when it is done. The stamp card is on here: the two must live side by side.
const OWNER = '246810';
const H = { 'x-staff-pin': OWNER };
const DOSA = 209; // Masala Dosa, the dish every cart here starts with
const OFFER = { code: 'OPEN30', kind: 'flat', value: 30, minOrder: 250 };
const total = (taxable: number) => billFor(taxable).total; // the shop's own bill maths

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});
test.describe.configure({ mode: 'serial' });

const offers = (r: APIRequestContext, data: object) => r.post('/api/admin/offers', { data, headers: H });
const saveCode = async (r: APIRequestContext, code: object) => {
  const res = await offers(r, { code });
  expect(res.ok(), await res.text()).toBe(true);
  return res.json();
};
const kiosk = async (r: APIRequestContext) => (await r.get('/api/kiosk')).json();
const codes = async (r: APIRequestContext) =>
  (await (await r.get('/api/admin/offers', { headers: H })).json()).codes as { code: string; auto: boolean }[];
let k = 0;
const line = (itemId: string, qty = 1) => ({ itemId, qty, choices: {}, notes: [] });
const place = (r: APIRequestContext, data: Record<string, unknown> = {}) =>
  r.post('/api/orders', {
    data: {
      key: `offer-${Date.now()}-${k++}`,
      type: 'dine_in',
      name: null,
      payMethod: 'cash',
      lines: [line('masala-dosa')],
      ...data,
    },
  });
const toCart = async (page: Page) => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.goto('/kiosk');
  await page.getByTestId('start').click();
  await page.getByTestId('item-masala-dosa').click();
  await page.getByTestId('add-to-order').click();
};
const shownTotal = (page: Page) => page.getByTestId('cart-total');
// Watches the offer's row from before it exists: how far it moved by itself, and where it rests
// once the nudge (app/kiosk/screens/shared.tsx) is over. Start it before opening the cart.
const watchNudge = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { nudge: { far: number; end: number; done: boolean } };
    w.nudge = { far: 0, end: -1, done: false };
    let seen = 0;
    const look = () => {
      const el = document.querySelector('.ot-picks');
      if (el && !seen) seen = performance.now();
      if (el) w.nudge.far = Math.max(w.nudge.far, el.scrollLeft);
      if (el && performance.now() - seen > 2800) w.nudge = { far: w.nudge.far, end: el.scrollLeft, done: true };
      else requestAnimationFrame(look);
    };
    look();
  });
const nudged = async (page: Page) => {
  await page.waitForFunction(() => (window as unknown as { nudge: { done: boolean } }).nudge.done);
  return page.evaluate(() => (window as unknown as { nudge: { far: number; end: number } }).nudge);
};
const lastOrder = async (r: APIRequestContext) =>
  (await (await r.get('/api/orders?view=today', { headers: { 'x-staff-pin': '2468' } })).json())[0];

test('no open offer: the cart is what it always was, before one is made and after it is taken away', async ({
  page,
  request,
}) => {
  // a code customers can type, which is not the open offer
  await saveCode(request, { code: 'TYPED10', kind: 'percent', value: 10 });
  expect(await kiosk(request)).toMatchObject({ codes: true, offer: null });
  await toCart(page);
  await expect(page.getByTestId('cartbar-offer')).toHaveCount(0);
  await page.getByTestId('cartbar').click();
  const body = page.locator('.k-cart .body');
  await expect(page.locator('.k-cart .more')).toContainText('Anything else?');
  await expect(page.getByTestId('offer-trail')).toHaveCount(0);
  await expect(page.getByTestId('code-input')).toBeVisible();
  await expect(shownTotal(page)).toHaveText(`₹${total(DOSA)}`);
  const html = await body.innerHTML();
  expect(html).not.toMatch(/class="[^"]*\bot-/); // nothing of the offer's card is in the page
  expect(await shownTotal(page).innerHTML()).toBe(`₹${total(DOSA)}`); // the total is plain text, as before

  // an offer comes (the kiosk hears of it at the start screen), then goes: the same cart, to the letter
  await saveCode(request, { ...OFFER, auto: true });
  await toCart(page);
  await page.getByTestId('cartbar').click();
  await expect(page.getByTestId('offer-trail')).toBeVisible();
  expect(await body.innerHTML()).not.toBe(html);
  await saveCode(request, { ...OFFER, auto: false });
  expect(await kiosk(request)).toMatchObject({ offer: null });
  await toCart(page);
  await page.getByTestId('cartbar').click();
  await expect(page.locator('.k-cart .more')).toBeVisible();
  expect(await body.innerHTML()).toBe(html);
  // and the order request carries nothing new
  let sent: Record<string, unknown> = {};
  page.on('request', (q) => {
    if (q.method() === 'POST' && new URL(q.url()).pathname === '/api/orders') sent = q.postDataJSON();
  });
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  await expect(page.getByTestId('at-counter')).toBeVisible();
  expect(Object.keys(sent).sort()).toEqual([
    'code',
    'expectTotal',
    'key',
    'lines',
    'name',
    'payMethod',
    'phone',
    'type',
  ]);
  expect(await lastOrder(request)).toMatchObject({ total: total(DOSA), savings: 0, discountCode: null });
});

test('the owner marks a code as the open offer; only one code can be it', async ({ page, request }) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), OWNER);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await page.getByTestId('tab-offers').click();
  const row = page.getByTestId('code-OPEN30');
  await expect(row).not.toContainText('On the kiosk');
  await row.locator('.open').click();
  const sw = page.getByTestId('dc-auto');
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('code-sheet')).toContainText('Show on the kiosk and apply by itself');
  await expect(page.getByTestId('code-sheet')).toContainText(
    'Customers see how much more to add, and it comes off without typing the code. Only one code at a time.',
  );
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('dc-save').click();
  await expect(row).toContainText('On the kiosk');
  await expect(page.getByTestId('code-note')).toHaveCount(0); // it took no other code's place
  expect((await kiosk(request)).offer).toEqual({ ...OFFER, maxDiscount: null });
  const events = await (await request.get('/api/admin/events', { headers: H })).json();
  expect(events[0]).toMatchObject({ kind: 'discount', subject: 'OPEN30' });
  expect(events[0].after).toContain('on the kiosk by itself');
  expect(events[0].before).not.toContain('on the kiosk by itself');

  // a second code made the offer: the owner is told the first one lost it
  await page.getByTestId('new-code').click();
  await page.getByTestId('dc-code').fill('SECOND');
  await page.getByTestId('dc-flat').click();
  await page.getByTestId('dc-value').fill('20');
  await page.getByTestId('dc-min').fill('300');
  await page.getByTestId('dc-auto').click();
  await page.getByTestId('dc-save').click();
  await expect(page.getByTestId('code-note')).toHaveText(
    'SECOND is now the offer on the kiosk. It was taken off OPEN30.',
  );
  await expect(page.getByTestId('code-SECOND')).toContainText('On the kiosk');
  await expect(row).not.toContainText('On the kiosk');
  expect((await codes(request)).filter((c) => c.auto).map((c) => c.code)).toEqual(['SECOND']);
  expect((await kiosk(request)).offer.code).toBe('SECOND');
  const later = await (await request.get('/api/admin/events', { headers: H })).json();
  expect(
    later
      .slice(0, 2)
      .map((e: { subject: string }) => e.subject)
      .sort(),
  ).toEqual(['OPEN30', 'SECOND']);

  // the list's own on/off switch leaves the offer where it is; a code switched off or ended is no offer
  expect(
    (await saveCode(request, { code: 'SECOND', kind: 'flat', value: 20, minOrder: 300, active: false })).code,
  ).toMatchObject({
    auto: true,
    active: false,
  });
  expect((await kiosk(request)).offer).toBeNull();
  await saveCode(request, { code: 'SECOND', kind: 'flat', value: 20, minOrder: 300, expiresOn: '2020-01-01' });
  expect((await kiosk(request)).offer).toBeNull();
  // back to the first one, by the API: it says whose place it took
  expect((await saveCode(request, { ...OFFER, auto: true })).tookFrom).toBe('SECOND');
  expect((await codes(request)).filter((c) => c.auto).map((c) => c.code)).toEqual(['OPEN30']);
  expect((await offers(request, { code: { ...OFFER, auto: 'yes' } })).status()).toBe(400);
  await offers(request, { remove: 'SECOND' });
  expect((await kiosk(request)).offer.code).toBe('OPEN30');
});

test('kiosk: the card says how much more, a tapped dish unlocks it, and the order is placed at the lower total', async ({
  page,
  request,
}) => {
  await toCart(page);
  // the menu's order bar says it in a line, and stays the size it was
  await expect(page.getByTestId('cartbar-offer')).toHaveText(`₹${250 - DOSA} more and ₹30 comes off`);
  // (its laid-out size: the bar rises into place, so its box on screen is still moving)
  expect(
    await page
      .getByTestId('cartbar')
      .evaluate((el: HTMLElement) => [el.offsetHeight, el.scrollWidth <= el.clientWidth]),
  ).toEqual([100, true]);
  await watchNudge(page);
  await page.getByTestId('cartbar').click();
  const trail = page.getByTestId('offer-trail');
  await expect(trail).toHaveAttribute('data-won', 'false');
  await expect(page.getByTestId('offer-amt')).toHaveText(`₹${250 - DOSA} more`);
  await expect(page.getByTestId('offer-txt')).toHaveText('and ₹30 comes off your bill');
  await expect(page.getByTestId('offer-coupon')).toHaveText('₹30OFF');
  await expect(page.getByTestId('offer-heading')).toHaveText('Add one, or a few, to get there');
  await expect(page.locator('.k-cart .more')).toHaveCount(0); // the card stands where "Anything else?" was
  await expect(page.getByTestId('discount-row')).toHaveCount(0);
  await expect(shownTotal(page)).toHaveText(`₹${total(DOSA)}`);
  // a row of dishes side by side: what the order is missing (a drink, a side…), as "Anything else?" would
  // offer. Two show whole, the third is cut off at the card's edge, and the row swipes to the rest.
  const picks = trail.locator('.ot-pick');
  await expect(picks).toHaveCount(9);
  const prices = (await picks.locator('small').allInnerTexts()).map((t) => Number(t.replace(/\D/g, '')));
  for (const p of prices.slice(0, 3)) expect(p).toBeGreaterThanOrEqual(250 - DOSA); // the first three each get there
  const row = trail.locator('.ot-picks');
  await expect(row).toHaveClass(/\bswipe\b/);
  // the row moves by itself once when it comes up, then settles back where it was
  const moved = await nudged(page);
  expect(moved.far).toBeGreaterThan(20);
  expect(moved.end).toBe(0);
  // at rest: two dishes whole, the third cut off at the card's edge
  expect(await row.evaluate((el) => el.scrollWidth > el.clientWidth + 100)).toBe(true);
  const edge = await row.evaluate((el) => el.getBoundingClientRect().right);
  const box = async (i: number) => (await picks.nth(i).boundingBox())!;
  expect((await box(1)).x + (await box(1)).width).toBeLessThanOrEqual(edge + 1); // two are whole
  expect((await box(2)).x).toBeLessThan(edge - 40); // the third shows its photo…
  expect((await box(2)).x + (await box(2)).width).toBeGreaterThan(edge); // …and is cut off
  // every card in the row is the height it was with three, names and prices on the same lines
  const shapes = await picks.evaluateAll((els) =>
    els.map((e) => [e.getBoundingClientRect().height, e.querySelector('small')!.getBoundingClientRect().top]),
  );
  expect(new Set(shapes.map((s) => Math.round(s[0]))).size).toBe(1);
  expect(Math.round(shapes[0][0])).toBeLessThanOrEqual(96);
  const lines = await picks.evaluateAll((els) =>
    els.map((e) => Math.round(e.querySelector('b')!.getBoundingClientRect().height / (19 * 1.15))),
  );
  expect(Math.max(...lines)).toBeLessThanOrEqual(2);
  // swiped to its end, the last dish is whole and can be tapped
  await row.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(picks.last()).toBeInViewport({ ratio: 1 });
  await row.evaluate((el) => el.scrollTo({ left: 0 }));
  const tops = await picks.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  expect(await trail.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

  // tap the cheapest: it joins the order, the coupon is stamped, the card turns green, and a popup
  // says the offer is on the bill: no tap or code needed, was and now
  await picks.first().click();
  const cheer = page.getByTestId('offer-cheer');
  await expect(cheer).toBeVisible();
  await expect(page.getByTestId('offer-cheer-head')).toContainText('₹30 off');
  await expect(page.getByTestId('offer-cheer-why')).toHaveText(
    'Your order is over ₹250, so it is already on your bill.',
  );
  await expect(page.getByTestId('offer-cheer-slip')).toContainText(`₹${total(DOSA + prices[0])}`);
  await expect(page.getByTestId('offer-cheer-slip')).toContainText(`₹${total(DOSA + prices[0] - 30)}`);
  await page.getByTestId('offer-cheer-ok').click();
  await expect(cheer).toHaveCount(0);
  await expect(trail).toHaveAttribute('data-won', 'true');
  await expect(page.getByTestId('cart-line')).toHaveCount(2);
  await expect(page.getByTestId('offer-amt')).toHaveText('₹30 off');
  await expect(page.getByTestId('offer-txt')).toHaveText('is off your bill. Nicely done.');
  await expect(trail.locator('.ot-pick')).toHaveCount(0); // the dish row folds away
  await expect(page.locator('.k-cart .more')).toContainText('Anything else?'); // and the usual row is back
  const pay = total(DOSA + prices[0] - 30);
  await expect(shownTotal(page)).toHaveText(`₹${pay}`);
  const off = page.getByTestId('discount-row');
  await expect(off).toContainText('Offer OPEN30');
  await expect(off).toContainText('−₹30.00');
  await expect(page.getByTestId('code-remove')).toHaveCount(0); // nothing to remove: nobody typed it
  await expect(page.locator('.ot-fly')).toHaveCount(0); // the flying photo is gone
  // taking the dish out again takes the offer with it
  await page.getByTestId('cart-line').nth(1).getByRole('button', { name: '−' }).click();
  await expect(trail).toHaveAttribute('data-won', 'false');
  await expect(shownTotal(page)).toHaveText(`₹${total(DOSA)}`);
  await trail.locator('.ot-pick').first().click();
  await expect(shownTotal(page)).toHaveText(`₹${pay}`);
  // reached again: said again, and this time it goes by itself
  await expect(cheer).toBeVisible();
  await expect(cheer).toHaveCount(0, { timeout: 10_000 });

  // pay: the same total on the pay screen, in the request, and on the order
  let sent: Record<string, unknown> = {};
  page.on('request', (q) => {
    if (q.method() === 'POST' && new URL(q.url()).pathname === '/api/orders') sent = q.postDataJSON();
  });
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await expect(page.locator('.k-pay .amount b')).toHaveText(`₹${pay}`);
  await page.getByTestId('pay-cash').click();
  const id = (await page.getByTestId('at-counter').getAttribute('data-order'))!;
  expect(sent).toMatchObject({ code: null, expectTotal: pay }); // no code is sent: the server knows the offer
  await counterPaid(page);
  await expect(page.getByTestId('token')).toBeVisible();
  const o = await (await request.get(`/api/orders/${id}`)).json();
  expect(o).toMatchObject({ total: pay, savings: 30, discountCode: 'OPEN30', subtotal: DOSA + prices[0] - 30 });
  // the phone bill shows the discount and the same total
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/r/${id}`);
  await expect(page.getByTestId('bill-discount')).toContainText('Discount (OPEN30)');
  await expect(page.getByTestId('bill-discount')).toContainText('30.00');
  await expect(page.getByTestId('bill-total')).toContainText(`${pay}.00`);
});

test('the row keeps still for someone who asked for less motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await toCart(page);
  await watchNudge(page);
  await page.getByTestId('cartbar').click();
  expect(await nudged(page)).toEqual({ far: 0, end: 0, done: true });
});

test('a dish tapped while the row is moving is the dish under the finger; the row moves once a visit', async ({
  page,
  request,
}) => {
  await saveCode(request, { ...OFFER, minOrder: 600, auto: true }); // far off: the card stays through the adds
  await toCart(page);
  await page.getByTestId('cartbar').click();
  const row = page.locator('.ot-picks');
  await expect.poll(() => row.evaluate((el) => el.scrollLeft), { intervals: [30] }).toBeGreaterThan(10);
  // a finger lands on the row: it stops where it is, and stays there while the finger is down
  await row.dispatchEvent('pointerdown');
  const at = await row.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width * 0.55, y: r.top + r.height / 2, left: el.scrollLeft };
  });
  expect(at.left).toBeGreaterThan(0);
  await page.waitForTimeout(250);
  expect(await row.evaluate((el) => el.scrollLeft)).toBe(at.left);
  const under = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('.ot-pick')?.getAttribute('data-testid') ?? '',
    at,
  );
  expect(under).toMatch(/^offer-pick-/);
  // the tap adds that dish, not its neighbour, once; then the row goes back to its start
  await page.mouse.click(at.x, at.y);
  await expect(page.getByTestId(under.replace('offer-pick-', 'offer-has-'))).toHaveText('1');
  await expect(page.getByTestId('cart-line')).toHaveCount(2);
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBe(0);
  // back to the menu and into the order again: the row has been seen, and keeps still
  await page.locator('.k-cart .back').click();
  await watchNudge(page);
  await page.getByTestId('cartbar').click();
  expect(await nudged(page)).toMatchObject({ far: 0, end: 0 });
  await saveCode(request, { ...OFFER, auto: true });
});

test('an order that never reaches the minimum pays full price', async ({ page, request }) => {
  await toCart(page);
  await page.getByTestId('cartbar').click();
  await expect(page.getByTestId('offer-trail')).toHaveAttribute('data-won', 'false');
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await expect(page.locator('.k-pay .amount b')).toHaveText(`₹${total(DOSA)}`);
  await page.getByTestId('pay-cash').click();
  await expect(page.getByTestId('at-counter')).toBeVisible();
  expect(await lastOrder(request)).toMatchObject({ total: total(DOSA), savings: 0, discountCode: null });
  // by the API too: one rupee under gets nothing, the minimum itself gets it
  const under = await (await place(request, { lines: [line('masala-dosa')] })).json();
  expect(under).toMatchObject({ savings: 0, discountCode: null });
  const over = await (await place(request, { lines: [line('masala-dosa'), line('masala-tea')] })).json();
  expect(over).toMatchObject({ savings: 30, discountCode: 'OPEN30' });
  expect(over.total).toBe(total(over.subtotal));
});

test('a typed code that takes more off wins and the card hides; one that takes less changes nothing', async ({
  page,
  request,
}) => {
  await saveCode(request, { code: 'BIG50', kind: 'flat', value: 50, minOrder: 250 });
  await saveCode(request, { code: 'SMALL5', kind: 'flat', value: 5, minOrder: 100 });
  await saveCode(request, { code: 'HUGE', kind: 'flat', value: 100, minOrder: 900 });
  await toCart(page);
  await page.getByTestId('cartbar').click();
  const trail = page.getByTestId('offer-trail');
  const tea = Number((await trail.locator('.ot-pick small').first().innerText()).replace(/\D/g, ''));
  await trail.locator('.ot-pick').first().click();
  await expect(trail).toHaveAttribute('data-won', 'true');
  const gross = DOSA + tea;
  // the code box is still there: a typed code may do better than the offer
  await page.getByTestId('code-input').fill('SMALL5');
  await page.getByTestId('code-apply').click();
  await expect(page.getByTestId('code-less')).toContainText('SMALL5 takes off less than the offer');
  await expect(page.getByTestId('discount-row')).toContainText('Offer OPEN30');
  await expect(shownTotal(page)).toHaveText(`₹${total(gross - 30)}`);
  await page.getByTestId('code-input').fill('BIG50');
  await page.getByTestId('code-apply').click();
  await expect(page.getByTestId('discount-row')).toContainText('Code BIG50');
  await expect(page.getByTestId('discount-row')).toContainText('−₹50.00'); // one or the other, never both
  await expect(page.getByTestId('code-remove')).toBeVisible();
  await expect(trail).toHaveCount(0);
  await expect(shownTotal(page)).toHaveText(`₹${total(gross - 50)}`);
  // removing it brings the offer back
  await page.getByTestId('code-remove').click();
  await expect(trail).toHaveAttribute('data-won', 'true');
  await expect(page.getByTestId('discount-row')).toContainText('Offer OPEN30');
  await page.getByTestId('code-input').fill('BIG50');
  await page.getByTestId('code-apply').click();
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  await expect(page.getByTestId('at-counter')).toBeVisible();
  expect(await lastOrder(request)).toMatchObject({ total: total(gross - 50), savings: 50, discountCode: 'BIG50' });

  // the server, asked directly, decides the same way
  const two = [line('masala-dosa'), line('masala-tea')];
  const with_ = async (code: string | null, lines = two) => place(request, { lines, code });
  expect(await (await with_('BIG50')).json()).toMatchObject({ savings: 50, discountCode: 'BIG50' });
  expect(await (await with_('SMALL5')).json()).toMatchObject({ savings: 30, discountCode: 'OPEN30' });
  expect(await (await with_('OPEN30')).json()).toMatchObject({ savings: 30, discountCode: 'OPEN30' }); // the offer's own code, typed
  // a typed code short of its minimum: fine when the offer came off instead, refused as before when nothing did
  expect(await (await with_('HUGE')).json()).toMatchObject({ savings: 30, discountCode: 'OPEN30' });
  const short = await with_('HUGE', [line('masala-dosa')]);
  expect(short.status()).toBe(409);
  expect((await short.json()).error).toContain('needs an order of ₹900 or more');
  expect((await with_('NOSUCH')).status()).toBe(409); // a code that does not exist is still refused
  expect((await with_('bad code!')).status()).toBe(400);
  for (const c of ['BIG50', 'SMALL5', 'HUGE']) await offers(request, { remove: c });
});

test('the offer is switched off, or on, between the cart and paying: nobody is charged a total they did not see', async ({
  page,
  request,
}) => {
  const two = [line('masala-dosa'), line('masala-tea')];
  const withOffer = (await (await place(request, { lines: two })).json()).total as number;
  await saveCode(request, { ...OFFER, auto: false });
  const without = (await (await place(request, { lines: two })).json()).total as number;
  expect(withOffer).toBeLessThan(without);
  // off since the cart: the kiosk's total is too low, and the server will not quietly charge more
  let r = await place(request, { lines: two, expectTotal: withOffer });
  expect(r.status()).toBe(409);
  expect((await r.json()).error).toContain(`the total is now ₹${without}`);
  // on since the cart: the kiosk's total is too high; it is not quietly charged less either
  await saveCode(request, { ...OFFER, auto: true });
  r = await place(request, { lines: two, expectTotal: without });
  expect(r.status()).toBe(409);
  expect((await r.json()).error).toContain(`the total is now ₹${withOffer}`);
  expect((await place(request, { lines: two, expectTotal: withOffer })).status()).toBe(201);
  // a retry of an order already placed gets that order back, whatever the offer has done since
  const key = `offer-retry-${Date.now()}`;
  const first = await (await place(request, { key, lines: two, expectTotal: withOffer })).json();
  await saveCode(request, { ...OFFER, auto: false });
  const again = await (await place(request, { key, lines: two, expectTotal: withOffer })).json();
  expect(again).toMatchObject({ id: first.id, total: withOffer, discountCode: 'OPEN30' });
  await saveCode(request, { ...OFFER, auto: true });

  // on the kiosk: at the pay screen with the offer's total, the owner switches it off
  await toCart(page);
  await page.getByTestId('item-masala-tea').click();
  await page.getByTestId('add-to-order').click();
  await page.getByTestId('cartbar').click();
  await expect(shownTotal(page)).toHaveText(`₹${withOffer}`);
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  const amount = page.locator('.k-pay .amount b');
  await expect(amount).toHaveText(`₹${withOffer}`);
  await saveCode(request, { ...OFFER, auto: false });
  // the pay screen learns of it by itself (or from the refused order) and shows the total it will charge
  await expect(amount).toHaveText(`₹${without}`, { timeout: 10_000 });
  await page.getByTestId('pay-cash').click();
  await expect(page.getByTestId('at-counter')).toBeVisible();
  expect(await lastOrder(request)).toMatchObject({ total: without, savings: 0, discountCode: null });
  await saveCode(request, { ...OFFER, auto: true });
});

test('the offer works with the code box switched off, and beside the stamp card', async ({ page, request }) => {
  await offers(request, { settings: { codes: false } });
  expect(await kiosk(request)).toMatchObject({ codes: false, stamps: true });
  expect((await kiosk(request)).offer.code).toBe('OPEN30');
  await toCart(page);
  await page.getByTestId('cartbar').click();
  await expect(page.getByTestId('code-input')).toHaveCount(0);
  await expect(page.getByTestId('stamp-ask')).toBeVisible(); // the stamp card is where it was
  const trail = page.getByTestId('offer-trail');
  await trail.locator('.ot-pick').first().click();
  await expect(trail).toHaveAttribute('data-won', 'true');
  await expect(page.getByTestId('discount-row')).toContainText('Offer OPEN30');
  await page.getByTestId('dine-in').click();
  await page.getByTestId('continue-to-pay').click();
  await page.getByTestId('pay-cash').click();
  await expect(page.getByTestId('at-counter')).toBeVisible();
  expect(await lastOrder(request)).toMatchObject({ savings: 30, discountCode: 'OPEN30' });
  // a typed code is still not taken while the box is off (the offer's own is harmless)
  expect((await place(request, { code: 'TYPED10' })).status()).toBe(409);
  await offers(request, { settings: { codes: true } });
});

test('a percentage offer with no minimum is simply applied: the card shows only its reached state', async ({
  page,
  request,
}) => {
  await saveCode(request, { code: 'TENPC', kind: 'percent', value: 10, maxDiscount: 40, auto: true });
  expect((await codes(request)).filter((c) => c.auto).map((c) => c.code)).toEqual(['TENPC']);
  await toCart(page);
  // nothing more to add: the first dish gets it, the popup says so on the menu, and so does the bar
  await expect(page.getByTestId('offer-cheer-why')).toHaveText('Today’s offer is already on your bill.');
  await page.getByTestId('offer-cheer-ok').click();
  await expect(page.getByTestId('cartbar-offer')).toHaveText('₹21 off is on your bill');
  await page.getByTestId('cartbar').click();
  const trail = page.getByTestId('offer-trail');
  await expect(trail).toHaveAttribute('data-won', 'true');
  await expect(page.getByTestId('offer-coupon')).toHaveText('10%OFF');
  await expect(page.getByTestId('offer-amt')).toHaveText('₹21 off'); // 10% of ₹209, to the rupee
  await expect(trail.locator('.ot-pick')).toHaveCount(0);
  await expect(page.locator('.k-cart .more')).toBeVisible();
  await expect(page.getByTestId('discount-row')).toContainText('Offer TENPC');
  await expect(shownTotal(page)).toHaveText(`₹${total(DOSA - 21)}`);
  // five dosas: the cap holds
  const big = await (await place(request, { lines: [line('masala-dosa', 5)] })).json();
  expect(big).toMatchObject({ savings: 40, discountCode: 'TENPC' });
  // a percentage offer with a minimum says the percent while short
  await saveCode(request, { code: 'TENPC', kind: 'percent', value: 10, minOrder: 300, auto: true });
  await toCart(page);
  await expect(page.getByTestId('cartbar-offer')).toHaveText(`₹${300 - DOSA} more and 10% comes off`);
  await page.getByTestId('cartbar').click();
  await expect(page.getByTestId('offer-txt')).toHaveText('and 10% comes off your bill');
  await expect(page.getByTestId('offer-amt')).toHaveText(`₹${300 - DOSA} more`);
});

test('a far-off offer: the same dishes stay put and go in more than once, the figure counting down', async ({
  page,
  request,
}) => {
  await saveCode(request, { ...OFFER, minOrder: 600, auto: true });
  await toCart(page);
  await page.getByTestId('cartbar').click();
  const trail = page.getByTestId('offer-trail');
  const picks = trail.locator('.ot-pick');
  await expect(page.getByTestId('offer-amt')).toHaveText(`₹${600 - DOSA} more`);
  await expect(page.locator('.k-cart .more')).toHaveCount(0); // one row of suggestions, not two
  const ids = async () => picks.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  const before = await ids();
  expect(before).toHaveLength(9);
  const first = before[0]!.replace('offer-pick-', '');
  const price = Number((await picks.first().locator('small').innerText()).replace(/\D/g, ''));
  expect(DOSA + 2 * price).toBeLessThan(600); // two of it is still short, so the card stays
  await picks.first().click();
  await expect(page.getByTestId('offer-amt')).toHaveText(`₹${600 - DOSA - price} more`);
  await expect(page.getByTestId(`offer-has-${first}`)).toHaveText('1');
  expect(await ids()).toEqual(before); // nothing shuffled under the finger
  await picks.first().click();
  await expect(page.getByTestId(`offer-has-${first}`)).toHaveText('2');
  await expect(page.getByTestId('offer-amt')).toHaveText(`₹${600 - DOSA - 2 * price} more`);
  await expect(page.getByTestId('cart-line')).toHaveCount(2); // one line, twice
  expect(await ids()).toEqual(before);
  await expect(trail).toHaveAttribute('data-won', 'false');
  await expect(shownTotal(page)).toHaveText(`₹${total(DOSA + 2 * price)}`);
  await saveCode(request, { ...OFFER, auto: true });
});

test('well short of the offer: a dish that gets there in one tap leads the row', async ({ page, request }) => {
  await saveCode(request, { ...OFFER, minOrder: 400, auto: true });
  await toCart(page);
  await page.getByTestId('cartbar').click();
  const trail = page.getByTestId('offer-trail');
  const short = 400 - DOSA;
  await expect(page.getByTestId('offer-amt')).toHaveText(`₹${short} more`);
  const prices = (await trail.locator('.ot-pick small').allInnerTexts()).map((t) => Number(t.replace(/\D/g, '')));
  expect(prices[0]).toBeGreaterThanOrEqual(short); // first: the one dish on this menu that does it alone
  expect(prices.slice(1).some((p) => p < short)).toBe(true); // then the usual drink and side
  await trail.locator('.ot-pick').first().click();
  await expect(page.getByTestId('offer-cheer')).toBeVisible();
  await page.getByTestId('offer-cheer-ok').click();
  await expect(trail).toHaveAttribute('data-won', 'true');
  await expect(shownTotal(page)).toHaveText(`₹${total(DOSA + prices[0] - 30)}`);
  await saveCode(request, { ...OFFER, auto: true });
});

test('a combo deal: never suggested, and an order with one gets no offer and no code', async ({ page, request }) => {
  const dishes = (data: object) => request.post('/api/admin/dishes', { data, headers: H });
  await offers(request, { settings: { codes: true } });
  await saveCode(request, { ...OFFER, auto: true });
  await saveCode(request, { code: 'TYPED10', kind: 'percent', value: 10 });
  const sec = (await (await dishes({ section: { name: 'Combo Deals' } })).json()).section as { id: string };
  const made = await dishes({
    dish: { cat: sec.id, name: 'Idli + Tea', desc: 'Together.', price: 400, groups: [], photo: null },
  });
  expect(made.ok(), await made.text()).toBe(true);
  const combo = (await made.json()).dish.id as string;
  expect((await dishes({ publish: combo })).ok()).toBe(true);
  try {
    // the server: well over the minimum, and nothing comes off; a typed code is refused in words
    const both = await (await place(request, { lines: [line('masala-dosa', 2), line(combo)] })).json();
    expect(both).toMatchObject({ savings: 0, discountCode: null, total: total(2 * DOSA + 400) });
    const coded = await place(request, { lines: [line('masala-dosa'), line(combo)], code: 'TYPED10' });
    expect(coded.status()).toBe(409);
    expect((await coded.json()).error).toContain('can’t be used with a combo deal');
    const check = await request.post('/api/discounts/check', {
      data: { code: 'TYPED10', lines: [line(combo)] },
      headers: { 'x-forwarded-for': '10.9.8.7' },
    });
    expect(check.status()).toBe(409);
    // the same dishes without the combo still get the offer
    expect(await (await place(request, { lines: [line('masala-dosa', 2)] })).json()).toMatchObject({ savings: 30 });

    // the kiosk: the dosa alone is offered things, never the combo
    await toCart(page);
    await expect(page.getByTestId('cartbar-offer')).toBeVisible();
    await page.getByTestId('cartbar').click();
    await expect(page.getByTestId('offer-trail')).toBeVisible();
    await expect(page.getByTestId(`offer-pick-${combo}`)).toHaveCount(0);
    await expect(page.getByTestId('combo-note')).toHaveCount(0);
    // add the combo: the offer's card and line go, a quiet line says why, the usual suggestions are back
    await page.locator('.k-cart .back').click();
    await page.getByTestId(`item-${combo}`).click();
    await page.getByTestId('add-to-order').click();
    await expect(page.getByTestId('cartbar-offer')).toHaveCount(0);
    await page.getByTestId('cartbar').click();
    await expect(page.getByTestId('offer-trail')).toHaveCount(0);
    await expect(page.getByTestId('combo-note')).toHaveText(
      'Offers and codes don’t apply to an order with a combo deal.',
    );
    await expect(page.getByTestId('discount-row')).toHaveCount(0);
    await expect(page.locator('.k-cart .more')).toContainText('Anything else?');
    await expect(page.getByTestId(`suggest-${combo}`)).toHaveCount(0);
    await expect(shownTotal(page)).toHaveText(`₹${total(DOSA + 400)}`);
    // a typed code is turned away with the reason
    await page.getByTestId('code-input').fill('TYPED10');
    await page.getByTestId('code-apply').click();
    await expect(page.getByTestId('code-error')).toContainText('combo deal');
    // and the order is placed at the full total
    await page.getByTestId('dine-in').click();
    await page.getByTestId('continue-to-pay').click();
    await page.getByTestId('pay-cash').click();
    await expect(page.getByTestId('at-counter')).toBeVisible();
    expect(await lastOrder(request)).toMatchObject({ total: total(DOSA + 400), savings: 0, discountCode: null });

    // the owner can say this section takes discounts after all, and take it back
    expect((await dishes({ dealSection: sec.id, on: false })).ok()).toBe(true);
    expect(await (await place(request, { lines: [line('masala-dosa'), line(combo)] })).json()).toMatchObject({
      savings: 30,
      discountCode: 'OPEN30',
    });
    for (const bad of [{ dealSection: sec.id }, { dealSection: sec.id, on: 'yes' }, { dealSection: 'dosa', on: true }])
      expect((await dishes(bad)).status(), JSON.stringify(bad)).toBe(400);
    expect((await dishes({ dealSection: 's-nosuch01', on: true })).status()).toBe(404);
    expect((await request.post('/api/admin/dishes', { data: { dealSection: sec.id, on: true } })).status()).toBe(401);
    expect((await dishes({ dealSection: sec.id, on: true })).ok()).toBe(true);
    expect(await (await place(request, { lines: [line('masala-dosa'), line(combo)] })).json()).toMatchObject({
      savings: 0,
    });
    // a new name does not change it: still no discounts as "Family Meals"
    expect((await dishes({ section: { id: sec.id, name: 'Family Meals' } })).ok()).toBe(true);
    expect(await (await place(request, { lines: [line('masala-dosa'), line(combo)] })).json()).toMatchObject({
      savings: 0,
    });
  } finally {
    await dishes({ removeSection: sec.id, withDishes: true });
  }
});

test('the owner sees how the codes did: uses, rupees given away, and the offer in a line', async ({
  page,
  request,
}) => {
  const st = (await (await request.get('/api/admin/offers', { headers: H })).json()).stats;
  expect(st.used).toBeGreaterThan(0);
  const open30 = st.codes.find((c: { code: string }) => c.code === 'OPEN30');
  expect(open30.uses).toBeGreaterThan(0);
  expect(open30.given).toBe(open30.uses * 30);
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), OWNER);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await page.getByTestId('tab-offers').click();
  const box = page.getByTestId('code-stats');
  await expect(box).toContainText(`of ${st.orders} orders`);
  await expect(box).toContainText('Given away');
  await expect(page.getByTestId('offer-line')).toContainText('OPEN30');
  // the minimum is the dishes before GST, said where the bills (which include GST) might mislead
  await expect(page.getByTestId('offer-min-note')).toContainText('minimum is counted the same way');
  await expect(page.getByTestId('code-OPEN30')).toContainText('when dishes reach');
  await expect(page.getByTestId('code-OPEN30')).toContainText('before GST');
  await expect(page.getByTestId('code-used-OPEN30')).toContainText(`Used ${open30.uses} time`);
  expect(
    await page.evaluate(() =>
      [document.documentElement, document.querySelector('.adm-page')].every(
        (el) => !el || el.scrollWidth <= el.clientWidth + 1,
      ),
    ),
  ).toBe(true);
});

test('afterwards: every code is taken away, and the kiosk has no offer', async ({ request }) => {
  for (const c of await codes(request)) await offers(request, { remove: c.code });
  expect(await codes(request)).toEqual([]);
  expect(await kiosk(request)).toMatchObject({ offer: null, codes: false });
});
