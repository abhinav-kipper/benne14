import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { priceOrder } from '@/lib/pricing';
import { MIGRATIONS } from '@/lib/migrations';
import { canMove, type OrderStatus } from '@/lib/orders';

// Runs the real migrations in an in-memory Postgres (PGlite), so the SQL that runs in Supabase
// (place_order: daily numbers, idempotency, first status) is tested, not just the app around it.
const dir = path.resolve(__dirname, '../../supabase/migrations');
const priced = JSON.stringify(
  priceOrder([{ itemId: 'masala-dosa', qty: 2, choices: { dosaExtras: ['benne'] }, notes: ['potato-side'] }]),
);

let db: PGlite;
const place = async (key: string, pay = 'upi', name = 'Rahul') =>
  (
    await db.query<{
      id: string;
      token: string;
      status: string;
      total: string;
      customer_name: string | null;
      lines: unknown;
    }>('select * from place_order($1, $2, $3, $4, $5::jsonb)', [key, 'takeaway', name, pay, priced])
  ).rows[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec('create role anon; create role authenticated;'); // Supabase's built-in roles
  for (const f of readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync(path.join(dir, f), 'utf8'));
});

describe('database (supabase/migrations)', () => {
  it('numbers orders 10, 11, 12… and stores what the app priced', async () => {
    const a = await place('db-key-1');
    const b = await place('db-key-2', 'cash');
    expect([a.token, b.token]).toEqual(['10', '11']);
    expect(Number(a.total)).toBe(JSON.parse(priced).total);
    expect(a.lines).toEqual(JSON.parse(priced).lines);
  });

  it('is idempotent on the checkout key: a retried checkout gets the same order and number', async () => {
    const first = await place('db-key-retry');
    const again = await place('db-key-retry');
    expect(again.id).toBe(first.id);
    const next = await place('db-key-after');
    expect(Number(next.token)).toBe(Number(first.token) + 1); // the retry didn't use up a number
  });

  it('starts UPI unpaid and card/cash at the counter', async () => {
    expect((await place('db-upi')).status).toBe('pending_payment');
    expect((await place('db-card', 'card')).status).toBe('awaiting_cash');
    expect((await place('db-cash', 'cash')).status).toBe('awaiting_cash');
  });

  it('stores an empty name as no name', async () => {
    expect((await place('db-noname', 'cash', '')).customer_name).toBeNull();
  });

  it('counts each day separately', async () => {
    const today = (await db.query<{ d: string }>("select ((now() at time zone 'Asia/Kolkata')::date)::text d")).rows[0]
      .d;
    await db.query("insert into token_counters values ((now() at time zone 'Asia/Kolkata')::date - 1, 500)");
    const t = await place('db-day');
    expect(Number(t.token)).toBeLessThan(500);
    const yesterday = (
      await db.query<{ last: number }>('select last from token_counters where day < $1::date', [today])
    ).rows[0];
    expect(yesterday.last).toBe(500);
  });

  it('refuses bad rows (unknown status or payment type)', async () => {
    await expect(db.query("update orders set status = 'eaten' where token = '10'")).rejects.toThrow();
    await expect(
      db.query("select place_order('db-bad', 'takeaway', '', 'bitcoin', $1::jsonb)", [priced]),
    ).rejects.toThrow();
  });

  it('keeps orders private: RLS on, and the public roles cannot call place_order', async () => {
    const rls = await db.query<{ relname: string; relrowsecurity: boolean }>(
      "select relname, relrowsecurity from pg_class where relname in ('orders', 'token_counters')",
    );
    expect(rls.rows.every((r) => r.relrowsecurity)).toBe(true);
    const can = await db.query<{ anon: boolean; auth: boolean }>(
      "select has_function_privilege('anon', 'place_order(text,text,text,text,jsonb,text)', 'execute') anon, has_function_privilege('authenticated', 'place_order(text,text,text,text,jsonb,text)', 'execute') auth",
    );
    expect(can.rows[0]).toEqual({ anon: false, auth: false });
  });

  it('stores discount codes, the kiosk switches and phone numbers, with sane limits (0005)', async () => {
    await db.query(
      "insert into discount_codes (code, kind, value, min_order) values ('WELCOME10', 'percent', 10, 200)",
    );
    for (const bad of [
      "('lower', 'percent', 10)", // codes are upper-case letters and digits
      "('AB', 'percent', 10)",
      "('HALF', 'percent', 95)", // at most 90%
      "('ZERO', 'flat', 0)",
      "('ODD', 'bogof', 1)",
    ])
      await expect(db.query(`insert into discount_codes (code, kind, value) values ${bad}`), bad).rejects.toThrow();
    expect((await db.query('select codes, phone, cash, card from kiosk_settings')).rows).toEqual([
      { codes: true, phone: true, cash: false, card: false },
    ]);
    await expect(db.query('insert into kiosk_settings (id) values (2)')).rejects.toThrow(); // one row only

    const withCode = JSON.stringify({ ...JSON.parse(priced), savings: 42, discountCode: 'WELCOME10' });
    const o = (
      await db.query<{ id: string; discount_code: string; customer_phone: string; savings: string }>(
        'select * from place_order($1, $2, $3, $4, $5::jsonb, $6)',
        ['db-code-1', 'takeaway', 'Asha', 'cash', withCode, '9876543210'],
      )
    ).rows[0];
    expect(o).toMatchObject({ discount_code: 'WELCOME10', customer_phone: '9876543210', savings: '42.00' });
    await expect(
      db.query('select place_order($1, $2, $3, $4, $5::jsonb, $6)', [
        'db-code-2',
        'takeaway',
        '',
        'cash',
        priced,
        '12345',
      ]),
    ).rejects.toThrow(); // not a mobile number
    expect((await place('db-code-3')).customer_name).toBe('Rahul'); // the old 5-argument call still works

    // the customer list: paid orders only, and closed to the public roles
    expect((await db.query('select * from customers')).rows).toEqual([]);
    await db.query("update orders set status = 'new' where id = $1", [o.id]);
    expect((await db.query('select phone, name, orders from customers')).rows).toEqual([
      { phone: '9876543210', name: 'Asha', orders: 1 },
    ]);
    const can = await db.query<{ a: boolean; b: boolean; rls: number }>(
      "select has_table_privilege('anon', 'customers', 'select') a, has_table_privilege('authenticated', 'customers', 'select') b, (select count(*)::int from pg_class where relname in ('discount_codes','kiosk_settings') and relrowsecurity) rls",
    );
    expect(can.rows[0]).toEqual({ a: false, b: false, rls: 2 });
    await db.query("insert into admin_events (kind, subject) values ('discount', 'WELCOME10'), ('setting', 'Phone')");
  });

  it('has the owner dashboard tables, with sane limits', async () => {
    await db.query(
      "insert into menu_overrides (item_id, price, sold_out_on) values ('masala-dosa', 219, current_date)",
    );
    await expect(db.query("insert into menu_overrides (item_id, price) values ('plain-dosa', 0)")).rejects.toThrow();
    await expect(db.query("insert into menu_overrides (item_id, name) values ('plain-dosa', '')")).rejects.toThrow();
    await db.query("insert into option_overrides values ('dosaExtras', 'benne', 30)");
    await expect(db.query("insert into option_overrides values ('dosaExtras', 'podi', -1)")).rejects.toThrow();
    await db.query(
      "insert into admin_events (kind, subject, before, after) values ('price', 'Masala Dosa', '₹209', '₹219')",
    );
    await expect(db.query("insert into admin_events (kind, subject) values ('hack', 'x')")).rejects.toThrow();
    const o = await place('db-refund', 'cash');
    await db.query("update orders set status = 'new', paid_at = now() where id = $1", [o.id]); // paid at the counter
    await db.query(
      "update orders set refunded_at = now(), refund_reason = 'Wrong order', refund_amount = total where id = $1",
      [o.id],
    );
    const rls = await db.query<{ n: number }>(
      "select count(*)::int n from pg_class where relname in ('menu_overrides','option_overrides','admin_events') and relrowsecurity",
    );
    expect(rls.rows[0].n).toBe(3);
  });

  describe('order integrity (0006)', () => {
    const ALL: OrderStatus[] = [
      'pending_payment',
      'awaiting_cash',
      'new',
      'cooking',
      'ready',
      'handed_over',
      'cancelled',
    ];
    let seq = 0;
    const raw = (over: Record<string, unknown>) => {
      seq += 1;
      const row: Record<string, unknown> = {
        idempotency_key: `raw-key-${seq}`,
        token: `r${seq}`,
        token_day: '2031-01-01',
        type: 'takeaway',
        pay_method: 'cash',
        status: 'awaiting_cash',
        lines: '[]',
        item_count: 1,
        subtotal: 100,
        cgst: 2.5,
        sgst: 2.5,
        round_off: 0,
        total: 105,
        savings: 0,
        ...over,
      };
      const cols = Object.keys(row);
      const marks = cols.map((_, i) => '$' + (i + 1));
      return db.query(
        'insert into orders (' + cols.join(',') + ') values (' + marks.join(',') + ') returning id',
        Object.values(row),
      );
    };

    it('refuses a bill that does not add up, whoever writes it', async () => {
      await raw({}); // a sound bill goes in
      const bad: [string, Record<string, unknown>][] = [
        ['total too high', { total: 106 }],
        ['GST missing from the total', { total: 100 }],
        ['CGST and SGST differ', { cgst: 3, sgst: 2 }],
        ['negative taxable value', { subtotal: -100, cgst: 0, sgst: 0, total: -100 }],
        ['nothing to pay', { subtotal: 0, cgst: 0, sgst: 0, total: 0 }],
        ['paise in the total', { subtotal: 100.5, total: 105.5 }],
        ['no items', { item_count: 0 }],
        ['a discount without a code', { savings: 10 }],
        ['a code without a discount', { discount_code: 'TEN' }],
        ['half a refund', { refunded_at: '2031-01-01T05:00:00Z', refund_amount: 50, refund_reason: 'x' }],
      ];
      for (const [why, over] of bad) await expect(raw(over), why).rejects.toThrow();
    });

    it('a saved bill cannot be edited: dishes, amounts, number, day, type and payment type are locked', async () => {
      const o = await place('lock-order-1', 'cash');
      const edits = [
        'total = total + 1',
        'subtotal = 1, cgst = 0, sgst = 0, total = 1',
        "lines = '[]'::jsonb",
        'item_count = 99',
        "token = '999'",
        "token_day = '2020-01-01'",
        "pay_method = 'upi'",
        "type = 'dine_in'",
        "idempotency_key = 'another'",
        "savings = 5, discount_code = 'X', subtotal = subtotal - 5, total = total - 5",
        "created_at = now() - interval '1 day'",
      ];
      for (const set of edits)
        await expect(db.query('update orders set ' + set + ' where id = $1', [o.id]), set).rejects.toThrow(
          /cannot be changed/,
        );
      // what may change: the name and phone, and the state along the allowed moves
      await db.query("update orders set customer_name = 'Asha', customer_phone = null where id = $1", [o.id]);
      const now = (
        await db.query<{ total: string; customer_name: string }>('select * from orders where id = $1', [o.id])
      ).rows[0];
      expect(now.customer_name).toBe('Asha');
      expect(now.total).toBe(o.total);
    });

    it('allows exactly the status moves the app allows (every pair), and nothing else', async () => {
      const PATH: Record<OrderStatus, OrderStatus[]> = {
        pending_payment: [],
        awaiting_cash: ['awaiting_cash'],
        new: ['new'],
        cooking: ['new', 'cooking'],
        ready: ['new', 'cooking', 'ready'],
        handed_over: ['new', 'cooking', 'ready', 'handed_over'],
        cancelled: ['cancelled'],
      };
      let n = 0;
      for (const from of ALL)
        for (const to of ALL) {
          if (from === to) continue;
          n += 1;
          const o = await place('state-pair-' + n, 'upi');
          for (const step of PATH[from]) await db.query('update orders set status = $2 where id = $1', [o.id, step]);
          const move = db.query('update orders set status = $2 where id = $1', [o.id, to]);
          if (canMove(from, to)) await move;
          else await expect(move, from + ' to ' + to).rejects.toThrow(/cannot go from/);
        }
    });

    it('a payment time and a refund are written once; only a paid order can be refunded', async () => {
      const o = await place('pay-once-1', 'cash');
      const refund = "refunded_at = now(), refund_reason = 'Wrong order', refund_amount = total";
      await expect(db.query('update orders set ' + refund + ' where id = $1', [o.id])).rejects.toThrow(/not paid/);
      await db.query("update orders set status = 'new', paid_at = now() where id = $1", [o.id]);
      await expect(
        db.query("update orders set paid_at = now() + interval '1 hour' where id = $1", [o.id]),
      ).rejects.toThrow(/payment time/);
      await expect(db.query('update orders set paid_at = null where id = $1', [o.id])).rejects.toThrow(/payment time/);
      await expect(
        db.query("update orders set refunded_at = now(), refund_reason = 'x', refund_amount = 1 where id = $1", [o.id]),
      ).rejects.toThrow(); // a refund is the whole bill
      await db.query('update orders set ' + refund + ' where id = $1', [o.id]);
      await expect(
        db.query("update orders set refund_reason = 'changed my mind' where id = $1", [o.id]),
      ).rejects.toThrow(/already recorded/);
      await expect(
        db.query('update orders set refunded_at = null, refund_amount = null, refund_reason = null where id = $1', [
          o.id,
        ]),
      ).rejects.toThrow(/already recorded/);
    });

    it('keeps a gateway payment reference with the order: written once, only on a paid order (0007)', async () => {
      const o = await place('gateway-ref-1', 'upi');
      const ref = "pay_gateway = 'easebuzz', pay_ref = 'E26TEST000001', pay_bank_ref = '053462897602'";
      await expect(db.query('update orders set ' + ref + ' where id = $1', [o.id])).rejects.toThrow(
        /belongs to a paid order/,
      );
      await db.query("update orders set status = 'new', paid_at = now(), " + ref + ' where id = $1', [o.id]);
      await expect(db.query("update orders set pay_ref = 'E26OTHER' where id = $1", [o.id])).rejects.toThrow(
        /payment reference cannot be changed/,
      );
      await expect(
        db.query('update orders set pay_ref = null, pay_gateway = null where id = $1', [o.id]),
      ).rejects.toThrow(/payment reference cannot be changed/);
      const note = (
        await db.query<{ note: string }>(
          "select note from order_events where order_id = $1 and kind = 'status' order by id",
          [o.id],
        )
      ).rows[0].note;
      expect(note).toBe('Easebuzz E26TEST000001 · UPI ref 053462897602');
      await db.query(
        "insert into admin_events (kind, subject, note) values ('payment', 'Order 9', 'paid after cancel')",
      );
    });

    it('counts kitchen ticks under a lock, starts a new order on its first tick, and leaves the bill alone (0008)', async () => {
      const o = await place('db-given', 'cash'); // one line: 2 × Masala Dosa
      const tick = (line: number, count: number) =>
        db.query<{ given: number[]; status: string; total: string }>('select * from set_given($1, $2, $3)', [
          o.id,
          line,
          count,
        ]);
      await expect(tick(0, 1)).rejects.toThrow(/no longer in the kitchen/); // not paid yet
      await db.query("update orders set status = 'new', paid_at = now() where id = $1", [o.id]);
      const one = (await tick(0, 1)).rows[0];
      expect(one.given).toEqual([1]);
      expect(one.status).toBe('cooking');
      expect(Number(one.total)).toBe(Number(o.total));
      expect((await tick(0, 2)).rows[0].given).toEqual([2]);
      expect((await tick(0, 0)).rows[0].given).toEqual([0]);
      await expect(tick(0, 3)).rejects.toThrow(/more than was ordered/);
      await expect(tick(1, 1)).rejects.toThrow(/no such line/);
      await expect(tick(-1, 1)).rejects.toThrow(/no such line/);
      const log = await db.query<{ to_status: string }>(
        "select to_status from order_events where order_id = $1 and kind = 'status' order by id",
        [o.id],
      );
      expect(log.rows.map((r) => r.to_status)).toEqual(['new', 'cooking']); // the start is in the order's history
    });

    it("an owner's dish can sit in an owner's section, and nowhere made up (0010)", async () => {
      const dish = (id: string, cat: string) =>
        db.query("insert into menu_dishes (id, cat, name, price) values ($1, $2, 'Kesari Bath', 79)", [id, cat]);
      await dish('c-kesari0001', 's-sweets01');
      await dish('c-kesari0002', 'drinks');
      await expect(dish('c-kesari0003', 'test')).rejects.toThrow();
      await expect(dish('c-kesari0004', "x'; drop table orders; --")).rejects.toThrow();
      await db.query(
        'insert into menu_layout (id, sections) values (1, \'{"hidden": ["idli"]}\') on conflict (id) do update set sections = excluded.sections',
      );
      await expect(db.query("update menu_layout set sections = '[]' where id = 1")).rejects.toThrow();
      await db.exec('delete from menu_dishes; delete from menu_layout');
    });

    it('devices and the error log take only what the app sends them (0012)', async () => {
      await db.query("insert into devices (id, kind) values ('kiosk0000001', 'kiosk')");
      await expect(db.query("insert into devices (id, kind) values ('BAD ID', 'kiosk')")).rejects.toThrow();
      await expect(db.query("insert into devices (id, kind) values ('kiosk0000002', 'toaster')")).rejects.toThrow();
      await db.query("insert into error_log (source, message) values ('server', 'boom')");
      await expect(db.query("insert into error_log (source, message) values ('elsewhere', 'boom')")).rejects.toThrow();
      await expect(db.query("insert into error_log (source, message) values ('kiosk', '')")).rejects.toThrow();
      await expect(
        db.query('insert into error_log (source, message) values ($1, $2)', ['kiosk', 'x'.repeat(301)]),
      ).rejects.toThrow();
      await db.exec('delete from devices; delete from error_log');
    });

    it('phones, alerts and keys hold only well-formed rows; the keys are for the server alone (0013)', async () => {
      await db.query(
        "insert into push_subs (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/x', 'p', 'a')",
      );
      await expect(
        db.query("insert into push_subs (endpoint, p256dh, auth) values ('http://plain.example/x', 'p', 'a')"),
      ).rejects.toThrow();
      await db.query("insert into alerts (key, level, text) values ('silent:kiosk', 'bad', 'Kiosk has been silent')");
      await expect(db.query("insert into alerts (key, level, text) values ('x', 'shouting', 'x')")).rejects.toThrow();
      await db.query("insert into app_keys (name, value) values ('vapid', '{}')");
      const can = await db.query<{ anon: boolean; auth: boolean }>(
        "select has_table_privilege('anon', 'public.app_keys', 'select') anon, has_table_privilege('authenticated', 'public.app_keys', 'select') auth",
      );
      expect(can.rows[0]).toEqual({ anon: false, auth: false });
      await db.exec('delete from push_subs; delete from alerts; delete from app_keys');
    });

    it('timings take only well-formed rows, and the size of the database is for the server alone (0014)', async () => {
      await db.query("insert into timings (op, ms, ok, build) values ('order.place', 420, true, 'v1')");
      await expect(db.query("insert into timings (op, ms, ok) values ('Order Place!', 1, true)")).rejects.toThrow();
      await expect(db.query("insert into timings (op, ms, ok) values ('order.place', -1, true)")).rejects.toThrow();
      const stats = await db.query<{ s: { bytes: number; timings: number; orders: number } }>('select db_stats() s');
      expect(stats.rows[0].s.timings).toBe(1);
      expect(Number(stats.rows[0].s.bytes)).toBeGreaterThan(0);
      const can = await db.query<{ anon: boolean; auth: boolean; t: boolean }>(
        "select has_function_privilege('anon', 'public.db_stats()', 'execute') anon, has_function_privilege('authenticated', 'public.db_stats()', 'execute') auth, has_table_privilege('anon', 'public.timings', 'select') t",
      );
      expect(can.rows[0]).toEqual({ anon: false, auth: false, t: false });
      await db.exec('delete from timings');
    });

    it('invoice numbers: given at payment by the database itself, per financial year, and then fixed (0015)', async () => {
      const a = await place('inv-db-a', 'cash');
      const b = await place('inv-db-b', 'cash');
      const no = async (id: string) =>
        (await db.query<{ invoice_no: string | null }>('select invoice_no from orders where id = $1', [id])).rows[0]
          .invoice_no;
      expect(await no(a.id)).toBeNull();
      // paid on 31 March and on 1 April 2031 (India time): two financial years, each starting at 1
      await db.query("update orders set status = 'new', paid_at = '2031-03-31T18:00:00+05:30' where id = $1", [a.id]);
      await db.query("update orders set status = 'new', paid_at = '2031-03-31T19:00:00Z' where id = $1", [b.id]);
      expect(await no(a.id)).toBe('B14/30-31/000001');
      expect(await no(b.id)).toBe('B14/31-32/000001');
      // it cannot be changed, cleared, or made up for an unpaid order
      await expect(db.query("update orders set invoice_no = 'B14/30-31/000009' where id = $1", [a.id])).rejects.toThrow(
        /invoice number cannot be changed/,
      );
      await expect(db.query('update orders set invoice_no = null where id = $1', [a.id])).rejects.toThrow();
      const c = await place('inv-db-c', 'cash');
      await expect(db.query("update orders set invoice_no = 'B14/30-31/000002' where id = $1", [c.id])).rejects.toThrow(
        /only when the order is paid/,
      );
      // a payment that is not saved does not use up a number
      await db.exec('begin');
      await db.query("update orders set status = 'new', paid_at = '2031-03-31T18:30:00+05:30' where id = $1", [c.id]);
      await db.exec('rollback');
      const d = await place('inv-db-d', 'cash');
      await db.query("update orders set status = 'new', paid_at = '2031-03-31T18:40:00+05:30' where id = $1", [d.id]);
      expect(await no(d.id)).toBe('B14/30-31/000002');
      const can = await db.query<{ t: boolean }>(
        "select has_table_privilege('anon', 'public.invoice_counters', 'select') t",
      );
      expect(can.rows[0].t).toBe(false);
    });

    it('logs every change of state by itself, in order', async () => {
      const o = await place('log-order-1', 'upi');
      for (const to of ['awaiting_cash', 'new', 'cooking', 'ready', 'handed_over'])
        await db.query('update orders set status = $2 where id = $1', [o.id, to]);
      await db.query("update orders set customer_name = 'no event for this' where id = $1", [o.id]);
      await db.query(
        "update orders set refunded_at = now(), refund_reason = 'Food issue', refund_amount = total where id = $1",
        [o.id],
      );
      const log = (
        await db.query<{ kind: string; from_status: string | null; to_status: string | null; note: string | null }>(
          'select kind, from_status, to_status, note from order_events where order_id = $1 order by id',
          [o.id],
        )
      ).rows;
      expect(log.map((e) => e.kind + ':' + (e.from_status ?? '') + '>' + (e.to_status ?? ''))).toEqual([
        'placed:>pending_payment',
        'status:pending_payment>awaiting_cash',
        'status:awaiting_cash>new',
        'status:new>cooking',
        'status:cooking>ready',
        'status:ready>handed_over',
        'refund:>',
      ]);
      expect(log[6].note).toBe('₹' + Number(o.total) + ' · Food issue');
      const priv = await db.query<{ rls: boolean; a: boolean }>(
        "select (select relrowsecurity from pg_class where relname = 'order_events') rls, has_function_privilege('anon', 'orders_log()', 'execute') a",
      );
      expect(priv.rows[0]).toEqual({ rls: true, a: false });
    });
  });

  it('only one discount code can be the open offer: making another one it takes it off the first (0020)', async () => {
    const open = async () =>
      (await db.query<{ code: string }>('select code from discount_codes where auto order by code')).rows.map(
        (r) => r.code,
      );
    await db.query("insert into discount_codes (code, kind, value, min_order) values ('OPENA', 'flat', 30, 250)");
    expect(await open()).toEqual([]); // a code is not the offer unless it is made one
    await db.query("update discount_codes set auto = true where code = 'OPENA'");
    expect(await open()).toEqual(['OPENA']);
    await db.query(
      "insert into discount_codes (code, kind, value, min_order, auto) values ('OPENB', 'flat', 40, 300, true)",
    );
    expect(await open()).toEqual(['OPENB']);
    // the way the app saves a code: an upsert
    await db.query(
      `insert into discount_codes (code, kind, value, min_order, auto) values ('OPENA', 'flat', 30, 250, true)
       on conflict (code) do update set auto = excluded.auto, updated_at = now()`,
    );
    expect(await open()).toEqual(['OPENA']);
    expect(
      (await db.query<{ value: number }>("select value from discount_codes where code = 'OPENB'")).rows[0].value,
    ).toBe(40);
    // two at once in one statement cannot both stay: the index is the last line of defence
    await db.query("update discount_codes set auto = false where code like 'OPEN%'");
    await db.query("update discount_codes set auto = true where code like 'OPEN%'").catch(() => {});
    expect((await open()).length).toBeLessThanOrEqual(1);
    await db.query("delete from discount_codes where code like 'OPEN%'");
  });

  it('the closing checklist keeps only well-formed rows, a tick once a night, and is for the server alone (0027)', async () => {
    await db.query("insert into closing_lines (id, name, grp, pos) values ('c-chimney1', 'Chimney off', 'kitchen', 5)");
    await expect(
      db.query("insert into closing_lines (id, name, grp) values ('c-x1', 'Roof', 'roof')"),
    ).rejects.toThrow();
    await expect(db.query("insert into closing_lines (id, name, grp) values ('c-x2', '', 'shop')")).rejects.toThrow();
    await expect(
      db.query("insert into closing_lines (id, name, grp) values ('c-x3', $1, 'shop')", ['x'.repeat(61)]),
    ).rejects.toThrow();
    await db.query("insert into closing_ticks (day, line_id, by) values ('2026-12-05', 'gas', 'Papa')");
    await expect(
      db.query("insert into closing_ticks (day, line_id, by) values ('2026-12-05', 'gas', 'Aditya')"),
    ).rejects.toThrow();
    await expect(
      db.query("insert into closing_ticks (day, line_id, by) values ('2026-12-05', 'tawa', $1)", ['x'.repeat(25)]),
    ).rejects.toThrow();
    await db.query("insert into closing_sent (day, kind) values ('2026-12-05', 'start')");
    await expect(db.query("insert into closing_sent (day, kind) values ('2026-12-05', 'start')")).rejects.toThrow();
    await expect(db.query("insert into closing_sent (day, kind) values ('2026-12-05', 'shout')")).rejects.toThrow();
    const can = await db.query<{ a: boolean; b: boolean; rls: number }>(
      "select has_table_privilege('anon', 'public.closing_ticks', 'select') a, has_table_privilege('authenticated', 'public.closing_lines', 'select') b, (select count(*)::int from pg_class where relname in ('closing_lines','closing_ticks','closing_sent') and relrowsecurity) rls",
    );
    expect(can.rows[0]).toEqual({ a: false, b: false, rls: 3 });
    await db.exec('delete from closing_lines; delete from closing_ticks; delete from closing_sent');
  });

  it('the store keeps only well-formed rows, each move once, and is for the server alone (0031)', async () => {
    await db.query(
      "insert into shelf_things (id, shelf, name, pic, unit, step) values ('straws', 'packaging', 'Straws', 'cups', 'pc', 10)",
    );
    for (const [sql, args] of [
      [
        "insert into shelf_things (id, shelf, name, pic, unit, step) values ('x1', 'garage', 'X', 'cups', 'pc', 10)",
        [],
      ],
      [
        "insert into shelf_things (id, shelf, name, pic, unit, step) values ('x2', 'packaging', $1, 'cups', 'pc', 10)",
        ['x'.repeat(31)],
      ],
      [
        "insert into shelf_things (id, shelf, name, pic, unit, step) values ('x3', 'packaging', 'X', 'cups', 'box', 10)",
        [],
      ],
      [
        "insert into shelf_things (id, shelf, name, pic, unit, step) values ('x4', 'packaging', 'X', 'cups', 'pc', 0)",
        [],
      ],
      ["insert into shelf_moves (key, thing, kind, qty) values ('bad key!', 'bowls', 'count', 1)", []],
      ["insert into shelf_moves (key, thing, kind, qty) values ('kkkkkkkk2', 'bowls', 'stolen', 1)", []],
      ["insert into shelf_moves (key, thing, kind, qty) values ('kkkkkkkk3', 'bowls', 'count', -1)", []],
      ["insert into shelf_moves (key, thing, kind, qty, why) values ('kkkkkkkk4', 'bowls', 'threw', 1, 'lost')", []],
      ["insert into shelf_tubs (id, thing, day, qty) values ('tub-00001', 'batter', '2026-12-13', 2000000)", []],
    ] as [string, string[]][])
      await expect(db.query(sql, args)).rejects.toThrow();
    await db.query(
      "insert into shelf_moves (key, thing, kind, qty, paid) values ('kkkkkkkk1', 'bowls', 'bought', 500, 450)",
    );
    await expect(
      db.query("insert into shelf_moves (key, thing, kind, qty) values ('kkkkkkkk1', 'bowls', 'count', 1)"),
    ).rejects.toThrow();
    await db.query("insert into shelf_tubs (id, thing, day, qty) values ('tub-00001', 'batter', '2026-12-13', 6000)");
    await db.query("insert into shelf_sent (day, kind) values ('2026-12-13', 'low')");
    await expect(db.query("insert into shelf_sent (day, kind) values ('2026-12-13', 'low')")).rejects.toThrow();
    const can = await db.query<{ a: boolean; b: boolean; rls: number }>(
      "select has_table_privilege('anon', 'public.shelf_moves', 'select') a, has_table_privilege('authenticated', 'public.shelf_tubs', 'insert') b, (select count(*)::int from pg_class where relname in ('shelf_things','shelf_moves','shelf_tubs','shelf_marks','shelf_sent') and relrowsecurity) rls",
    );
    expect(can.rows[0]).toEqual({ a: false, b: false, rls: 5 });
    await db.exec('delete from shelf_things; delete from shelf_moves; delete from shelf_tubs; delete from shelf_sent');
  });

  it('menu opens keep a time and one short word, and are for the server alone (0028)', async () => {
    await db.query("insert into page_opens (what) values ('menu'), ('menu-google')");
    for (const bad of ['', 'Menu', 'menu google', '9menu', 'x'.repeat(25), "menu'; drop table orders; --"])
      await expect(db.query('insert into page_opens (what) values ($1)', [bad]), bad).rejects.toThrow();
    const got = await db.query<{ n: number; cols: string }>(
      "select (select count(*)::int from page_opens) n, (select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'page_opens') cols",
    );
    expect(got.rows[0]).toEqual({ n: 2, cols: 'id,at,what' }); // nothing about the phone
    const can = await db.query<{ a: boolean; b: boolean; rls: boolean }>(
      "select has_table_privilege('anon', 'public.page_opens', 'select') a, has_table_privilege('authenticated', 'public.page_opens', 'insert') b, (select relrowsecurity from pg_class where relname = 'page_opens') rls",
    );
    expect(can.rows[0]).toEqual({ a: false, b: false, rls: true });
    await db.exec('delete from page_opens');
  });

  it('wrong PINs keep a time and a scramble of the address, never the PIN, for the server alone (0030)', async () => {
    await db.query("insert into pin_failures (who) values ('0123456789abcdef'), ('0123456789abcdef')");
    for (const bad of ['', '203.0.113.7', '0123456789ABCDEF', '0123456789abcde', '0123456789abcdef0', '2468'])
      await expect(db.query('insert into pin_failures (who) values ($1)', [bad]), bad).rejects.toThrow();
    const got = await db.query<{ n: number; cols: string }>(
      "select (select count(*)::int from pin_failures) n, (select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'pin_failures') cols",
    );
    expect(got.rows[0]).toEqual({ n: 2, cols: 'id,at,who' });
    const can = await db.query<{ a: boolean; b: boolean; rls: boolean }>(
      "select has_table_privilege('anon', 'public.pin_failures', 'select') a, has_table_privilege('authenticated', 'public.pin_failures', 'insert') b, (select relrowsecurity from pg_class where relname = 'pin_failures') rls",
    );
    expect(can.rows[0]).toEqual({ a: false, b: false, rls: true });
    await db.exec('delete from pin_failures');
  });

  it('kiosk visits keep a diary and nothing about the customer, apart from orders, for the server alone (0029)', async () => {
    await db.query(
      'insert into kiosk_visits (id, started_at, secs, ended, reached, orders, total, items, steps) values (\'visit-0001\', now(), 80, \'paid\', \'done\', \'["an-order-that-does-not-exist"]\', 219, 1, \'[{"t":0,"k":"screen","v":"menu"}]\')',
    );
    const row = (over: string) =>
      db.query(`insert into kiosk_visits (id, started_at, secs, ended, reached) values ${over}`);
    for (const bad of [
      "('short', now(), 1, 'paid', 'done')",
      "('has spaces in it', now(), 1, 'paid', 'done')",
      "('visit-0002', now(), -1, 'paid', 'done')",
      "('visit-0003', now(), 1, 'Paid!', 'done')",
      "('visit-0004', now(), 1, 'paid', 'a screen with a long name')",
      "('visit-0001', now(), 1, 'paid', 'done')", // the same visit twice
    ])
      await expect(row(bad), bad).rejects.toThrow();
    await expect(
      db.query(
        "insert into kiosk_visits (id, started_at, secs, ended, reached, steps) values ('visit-0005', now(), 1, 'paid', 'done', $1)",
        [JSON.stringify(Array.from({ length: 4000 }, (_, i) => ({ t: i, k: 'screen', v: `menu${Math.random()}` })))],
      ),
    ).rejects.toThrow(); // a diary of absurd size
    const got = await db.query<{ n: number; cols: string; fk: number }>(
      "select (select count(*)::int from kiosk_visits) n, (select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'kiosk_visits') cols, (select count(*)::int from pg_constraint where contype = 'f' and (conrelid = 'public.kiosk_visits'::regclass or confrelid = 'public.kiosk_visits'::regclass)) fk",
    );
    // no name, no number; and no link to or from any other table, so an order can never wait on a visit
    expect(got.rows[0]).toEqual({ n: 1, cols: 'id,started_at,secs,ended,reached,orders,total,items,steps,at', fk: 0 });
    const can = await db.query<{ a: boolean; b: boolean; rls: boolean }>(
      "select has_table_privilege('anon', 'public.kiosk_visits', 'select') a, has_table_privilege('authenticated', 'public.kiosk_visits', 'insert') b, (select relrowsecurity from pg_class where relname = 'kiosk_visits') rls",
    );
    expect(can.rows[0]).toEqual({ a: false, b: false, rls: true });
    await db.exec('delete from kiosk_visits');
  });

  it('migrations can run twice (safe to re-run in Supabase)', async () => {
    for (const f of readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort())
      await db.exec(readFileSync(path.join(dir, f), 'utf8'));
  });

  it('saves a menu edit in one go: only the given fields change, null resets, history is written', async () => {
    const edit = (item: object, options: object[] = [], events: object[] = []) =>
      db.query('select save_menu_edit($1, $2::jsonb, $3::jsonb, $4::jsonb)', [
        'thatte-idli',
        JSON.stringify(item),
        JSON.stringify(options),
        JSON.stringify(events),
      ]);
    await edit(
      { price: 99, name: 'Big Thatte Idli' },
      [{ group_id: 'idliExtras', option_id: 'ghee', price: 20 }],
      [{ kind: 'price', subject: 'Thatte Idli', before: '₹89', after: '₹99' }],
    );
    await edit({ sold_out_on: '2026-11-13' });
    const row = async () =>
      (
        await db.query<{ name: string | null; price: number | null; sold_out_on: Date | string | null }>(
          "select name, price, sold_out_on from menu_overrides where item_id = 'thatte-idli'",
        )
      ).rows[0];
    expect(await row()).toMatchObject({ name: 'Big Thatte Idli', price: 99 }); // the second edit left them alone
    expect((await row()).sold_out_on).not.toBeNull();
    await edit({ name: null, sold_out_on: null });
    expect(await row()).toMatchObject({ name: null, price: 99, sold_out_on: null });
    expect(
      (await db.query<{ price: number }>("select price from option_overrides where option_id = 'ghee'")).rows[0].price,
    ).toBe(20);
    expect(
      (await db.query<{ n: number }>("select count(*)::int n from admin_events where subject = 'Thatte Idli'")).rows[0]
        .n,
    ).toBe(1);
    // a bad value fails the whole edit: nothing is half-saved
    await expect(edit({ price: 119 }, [{ group_id: 'idliExtras', option_id: 'sambar', price: -5 }])).rejects.toThrow();
    expect((await row()).price).toBe(99);
    const can = await db.query<{ anon: boolean }>(
      "select has_function_privilege('anon', 'save_menu_edit(text,jsonb,jsonb,jsonb)', 'execute') anon",
    );
    expect(can.rows[0].anon).toBe(false);
  });

  it('records which migrations have run, matching lib/migrations.ts and the folder', async () => {
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => f.replace('.sql', ''));
    expect(files).toEqual(MIGRATIONS);
    const applied = (await db.query<{ name: string }>('select name from schema_migrations order by name')).rows.map(
      (r) => r.name,
    );
    expect(applied).toEqual(MIGRATIONS);
  });
});
