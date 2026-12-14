import { expect, test, type APIRequestContext } from '@playwright/test';
import { ownerPaid } from '../support/kiosk';

// Offers → Say thank you: a code made from the sheet, the words edited, and one tap per customer
// opening WhatsApp on their chat with the words typed (lib/thanks.ts, app/admin/screens/Thanks.tsx).
const PIN = '246810';
test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});

let k = 0;
const fresh = () => `96${String(Date.now()).slice(-6)}${String(10 + k++).slice(-2)}`;
const paidWith = async (r: APIRequestContext, phone: string, name: string | null) => {
  const res = await r.post('/api/orders', {
    data: {
      key: `thanks-${Date.now()}-${k++}`,
      type: 'takeaway',
      name,
      phone,
      payMethod: 'cash',
      lines: [{ itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] }],
    },
  });
  expect(res.ok()).toBe(true);
  await ownerPaid(r, (await res.json()).id);
};

test('the owner thanks customers on WhatsApp one tap each, with a code made right there', async ({ page, request }) => {
  const meena = fresh();
  const nameless = fresh();
  await paidWith(request, meena, 'meena sharma');
  await paidWith(request, nameless, null);
  await page.context().route('https://wa.me/**', (r) => r.fulfill({ contentType: 'text/html', body: 'WhatsApp' }));
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await page.getByTestId('tab-offers').click();

  // no WhatsApp switches any more: the account is not set up
  await expect(page.getByTestId('wa-card')).toHaveCount(0);
  // the green buttons live only in the thank-you sheet, not on the Customers list
  await page.getByTestId('customers-open').click();
  await expect(page.getByTestId('customer').first()).toBeVisible();
  await expect(page.getByTestId('customer').locator('.ty-wa')).toHaveCount(0);

  await page.getByTestId('thanks-open').click();
  const sheet = page.getByTestId('thanks-sheet');
  await expect(sheet).toBeVisible();

  // a code made from the sheet comes filled in: 10% for a week, not on the kiosk; it is then the one sent
  await sheet.getByTestId('thanks-new-code').click();
  const code = (await page.getByTestId('dc-code').inputValue()).trim();
  expect(code).toMatch(/^THANKYOU\d*$/);
  await expect(page.getByTestId('dc-value')).toHaveValue('10');
  await expect(page.getByTestId('dc-exp')).not.toHaveValue('');
  await page.getByTestId('dc-save').click();
  await expect(page.getByTestId('code-sheet')).toHaveCount(0);
  await expect(sheet.getByTestId(`thanks-code-${code}`)).toHaveAttribute('aria-checked', 'true');
  const words = sheet.getByTestId('thanks-text');
  await expect(words).toHaveValue(new RegExp(`10% off your next visit: just type ${code} at the kiosk`));

  // the owner's own words; each customer gets their own name in front
  await words.fill(`Thank you so much for coming! Use ${code} for a treat next time.`);
  const btn = sheet.getByTestId(`wa-${meena}`);
  const href = (await btn.getAttribute('href'))!;
  expect(href.startsWith(`https://wa.me/91${meena}?text=`)).toBe(true);
  expect(decodeURIComponent(href.split('?text=')[1])).toBe(
    `Hi Meena,\nThank you so much for coming! Use ${code} for a treat next time.`,
  );
  const other = decodeURIComponent(
    (await sheet.getByTestId(`wa-${nameless}`).getAttribute('href'))!.split('?text=')[1],
  );
  expect(other.startsWith('Hi there,\n')).toBe(true);

  // a tap opens WhatsApp; coming back, the sheet asks whether it went, and only "Sent" ticks
  const total = Number((await sheet.getByTestId('thanks-progress').textContent())!.match(/of (\d+)/)![1]);
  const open = async (phone: string) => {
    const [chat] = await Promise.all([page.waitForEvent('popup'), sheet.getByTestId(`wa-${phone}`).click()]);
    await chat.waitForURL(new RegExp(`wa\\.me/91${phone}`));
    await chat.close();
  };
  await open(nameless);
  await expect(sheet.getByTestId('thanks-ask')).toContainText('Did the message to');
  await sheet.getByTestId('thanks-notyet').click();
  await expect(sheet.getByTestId('thanks-ask')).toHaveCount(0);
  await expect(sheet.getByTestId(`wa-${nameless}`)).not.toHaveClass(/sent/);
  await expect(sheet.getByTestId('thanks-progress')).toContainText(`0 of ${total} sent`);

  await open(meena);
  await expect(sheet.getByTestId('thanks-ask')).toContainText('Did the message to meena sharma go?');
  await sheet.getByTestId('thanks-sent').click();
  await expect(btn).toHaveClass(/sent/);
  await expect(sheet.getByTestId('thanks-progress')).toContainText(`1 of ${total} sent`);
  await expect(sheet.getByTestId('thanks-row').filter({ hasText: 'meena sharma' })).toContainText(/Sent \d+ \w+/);

  // every change can be taken back: Undo, and a tap on a tick takes it off
  await sheet.getByTestId('thanks-undo').click();
  await expect(btn).not.toHaveClass(/sent/);
  await open(meena);
  await sheet.getByTestId('thanks-sent').click();
  await expect(btn).toHaveClass(/sent/);
  await btn.click(); // the tick: no WhatsApp this time
  await expect(btn).not.toHaveClass(/sent/);
  await expect(sheet.getByTestId('thanks-undone')).toContainText('Tick taken off');
  await sheet.getByTestId('thanks-undo').click();
  await expect(btn).toHaveClass(/sent/);

  await page.reload();
  await page.getByTestId('tab-offers').click();
  await expect(page.getByTestId('thanks-open')).toContainText(`1 of ${total} sent`);
  await page.getByTestId('thanks-open').click();
  await expect(page.getByTestId(`wa-${meena}`)).toHaveClass(/sent/);
  await expect(page.getByTestId('thanks-text')).toHaveValue(/Thank you so much for coming!/);

  // the suggested words come back with one tap; "Start again" asks, then takes every tick off
  await page.getByTestId('thanks-reset').click();
  await expect(page.getByTestId('thanks-text')).toHaveValue(/^Thank you for coming to Benne 14!/);
  await page.getByTestId('thanks-start-again').click();
  await expect(page.getByTestId('thanks-wipe')).toContainText('Take the 1 tick off?');
  await page.getByTestId('thanks-clear').click();
  await expect(page.getByTestId(`wa-${meena}`)).not.toHaveClass(/sent/);
  await expect(page.getByTestId('thanks-start-again')).toHaveCount(0);
  await page.getByTestId('thanks-undo').click();
  await expect(page.getByTestId(`wa-${meena}`)).toHaveClass(/sent/);

  // "just a thank you": no code in the words
  await page.getByTestId('thanks-code-none').click();
  await expect(page.getByTestId('thanks-text')).not.toHaveValue(/kiosk/);
});

test('with the kiosk’s code box off, the sheet says the code cannot be typed', async ({ page, request }) => {
  await paidWith(request, fresh(), 'Ravi');
  // only this page is told the box is off: the shared test server keeps its switches
  await page.route('**/api/admin/offers', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const res = await r.fetch();
    const body = await res.json();
    await r.fulfill({ response: res, json: { ...body, settings: { ...body.settings, codes: false } } });
  });
  await page.addInitScript((pin) => localStorage.setItem('benne14.ownerPin', pin), PIN);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
  await page.getByTestId('tab-offers').click();
  await page.getByTestId('thanks-open').click();
  await page.getByTestId('thanks-new-code').click();
  await page.getByTestId('dc-save').click();
  await expect(page.getByTestId('thanks-codebox')).toContainText('code box is off');
  await page.getByTestId('thanks-code-none').click();
  await expect(page.getByTestId('thanks-codebox')).toHaveCount(0);
});
