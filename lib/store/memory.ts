// In-memory store: one Node process holds today's orders. Used for local dev, demos and tests.
// (On Vercel each serverless instance has its own memory, so production must use Supabase.)
import { randomUUID } from 'node:crypto';
import {
  canMove,
  givenOf,
  tickAgainst,
  tickProblem,
  FIRST_TOKEN,
  formatToken,
  HANDED_MIN,
  isPaid,
  istDay,
  LIVE,
  LIVE_HOURS,
  UPI_OPEN_MIN,
  type AdminEvent,
  type GatewayPayment,
  type Order,
  type OrderEvent,
  type OrderStatus,
  type PlaceOrderInput,
  financialYear,
  invoiceNumber,
  unticked,
  waitedMs,
  isTestId,
} from '../orders';
import { DEFAULT_SETTINGS, type Customer, type DiscountCode, type KioskSettings } from '../discounts';
import type { InboxMsg } from '../inbox';
import { WA_OFF, type WaKind, type WaRow, type WaSettings, type WaStatus } from '../whatsapp';
import { optionKey, type CustomItem, type ExtrasLayout, type Overrides, type SectionsLayout } from '../menu';
import type { LayoutPatch, MenuEdit } from './index';
import { StoreError } from './error';
import { memoryTestBackend, TestOrders } from './testrun';
import { MemoryMoney } from './memory-money';
import { MIGRATIONS } from '../migrations';
import type { DbStats } from '../tech';

interface ItemRow {
  name: string | null;
  desc: string | null;
  price: number | null;
  soldOutOn: string | null;
}

export { StoreError } from './error';
export { MAX_DEVICES, MAX_ERRORS, MAX_SUBS, MAX_TIMINGS, sortAlerts } from './memory-system';

export class MemoryStore extends MemoryMoney {
  readonly kind = 'memory' as const;
  private orders = new Map<string, Order>();
  private byKey = new Map<string, string>();
  private counters = new Map<string, number>();
  private items = new Map<string, ItemRow>();
  private dishes = new Map<string, CustomItem>();
  private invoices = new Map<string, number>(); // financial year → last invoice number given
  // The next invoice number, as the database's trigger gives it: at the moment an order is paid.
  private invoice(paidAt: string) {
    const fy = financialYear(paidAt);
    const n = (this.invoices.get(fy) ?? 0) + 1;
    this.invoices.set(fy, n);
    return invoiceNumber(fy, n);
  }
  private layout = {
    hidden: [] as string[],
    order: [] as string[],
    sections: {} as SectionsLayout,
    extras: {} as ExtrasLayout,
  };
  private options = new Map<string, number>();
  private events: AdminEvent[] = [];
  private history = new Map<string, OrderEvent[]>(); // per order, as the database's trigger writes it
  private log(id: string, e: Omit<OrderEvent, 'at'>) {
    this.history.set(id, [...(this.history.get(id) ?? []), { ...e, at: new Date().toISOString() }]);
  }
  private phones = new Map<string, string>(); // order id -> phone; kept out of the order itself
  private consents = new Map<string, boolean>(); // phone -> agreed to offers on WhatsApp?
  private codes = new Map<string, DiscountCode & { createdAt: number }>();
  // MEMORY_CASH=1 starts with cash and card taken at the kiosk: the browser tests use cash to place orders
  // without a payment step. Everywhere else the switch starts off, as in the database.
  private settings: KioskSettings = {
    ...DEFAULT_SETTINGS,
    cash: process.env.MEMORY_CASH === '1',
    card: process.env.MEMORY_CASH === '1',
  };

  static shared(): MemoryStore {
    const g = globalThis as unknown as { __benneMemoryStore?: MemoryStore };
    return (g.__benneMemoryStore ??= new MemoryStore());
  }

