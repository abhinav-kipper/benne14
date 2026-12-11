import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// System → Kiosk in the owner app: a day of kiosk visits, drawn (lib/visitroad.ts, lib/visitview.ts).
// The visits are sent the way the kiosk sends them; what the kiosk itself writes is in visits.spec.ts.
const PIN = '246810';
const H = { 'x-staff-pin': PIN };

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});
test.describe.configure({ mode: 'serial' });

const owner = async (page: Page) => {
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
};
const tag = `${Date.now()}`;
// Amounts no other visit on this server has, so this test's two rows can be told from any other's
// (admin.spec.ts opens the real kiosk on the same server, and a rerun leaves earlier visits behind).
const PAID = 2000 + (Date.now() % 7000);
const LEFT = 10_000 + (Date.now() % 7000);
const inr = (n: number) => '₹' + n.toLocaleString('en-IN');
const ago = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString();
// An order paid at the counter: the visit that placed it is a paid visit.
async function paidOrder(r: APIRequestContext) {
  const made = await r.post('/api/orders', {
    data: {
      key: `kio-${tag}`,
      type: 'takeaway',
      name: null,
      payMethod: 'cash',
      lines: [{ itemId: 'masala-tea', qty: 1, choices: {}, notes: [] }],
    },
  });
  const { id } = await made.json();
  expect((await r.post(`/api/orders/${id}/status`, { data: { to: 'new' }, headers: H })).ok()).toBe(true);
  return id as string;
}

test('the Kiosk page: the day in numbers, every visit as a line, and one visit step by step', async ({
  page,
  request,
}) => {
  const before = (await (await request.get('/api/admin/visits', { headers: H })).json()).road;
  const order = await paidOrder(request);
  const sent = await request.post('/api/visit', {
    data: {
      visits: [
        {
          // paid, after leaving a first QR for another way to pay
          id: `${tag}-paid`,
          startedAt: ago(3),
          secs: 99,
          end: 'idle', // the kiosk's own word is not what makes it paid
          orders: [order],
          total: PAID,
          items: 2,
          steps: [
            { t: 0, k: 'screen', v: 'menu' },
            { t: 20, k: 'add', v: 'menu' },
            { t: 25, k: 'add', v: 'menu' },
            { t: 40, k: 'screen', v: 'cart' },
            { t: 41, k: 'row', v: 'more' },
            { t: 50, k: 'swipe', v: 'more' },
            { t: 60, k: 'screen', v: 'pay' },
            { t: 64, k: 'method', v: 'upi' },
            { t: 65, k: 'screen', v: 'upi' },
            { t: 66, k: 'qr', v: 1100 },
            { t: 74, k: 'leave', v: 'other' },
            { t: 74, k: 'screen', v: 'pay' },
            { t: 78, k: 'method', v: 'cash' },
            { t: 79, k: 'screen', v: 'counter' },
            { t: 95, k: 'screen', v: 'done' },
          ],
        },
        {
          // left at the order, with food in it
          id: `${tag}-left`,
          startedAt: ago(2),
          secs: 70,
          end: 'idle',
          orders: [],
          total: LEFT,
          items: 3,
          steps: [
            { t: 0, k: 'screen', v: 'menu' },
            { t: 30, k: 'add', v: 'menu' },
            { t: 45, k: 'screen', v: 'cart' },
          ],
        },
        // cut short by a reload: kept, but not counted as a visit
        { id: `${tag}-cut`, startedAt: ago(1), secs: 5, end: 'reload', orders: [], total: 0, items: 0, steps: [] },
      ],
    },
  });
  expect(await sent.json()).toEqual({ ok: true, kept: 3 });

  // the route: owner PIN only, and it names the paid orders
  // (a request with no PIN counts towards the wrong-PIN lock, so it comes from an address of its own:
  // this server is shared with admin.spec.ts, whose own no-PIN checks sit just under the limit)
  const noPin = await request.get('/api/admin/visits?days=7', { headers: { 'x-forwarded-for': '203.0.113.77' } });
  expect(noPin.status()).toBe(401);
  const week = await (await request.get('/api/admin/visits?days=7', { headers: H })).json();
  expect(week.days).toBe(7);
  expect(week.paid).toContain(order);
  expect(week.road.visits).toBeGreaterThanOrEqual(before.visits + 2);
  // a made-up number of days is one day, never an error
  expect((await (await request.get('/api/admin/visits?days=9999', { headers: H })).json()).days).toBe(1);

  await owner(page);
  await page.getByTestId('sysline').click();
  await page.getByTestId('open-kiosk').click();
  const kio = page.getByTestId('kiosk-page');
  // the day's figures are the route's own (other tests' visits land here too, so no fixed numbers)
  const [paidN, allN] = ((await kio.getByTestId('kio-paid').textContent()) ?? '').split(' of ').map(Number);
  expect(paidN).toBeGreaterThanOrEqual(before.got.paid + 1);
  expect(allN).toBeGreaterThanOrEqual(before.visits + 2);
  await expect(kio.getByTestId('kio-stop-start')).toHaveText(String(allN));
  await expect(kio.getByTestId('kio-stop-paid')).toHaveText(String(paidN));
  await expect(kio.getByTestId('kio-hero')).toContainText('of food was in the orders that walked away');
  await expect(kio.getByTestId('kio-qr')).toContainText('usual wait');
  await expect(kio.getByTestId('kio-row-menu')).toContainText('Anything else?');

  // each visit is a line; the reload is not listed
  const more = kio.getByRole('button', { name: /^Show all/ });
  if (await more.count()) await more.click();
  const rows = kio.getByTestId('kio-visit');
  await expect(rows.filter({ hasText: `Left at the order · ${inr(LEFT)}` })).toHaveCount(1);
  await expect(rows.filter({ hasText: 'Cut short' })).toHaveCount(0);
  await expect(kio).toContainText('cut short when the kiosk reloaded');
  const paid = rows.filter({ hasText: `Paid ${inr(PAID)}` });
  await expect(paid).toHaveCount(1);

  // one visit, tapped: its steps in words, the cancelled QR among them
  await paid.click();
  const sheet = page.getByTestId('kio-sheet');
  await expect(sheet).toContainText('Added 2 dishes');
  await expect(sheet).toContainText('QR shown');
  await expect(sheet).toContainText('after 1.1 s');
  await expect(sheet.locator('li.bad')).toHaveText(/Tapped "Other ways to pay"/);
  await expect(sheet).toContainText('Chose cash');
  await expect(sheet.locator('li.paid')).toContainText(`Paid ${inr(PAID)}`);
  // Android's Back closes the sheet, then the page, and lands on System
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(kio).toBeVisible();

  // seven days holds at least today
  await kio.getByTestId('kio-days-7').click();
  await expect(kio.getByTestId('kio-days-7')).toHaveAttribute('aria-pressed', 'true');
  await expect(kio.getByTestId('kio-paid')).toBeVisible(); // read at once, not at the next minute
  await page.goBack();
  await expect(page.getByTestId('system')).toBeVisible();
});

test('the Kiosk page says so when the visits cannot be read, and recovers', async ({ page }) => {
  await owner(page);
  await page.getByTestId('sysline').click();
  let down = true;
  await page.route('**/api/admin/visits*', (r) => (down ? r.abort() : r.continue()));
  await page.getByTestId('open-kiosk').click();
  await expect(page.getByTestId('kiosk-page')).toContainText('Could not load');
  down = false;
  await expect(page.getByTestId('kio-hero')).toBeVisible({ timeout: 90_000 });
});
