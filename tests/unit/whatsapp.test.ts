import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlaceOrderInput } from '@/lib/orders';
import { priceOrder } from '@/lib/pricing';
import { MemoryStore } from '@/lib/store/memory';
import { isNote } from '@/lib/system';
import { systemReport } from '@/lib/watch';
import {
  billMessage,
  greetName,
  offersTickSince,
  payload,
  reviewMessage,
  sweep,
  verdict,
  waOnKiosk,
  waReady,
  waTally,
  WA_KEEP_MS,
  type WaRow,
  type WaSettings,
} from '@/lib/whatsapp';

const ON: WaSettings = { bill: true, review: true, since: '2026-12-04' };
const priced = priceOrder([{ itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] }]);
let n = 0;
const input = (name: string | null = 'Rahul'): PlaceOrderInput => ({
  key: `wa-test-${n++}`,
  type: 'dine_in',
  customerName: name,
  payMethod: 'cash',
  priced,
});

describe('the words of a WhatsApp message', () => {
  it('greets by a first name only when there is one worth using', () => {
    expect(greetName('Rahul')).toBe('Rahul');
    expect(greetName('  rahul   sharma ')).toBe('rahul');
    expect(greetName('R')).toBeNull();
    expect(greetName('')).toBeNull();
    expect(greetName(null)).toBeNull();
    expect(greetName('12345')).toBeNull();
    expect(greetName('--')).toBeNull();
    expect(greetName('Anu\n\nFREE')).toBe('Anu'); // nothing after a line break gets in
  });

  it('the bill says the order number, what was paid and how, and links to the phone bill', () => {
    const o = {
      id: 'abc-123',
      token: '31',
      total: 380,
      payMethod: 'upi' as const,
      itemCount: 3,
      type: 'takeaway' as const,
      customerName: 'Rahul',
    };
    expect(billMessage(o)).toEqual({
      template: 'benne14_bill_named',
      body: ['31', 'Rahul', '380', 'UPI', '3 items · Takeaway', '31'],
      button: 'abc-123',
    });
    expect(billMessage({ ...o, customerName: null, itemCount: 1, type: 'dine_in', payMethod: 'cash' })).toEqual({
      template: 'benne14_bill',
      body: ['31', '380', 'cash', '1 item · Dine in', '31'],
      button: 'abc-123',
    });
  });

  it('the review request varies only by the name', () => {
    expect(reviewMessage({ customerName: 'Rahul' })).toEqual({ template: 'benne14_review_named', body: ['Rahul'] });
    expect(reviewMessage({ customerName: null })).toEqual({ template: 'benne14_review', body: [] });
  });

  it('is sent to the Indian number as a template in English', () => {
    expect(payload('9876543210', { template: 't', body: ['a'], button: 'x' })).toEqual({
      messaging_product: 'whatsapp',
      to: '919876543210',
      type: 'template',
      template: {
        name: 't',
        language: { code: 'en' },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: 'a' }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: 'x' }] },
        ],
      },
    });
    expect(payload('9876543210', { template: 't', body: [] }).template).toEqual({
      name: 't',
      language: { code: 'en' },
    });
  });
});

describe('when a queued message goes', () => {
  const now = Date.parse('2026-12-04T10:00:00Z');
  const row = (kind: WaRow['kind'], minsAgo = 1) => ({ kind, at: new Date(now - minsAgo * 60_000).toISOString() });
  const order = (status: string, minsSince = 0, extra: object = {}) =>
    ({
      status,
      refundedAt: null,
      updatedAt: new Date(now - minsSince * 60_000).toISOString(),
      type: 'dine_in',
      ...extra,
    }) as Parameters<typeof verdict>[1];

  it('the bill waits for the money, and goes for any paid order', () => {
    expect(verdict(row('bill'), order('pending_payment'), ON, now)).toBe('wait');
    expect(verdict(row('bill'), order('awaiting_cash'), ON, now)).toBe('wait');
    for (const s of ['new', 'cooking', 'ready', 'handed_over'])
      expect(verdict(row('bill'), order(s), ON, now)).toBe('send');
  });

  it('nothing goes for an order that was cancelled, refunded, lost, a test, or too old, or with the switch off', () => {
    expect(verdict(row('bill'), order('cancelled'), ON, now)).toBe('skip');
    expect(verdict(row('bill'), order('new', 0, { refundedAt: 'x' }), ON, now)).toBe('skip');
    expect(verdict(row('bill'), null, ON, now)).toBe('skip');
    expect(verdict(row('bill'), order('new', 0, { test: true }), ON, now)).toBe('skip');
    expect(verdict(row('bill', WA_KEEP_MS / 60_000 + 1), order('new'), ON, now)).toBe('skip');
    expect(verdict(row('bill'), order('new'), { ...ON, bill: false }, now)).toBe('skip');
    expect(verdict(row('review'), order('handed_over', 60), { ...ON, review: false }, now)).toBe('skip');
    expect(verdict(row('review'), order('handed_over', 60), { ...ON, bill: false }, now)).toBe('skip');
    expect(verdict(row('review'), order('handed_over', 60, { refundedAt: 'x' }), ON, now)).toBe('skip');
  });

  it('the review request waits for the hand-over, then 30 minutes for dine-in and 45 for takeaway', () => {
    expect(verdict(row('review'), order('ready', 60), ON, now)).toBe('wait');
    expect(verdict(row('review'), order('handed_over', 29), ON, now)).toBe('wait');
    expect(verdict(row('review'), order('handed_over', 30), ON, now)).toBe('send');
    expect(verdict(row('review'), order('handed_over', 44, { type: 'takeaway' }), ON, now)).toBe('wait');
    expect(verdict(row('review'), order('handed_over', 45, { type: 'takeaway' }), ON, now)).toBe('send');
  });
});

