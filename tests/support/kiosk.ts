// The kiosk waits at "Pay by card / Pay cash" until the owner confirms the money. This is the owner
// app's "Paid" for the order that kiosk is waiting on, so a test can carry on to the order number.
// Only the owner PIN may do it; on the test servers without an owner PIN the staff PIN is the owner's.
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export async function counterPaid(page: Page) {
  const wait = page.getByTestId('at-counter');
  await expect(wait).toBeVisible();
  const id = await wait.getAttribute('data-order');
  await ownerPaid(page.request, id!);
}

export async function ownerPaid(request: APIRequestContext, id: string) {
  const say = (pin: string) =>
    request.post(`/api/orders/${id}/status`, { data: { to: 'new' }, headers: { 'x-staff-pin': pin } });
  let r = await say('2468');
  if (r.status() === 403) r = await say('246810');
  expect(r.ok()).toBe(true);
}