  async placeOrder(input: PlaceOrderInput): Promise<Order> {
    const existing = this.byKey.get(input.key);
    if (existing) return this.orders.get(existing)!;
    const day = istDay();
    // MEMORY_FIRST_TOKEN: the browser tests were written when a day started at 1
    const first = Number(process.env.MEMORY_FIRST_TOKEN) || FIRST_TOKEN;
    const n = (this.counters.get(day) ?? first - 1) + 1;
    this.counters.set(day, n);
    const now = new Date().toISOString();
    const { discountShort: _short, ...priced } = input.priced;
    const order: Order = {
      ...priced,
      discountCode: priced.discountCode ?? null,
      id: randomUUID(),
      token: formatToken(n),
      tokenDay: day,
      type: input.type,
      customerName: input.customerName,
      payMethod: input.payMethod,
      status: input.payMethod === 'upi' ? 'pending_payment' : 'awaiting_cash', // card and cash are paid at the counter
      createdAt: now,
      updatedAt: now,
      paidAt: null,
      readyAt: null,
    };
    this.orders.set(order.id, order);
    this.byKey.set(input.key, order.id);
    this.log(order.id, { kind: 'placed', from: null, to: order.status, note: null });
    if (input.customerPhone) this.phones.set(order.id, input.customerPhone);
    return order;
  }

  async findByCheckout(key: string) {
    let hit: { order: Order; fingerprint: string | null } | null = null;
    for (const [stored, id] of this.byKey) {
      if (stored !== key && !stored.startsWith(`${key}:`)) continue;
      const order = this.orders.get(id)!;
      if (!hit || order.createdAt >= hit.order.createdAt)
        hit = { order, fingerprint: stored === key ? null : stored.slice(key.length + 1) };
    }
    return hit;
  }

  // A test run's orders, kept apart (lib/store/testrun.ts).
  private tests = new TestOrders(memoryTestBackend());
  testRun = () => this.tests.run();
  testRunOn = () => this.tests.on();
  setTestRun = (until: string | null) => this.tests.setRun(until);
  placeTestOrder = (input: PlaceOrderInput) => this.tests.place(input);

  async getOrder(id: string) {
    return this.orders.get(id) ?? (await this.tests.get(id));
  }

