// What every order store must do, whichever one is behind it. The same checks run against the
// in-memory store (always) and against the Supabase store on a real Postgres + PostgREST (in CI),
// so the two can't drift apart. Nothing here depends on the clock.
import { beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS } from '@/lib/migrations';
import { financialYear, invoiceNumber, type PlaceOrderInput } from '@/lib/orders';
import { priceOrder } from '@/lib/pricing';
import type { Spend } from '@/lib/money';
import type { Store } from '@/lib/store';

const priced = priceOrder([
  { itemId: 'masala-dosa', qty: 2, choices: { dosaExtras: ['benne'] }, notes: ['potato-side'] },
]);
let n = 0;
const input = (payMethod: PlaceOrderInput['payMethod'] = 'cash', name: string | null = 'Rahul'): PlaceOrderInput => ({
  key: `contract-${Date.now()}-${n++}`,
  type: 'takeaway',
  customerName: name,
  payMethod,
  priced,
});

export function storeContract(name: string, fresh: () => Promise<Store>) {
  describe(`store contract: ${name}`, () => {
    let s: Store;
    beforeEach(async () => {
      s = await fresh();
    });

    it('places an order once per checkout key, with numbers 10, 11, 12…', async () => {
      const first = input();
      const a = await s.placeOrder(first);
      const again = await s.placeOrder(first);
      const b = await s.placeOrder(input('upi', null));
      expect(again.id).toBe(a.id);
      expect([a.token, b.token]).toEqual(['10', '11']);
      expect(a).toMatchObject({
        status: 'awaiting_cash',
        customerName: 'Rahul',
        total: priced.total,
        subtotal: priced.subtotal,
      });
      expect(b).toMatchObject({ status: 'pending_payment', customerName: null });
      expect(a.lines).toEqual(priced.lines);
      expect((await s.getOrder(a.id))!.id).toBe(a.id);
      expect(await s.getOrder('00000000-0000-0000-0000-000000000000')).toBeNull();
    });

    it('gives 30 orders placed at the same moment the numbers 10 to 39, none skipped or repeated', async () => {
      const placed = await Promise.all(Array.from({ length: 30 }, () => s.placeOrder(input())));
      expect(placed.map((o) => +o.token).sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i + 10));
      expect(new Set(placed.map((o) => o.id)).size).toBe(30);
      expect((await s.placeOrder(input())).token).toBe('40');
    });

    it('finds the order behind a kiosk checkout key, with the fingerprint it was placed under', async () => {
      const key = `kiosk-${Date.now()}-${n++}`;
      expect(await s.findByCheckout(key)).toBeNull();
      const a = await s.placeOrder({ ...input(), key: `${key}:aaaa1111` });
      expect(await s.findByCheckout(key)).toMatchObject({ order: { id: a.id }, fingerprint: 'aaaa1111' });
      expect(await s.findByCheckout(`${key}x`)).toBeNull(); // a longer key is a different key
      expect(await s.findByCheckout(key.slice(0, -1))).toBeNull(); // and so is a shorter one
      const old = await s.placeOrder({ ...input(), key: `${key}-old` }); // stored before fingerprints existed
      expect(await s.findByCheckout(`${key}-old`)).toMatchObject({ order: { id: old.id }, fingerprint: null });
    });

    it('gives an invoice number when an order is paid: one unbroken run, never changed, never for an unpaid order', async () => {
      const a = await s.placeOrder(input('cash'));
      const b = await s.placeOrder(input('upi'));
      const c = await s.placeOrder(input('card'));
      expect([a, b, c].map((o) => o.invoiceNo ?? null)).toEqual([null, null, null]); // not paid yet
      // paid in another order than they were placed: invoice numbers follow the payments
      const cPaid = await s.setStatus(c.id, 'new');
      const bPaid = await s.confirmPayment(b.id, { gateway: 'easebuzz', ref: 'E1', bankRef: null });
      const fy = financialYear(cPaid.paidAt!);
      expect(cPaid.invoiceNo).toBe(invoiceNumber(fy, 1));
      expect(bPaid.invoiceNo).toBe(invoiceNumber(fy, 2));
      // the walk-away never gets one, and leaves no gap
      await s.setStatus(a.id, 'cancelled');
      expect((await s.getOrder(a.id))!.invoiceNo ?? null).toBeNull();
      const d = await s.placeOrder(input('cash'));
      expect((await s.setStatus(d.id, 'new')).invoiceNo).toBe(invoiceNumber(fy, 3));
      // nothing that happens later changes it: cooking, a repeat of the payment, a refund
      await s.setStatus(c.id, 'cooking');
      await s.confirmPayment(b.id, { gateway: 'easebuzz', ref: 'E1', bankRef: null });
      await s.refund(c.id, 'Wrong order');
      expect((await s.getOrder(c.id))!.invoiceNo).toBe(invoiceNumber(fy, 1));
      expect((await s.getOrder(b.id))!.invoiceNo).toBe(invoiceNumber(fy, 2));
      // ten paid at the same moment: ten different numbers, none skipped
      const many = await Promise.all(Array.from({ length: 10 }, () => s.placeOrder(input('cash'))));
      const paid = await Promise.all(many.map((o) => s.setStatus(o.id, 'new')));
      expect(paid.map((o) => o.invoiceNo).sort()).toEqual(
        Array.from({ length: 10 }, (_, i) => invoiceNumber(fy, 4 + i)),
      );
    });

    it('moves an order through the kitchen and refuses impossible or stale moves', async () => {
      const o = await s.placeOrder(input());
      await expect(s.setStatus(o.id, 'ready')).rejects.toMatchObject({ status: 409 });
      const paid = await s.setStatus(o.id, 'new', 'awaiting_cash');
      expect(paid.paidAt).not.toBeNull();
      await s.setStatus(o.id, 'cooking');
      const ready = await s.setStatus(o.id, 'ready');
      expect(ready.readyAt).not.toBeNull();
      await expect(s.setStatus(o.id, 'cooking', 'new')).rejects.toMatchObject({ status: 409 }); // a tablet that hadn't refreshed
      expect((await s.setStatus(o.id, 'ready')).status).toBe('ready'); // same status twice is harmless
      expect((await s.setStatus(o.id, 'handed_over', 'ready')).status).toBe('handed_over');
      await expect(s.setStatus('00000000-0000-0000-0000-000000000000', 'new')).rejects.toMatchObject({ status: 404 });
    });

    it('keeps kitchen ticks per line, only for orders in the kitchen, and a tick starts the order', async () => {
      const o = await s.placeOrder(input()); // one line: 2 × Masala Dosa
      expect(o.given ?? []).toEqual([]);
      await expect(s.setGiven(o.id, 0, 1)).rejects.toMatchObject({ status: 409 }); // not paid yet
      await s.setStatus(o.id, 'new');
      const one = await s.setGiven(o.id, 0, 1);
      expect(one.given).toEqual([1]);
      expect(one.status).toBe('cooking'); // something was given, so it is started
      expect((await s.setGiven(o.id, 0, 2)).given).toEqual([2]);
      expect((await s.setGiven(o.id, 0, 2)).given).toEqual([2]); // the same tick again changes nothing
      expect((await s.setGiven(o.id, 0, 1)).given).toEqual([1]); // one taken back
      // a tap says the count it started from: a tablet that is behind is refused, a repeat is harmless
      expect((await s.setGiven(o.id, 0, 2, 1)).given).toEqual([2]);
      expect((await s.setGiven(o.id, 0, 2, 1)).given).toEqual([2]); // the same request again (its answer was lost)
      await expect(s.setGiven(o.id, 0, 1, 0)).rejects.toMatchObject({ status: 409 }); // it showed 0; the line holds 2
      expect((await s.getOrder(o.id))!.given).toEqual([2]);
      expect((await s.setGiven(o.id, 0, 1, 2)).given).toEqual([1]);
      await expect(s.setGiven(o.id, 0, 3)).rejects.toMatchObject({ status: 400 }); // more than ordered
      await expect(s.setGiven(o.id, 1, 1)).rejects.toMatchObject({ status: 400 }); // no such line
      await expect(s.setGiven(o.id, 0, -1)).rejects.toMatchObject({ status: 400 });
      expect((await s.getOrder(o.id))!.given).toEqual([1]);
      expect((await s.getOrder(o.id))!.total).toBe(o.total); // the bill is untouched
      await s.setStatus(o.id, 'ready');
      await expect(s.setGiven(o.id, 0, 2)).rejects.toMatchObject({ status: 409 }); // off the rail
      // "not ready after all": part ticks stay…
      expect((await s.setStatus(o.id, 'cooking')).given).toEqual([1]);
      // …a tick moves the order's "last changed" time (the TV orders part-ready tickets by it)…
      const before = (await s.getOrder(o.id))!.updatedAt;
      await new Promise((r) => setTimeout(r, 5));
      const full = await s.setGiven(o.id, 0, 2);
      expect(full.updatedAt > before).toBe(true);
      // …and an order with every dish ticked loses its ticks, so the TV stops calling for it
      await s.setStatus(o.id, 'ready');
      expect((await s.setStatus(o.id, 'cooking')).given ?? []).toEqual([]);
      await s.setStatus(o.id, 'ready');
      await expect(s.setGiven('00000000-0000-0000-0000-000000000000', 0, 1)).rejects.toMatchObject({ status: 404 });
    });

    it('lists live orders, the whole day, a date range and the last collected numbers', async () => {
      const unpaid = await s.placeOrder(input('upi'));
      const cooking = await s.placeOrder(input());
      const gone = await s.placeOrder(input());
      const cancelled = await s.placeOrder(input());
      await s.setStatus(cooking.id, 'new');
      await s.setStatus(cooking.id, 'cooking');
      for (const to of ['new', 'cooking', 'ready', 'handed_over'] as const) await s.setStatus(gone.id, to);
      await s.setStatus(cancelled.id, 'cancelled'); // never paid
      const live = (await s.listLive()).map((o) => o.id);
      expect(live).toEqual([unpaid.id, cooking.id, gone.id]); // oldest first; cancelled is gone, just-collected stays a while
      expect((await s.listToday()).map((o) => o.id)).toEqual([cancelled.id, gone.id, cooking.id, unpaid.id]); // newest first
      expect((await s.listRange(unpaid.tokenDay, unpaid.tokenDay)).map((o) => o.id)).toEqual([
        unpaid.id,
        cooking.id,
        gone.id,
        cancelled.id,
      ]);
      expect(await s.listRange('2000-01-01', '2000-01-02')).toEqual([]);
      expect(await s.listCollected(8)).toEqual([{ id: gone.id, token: gone.token, waited: expect.any(Number) }]);
    });

    it("keeps each order's own history: placed, every change of state, the refund", async () => {
      const o = await s.placeOrder(input('upi'));
      for (const to of ['awaiting_cash', 'new', 'cooking', 'ready', 'handed_over'] as const)
        await s.setStatus(o.id, to);
      await s.setStatus(o.id, 'handed_over'); // the same status again is not a change
      await s.refund(o.id, 'Food issue');
      const log = await s.listOrderEvents(o.id);
      expect(log.map((e) => [e.kind, e.from, e.to])).toEqual([
        ['placed', null, 'pending_payment'],
        ['status', 'pending_payment', 'awaiting_cash'],
        ['status', 'awaiting_cash', 'new'],
        ['status', 'new', 'cooking'],
        ['status', 'cooking', 'ready'],
        ['status', 'ready', 'handed_over'],
        ['refund', null, null],
      ]);
      expect(log[6].note).toBe(`₹${priced.total} · Food issue`);
      expect(await s.listOrderEvents('00000000-0000-0000-0000-000000000000')).toEqual([]);
      // a paid order can't be cancelled in either store
      const paid = await s.placeOrder(input());
      await s.setStatus(paid.id, 'new');
      await expect(s.setStatus(paid.id, 'cancelled')).rejects.toMatchObject({ status: 409 });
    });

    it('a second counter-app confirm of an order already confirmed is refused, never a quiet success', async () => {
      const o = await s.placeOrder(input('cash'));
      await s.setStatus(o.id, 'new', 'awaiting_cash', 'counter'); // the first phone
      await expect(s.setStatus(o.id, 'new', 'awaiting_cash', 'counter')).rejects.toMatchObject({ status: 409 });
      const left = await s.placeOrder(input('card'));
      await s.setStatus(left.id, 'cancelled', 'awaiting_cash', 'counter');
      await expect(s.setStatus(left.id, 'cancelled', 'awaiting_cash', 'counter')).rejects.toMatchObject({
        status: 409,
      });
      // the kitchen's own repeated tap stays harmless
      await s.setStatus(o.id, 'cooking', 'new');
      expect((await s.setStatus(o.id, 'cooking', 'new')).status).toBe('cooking');
    });

    it('records who confirmed a card or cash payment, or cancelled it at the counter, once', async () => {
      const cash = await s.placeOrder(input('cash'));
      const paid = await s.setStatus(cash.id, 'new', 'awaiting_cash', 'counter');
      expect(paid).toMatchObject({ status: 'new', confirmedBy: 'counter' });
      expect((await s.getOrder(cash.id))?.confirmedBy).toBe('counter');
      // later kitchen moves keep it, and can't change it
      expect((await s.setStatus(cash.id, 'cooking', 'new')).confirmedBy).toBe('counter');
      const log = await s.listOrderEvents(cash.id);
      expect(log[1]).toMatchObject({ from: 'awaiting_cash', to: 'new', note: 'Counter app' });
      expect(log[2].note).toBeNull();

      const card = await s.placeOrder(input('card'));
      expect((await s.setStatus(card.id, 'new', 'awaiting_cash', 'owner')).confirmedBy).toBe('owner');
      expect((await s.listOrderEvents(card.id))[1].note).toBe('Owner app');

      const left = await s.placeOrder(input('cash'));
      expect(await s.setStatus(left.id, 'cancelled', 'awaiting_cash', 'counter')).toMatchObject({
        status: 'cancelled',
        confirmedBy: 'counter',
      });
      // an order nobody named stays unmarked
      const plain = await s.placeOrder(input('cash'));
      expect((await s.setStatus(plain.id, 'new')).confirmedBy ?? null).toBeNull();
    });

    it('a gateway payment marks the order paid once, with its reference, and never revives a cancelled order', async () => {
      const o = await s.placeOrder(input('upi'));
      const pay = { gateway: 'easebuzz', ref: 'E26TEST000001', bankRef: '053462897602' };
      const paid = await s.confirmPayment(o.id, pay);
      expect(paid).toMatchObject({ status: 'new', payGateway: 'easebuzz', payRef: 'E26TEST000001' });
      expect(paid.paidAt).toBeTruthy();
      // the same news again (webhook retry, kiosk check) changes nothing; nor does a different reference
      const again = await s.confirmPayment(o.id, pay);
      const other = await s.confirmPayment(o.id, { gateway: 'easebuzz', ref: 'E26OTHER' });
      expect([again.paidAt, again.payRef, other.payRef]).toEqual([paid.paidAt, 'E26TEST000001', 'E26TEST000001']);
      const log = await s.listOrderEvents(o.id);
      expect(log.map((e) => e.kind)).toEqual(['placed', 'status']);
      expect(log[1]).toMatchObject({ from: 'pending_payment', to: 'new' });
      expect(log[1].note).toBe('Easebuzz E26TEST000001 · UPI ref 053462897602');
      // an order staff already confirmed keeps no gateway reference it didn't get
      const byStaff = await s.placeOrder(input('upi'));
      await s.setStatus(byStaff.id, 'new');
      expect((await s.confirmPayment(byStaff.id, pay)).payRef ?? null).toBeNull();
      // cancelled stays cancelled: the caller flags the money for a refund
      const gone = await s.placeOrder(input('upi'));
      await s.setStatus(gone.id, 'cancelled');
      await expect(s.confirmPayment(gone.id, pay)).rejects.toMatchObject({ status: 409 });
      expect((await s.getOrder(gone.id))!.status).toBe('cancelled');
      await expect(s.confirmPayment('00000000-0000-0000-0000-000000000000', pay)).rejects.toMatchObject({
        status: 404,
      });
    });

    it('records a refund once, for paid orders only', async () => {
      const unpaid = await s.placeOrder(input());
      await expect(s.refund(unpaid.id, 'x')).rejects.toMatchObject({ status: 409 });
      await s.setStatus(unpaid.id, 'new');
      const r = await s.refund(unpaid.id, 'Wrong order');
      expect(r).toMatchObject({ refundReason: 'Wrong order', refundAmount: priced.total });
      expect(r.refundedAt).toBeTruthy();
      await expect(s.refund(unpaid.id, 'again')).rejects.toMatchObject({ status: 409 });
      expect((await s.getOrder(unpaid.id))!.refundReason).toBe('Wrong order');
    });

    it("keeps the owner's menu edits, extras and history together", async () => {
      expect(await s.getOverrides()).toEqual({
        items: {},
        options: {},
        custom: [],
        hidden: [],
        order: [],
        sections: {},
        extras: {},
      });
      await s.saveMenuEdit({
        itemId: 'masala-dosa',
        patch: { price: 219, name: 'Big Masala Dosa', soldOut: true },
        options: [{ groupId: 'dosaExtras', optionId: 'benne', price: 30 }],
        events: [{ kind: 'price', subject: 'Big Masala Dosa', before: '₹209', after: '₹219' }],
      });
      await s.saveMenuEdit({ itemId: 'masala-dosa', patch: { desc: 'Crisp.' }, options: [], events: [] }); // other fields untouched
      let o = await s.getOverrides();
      expect(o.items['masala-dosa']).toEqual({ name: 'Big Masala Dosa', desc: 'Crisp.', price: 219, soldOut: true });
      expect(o.options).toEqual({ 'dosaExtras:benne': 30 });
      await s.saveMenuEdit({ itemId: 'masala-dosa', patch: { name: null, soldOut: false }, options: [], events: [] }); // null = back to the menu in code
      o = await s.getOverrides();
      expect(o.items['masala-dosa']).toEqual({ name: null, desc: 'Crisp.', price: 219, soldOut: false });
      await s.addEvent({ kind: 'refund', subject: 'Order 7', after: '₹219', note: 'Wrong order' });
      const events = await s.listEvents();
      expect(events.map((e) => e.kind)).toEqual(['refund', 'price']); // newest first
      expect(events[1]).toMatchObject({ subject: 'Big Masala Dosa', before: '₹209', after: '₹219' });
    });

    it("keeps the owner's own dishes, what is hidden and the order of the menu", async () => {
      const dish = {
        id: 'c-onion00001',
        cat: 'dosa' as const,
        name: 'Onion Benne Dosa',
        desc: 'Crisp, with onion.',
        price: 179,
        groups: ['dosaExtras'],
        photo: null,
        live: false,
      };
      await s.saveDish(dish, null); // a draft leaves no history
      expect((await s.getOverrides()).custom).toEqual([dish]);
      expect(await s.listEvents()).toEqual([]);
      await s.saveDish(
        { ...dish, price: 189, live: true },
        { kind: 'menu', subject: dish.name, after: 'Added to the menu' },
      );
      expect((await s.getOverrides()).custom).toEqual([{ ...dish, price: 189, live: true }]); // replaced, not doubled
      expect((await s.listEvents())[0]).toMatchObject({ kind: 'menu', subject: 'Onion Benne Dosa' });

      await s.saveLayout(
        { hidden: ['thatte-idli'] },
        { kind: 'menu', subject: 'Thatte Idli', after: 'Hidden from the menu' },
      );
      await s.saveLayout({ order: ['plain-dosa', dish.id, 'masala-dosa'] }, null);
      const o = await s.getOverrides();
      expect(o.hidden).toEqual(['thatte-idli']); // saving the order left the hidden list alone
      expect(o.order).toEqual(['plain-dosa', dish.id, 'masala-dosa']);
      await s.saveLayout({ hidden: [] }, null);
      expect((await s.getOverrides()).order).toEqual(['plain-dosa', dish.id, 'masala-dosa']);

      // sections: the owner's own, new names, order, hidden; a dish can sit in an owner-made section
      const sections = {
        custom: [{ id: 's-sweets01', name: 'Sweets' }],
        names: { dosa: 'Dosa' },
        order: ['drinks', 's-sweets01'],
        hidden: ['idli'],
      };
      await s.saveLayout({ sections }, { kind: 'menu', subject: 'Sweets', after: 'New section' });
      await s.saveDish({ ...dish, cat: 's-sweets01' }, null);
      const withSections = await s.getOverrides();
      expect(withSections.sections).toEqual(sections);
      expect(withSections.order).toEqual(['plain-dosa', dish.id, 'masala-dosa']); // untouched
      expect(withSections.custom![0].cat).toBe('s-sweets01');
      await s.saveLayout({ sections: {} }, null);
      expect((await s.getOverrides()).sections).toEqual({});

      // extras and kitchen notes: one value, kept whole, apart from the rest of the layout
      const extras = {
        options: { dosaExtras: [{ id: 'x-cheese01', name: 'Extra cheese', price: 30 }] },
        names: { 'dosaExtras:podi': 'Extra gunpowder' },
        hidden: ['dosaExtras:palya'],
        sets: [{ id: 'g-ontop001', name: 'Add on top' }],
        dishSets: { 'masala-tea': [] },
        notes: [{ id: 'n-noonion1', label: 'No onion', tone: 'less' as const, cats: ['dosa'] }],
        hiddenNotes: ['extra-crisp'],
      };
      await s.saveLayout({ extras }, { kind: 'menu', subject: 'Extra cheese', after: 'New extra · ₹30' });
      const withExtras = await s.getOverrides();
      expect(withExtras.extras).toEqual(extras);
      expect(withExtras.order).toEqual(['plain-dosa', dish.id, 'masala-dosa']);
      // an extra's price can change without touching any dish
      await s.saveMenuEdit({
        itemId: '',
        patch: {},
        options: [{ groupId: 'dosaExtras', optionId: 'benne', price: 35 }],
        events: [],
      });
      const priced = await s.getOverrides();
      expect(priced.options['dosaExtras:benne']).toBe(35);
      expect(priced.items['']).toBeUndefined();
      await s.saveLayout({ extras: {} }, null);
      expect((await s.getOverrides()).extras).toEqual({});

      await s.deleteDish(dish.id, { kind: 'menu', subject: dish.name, after: 'Draft discarded' });
      expect((await s.getOverrides()).custom).toEqual([]);
      await expect(s.deleteDish(dish.id, { kind: 'menu', subject: 'x' })).rejects.toMatchObject({ status: 404 });
    });

    it('keeps discount codes, the kiosk switches and their history', async () => {
      expect(await s.listCodes()).toEqual([]);
      const base = { stamps: false, stampsSince: null }; // the stamp card (0019): off, and never yet on
      expect(await s.getSettings()).toEqual({ codes: true, phone: true, cash: false, card: false, ...base });
      const code = {
        code: 'WELCOME10',
        kind: 'percent' as const,
        value: 10,
        minOrder: 200,
        maxDiscount: 50,
        expiresOn: '2030-01-31',
        active: true,
        auto: false,
      };
      await s.saveCode(code, { kind: 'discount', subject: 'WELCOME10', after: '10% off' });
      await s.saveCode(
        {
          code: 'FLAT40',
          kind: 'flat',
          value: 40,
          minOrder: 300,
          maxDiscount: null,
          expiresOn: null,
          active: true,
          auto: false,
        },
        { kind: 'discount', subject: 'FLAT40', after: '₹40 off' },
      );
      expect(await s.getCode('WELCOME10')).toEqual(code);
      expect(await s.getCode('NOPE')).toBeNull();
      await s.saveCode({ ...code, active: false }, { kind: 'discount', subject: 'WELCOME10', after: 'off' }); // same code: replaced
      expect((await s.listCodes()).map((c) => [c.code, c.active])).toEqual([
        ['FLAT40', true],
        ['WELCOME10', false],
      ]); // newest first
      expect(
        await s.saveSettings({ phone: false }, [{ kind: 'setting', subject: 'Phone', before: 'On', after: 'Off' }]),
      ).toEqual({ codes: true, phone: false, cash: false, card: false, ...base });
      expect(await s.saveSettings({ cash: true }, [])).toEqual({
        codes: true,
        phone: false,
        cash: true,
        card: false,
        ...base,
      });
      expect(await s.saveSettings({ card: true }, [])).toEqual({
        codes: true,
        phone: false,
        cash: true,
        card: true,
        ...base,
      });
      expect(await s.getSettings()).toEqual({ codes: true, phone: false, cash: true, card: true, ...base });
      expect((await s.listEvents()).map((e) => e.kind)).toEqual(['setting', 'discount', 'discount', 'discount']);
      // a code can be deleted for good; deleting one that isn't there says so
      await s.deleteCode('FLAT40', { kind: 'discount', subject: 'FLAT40', before: '₹40 off', after: 'Deleted' });
      expect((await s.listCodes()).map((c) => c.code)).toEqual(['WELCOME10']);
      expect(await s.getCode('FLAT40')).toBeNull();
      await expect(s.deleteCode('FLAT40', { kind: 'discount', subject: 'FLAT40' })).rejects.toMatchObject({
        status: 404,
      });
      expect((await s.listEvents())[0]).toMatchObject({ kind: 'discount', subject: 'FLAT40', after: 'Deleted' });
    });

    it('the open offer: a code can be shown on the kiosk by itself, and only one code at a time', async () => {
      const code = (name: string, auto: boolean) => ({
        code: name,
        kind: 'flat' as const,
        value: 30,
        minOrder: 250,
        maxDiscount: null,
        expiresOn: null,
        active: true,
        auto,
      });
      const ev = (name: string) => ({ kind: 'discount' as const, subject: name, after: 'saved' });
      const open = async () =>
        (await s.listCodes())
          .filter((c) => c.auto)
          .map((c) => c.code)
          .sort();
      await s.saveCode(code('PLAIN', false), ev('PLAIN'));
      expect((await s.getCode('PLAIN'))!.auto).toBe(false);
      expect(await open()).toEqual([]);
      await s.saveCode(code('FIRST', true), ev('FIRST'));
      expect(await s.getCode('FIRST')).toEqual(code('FIRST', true));
      expect(await open()).toEqual(['FIRST']);
      // saving the same code again keeps it; saving another as the offer takes it off the first
      await s.saveCode({ ...code('FIRST', true), value: 40 }, ev('FIRST'));
      expect(await open()).toEqual(['FIRST']);
      await s.saveCode(code('SECOND', true), ev('SECOND'));
      expect(await open()).toEqual(['SECOND']);
      expect(await s.getCode('FIRST')).toEqual({ ...code('FIRST', false), value: 40 }); // nothing else about it changed
      // an existing code can be made the offer, and the offer can be taken off without touching the rest
      await s.saveCode(code('PLAIN', true), ev('PLAIN'));
      expect(await open()).toEqual(['PLAIN']);
      await s.saveCode(code('PLAIN', false), ev('PLAIN'));
      expect(await open()).toEqual([]);
      expect((await s.listCodes()).map((c) => c.code).sort()).toEqual(['FIRST', 'PLAIN', 'SECOND']);
      // deleting the open code leaves none
      await s.saveCode(code('SECOND', true), ev('SECOND'));
      await s.deleteCode('SECOND', { kind: 'discount', subject: 'SECOND', after: 'Deleted' });
      expect(await open()).toEqual([]);
    });

    it('stores a discount with the order, and phone numbers only where the dashboard reads them', async () => {
      const rule = { code: 'WELCOME10', kind: 'percent' as const, value: 10, minOrder: null, maxDiscount: null };
      const withCode = priceOrder([{ itemId: 'masala-dosa', qty: 2, choices: {}, notes: [] }], undefined, rule);
      const a = await s.placeOrder({ ...input('cash', 'Asha'), priced: withCode, customerPhone: '9876543210' });
      expect(a).toMatchObject({ savings: 42, discountCode: 'WELCOME10', total: 395, subtotal: 376 });
      // the number never rides along with the order (orders are read by the TV and the phone bill)
      expect(JSON.stringify([a, await s.getOrder(a.id), await s.listToday()])).not.toContain('9876543210');
      expect(await s.listCustomers()).toEqual([]); // not paid yet
      await s.setStatus(a.id, 'new');
      const b = await s.placeOrder({ ...input('cash', 'Asha K'), customerPhone: '9876543210' });
      await s.setStatus(b.id, 'new');
      const c = await s.placeOrder({ ...input('cash', null), customerPhone: '9123456780' });
      await s.setStatus(c.id, 'new');
      await s.refund(c.id, 'Wrong order');
      await s.setStatus((await s.placeOrder(input())).id, 'new'); // no number given: not a customer row
      // (sorted here: orders placed in the same millisecond have no latest-first order to check)
      const list = (await s.listCustomers()).sort((x, y) => x.phone.localeCompare(y.phone));
      expect(list.map((x) => [x.phone, x.name, x.orders, x.spent])).toEqual([
        ['9123456780', null, 1, 0], // a refunded order counts as a visit, not as money
        ['9876543210', 'Asha K', 2, 395 + priced.total],
      ]);
      expect(list[1].firstOrderAt <= list[1].lastOrderAt).toBe(true);
    });

    it('the stamp card: its switch and first day, a number’s orders, a number given later, and who agreed to offers', async () => {
      // the switch, and the day it was first turned on, are kept like the other switches
      expect(await s.saveSettings({ stamps: true, stampsSince: '2026-12-01' }, [])).toMatchObject({
        stamps: true,
        stampsSince: '2026-12-01',
      });
      expect(await s.saveSettings({ stamps: false }, [])).toMatchObject({ stamps: false, stampsSince: '2026-12-01' });
      expect(await s.getSettings()).toMatchObject({ stamps: false, stampsSince: '2026-12-01', phone: true });

      // a free line (₹0, marked as the reward) is stored and read back exactly as priced
      const free = {
        ...priced.lines[0],
        qty: 1,
        unitPrice: 0,
        lineTotal: 0,
        mods: [],
        notes: [],
        reward: true as const,
      };
      const withFree = { ...priced, lines: [...priced.lines, free], itemCount: priced.itemCount + 1 };
      const a = await s.placeOrder({ ...input('cash', 'Asha'), priced: withFree, customerPhone: '9876543210' });
      expect(a.lines).toEqual(withFree.lines);
      expect(a).toMatchObject({ total: priced.total, itemCount: priced.itemCount + 1 });
      const b = await s.placeOrder({ ...input('upi', null), customerPhone: '9876543210' });
      const other = await s.placeOrder({ ...input(), customerPhone: '9123456780' });
      const none = await s.placeOrder(input());

      // a number's orders, oldest first, whatever their state; never anyone else's, and no number inside
      const mine = await s.listByPhone('9876543210', a.tokenDay);
      expect(mine.map((o) => o.id).sort()).toEqual([a.id, b.id].sort());
      expect(mine.every((o, i) => i === 0 || mine[i - 1].createdAt <= o.createdAt)).toBe(true);
      expect(mine.find((o) => o.id === a.id)!.lines).toEqual(withFree.lines);
      expect(JSON.stringify(mine)).not.toContain('9876543210');
      expect(await s.listByPhone('9876543210', '2999-01-01')).toEqual([]); // only from that day on
      expect(await s.listByPhone('9000000000', a.tokenDay)).toEqual([]);

      // an order's number; one can be given later only where there is none
      expect(await s.phoneOf(a.id)).toBe('9876543210');
      expect(await s.phoneOf(none.id)).toBeNull();
      expect(await s.phoneOf('00000000-0000-4000-8000-000000000000')).toBeNull();
      await s.setPhone(none.id, '9123456780');
      expect(await s.phoneOf(none.id)).toBe('9123456780');
      expect((await s.listByPhone('9123456780', a.tokenDay)).map((o) => o.id).sort()).toEqual(
        [other.id, none.id].sort(),
      );
      await expect(s.setPhone(none.id, '9876543210')).rejects.toMatchObject({ status: 409 });
      await expect(s.setPhone(a.id, '9123456780')).rejects.toMatchObject({ status: 409 });
      await expect(s.setPhone('00000000-0000-4000-8000-000000000000', '9123456780')).rejects.toMatchObject({
        status: 404,
      });
      expect(await s.phoneOf(a.id)).toBe('9876543210'); // unchanged
      // giving a number changes nothing else about the order
      expect(await s.getOrder(none.id)).toEqual(none);

      // who agreed to offers: a no becomes a yes, a yes is never undone by a later unticked box
      expect(await s.listConsents()).toEqual({});
      await s.saveConsent('9876543210', true);
      await s.saveConsent('9123456780', false);
      await s.saveConsent('9876543210', false);
      expect(await s.listConsents()).toEqual({ '9876543210': true, '9123456780': false });
      await s.saveConsent('9123456780', true);
      expect(await s.listConsents()).toEqual({ '9876543210': true, '9123456780': true });
    });

    it('WhatsApp messages: switches off to begin with, a message queued once, claimed by one, a review once per number', async () => {
      expect(await s.getWa()).toEqual({ bill: false, review: false, since: null });
      expect(await s.saveWa({ bill: true, since: '2026-12-04' }, [])).toEqual({
        bill: true,
        review: false,
        since: '2026-12-04',
      });
      expect(await s.getWa()).toEqual({ bill: true, review: false, since: '2026-12-04' });

      const a = '11111111-1111-4111-8111-111111111111';
      const b = '22222222-2222-4222-8222-222222222222';
      const before = new Date(Date.now() - 60_000).toISOString();
      await s.waQueue(a, 'bill', '9876543210');
      await s.waQueue(a, 'bill', '9123456780'); // a second time: nothing changes
      await s.waQueue(b, 'bill', '9876543210');
      const rows = await s.waRows(before);
      expect(rows.map((r) => [r.orderId, r.kind, r.phone, r.status, r.error])).toEqual([
        [a, 'bill', '9876543210', 'queued', null],
        [b, 'bill', '9876543210', 'queued', null],
      ]);
      expect(await s.waRows(new Date(Date.now() + 60_000).toISOString())).toEqual([]);
      expect(await s.waRows(before, 'sent')).toEqual([]);
      expect(await s.waRows(before, 'queued')).toHaveLength(2);

      // only one of two servers moves it out of "queued"
      expect(await s.waMove(a, 'bill', 'queued', 'sending', null)).toBe(true);
      expect(await s.waMove(a, 'bill', 'queued', 'sending', null)).toBe(false);
      expect(await s.waMove(a, 'bill', 'sending', 'failed', 'refused')).toBe(true);
      expect(await s.waMove(a, 'review', 'queued', 'sending', null)).toBe(false); // no such message
      expect((await s.waRows(before)).find((r) => r.orderId === a)).toMatchObject({
        status: 'failed',
        error: 'refused',
      });

      // a review request counts for the number only once it was sent
      await s.waQueue(a, 'review', '9876543210');
      expect(await s.waReviewed('9876543210')).toBe(false);
      await s.waMove(a, 'review', 'queued', 'sending', null);
      await s.waMove(a, 'review', 'sending', 'sent', null);
      expect(await s.waReviewed('9876543210')).toBe(true);
      expect(await s.waReviewed('9123456780')).toBe(false);
      // a second request for the same number cannot even start going out; another number's can
      await s.waQueue(b, 'review', '9876543210');
      expect(await s.waMove(b, 'review', 'queued', 'sending', null)).toBe(false);
      const c = '33333333-3333-4333-8333-333333333333';
      await s.waQueue(c, 'review', '9123456780');
      expect(await s.waMove(c, 'review', 'queued', 'sending', null)).toBe(true);
      expect(await s.waReviewed('9123456780')).toBe(true); // one is going now
    });

    it('one device of each kind can be the shop’s own; the rest can be forgotten', async () => {
      await s.beat({ id: 'kiosk0000001', kind: 'kiosk', screen: 'home', build: 'v1' });
      await s.beat({ id: 'kiosk0000002', kind: 'kiosk', screen: 'home', build: 'v1' });
      await s.beat({ id: 'kitchen00001', kind: 'kitchen', screen: null, build: 'v1' });
      expect((await s.listDevices()).every((d) => d.shop === false)).toBe(true);
      const shops = async () =>
        (await s.listDevices())
          .filter((d) => d.shop)
          .map((d) => d.id)
          .sort();
      await s.markDevice('kiosk0000001', true);
      await s.markDevice('kitchen00001', true);
      expect(await shops()).toEqual(['kiosk0000001', 'kitchen00001']);
      await s.markDevice('kiosk0000002', true); // a new tablet takes the old one's place
      expect(await shops()).toEqual(['kiosk0000002', 'kitchen00001']);
      await s.beat({ id: 'kiosk0000002', kind: 'kiosk', screen: 'cart', build: 'v2' }); // a beat keeps the mark
      expect(await shops()).toEqual(['kiosk0000002', 'kitchen00001']);
      await s.markDevice('kitchen00001', false);
      expect(await shops()).toEqual(['kiosk0000002']);

      await s.forgetDevices('kitchen00001');
      expect((await s.listDevices()).map((d) => d.id).sort()).toEqual(['kiosk0000001', 'kiosk0000002']);
      expect(await s.forgetDevices(null)).toBe(1); // everything that is not a shop screen
      expect((await s.listDevices()).map((d) => d.id)).toEqual(['kiosk0000002']);
    });

    it('remembers which screens are alive and what went wrong, newest first', async () => {
      expect(await s.listDevices()).toEqual([]);
      expect(await s.listErrors()).toEqual([]);
      await s.beat({ id: 'kiosk0000001', kind: 'kiosk', screen: 'home', build: 'v1' });
      await s.beat({ id: 'kitchen00001', kind: 'kitchen', screen: null, build: 'v1' });
      await s.beat({ id: 'kiosk0000001', kind: 'kiosk', screen: 'cart', build: 'v2' }); // the same screen again
      const devices = await s.listDevices();
      expect(devices).toHaveLength(2);
      const kiosk = devices.find((d) => d.id === 'kiosk0000001')!;
      expect(kiosk).toMatchObject({ kind: 'kiosk', screen: 'cart', build: 'v2' });
      expect(Date.parse(kiosk.seenAt)).toBeGreaterThanOrEqual(Date.parse(kiosk.firstSeen));
      expect(devices[0].id).toBe('kiosk0000001'); // heard from most recently

      await s.logError({ source: 'kiosk', message: 'first', detail: 'at line 1', build: 'v2', device: 'kiosk0000001' });
      await s.logError({ source: 'server', message: 'second', detail: null, build: 'v2', device: null });
      const errors = await s.listErrors();
      expect(errors.map((e) => e.message)).toEqual(['second', 'first']);
      expect(errors[1]).toMatchObject({ source: 'kiosk', detail: 'at line 1', device: 'kiosk0000001' });
      expect(await s.listErrors(1)).toHaveLength(1);
    });

    it('keeps how long steps took, newest first, and knows the size of what it holds', async () => {
      expect(await s.listTimings()).toEqual([]);
      await s.logTiming({ op: 'order.place', ms: 420, ok: true, build: 'v1' });
      await s.logTiming({ op: 'pay.start', ms: 9000, ok: false, build: null });
      const timings = await s.listTimings();
      expect(timings.map((t) => [t.op, t.ms, t.ok, t.build])).toEqual([
        ['pay.start', 9000, false, null],
        ['order.place', 420, true, 'v1'],
      ]);
      expect(Date.parse(timings[0].at)).toBeGreaterThan(0);
      expect(await s.listTimings(1)).toHaveLength(1);
      const db = await s.dbStats();
      expect(db.rows.timings).toBe(2);
      expect(db.rows.orders).toBeGreaterThanOrEqual(0);
      if (s.kind === 'supabase') expect(db.bytes).toBeGreaterThan(0);
    });

    it('counts menus opened from the table card: when and from which link, nothing else', async () => {
      const since = new Date(Date.now() - 60_000).toISOString();
      expect(await s.listSeen(since)).toEqual([]);
      await s.noteSeen('menu');
      await s.noteSeen('menu');
      await s.noteSeen('menu-google');
      const rows = await s.listSeen(since);
      expect(rows.map((r) => r.what).sort()).toEqual(['menu', 'menu', 'menu-google']);
      for (const r of rows) {
        expect(Object.keys(r).sort()).toEqual(['at', 'what']);
        expect(Date.parse(r.at)).toBeGreaterThan(Date.parse(since));
      }
      expect(await s.listSeen(new Date(Date.now() + 60_000).toISOString())).toEqual([]); // only since then
    });

    it('counts wrong PINs: from one address and from anywhere, only since the time asked', async () => {
      const since = new Date(Date.now() - 60_000).toISOString();
      const a = 'a'.repeat(16);
      const b = 'b'.repeat(16);
      expect(await s.pinFail(a, since)).toEqual({ mine: 1, all: 1 });
      expect(await s.pinFail(a, since)).toEqual({ mine: 2, all: 2 });
      expect(await s.pinFail(b, since)).toEqual({ mine: 1, all: 3 });
      // nothing from before counts once the window has moved past it (this one row is the newest)
      const later = await s.pinFail(a, new Date(Date.now() + 60_000).toISOString());
      expect(later).toEqual({ mine: 0, all: 0 });
    });

    it('keeps kiosk visits: one row a visit, the same visit sent twice kept once', async () => {
      const since = new Date(Date.now() - 3_600_000).toISOString();
      expect(await s.listVisits(since)).toEqual([]);
      const at = (minsAgo: number) => new Date(Date.now() - minsAgo * 60_000).toISOString();
      const one = {
        id: 'contract-visit-1',
        startedAt: at(10),
        secs: 80,
        end: 'paid' as const,
        reached: 'done' as const,
        orders: ['11111111-1111-4111-8111-111111111111'],
        total: 219,
        items: 1,
        steps: [
          { t: 0, k: 'screen' as const, v: 'menu' },
          { t: 46, k: 'qr' as const, v: 830 },
          { t: 60, k: 'reached' as const },
        ],
      };
      const two = { ...one, id: 'contract-visit-2', startedAt: at(5), end: 'idle' as const, orders: [], steps: [] };
      expect(await s.saveVisits([one, two])).toBe(true);
      expect(await s.saveVisits([{ ...one, secs: 81 }])).toBe(true); // sent again (the first answer was lost on the way)
      expect(await s.saveVisits([])).toBe(true);
      const got = await s.listVisits(since);
      expect(got).toEqual([two, { ...one, secs: 81 }]); // newest first, and exactly what was saved
      expect(await s.listVisits(at(7))).toEqual([two]);
      expect(await s.listVisits(since, at(7))).toEqual([{ ...one, secs: 81 }]); // …and before a time
      expect(await s.listVisits(new Date(Date.now() + 60_000).toISOString())).toEqual([]);
    });

    it("keeps the phones that want alerts, the alerts themselves, and the app's own keys", async () => {
      expect(await s.listSubs()).toEqual([]);
      const phone = { endpoint: 'https://phone1.push.invalid/abc', p256dh: 'p'.repeat(40), auth: 'a'.repeat(20) };
      await s.saveSub(phone);
      await s.saveSub({ ...phone, auth: 'b'.repeat(20) }); // the same phone again: replaced, not doubled
      expect(await s.listSubs()).toEqual([{ ...phone, auth: 'b'.repeat(20) }]);
      await s.dropSub(phone.endpoint);
      expect(await s.listSubs()).toEqual([]);

      const a = { key: 'silent:kiosk', level: 'bad' as const, text: 'Kiosk has been silent', hint: 'Check the Wi-Fi' };
      expect(await s.openAlert(a)).toBe(true);
      expect(await s.openAlert(a)).toBe(false); // already open: announced once
      expect(await s.openAlert({ ...a, key: 'errors', hint: null })).toBe(true);
      await s.clearAlerts(['silent:kiosk', 'never-opened']);
      const alerts = await s.listAlerts();
      expect(alerts.map((x) => [x.key, !!x.clearedAt])).toEqual([
        ['errors', false], // still going first
        ['silent:kiosk', true],
      ]);
      expect(alerts[1]).toMatchObject({ text: 'Kiosk has been silent', hint: 'Check the Wi-Fi', level: 'bad' });
      expect(await s.openAlert(a)).toBe(true); // it came back

      expect(await s.getKey('vapid')).toBeNull();
      expect(await s.setKeyOnce('vapid', 'first')).toBe('first');
      expect(await s.setKeyOnce('vapid', 'second')).toBe('first');
      expect(await s.getKey('vapid')).toBe('first');
    });

    it('knows which migrations have run', async () => {
      expect([...(await s.appliedMigrations())].sort()).toEqual(MIGRATIONS);
    });

    it('keeps purchases: a trip saved whole and once, listed by day, removed whole', async () => {
      const line = (trip: string, n: number, day: string, amount: number): Spend => ({
        trip,
        line: n,
        day,
        itemId: n ? 'milk' : 'butter',
        name: n ? 'Milk' : 'Butter',
        kind: 'food',
        qty: n ? 20 : 2.5,
        unit: n ? 'litre' : 'kg',
        amount,
        paidWith: 'upi',
        buyer: n ? null : 'Ravi',
        at: '2026-12-01T04:00:00.000Z',
      });
      const trip = [line('trip-aaaa1111', 0, '2026-12-01', 1400), line('trip-aaaa1111', 1, '2026-12-01', 1140)];
      await s.addTrip(trip);
      await s.addTrip([line('trip-aaaa1111', 0, '2026-12-01', 9999)]); // a retry of the same trip changes nothing
      // nor does the same key with more lines: it is refused whole, never mixed into the saved trip
      await s.addTrip([...trip.map((x) => ({ ...x, amount: 1 })), line('trip-aaaa1111', 2, '2026-12-01', 50)]);
      await s.addTrip([line('trip-bbbb2222', 0, '2026-11-20', 500)]);
      expect(await s.listSpends('2026-12-01', '2026-12-01')).toEqual(trip);
      expect((await s.listSpends('2026-11-01', '2026-12-31')).map((x) => x.trip)).toEqual([
        'trip-bbbb2222',
        'trip-aaaa1111',
        'trip-aaaa1111',
      ]);
      await s.removeTrip('trip-aaaa1111');
      expect(await s.listSpends('2026-12-01', '2026-12-01')).toEqual([]);
      await expect(s.removeTrip('trip-aaaa1111')).rejects.toMatchObject({ status: 404 });
    });

    it('keeps the owner’s own items, monthly costs and the days nothing was bought', async () => {
      await s.saveSpendItem({ id: 'i-paneer01', name: 'Paneer', kind: 'food', unit: 'kg' });
      expect(await s.listSpendItems()).toEqual([{ id: 'i-paneer01', name: 'Paneer', kind: 'food', unit: 'kg' }]);
      // a change to an item that comes with the app, and one taken off the list
      await s.saveSpendItem({ id: 'butter', name: 'Amul butter', kind: 'food', unit: 'kg' });
      await s.saveSpendItem({ id: 'i-paneer01', name: 'Paneer', kind: 'food', unit: 'kg', hidden: true });
      expect(await s.listSpendItems()).toEqual([
        { id: 'i-paneer01', name: 'Paneer', kind: 'food', unit: 'kg', hidden: true },
        { id: 'butter', name: 'Amul butter', kind: 'food', unit: 'kg' },
      ]);
      // a rename leaves it taken off; only `hidden: false` puts it back
      await s.saveSpendItem({ id: 'i-paneer01', name: 'Paneer (fresh)', kind: 'food', unit: 'kg' });
      expect((await s.listSpendItems())[0]).toMatchObject({ name: 'Paneer (fresh)', hidden: true });
      await s.saveSpendItem({ id: 'i-paneer01', name: 'Paneer (fresh)', kind: 'food', unit: 'kg', hidden: false });
      expect((await s.listSpendItems())[0]).toEqual({
        id: 'i-paneer01',
        name: 'Paneer (fresh)',
        kind: 'food',
        unit: 'kg',
      });
      const rent = { id: 'm-rent0001', name: 'Rent', kind: 'rent' as const, amount: 32000, varies: false };
      await s.saveMonthlyCost(rent);
      await s.saveMonthlyCost({ ...rent, amount: 33000 });
      expect(await s.listMonthlyCosts()).toEqual([{ ...rent, amount: 33000 }]);
      await s.removeMonthlyCost(rent.id);
      expect(await s.listMonthlyCosts()).toEqual([]);
      await expect(s.removeMonthlyCost(rent.id)).rejects.toMatchObject({ status: 404 });
      await s.setQuietDay('2026-11-26', true);
      await s.setQuietDay('2026-11-26', true);
      await s.setQuietDay('2026-11-27', true);
      await s.setQuietDay('2026-11-27', false);
      expect(await s.listQuietDays('2026-11-01', '2026-11-30')).toEqual(['2026-11-26']);
    });

    it('keeps the owner’s counts of food left, one a day, oldest first', async () => {
      expect(await s.stockCounts()).toEqual([]);
      await s.saveStockCount({ day: '2026-11-30', amount: 9000 });
      await s.saveStockCount({ day: '2026-11-15', amount: 4000 });
      await s.saveStockCount({ day: '2026-11-30', amount: 8500 }); // the same day again replaces it
      expect(await s.stockCounts()).toEqual([
        { day: '2026-11-15', amount: 4000 },
        { day: '2026-11-30', amount: 8500 },
      ]);
      await s.removeStockCount('2026-11-15');
      await s.removeStockCount('2026-11-15'); // nothing there: no error
      expect(await s.stockCounts()).toEqual([{ day: '2026-11-30', amount: 8500 }]);
    });

    it('keeps the closing list’s changes, each night’s ticks and the notifications sent once', async () => {
      expect(await s.listClosingLines()).toEqual([]);
      await s.saveClosingLines([
        { id: 'c-chimney1', name: 'Chimney off', grp: 'kitchen', pos: 5 },
        { id: 'gas', name: 'Gas off at the cylinder', grp: 'kitchen', pos: 1 },
        { id: 'bins', name: 'Dustbins emptied and inside', grp: 'shop', pos: 0, hidden: true },
      ]);
      // saved again: replaced by id, and put back
      await s.saveClosingLines([{ id: 'bins', name: 'Bins in', grp: 'shop', pos: 2 }]);
      const lines = (await s.listClosingLines()).sort((a, b) => a.id.localeCompare(b.id));
      expect(lines).toEqual([
        { id: 'bins', name: 'Bins in', grp: 'shop', pos: 2 },
        { id: 'c-chimney1', name: 'Chimney off', grp: 'kitchen', pos: 5 },
        { id: 'gas', name: 'Gas off at the cylinder', grp: 'kitchen', pos: 1 },
      ]);
      await s.saveClosingLines([{ id: 'gas', name: 'Gas off at the cylinder', grp: 'kitchen', pos: 1, hidden: true }]);
      expect((await s.listClosingLines()).find((l) => l.id === 'gas')).toMatchObject({ hidden: true });

      const day = '2026-12-05';
      expect(await s.closingTicks(day)).toEqual([]);
      await s.tickClosing(day, { lineId: 'gas', by: 'Papa', at: '2026-12-05T17:22:00.000Z' });
      await s.tickClosing(day, { lineId: 'gas', by: 'Aditya', at: '2026-12-05T17:30:00.000Z' }); // the first stands
      await s.tickClosing(day, { lineId: 'tawa', by: 'Aditya', at: '2026-12-05T17:25:00.000Z' });
      await s.tickClosing('2026-12-04', { lineId: 'tawa', by: 'Papa', at: '2026-12-04T16:40:00.000Z' });
      expect(await s.closingTicks(day)).toEqual([
        { lineId: 'gas', by: 'Papa', at: '2026-12-05T17:22:00.000Z' },
        { lineId: 'tawa', by: 'Aditya', at: '2026-12-05T17:25:00.000Z' },
      ]);
      await s.untickClosing(day, 'gas');
      await s.untickClosing(day, 'gas'); // nothing there: no error
      expect((await s.closingTicks(day)).map((t) => t.lineId)).toEqual(['tawa']);
      expect((await s.closingTicks('2026-12-04')).map((t) => t.lineId)).toEqual(['tawa']);

      expect(await s.closingSent(day)).toEqual([]);
      expect(await s.markClosingSent(day, 'start')).toBe(true);
      expect(await s.markClosingSent(day, 'start')).toBe(false);
      expect(await s.markClosingSent(day, 'late')).toBe(true);
      expect(await s.markClosingSent('2026-12-04', 'start')).toBe(true);
      expect((await s.closingSent(day)).sort()).toEqual(['late', 'start']);
    });

    it('keeps the store: things, moves once per key, tubs, marks', async () => {
      expect(await s.listShelfThings()).toEqual([]);
      expect(await s.shelfMarks()).toEqual({});
      await s.saveShelfThings([
        { id: 'straws', shelf: 'packaging', name: 'Straws', pic: 'cups', unit: 'pc', step: 10, pos: 4, custom: true },
        { id: 'bowls', shelf: 'packaging', name: 'Bowls', pic: 'bowls', unit: 'pc', step: 10, pos: 0 },
      ]);
      await s.saveShelfThings([
        {
          id: 'bowls',
          shelf: 'packaging',
          name: 'Paper bowls',
          pic: 'bowls',
          unit: 'pc',
          step: 10,
          pos: 1,
          hidden: true,
        },
      ]);
      const things = (await s.listShelfThings()).sort((a, b) => a.id.localeCompare(b.id));
      expect(things).toEqual([
        {
          id: 'bowls',
          shelf: 'packaging',
          name: 'Paper bowls',
          pic: 'bowls',
          unit: 'pc',
          step: 10,
          pos: 1,
          hidden: true,
        },
        { id: 'straws', shelf: 'packaging', name: 'Straws', pic: 'cups', unit: 'pc', step: 10, pos: 4 },
      ]);

      const m = (key: string, thing: string, qty: number, at: string) => ({
        key,
        thing,
        kind: 'count' as const,
        qty,
        paid: null,
        why: null,
        by: 'Papa',
        at,
      });
      await s.addShelfMoves([
        m('aaaaaaaa1', 'bowls', 300, '2026-12-10T16:00:00.000Z'),
        m('aaaaaaaa2:x', 'straws', 50, '2026-12-11T16:00:00.000Z'),
      ]);
      await s.addShelfMoves([{ ...m('aaaaaaaa1', 'bowls', 999, '2026-12-12T16:00:00.000Z') }]); // the same key: left as it is
      await s.addShelfMoves([
        {
          key: 'bbbbbbbb1',
          thing: 'bowls',
          kind: 'bought',
          qty: 500,
          paid: 450,
          why: null,
          by: null,
          at: '2026-12-12T10:00:00.000Z',
        },
        {
          key: 'bbbbbbbb2',
          thing: 'bowls',
          kind: 'threw',
          qty: 20,
          paid: null,
          why: 'broken',
          by: null,
          at: '2026-12-12T11:00:00.000Z',
        },
      ]);
      const moves = await s.shelfMoves('2026-12-01T00:00:00.000Z');
      expect(moves.map((x) => [x.key, x.qty])).toEqual([
        ['aaaaaaaa1', 300], // a hidden thing keeps its moves
        ['aaaaaaaa2:x', 50],
        ['bbbbbbbb1', 500],
        ['bbbbbbbb2', 20],
      ]);
      expect(moves[2]).toEqual({
        key: 'bbbbbbbb1',
        thing: 'bowls',
        kind: 'bought',
        qty: 500,
        paid: 450,
        why: null,
        by: null,
        at: '2026-12-12T10:00:00.000Z',
      });
      expect(moves[3].why).toBe('broken');
      expect((await s.shelfMoves('2026-12-11T00:00:00.000Z')).map((x) => x.key)).toEqual([
        'aaaaaaaa2:x',
        'bbbbbbbb1',
        'bbbbbbbb2',
      ]);
      // one change's moves go together: the key itself and every `key:…`
      await s.addShelfMoves([
        m('cccccccc', 'bowls', 1, '2026-12-13T10:00:00.000Z'),
        m('cccccccc:straws', 'straws', 2, '2026-12-13T10:00:00.000Z'),
      ]);
      await s.removeShelfMove('cccccccc');
      await s.removeShelfMove('cccccccc'); // nothing there: no error
      await s.removeShelfMove('aaaaaaaa2'); // its one move is `aaaaaaaa2:x`
      expect((await s.shelfMoves('2026-12-01T00:00:00.000Z')).map((x) => x.key)).toEqual([
        'aaaaaaaa1',
        'bbbbbbbb1',
        'bbbbbbbb2',
      ]);

      const tub = {
        id: 'tub-sat-0001',
        thing: 'batter',
        day: '2026-12-12',
        qty: 6000,
        pos: 0,
        gone: null,
        by: 'Papa',
        at: '2026-12-12T16:00:00.000Z',
      };
      await s.saveTubs([
        tub,
        { ...tub, id: 'tub-sun-0001', day: '2026-12-13', qty: 14000, at: '2026-12-13T16:00:00.000Z' },
      ]);
      await s.saveTubs([{ ...tub, gone: '2026-12-13T17:00:00.000Z' }]);
      expect((await s.listTubs('2026-12-13T16:30:00.000Z')).map((t) => [t.id, t.gone])).toEqual([
        ['tub-sat-0001', '2026-12-13T17:00:00.000Z'],
        ['tub-sun-0001', null],
      ]);
      expect((await s.listTubs('2026-12-13T18:00:00.000Z')).map((t) => t.id)).toEqual(['tub-sun-0001']);
      expect((await s.listTubs('2026-12-13T18:00:00.000Z'))[0]).toEqual({
        ...tub,
        id: 'tub-sun-0001',
        day: '2026-12-13',
        qty: 14000,
        at: '2026-12-13T16:00:00.000Z',
      });

      await s.setShelfMark('done:packaging', '2026-12-13T10:00:00.000Z');
      await s.setShelfMark('done:packaging', '2026-12-13T11:00:00.000Z');
      expect(await s.shelfMarks()).toEqual({ 'done:packaging': '2026-12-13T11:00:00.000Z' });
      expect(await s.markShelfSent('2026-12-13', 'low')).toBe(true);
      expect(await s.markShelfSent('2026-12-13', 'low')).toBe(false);
    });

    it('knows the first day with an order that counts', async () => {
      expect(await s.firstOrderDay()).toBeNull();
      const unpaid = await s.placeOrder(input('upi'));
      expect(await s.firstOrderDay()).toBeNull(); // an unpaid order does not count
      const refunded = await s.placeOrder(input());
      await s.setStatus(refunded.id, 'new');
      await s.refund(refunded.id, 'Wrong order');
      expect(await s.firstOrderDay()).toBeNull(); // nor does a refunded one
      await s.setStatus(unpaid.id, 'awaiting_cash');
      await s.setStatus(unpaid.id, 'new');
      expect(await s.firstOrderDay()).toBe(unpaid.tokenDay);
    });

    it('a test run: its orders reach the kitchen list and are counted nowhere else', async () => {
      const real = await s.placeOrder(input());
      await s.setStatus(real.id, 'new');
      // no run on: nothing is placed, and the kiosk is told so
      expect(await s.testRunOn()).toBe(false);
      await expect(s.placeTestOrder(input())).rejects.toMatchObject({ status: 409 });
      await s.setTestRun(new Date(Date.now() + 60_000).toISOString());
      expect((await s.testRun()).until).not.toBeNull();
      const first = input();
      const t = await s.placeTestOrder(first);
      expect((await s.placeTestOrder(first)).id).toBe(t.id); // once per checkout key
      const t2 = await s.placeTestOrder(input());
      // born paid, with a number of its own and no invoice number
      expect(t).toMatchObject({ token: 'T1', status: 'new', test: true, total: priced.total });
      expect(t.invoiceNo ?? null).toBeNull();
      expect(t2.token).toBe('T2');
      expect((await s.testRun()).orders).toBe(2);
      // the kitchen and the TV see it; the day's orders, reports and customers never do
      expect((await s.listLive()).map((o) => o.id).sort()).toEqual([real.id, t.id, t2.id].sort());
      expect((await s.listToday()).map((o) => o.id)).toEqual([real.id]);
      expect((await s.listRange(real.tokenDay, real.tokenDay)).map((o) => o.id)).toEqual([real.id]);
      expect(await s.findByCheckout(first.key)).toBeNull();
      expect(await s.getOrder(t.id)).toMatchObject({ id: t.id, test: true });
      // the kitchen works it like any order
      expect(await s.setGiven(t.id, 0, 1, 0)).toMatchObject({ status: 'cooking', given: [1] });
      await expect(s.setGiven(t.id, 0, 2, 0)).rejects.toMatchObject({ status: 409 });
      expect(await s.setStatus(t.id, 'ready', 'cooking')).toMatchObject({ status: 'ready', test: true });
      await expect(s.setStatus(t.id, 'new')).rejects.toMatchObject({ status: 409 });
      expect((await s.setStatus(t.id, 'handed_over')).status).toBe('handed_over');
      expect((await s.listCollected(8)).map((o) => o.id)).not.toContain(t.id);
      // the real orders carry on untouched: the next number, the next invoice number
      const next = await s.placeOrder(input());
      expect(Number(next.token)).toBe(Number(real.token) + 1);
      const paid = await s.setStatus(next.id, 'new');
      expect(paid.invoiceNo).toBe(
        invoiceNumber(financialYear(paid.paidAt!), Number((await s.getOrder(real.id))!.invoiceNo!.slice(-6)) + 1),
      );
      // stopped: no more test orders, and the ones on the rail stay until they are done
      await s.setTestRun(null);
      expect((await s.testRun()).until).toBeNull();
      await expect(s.placeTestOrder(input())).rejects.toMatchObject({ status: 409 });
      expect((await s.listLive()).map((o) => o.id)).toContain(t2.id);
    });
  });
}