describe('the switches', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('the kiosk is told "bill" only with the keys set, the switch on and the stamp card off', () => {
    expect(waOnKiosk(ON, false)).toEqual({ bill: false, review: false }); // no keys
    vi.stubEnv('WHATSAPP_TOKEN', 't');
    vi.stubEnv('WHATSAPP_PHONE_ID', '1');
    expect(waOnKiosk(ON, false)).toEqual({ bill: true, review: true });
    expect(waOnKiosk({ ...ON, review: false }, false)).toEqual({ bill: true, review: false });
    expect(waOnKiosk({ ...ON, bill: false }, false)).toEqual({ bill: false, review: false });
    expect(waOnKiosk(ON, true)).toEqual({ bill: false, review: false }); // the stamp card has the box
  });

  it('a number needs its own tick for offers from the first day the box stopped saying "offers"', () => {
    expect(offersTickSince(null, null)).toBeNull();
    expect(offersTickSince('2026-12-10', null)).toBe('2026-12-10');
    expect(offersTickSince(null, '2026-12-04')).toBe('2026-12-04');
    expect(offersTickSince('2026-12-10', '2026-12-04')).toBe('2026-12-04');
    expect(offersTickSince('2026-12-01', '2026-12-04')).toBe('2026-12-01');
  });
});

describe('where WhatsApp can run', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('needs both keys, and never runs on a preview (previews share the shop’s database)', () => {
    vi.stubEnv('WHATSAPP_TOKEN', 't');
    vi.stubEnv('WHATSAPP_PHONE_ID', '');
    expect(waReady()).toBe(false);
    vi.stubEnv('WHATSAPP_PHONE_ID', '1');
    expect(waReady()).toBe(true);
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(waReady()).toBe(false);
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(waReady()).toBe(true);
  });
});