  async listLive() {
    const since = Date.now() - LIVE_HOURS * 3600_000;
    const recent = Date.now() - HANDED_MIN * 60_000;
    const openQr = Date.now() - UPI_OPEN_MIN * 60_000;
    return [...this.orders.values(), ...(await this.tests.live())]
      .filter(
        (o) =>
          (LIVE.includes(o.status) && Date.parse(o.createdAt) > since) ||
          (o.status === 'handed_over' && Date.parse(o.updatedAt) > recent) ||
          (o.status === 'pending_payment' && Date.parse(o.createdAt) > openQr),
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async listToday() {
    const day = istDay();
    // reverse first so orders placed in the same millisecond still come out newest first
    return [...this.orders.values()]
      .reverse()
      .filter((o) => o.tokenDay === day)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listCollected(limit: number) {
    const day = istDay();
    return [...this.orders.values()]
      .filter((o) => o.tokenDay === day && o.status === 'handed_over')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map((o) => ({ id: o.id, token: o.token, waited: waitedMs(o) }));
  }

  async setStatus(id: string, to: OrderStatus, from?: OrderStatus) {
    const test = isTestId(id) ? await this.tests.setStatus(id, to, from) : null;
    if (test) return test;
    const o = this.orders.get(id);
    if (!o) throw new StoreError('Order not found', 404);
    if (o.status === to) return o;
    if (from && o.status !== from) throw new StoreError(`Order ${o.token} was just changed on another screen`, 409);
    if (!canMove(o.status, to)) throw new StoreError(`Can't move ${o.token} from ${o.status} to ${to}`, 409);
    const now = new Date().toISOString();
    const next: Order = {
      ...o,
      status: to,
      updatedAt: now,
      paidAt: o.paidAt ?? (to === 'new' ? now : null),
      invoiceNo: o.invoiceNo ?? (to === 'new' && !o.paidAt ? this.invoice(now) : null),
      readyAt: to === 'ready' ? now : to === 'cooking' ? null : o.readyAt,
      given: unticked(o, to) ? [] : o.given,
    };
    this.orders.set(id, next);
    this.log(id, { kind: 'status', from: o.status, to, note: null });
    return next;
  }

  async setGiven(id: string, line: number, count: number, from?: number) {
    const test = isTestId(id) ? await this.tests.setGiven(id, line, count, from) : null;
    if (test) return test;
    const o = this.orders.get(id);
    if (!o) throw new StoreError('Order not found', 404);
    const bad = tickProblem(o, line, count);
    if (bad) throw new StoreError(bad.message, bad.status);
    const seen = tickAgainst(o, line, count, from);
    if (seen === 'stale') throw new StoreError(`Order ${o.token} was just changed on another screen`, 409);
    if (seen === 'same') return o;
    const given = givenOf(o);
    given[line] = count;
    const next: Order = { ...o, given, status: 'cooking', updatedAt: new Date().toISOString() };
    this.orders.set(id, next);
    if (o.status === 'new') this.log(id, { kind: 'status', from: 'new', to: 'cooking', note: null });
    return next;
  }

  async confirmPayment(id: string, p: GatewayPayment) {
    const o = this.orders.get(id);
    if (!o) throw new StoreError('Order not found', 404);
    if (isPaid(o)) return o; // already paid (this payment again, or staff got there first)
    if (o.status === 'cancelled') throw new StoreError(`Order ${o.token} is cancelled and can't take a payment`, 409);
    const now = new Date().toISOString();
    const next: Order = {
      ...o,
      status: 'new',
      updatedAt: now,
      paidAt: now,
      invoiceNo: this.invoice(now),
      payGateway: p.gateway,
      payRef: p.ref,
    };
    this.orders.set(id, next);
    const name = p.gateway[0].toUpperCase() + p.gateway.slice(1);
    this.log(id, {
      kind: 'status',
      from: o.status,
      to: 'new',
      note: `${name} ${p.ref}${p.bankRef ? ` · UPI ref ${p.bankRef}` : ''}`,
    });
    return next;
  }

  async listOrderEvents(id: string) {
    return this.history.get(id) ?? [];
  }

  async listRange(fromDay: string, toDay: string) {
    return [...this.orders.values()]
      .filter((o) => o.tokenDay >= fromDay && o.tokenDay <= toDay)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async refund(id: string, reason: string) {
    const o = this.orders.get(id);
    if (!o) throw new StoreError('Order not found', 404);
    if (o.refundedAt) throw new StoreError(`Order ${o.token} is already refunded`, 409);
    if (!isPaid(o))
      throw new StoreError(`Order ${o.token} isn't paid, so there's nothing to refund. Cancel it instead.`, 409);
    const next: Order = {
      ...o,
      refundedAt: new Date().toISOString(),
      refundReason: reason,
      refundAmount: o.total,
      updatedAt: new Date().toISOString(),
    };
    this.orders.set(id, next);
    this.log(id, { kind: 'refund', from: null, to: null, note: `₹${o.total} · ${reason}` });
    return next;
  }

  async getOverrides(): Promise<Overrides> {
    const today = istDay();
    const items: Overrides['items'] = {};
    for (const [id, r] of this.items)
      items[id] = { name: r.name, desc: r.desc, price: r.price, soldOut: r.soldOutOn === today };
    return {
      items,
      options: Object.fromEntries(this.options),
      custom: [...this.dishes.values()].map((d) => ({ ...d, groups: [...d.groups] })),
      hidden: [...this.layout.hidden],
      order: [...this.layout.order],
      sections: structuredClone(this.layout.sections),
      extras: structuredClone(this.layout.extras),
    };
  }

  async saveDish(d: CustomItem, event: Omit<AdminEvent, 'at'> | null) {
    this.dishes.set(d.id, { ...d, groups: [...d.groups] });
    if (event) await this.addEvent(event);
  }

  async deleteDish(id: string, event: Omit<AdminEvent, 'at'>) {
    if (!this.dishes.delete(id)) throw new StoreError('No such dish', 404);
    await this.addEvent(event);
  }

  async saveLayout(patch: LayoutPatch, event: Omit<AdminEvent, 'at'> | null) {
    if (patch.sections) this.layout.sections = structuredClone(patch.sections);
    if (patch.extras) this.layout.extras = structuredClone(patch.extras);
    if (patch.hidden) this.layout.hidden = [...patch.hidden];
    if (patch.order) this.layout.order = [...patch.order];
    if (event) await this.addEvent(event);
  }

  async savePhoto(jpeg: Uint8Array) {
    return `data:image/jpeg;base64,${Buffer.from(jpeg).toString('base64')}`; // no file store in memory
  }

  async saveMenuEdit(e: MenuEdit) {
    const r: ItemRow = { ...(this.items.get(e.itemId) ?? { name: null, desc: null, price: null, soldOutOn: null }) };
    if (e.patch.name !== undefined) r.name = e.patch.name;
    if (e.patch.desc !== undefined) r.desc = e.patch.desc;
    if (e.patch.price !== undefined) r.price = e.patch.price;
    if (e.patch.soldOut !== undefined) r.soldOutOn = e.patch.soldOut ? istDay() : null;
    if (Object.keys(e.patch).length) this.items.set(e.itemId, r);
    for (const o of e.options) this.options.set(optionKey(o.groupId, o.optionId), o.price);
    for (const ev of e.events) await this.addEvent(ev);
  }

  async addEvent(e: Omit<AdminEvent, 'at'>) {
    this.events.unshift({ ...e, at: new Date().toISOString() });
  }

  async listEvents(limit = 100) {
    return this.events.slice(0, limit);
  }

  async listCodes() {
    return [...this.codes.values()].sort((a, b) => b.createdAt - a.createdAt).map(({ createdAt: _c, ...c }) => c);
  }

  async getCode(code: string) {
    const c = this.codes.get(code);
    if (!c) return null;
    const { createdAt: _c, ...rest } = c;
    return rest;
  }

  async saveCode(c: DiscountCode, event: Omit<AdminEvent, 'at'>) {
    // one open offer at a time: making this code it takes it off every other (the database's trigger does the same)
    if (c.auto) for (const o of this.codes.values()) o.auto = false;
    this.codes.set(c.code, { ...c, createdAt: this.codes.get(c.code)?.createdAt ?? Date.now() + this.codes.size });
    await this.addEvent(event);
  }

  async deleteCode(code: string, event: Omit<AdminEvent, 'at'>) {
    if (!this.codes.delete(code)) throw new StoreError('No such code', 404);
    await this.addEvent(event);
  }

  async getSettings() {
    return { ...this.settings };
  }

  async saveSettings(patch: Partial<KioskSettings>, events: Omit<AdminEvent, 'at'>[]) {
    this.settings = { ...this.settings, ...patch };
    for (const e of events) await this.addEvent(e);
    return { ...this.settings };
  }

  async listCustomers(): Promise<Customer[]> {
    const by = new Map<string, Customer>();
    const paid = [...this.orders.values()]
      .filter((o) => isPaid(o) && this.phones.has(o.id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const o of paid) {
      const phone = this.phones.get(o.id)!;
      const c = by.get(phone) ?? {
        phone,
        name: null,
        orders: 0,
        spent: 0,
        firstOrderAt: o.createdAt,
        lastOrderAt: o.createdAt,
      };
      c.orders += 1;
      c.spent += o.refundedAt ? 0 : o.total;
      c.name = o.customerName ?? c.name;
      c.lastOrderAt = o.createdAt;
      by.set(phone, c);
    }
    return [...by.values()].sort((a, b) => b.lastOrderAt.localeCompare(a.lastOrderAt));
  }

  async listByPhone(phone: string, fromDay: string) {
    return [...this.orders.values()]
      .filter((o) => this.phones.get(o.id) === phone && o.tokenDay >= fromDay)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async phoneOf(orderId: string) {
    return this.phones.get(orderId) ?? null;
  }
  async setPhone(orderId: string, phone: string) {
    const o = this.orders.get(orderId);
    if (!o) throw new StoreError('Order not found', 404);
    if (this.phones.has(orderId)) throw new StoreError(`Order ${o.token} already has a number`, 409);
    this.phones.set(orderId, phone);
  }
  async saveConsent(phone: string, ok: boolean) {
    if (ok || !this.consents.has(phone)) this.consents.set(phone, ok);
  }
  async listConsents() {
    return Object.fromEntries(this.consents);
  }

  // WhatsApp messages (lib/whatsapp.ts). MEMORY_WA=1 starts with both switches on, for the browser tests.
  private wa: WaSettings =
    process.env.MEMORY_WA === '1' ? { bill: true, review: true, since: istDay() } : { ...WA_OFF };
  private waLog = new Map<string, WaRow>(); // "order id/kind" -> the message
  async getWa() {
    return { ...this.wa };
  }
  async saveWa(patch: Partial<WaSettings>, events: Omit<AdminEvent, 'at'>[]) {
    this.wa = { ...this.wa, ...patch };
    for (const e of events) await this.addEvent(e);
    return { ...this.wa };
  }
  async waQueue(orderId: string, kind: WaKind, phone: string) {
    const k = `${orderId}/${kind}`;
    if (!this.waLog.has(k))
      this.waLog.set(k, { orderId, kind, phone, status: 'queued', error: null, at: new Date().toISOString() });
  }
  async waRows(sinceIso: string, status?: WaStatus) {
    return [...this.waLog.values()]
      .filter((r) => r.at >= sinceIso && (!status || r.status === status))
      .sort((a, b) => a.at.localeCompare(b.at))
      .map((r) => ({ ...r }));
  }
  async waMove(orderId: string, kind: WaKind, from: WaStatus, to: WaStatus, error: string | null) {
    const r = this.waLog.get(`${orderId}/${kind}`);
    if (!r || r.status !== from) return false;
    // checked and set in one go (nothing is awaited in between), as the database's unique index does
    const going = (x: WaRow) =>
      x.kind === 'review' && x.phone === r.phone && (x.status === 'sent' || x.status === 'sending');
    if (kind === 'review' && to === 'sending' && [...this.waLog.values()].some(going)) return false;
    r.status = to;
    r.error = error;
    return true;
  }
  async waReviewed(phone: string) {
    return [...this.waLog.values()].some(
      (r) => r.kind === 'review' && r.phone === phone && (r.status === 'sent' || r.status === 'sending'),
    );
  }

  private inbox = new Map<string, InboxMsg>();
  private inboxAside = new Map<string, string>();
  async inboxAdd(m: InboxMsg) {
    if (this.inbox.has(m.id)) return false;
    this.inbox.set(m.id, { ...m });
    return true;
  }
  async inboxSince(sinceIso: string, phone?: string) {
    return [...this.inbox.values()]
      .filter((m) => m.at >= sinceIso && (!phone || m.phone === phone))
      .sort((a, b) => a.at.localeCompare(b.at))
      .map((m) => ({ ...m }));
  }
  async inboxDone(phone: string, atIso: string) {
    this.inboxAside.set(phone, atIso);
  }
  async inboxDones() {
    return Object.fromEntries(this.inboxAside);
  }

  async dbStats(): Promise<DbStats> {
    const orders = [...this.orders.values()];
    return {
      bytes: null,
      rows: { orders: orders.length, error_log: this.errorCount, timings: this.timingCount },
      firstOrder: orders.map((o) => o.createdAt).sort()[0] ?? null,
    };
  }

  async appliedMigrations() {
    return MIGRATIONS;
  } // nothing to migrate in memory

  reset() {
    this.resetMoney();
    this.orders.clear();
    this.byKey.clear();
    this.counters.clear();
    this.items.clear();
    this.options.clear();
    this.events = [];
    this.phones.clear();
    this.consents.clear();
    this.history.clear();
    this.codes.clear();
    this.settings = { ...DEFAULT_SETTINGS };
  }
}
