// In-memory store: one Node process holds today's orders. Used for local dev, demos and tests.
// (On Vercel each serverless instance has its own memory, so production must use Supabase.)
import { randomUUID } from 'node:crypto';
import {
  canMove,
  givenOf,
  tickProblem,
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
} from '../orders';
import { DEFAULT_SETTINGS, type Customer, type DiscountCode, type KioskSettings } from '../discounts';
import { optionKey, type CustomItem, type ExtrasLayout, type Overrides, type SectionsLayout } from '../menu';
import type { LayoutPatch, MenuEdit, PushSub } from './index';
import { FORGET_MS, type Alert, type Device, type DeviceKind, type ErrorEntry } from '../system';
import { MIGRATIONS } from '../migrations';
import type { DbStats, Timing } from '../tech';

interface ItemRow {
  name: string | null;
  desc: string | null;
  price: number | null;
  soldOutOn: string | null;
}

// A shop has a handful of screens. The caps stop a stranger filling the tables through the two
// open endpoints (/api/beat and /api/log).
export const MAX_DEVICES = 40;
export const MAX_ERRORS = 500;
export const MAX_TIMINGS = 5000; // about a week of a busy counter
export const MAX_SUBS = 20; // phones with notifications on
// open alerts first (newest first), then the cleared ones (latest first)
export const sortAlerts = (a: Alert[]) =>
  a.sort(
    (x, y) =>
      Number(!!x.clearedAt) - Number(!!y.clearedAt) ||
      (y.clearedAt ?? y.firstAt).localeCompare(x.clearedAt ?? x.firstAt),
  );

export class StoreError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export class MemoryStore {
  readonly kind = 'memory' as const;
  private orders = new Map<string, Order>();
  private byKey = new Map<string, string>();
  private counters = new Map<string, number>();
  private items = new Map<string, ItemRow>();
  private dishes = new Map<string, CustomItem>();
  private devices = new Map<string, Device>();
  private subs = new Map<string, PushSub>();
  private alerts = new Map<string, Alert>();
  private keys = new Map<string, string>();
  private errors: ErrorEntry[] = [];
  private timings: Timing[] = [];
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
    const n = (this.counters.get(day) ?? 0) + 1;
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

  async getOrder(id: string) {
    return this.orders.get(id) ?? null;
  }

  async listLive() {
    const since = Date.now() - LIVE_HOURS * 3600_000;
    const recent = Date.now() - HANDED_MIN * 60_000;
    const openQr = Date.now() - UPI_OPEN_MIN * 60_000;
    return [...this.orders.values()]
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

  async setGiven(id: string, line: number, count: number) {
    const o = this.orders.get(id);
    if (!o) throw new StoreError('Order not found', 404);
    const bad = tickProblem(o, line, count);
    if (bad) throw new StoreError(bad.message, bad.status);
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

  async beat(d: { id: string; kind: DeviceKind; screen: string | null; build: string | null }) {
    const now = new Date().toISOString();
    if (!this.devices.has(d.id) && this.devices.size >= MAX_DEVICES) return;
    const was = this.devices.get(d.id);
    this.devices.set(d.id, { ...d, firstSeen: was?.firstSeen ?? now, seenAt: now, shop: was?.shop ?? false });
  }

  async listDevices() {
    const since = Date.now() - FORGET_MS;
    return [...this.devices.values()]
      .filter((d) => Date.parse(d.seenAt) > since)
      .sort((a, b) => b.seenAt.localeCompare(a.seenAt));
  }

  async markDevice(id: string, shop: boolean) {
    const d = this.devices.get(id);
    if (!d) throw new StoreError('No such screen', 404);
    // one shop screen of each kind: picking this one lets go of the other
    if (shop) for (const o of this.devices.values()) if (o.kind === d.kind) o.shop = false;
    d.shop = shop;
  }

  async forgetDevices(id: string | null) {
    if (id) {
      if (!this.devices.delete(id)) throw new StoreError('No such screen', 404);
      return 1;
    }
    const gone = [...this.devices.values()].filter((d) => !d.shop);
    for (const d of gone) this.devices.delete(d.id);
    return gone.length;
  }

  async logError(e: Omit<ErrorEntry, 'at'>) {
    this.errors.unshift({ ...e, at: new Date().toISOString() });
    this.errors.length = Math.min(this.errors.length, MAX_ERRORS);
  }

  async listErrors(limit = 50) {
    return this.errors.slice(0, limit);
  }

  async logTiming(t: Omit<Timing, 'at'>) {
    this.timings.unshift({ ...t, at: new Date().toISOString() });
    this.timings.length = Math.min(this.timings.length, MAX_TIMINGS);
  }
  async listTimings(limit = MAX_TIMINGS) {
    return this.timings.slice(0, limit);
  }
  async dbStats(): Promise<DbStats> {
    const orders = [...this.orders.values()];
    return {
      bytes: null,
      rows: { orders: orders.length, error_log: this.errors.length, timings: this.timings.length },
      firstOrder: orders.map((o) => o.createdAt).sort()[0] ?? null,
    };
  }

  async listSubs() {
    return [...this.subs.values()];
  }
  async saveSub(s: PushSub) {
    if (!this.subs.has(s.endpoint) && this.subs.size >= MAX_SUBS) return;
    this.subs.set(s.endpoint, { ...s });
  }
  async dropSub(endpoint: string) {
    this.subs.delete(endpoint);
  }
  async openAlert(a: Pick<Alert, 'key' | 'level' | 'text' | 'hint'>) {
    const was = this.alerts.get(a.key);
    if (was && !was.clearedAt) return false;
    this.alerts.set(a.key, { ...a, firstAt: new Date().toISOString(), clearedAt: null });
    return true;
  }
  async clearAlerts(keys: string[]) {
    const now = new Date().toISOString();
    for (const k of keys) {
      const a = this.alerts.get(k);
      if (a && !a.clearedAt) this.alerts.set(k, { ...a, clearedAt: now });
    }
  }
  async listAlerts(limit = 30) {
    return sortAlerts([...this.alerts.values()]).slice(0, limit);
  }
  async getKey(name: string) {
    return this.keys.get(name) ?? null;
  }
  async setKeyOnce(name: string, value: string) {
    if (!this.keys.has(name)) this.keys.set(name, value);
    return this.keys.get(name)!;
  }

  async appliedMigrations() {
    return MIGRATIONS;
  } // nothing to migrate in memory

  reset() {
    this.orders.clear();
    this.byKey.clear();
    this.counters.clear();
    this.items.clear();
    this.options.clear();
    this.events = [];
    this.phones.clear();
    this.history.clear();
    this.codes.clear();
    this.settings = { ...DEFAULT_SETTINGS };
  }
}
