import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Owner app → Today → Store, and its Fridge page (docs/store.md). A server of its own (port 3112):
// the shelves start empty and the tests build on each other, in order.
const PIN = '246810';
const H = { 'x-staff-pin': PIN };

test.beforeAll(async ({ request }) => {
  const h = await (await request.get('/api/health')).json();
  if (h.store !== 'memory') throw new Error(`Refusing to run e2e against the ${h.store} store`);
});
test.describe.configure({ mode: 'serial' });

type Thing = {
  id: string;
  n: number | null;
  recent: { key: string; kind: string; qty: number; paid: number | null }[];
};
type View = {
  shelves: { id: string; done: boolean; things: Thing[]; tubs: { id: string; thing: string; qty: number }[] }[];
  setup: { store: boolean; fridge: boolean };
};
const view = async (r: APIRequestContext) => (await (await r.get('/api/admin/shelf', { headers: H })).json()) as View;
const thing = async (r: APIRequestContext, id: string) =>
  (await view(r)).shelves.flatMap((s) => s.things).find((t) => t.id === id)!;
const shelf = async (r: APIRequestContext, id: string) => (await view(r)).shelves.find((s) => s.id === id)!;

const owner = async (page: Page) => {
  await page.addInitScript((pin) => {
    localStorage.setItem('benne14.ownerPin', pin);
    localStorage.setItem('benne14.closingName', 'Papa');
  }, PIN);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin');
};
const open = async (page: Page) => {
  await page.getByTestId('today-store').click();
  await expect(page.getByTestId('store')).toBeVisible();
};
// the dial moves one mark per arrow key
const dial = async (page: Page, within: string, marks: number) => {
  const d = page.getByTestId(within).getByTestId('dial').first();
  await d.focus();
  for (let i = 0; i < Math.abs(marks); i++) await d.press(marks > 0 ? 'ArrowUp' : 'ArrowDown');
};

test('Today says to fill the store; a shelf is filled card by card', async ({ page, request }) => {
  await owner(page);
  await expect(page.getByTestId('today-store')).toContainText('Fill the store');
  await open(page);
  await expect(page.getByTestId('store-say')).toContainText("Let's fill the store.");
  await expect(page.getByTestId('store-say')).toContainText('Start with Packaging.');
  // no foot while the store is being filled
  await expect(page.getByTestId('store-foot')).toHaveCount(0);

  await page.getByTestId('shelf-packaging').getByRole('button', { name: 'Fill this shelf' }).click();
  const deck = page.getByTestId('deck');
  await expect(deck).toBeVisible();
  await expect(deck.locator('h5').last()).toHaveText('Bowls');
  // the ruler goes with the finger: dragged down, the figure grows and the bowls pile up before the
  // finger lifts; dragged back up, it is where it started
  const d = deck.getByTestId('dial').first();
  const was = Number(await d.getAttribute('aria-valuenow'));
  const pic = async () => d.locator('.dpic').innerHTML();
  const before = await pic();
  const b = (await d.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + 16 * 20, { steps: 20 });
  await expect(d).toHaveAttribute('aria-valuenow', String(was + 200));
  expect(await pic()).not.toBe(before);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 20 });
  await page.mouse.up();
  await expect(d).toHaveAttribute('aria-valuenow', String(was));
  expect(await pic()).toBe(before);
  // Bowls: 13 marks of 10 = 130, saved
  await dial(page, 'deck', 13);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(async () => (await thing(request, 'bowls')).n).toBe(130);
  // Water cups: not kept here
  await expect(deck.locator('h5').last()).toHaveText('Water cups');
  await page.getByRole('button', { name: "We don't keep this" }).click();
  // the rest at 10 each, then "Anything else?"
  for (const name of ['Paper plates', '50 ml tubs']) {
    await expect(deck.locator('h5').last()).toHaveText(name);
    await dial(page, 'deck', 1);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
  }
  await expect(deck.locator('h5').last()).toHaveText('Anything else?');
  await page.getByRole('button', { name: "That's all" }).click();
  await expect(deck).toBeHidden();

  await expect(page.getByTestId('shelf-packaging')).toContainText('Counted');
  await expect(page.getByTestId('thing-water-cups')).toHaveCount(0);
  await expect(page.getByTestId('store-say')).toContainText('1 of 5 shelves.');
  await expect(page.getByTestId('store-say')).toContainText('Next: Cutlery and bags.');
  expect((await shelf(request, 'packaging')).done).toBe(true);
});