describe('sending what is due', () => {
  let s: MemoryStore;
  let sent: { to: string; template: { name: string } }[];
  let refuse: boolean;
  beforeEach(async () => {
    s = new MemoryStore();
    await s.saveWa(ON, []);
    sent = [];
    refuse = false;
    vi.stubEnv('WHATSAPP_TOKEN', 't');
    vi.stubEnv('WHATSAPP_PHONE_ID', '1');
    vi.stubEnv('WA_REVIEW_MIN', '0');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        if (refuse)
          return new Response(JSON.stringify({ error: { message: 'Template name does not exist' } }), { status: 400 });
        sent.push(JSON.parse(init.body));
        return new Response('{}', { status: 200 });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const names = () => sent.map((m) => `${m.template.name} → ${m.to}`);

  it('the bill once paid, the review request once handed over, and each only once', async () => {
    const o = await s.placeOrder(input());
    await s.waQueue(o.id, 'bill', '9876543210');
    expect(await sweep(s)).toEqual({ sent: 0, failed: 0 }); // not paid yet
    await s.setStatus(o.id, 'new');
    expect(await sweep(s)).toEqual({ sent: 1, failed: 0 });
    expect(names()).toEqual(['benne14_bill_named → 919876543210']);
    expect(await sweep(s)).toEqual({ sent: 0, failed: 0 }); // still cooking: no review yet
    await s.setStatus(o.id, 'cooking');
    await s.setStatus(o.id, 'ready');
    await s.setStatus(o.id, 'handed_over');
    expect(await sweep(s)).toEqual({ sent: 1, failed: 0 });
    expect(await sweep(s)).toEqual({ sent: 0, failed: 0 });
    expect(names()).toEqual(['benne14_bill_named → 919876543210', 'benne14_review_named → 919876543210']);
  });

  it('a number is asked for a review once, however often it orders', async () => {
    for (let i = 0; i < 2; i++) {
      const o = await s.placeOrder(input(null));
      await s.waQueue(o.id, 'bill', '9876543210');
      await s.setStatus(o.id, 'new');
      await sweep(s);
      await s.setStatus(o.id, 'cooking');
      await s.setStatus(o.id, 'ready');
      await s.setStatus(o.id, 'handed_over');
      await sweep(s);
    }
    expect(names()).toEqual([
      'benne14_bill → 919876543210',
      'benne14_review → 919876543210',
      'benne14_bill → 919876543210',
    ]);
  });

  it('two servers sweeping at the same moment send one message', async () => {
    const o = await s.placeOrder(input());
    await s.waQueue(o.id, 'bill', '9876543210');
    await s.setStatus(o.id, 'new');
    const both = await Promise.all([sweep(s), sweep(s)]);
    expect(both.reduce((a, b) => a + b.sent, 0)).toBe(1);
    expect(sent).toHaveLength(1);
  });

  it('a refused message is kept as failed with the reason, logged, and never tried again', async () => {
    const o = await s.placeOrder(input());
    await s.waQueue(o.id, 'bill', '9876543210');
    await s.setStatus(o.id, 'new');
    refuse = true;
    expect(await sweep(s)).toEqual({ sent: 0, failed: 1 });
    refuse = false;
    expect(await sweep(s)).toEqual({ sent: 0, failed: 0 });
    expect(sent).toEqual([]);
    const rows = await s.waRows(new Date(Date.now() - 60_000).toISOString());
    expect(rows).toEqual([
      expect.objectContaining({ status: 'failed', error: expect.stringContaining('does not exist') }),
    ]);
    expect(waTally(rows)).toEqual({
      bills: 0,
      reviews: 0,
      failed: 1,
      waiting: 0,
      lastError: expect.stringContaining('does not exist'),
    });
    // kept as a note, never as an error: a refused message must not raise the "orders failing" alarm
    const logged = (await s.listErrors(5))[0];
    expect(logged).toMatchObject({ message: 'NOTE: WhatsApp bill not sent' });
    expect(isNote(logged)).toBe(true);
    expect((await systemReport(s)).problems.filter((p) => p.key === 'errors')).toEqual([]);
    // nor is a review request queued for an order whose bill never went
    expect(rows.some((r) => r.kind === 'review')).toBe(false);
  });

  it('WhatsApp out of reach is the same: noted, the order untouched, not tried again', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );
    const o = await s.placeOrder(input());
    await s.waQueue(o.id, 'bill', '9876543210');
    await s.setStatus(o.id, 'new');
    expect(await sweep(s)).toEqual({ sent: 0, failed: 1 });
    expect(await sweep(s)).toEqual({ sent: 0, failed: 0 });
    expect((await s.getOrder(o.id))!.status).toBe('new');
  });

  it('two orders of one number handed over together, swept by two servers at once: one review request', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const o = await s.placeOrder(input());
      ids.push(o.id);
      await s.waQueue(o.id, 'bill', '9876543210');
      await s.setStatus(o.id, 'new');
    }
    await sweep(s); // both bills, and a review request queued for each
    for (const id of ids) {
      await s.setStatus(id, 'cooking');
      await s.setStatus(id, 'ready');
      await s.setStatus(id, 'handed_over');
    }
    // each server claims a different order's request at the same moment
    const claims = await Promise.all(ids.map((id) => s.waMove(id, 'review', 'queued', 'sending', null)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    sent.length = 0;
    await Promise.all([sweep(s), sweep(s)]);
    expect(names()).toEqual([]); // the one claimed is that server's to send; nobody sends a second
  });

  it('with no keys nothing is read or sent', async () => {
    vi.unstubAllEnvs();
    const o = await s.placeOrder(input());
    await s.waQueue(o.id, 'bill', '9876543210');
    await s.setStatus(o.id, 'new');
    expect(await sweep(s)).toEqual({ sent: 0, failed: 0 });
    expect(sent).toEqual([]);
  });
});