test('a thing opens as a card: fix the figure, see the dated entries, take a wrong one back', async ({
  page,
  request,
}) => {
  await owner(page);
  await open(page);
  await page.getByTestId('thing-bowls').click();
  const card = page.getByTestId('card');
  await expect(card.locator('h3')).toHaveText('Bowls');
  await expect(card.getByTestId('hero')).toContainText('130');
  await expect(card.getByTestId('entry').first()).toContainText(/Counted 130 · \w{3} \d{1,2} \w{3} · Papa/);
  // two marks down: 110, saved as a new count
  await dial(page, 'card', -2);
  await expect.poll(async () => (await thing(request, 'bowls')).n).toBe(110);
  await expect(card.getByTestId('entry')).toHaveCount(2);
  await expect(card.getByTestId('entry').first()).toContainText('Counted 110');
  // the newest was wrong: swipe it left, and it is taken back once the Undo is gone
  const row = card.getByTestId('entry').first();
  const b = (await row.boundingBox())!;
  await page.mouse.move(b.x + b.width - 20, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 140, b.y + b.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole('status')).toContainText('Entry removed');
  await expect(card.getByTestId('entry')).toHaveCount(1);
  await expect.poll(async () => (await thing(request, 'bowls')).n, { timeout: 10_000 }).toBe(130);
});

test('Bought more adds to the shelf, with what was paid', async ({ page, request }) => {
  await owner(page);
  await open(page);
  await page.getByTestId('thing-paper-plates').click();
  await page.getByTestId('card').getByRole('button', { name: 'Bought more' }).click();
  const got = page.getByTestId('got');
  await expect(got.locator('h4')).toHaveText('Paper plates');
  await got.getByRole('button', { name: /How many came/ }).click();
  await dial(page, 'got', 5);
  await got.getByRole('button', { name: /Paid, if you know/ }).click();
  await dial(page, 'got', 30);
  await got.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toContainText('Paper plates');
  await expect
    .poll(async () => (await thing(request, 'paper-plates')).recent[0])
    .toMatchObject({
      kind: 'bought',
      paid: 300,
    });
});

test('a thing of our own goes on a shelf', async ({ page }) => {
  await owner(page);
  await open(page);
  await page.getByTestId('add-packaging').click();
  const add = page.getByTestId('addthing');
  await expect(add.locator('h4')).toHaveText('Add a thing');
  await add.getByPlaceholder('Name, like Steel spoons').fill('Steel spoons');
  await add.getByRole('button', { name: 'Add to the shelf' }).click();
  await expect(page.getByTestId('shelf-packaging')).toContainText('Steel spoons');
});

test('the fridge: a shelf is set up tub by tub, and a tub is emptied or refilled', async ({ page, request }) => {
  await owner(page);
  await open(page);
  await page.getByRole('tab', { name: 'Fridge' }).click();
  await expect(page.getByTestId('fridge-say')).toContainText('Now the fridge.');
  await page.getByTestId('shelf-batter').getByRole('button', { name: 'Fill this shelf' }).click();
  const deck = page.getByTestId('deck');
  await expect(deck.locator('h5').last()).toHaveText('Day tapes');
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(deck.locator('h5').last()).toHaveText('Batter');
  await deck.getByRole('button', { name: 'Add a tub' }).click();
  const made = page.getByTestId('made');
  await expect(made.locator('h4')).toHaveText('Made');
  await dial(page, 'made', 2);
  await made.getByRole('button', { name: 'Put in the fridge' }).click();
  await expect(deck.getByText('1 in. Any more tubs on this shelf?')).toBeVisible();
  await page.getByRole('button', { name: "That's all" }).click();
  await expect(deck).toBeHidden();

  const tubs = (await shelf(request, 'batter')).tubs;
  expect(tubs).toHaveLength(1);
  const tub = page.getByTestId(`tub-${tubs[0].id}`);
  await expect(tub).toContainText('made today');
  // refill: the old tub goes, a new one of tonight comes
  await tub.click();
  await page.getByTestId('tub').getByRole('button', { name: 'Refill' }).click();
  await page.getByTestId('made').getByRole('button', { name: 'Refill' }).click();
  await expect.poll(async () => (await shelf(request, 'batter')).tubs.map((u) => u.id)).not.toContain(tubs[0].id);
  const now = (await shelf(request, 'batter')).tubs;
  expect(now).toHaveLength(1);
  // empty it
  await page.getByTestId(`tub-${now[0].id}`).click();
  await page.getByTestId('tub').getByRole('button', { name: 'Empty' }).click();
  await expect(page.getByRole('status')).toContainText('emptied');
  await expect.poll(async () => (await shelf(request, 'batter')).tubs).toHaveLength(0);
});
