// What the owner app asks the server; every call carries the owner PIN.
import type { ClosingView, Group } from '../closing';
import type { ShelfId, StoreView, Unit as ShelfUnit } from '../shelf';
import type { CodeStats } from '../codestats';
import type { Customer, DiscountCode, KioskSettings } from '../discounts';
import { type Alert, type Device, type ErrorEntry, type Problem } from '../system';
import type { TechReport } from '../tech';
import type { Visit } from '../visit';
import type { Road } from '../visitroad';
import type { CustomItem, Overrides } from '../menu';
import type { Usual } from '../money-add';
import type { MoneySummary, MonthlyCost, PaidWith, SpendItem, SpendKind, Tile, Trip, Unit } from '../money';
import type { AdminEvent, Order, OrderEvent } from '../orders';
import type { SeenCounts } from '../seen';
import type { StockCount } from '../stock';
import type { Summary, WeekAgo } from '../reports';
import { ApiError, call, callList, callOrder } from './http';

const pinHeader = (pin: string) => ({ 'x-staff-pin': pin });
export interface Report {
  from: string;
  to: string;
  current: Summary;
  previous: { from: string; to: string; summary: Summary };
  weekAgo?: WeekAgo; // only for a single day
}
export interface VisitsDay {
  day: string;
  days: number;
  road: Road;
  visits: Visit[];
  paid: string[];
}
export interface SystemReport {
  now: string;
  build: string;
  screens?: string; // the shop screens' own version (absent from a server before it had one)
  store: string;
  payments: string;
  testMode: boolean;
  devices: Device[];
  errors: ErrorEntry[];
  problems: Problem[];
  alerts: Alert[]; // what was announced to the owner's phone: open ones first
  phones: number; // phones with notifications on
  card?: SeenCounts; // menus opened from the table card (absent from a server before it counted)
}
// until: when the run switches itself off (null: none is on). orders: today's test orders.
// Owner app → Offers → WhatsApp (lib/whatsapp.ts)
export interface WhatsApp {
  settings: { bill: boolean; review: boolean; since: string | null };
  ready: boolean; // are the account's keys set?
  day: { bills: number; reviews: number; failed: number; waiting: number; lastError: string | null }; // the last 24 hours
}
export interface TestRun {
  until: string | null;
  orders: number;
}
export const admin = {
  report: (pin: string, from: string, to: string) =>
    call<Report>(`/api/admin/report?from=${from}&to=${to}`, { headers: pinHeader(pin) }),
  // `count`: a dry run, the figures as they would be with that count saved (nothing is written)
  money: (pin: string, from: string, to: string, count?: StockCount) =>
    call<MoneyReport>(
      `/api/admin/money?from=${from}&to=${to}` + (count ? `&countDay=${count.day}&countAmount=${count.amount}` : ''),
      { headers: pinHeader(pin) },
    ),
  moneyChange: <T = unknown>(pin: string, b: MoneyChange) =>
    call<T>('/api/admin/money', { method: 'POST', body: JSON.stringify(b), headers: pinHeader(pin) }),
  // A month's calendar: the days something was added, and the past days with orders and nothing added.
  moneyDays: (pin: string, month: string) =>
    call<{ added: string[]; missed: string[] }>(`/api/admin/money/days?month=${month}`, { headers: pinHeader(pin) }),
  // Today → Closing (app/api/admin/closing): tonight's list, and one change at a time
  // Today → Store and Fridge (app/api/admin/shelf): the shelves, and one change at a time
  shelf: (pin: string) => call<StoreView>('/api/admin/shelf', { headers: pinHeader(pin) }),
  shelfChange: (pin: string, b: ShelfChange) =>
    call<StoreView>('/api/admin/shelf', { method: 'POST', body: JSON.stringify(b), headers: pinHeader(pin) }),
  closing: (pin: string) => call<ClosingView>('/api/admin/closing', { headers: pinHeader(pin) }),
  closingChange: (pin: string, b: ClosingChange) =>
    call<ClosingView>('/api/admin/closing', { method: 'POST', body: JSON.stringify(b), headers: pinHeader(pin) }),
  events: (pin: string) => callList<AdminEvent>('/api/admin/events', { headers: pinHeader(pin) }),
  ordersOn: (pin: string, day: string) => callList<Order>(`/api/admin/orders?day=${day}`, { headers: pinHeader(pin) }),
  orderEvents: (pin: string, id: string) =>
    callList<OrderEvent>(`/api/admin/orders/${id}/events`, { headers: pinHeader(pin) }),
  // One request per edit: the dish's fields and any extras' prices save together or not at all.
  saveItem: (
    pin: string,
    b: {
      itemId: string;
      name?: string | null;
      desc?: string | null;
      price?: number | null;
      soldOut?: boolean;
      options?: { groupId: string; optionId: string; price: number }[];
    },
  ) => call('/api/admin/menu', { method: 'POST', body: JSON.stringify(b), headers: pinHeader(pin) }),
  // The owner's whole menu (drafts and hidden dishes included) and one change to it at a time.
  dishes: (pin: string) => call<Overrides>('/api/admin/dishes', { headers: pinHeader(pin) }),
  menuChange: (
    pin: string,
    b:
      | { dish: Omit<CustomItem, 'id' | 'live'> & { id?: string } }
      | { publish: string }
      | { discard: string }
      | { delete: string }
      | { hide: string }
      | { show: string }
      | { order: string[] }
      | { section: { id?: string; name: string } }
      | { removeSection: string; withDishes?: boolean }
      | { hideSection: string }
      | { showSection: string }
      | { dealSection: string; on: boolean }
      | { sectionOrder: string[] }
      | { photo: { itemId: string; url: string | null } },
  ) =>
    call<{ dish?: CustomItem }>('/api/admin/dishes', {
      method: 'POST',
      body: JSON.stringify(b),
      headers: pinHeader(pin),
    }),
  // Extras and kitchen notes, one change at a time (see app/api/admin/extras/route.ts).
  extrasChange: (
    pin: string,
    b:
      | { extra: { set: string; id?: string; name: string; price: number } }
      | { hideExtra: string }
      | { showExtra: string }
      | { set: { id?: string; name: string } }
      | { removeSet: string }
      | { dishSets: { itemId: string; sets: string[] } }
      | { dish: { itemId: string; extras?: { id?: string; name: string; price: number }[]; comesWith?: string } }
      | { note: { id?: string; label: string; tone: 'add' | 'less' | null; cats: string[] } }
      | { hideNote: string }
      | { showNote: string },
  ) =>
    call<{ extra?: { id: string }; set?: { id: string; name: string }; note?: { id: string } }>('/api/admin/extras', {
      method: 'POST',
      body: JSON.stringify(b),
      headers: pinHeader(pin),
    }),
  // What the live site is running now, for the owner app's "new version" line. Open to anyone.
  version: () => call<{ build: string }>('/api/version'),
  system: (pin: string) => call<SystemReport>('/api/admin/system', { headers: pinHeader(pin) }),
  // Which devices are the shop's own screens (see app/api/admin/system/route.ts).
  systemChange: (
    pin: string,
    b: { shop: string } | { notShop: string } | { forget: string } | { forgetOthers: true },
  ) => call<{ ok: boolean }>('/api/admin/system', { method: 'POST', body: JSON.stringify(b), headers: pinHeader(pin) }),
  // System → Kiosk: a day (or the last seven) of kiosk visits and their numbers (lib/visitroad.ts)
  visits: (pin: string, days: 1 | 7) => call<VisitsDay>(`/api/admin/visits?days=${days}`, { headers: pinHeader(pin) }),
  tech: (pin: string) => call<TechReport>('/api/admin/tech', { headers: pinHeader(pin) }),
  // The test run (Technical detail): is one on, and start or stop it. Starting takes the staff PIN too.
  testRun: (pin: string) => call<TestRun>('/api/admin/testrun', { headers: pinHeader(pin) }),
  setTestRun: (pin: string, on: boolean, staffPin?: string) =>
    call<TestRun>('/api/admin/testrun', {
      method: 'POST',
      body: JSON.stringify({ on, pin: staffPin }),
      headers: pinHeader(pin),
    }),
  // Try the real InstaCollect with the server's keys: a look-up, a ₹1 QR, cancel it.
  instaCollectCheck: (pin: string) =>
    call<{ steps: { step: string; ok: boolean; detail: string }[] }>('/api/admin/instacollect', {
      method: 'POST',
      headers: pinHeader(pin),
      timeoutMs: 40_000,
    }),
  pushInfo: (pin: string) =>
    call<{ publicKey: string; phones: number }>('/api/admin/push', { headers: pinHeader(pin) }),
  pushChange: (pin: string, b: { subscribe: PushSubscriptionJSON } | { unsubscribe: string } | { test: true }) =>
    call<{ phones?: number; sent?: number }>('/api/admin/push', {
      method: 'POST',
      body: JSON.stringify(b),
      headers: pinHeader(pin),
    }),
  photo: (pin: string, jpeg: Blob) =>
    call<{ url: string }>('/api/admin/photo', {
      method: 'POST',
      body: jpeg,
      timeoutMs: 45_000, // a photo on a slow connection
      headers: { ...pinHeader(pin), 'Content-Type': 'image/jpeg' },
    }),
  refund: (pin: string, id: string, reason: string) =>
    callOrder<Order>(`/api/admin/orders/${id}/refund`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
      headers: pinHeader(pin),
    }),
  offers: (pin: string) =>
    call<{
      settings: KioskSettings;
      codes: DiscountCode[];
      today: string;
      stampsAvailable?: boolean;
      stats?: CodeStats | null;
    }>('/api/admin/offers', {
      headers: pinHeader(pin),
    }),
  whatsapp: (pin: string) => call<WhatsApp>('/api/admin/whatsapp', { headers: pinHeader(pin) }),
  setWhatsapp: (pin: string, patch: { bill?: boolean; review?: boolean }) =>
    call<WhatsApp>('/api/admin/whatsapp', { method: 'POST', body: JSON.stringify(patch), headers: pinHeader(pin) }),
  saveSettings: (pin: string, settings: Partial<KioskSettings>) =>
    call<{ settings: KioskSettings }>('/api/admin/offers', {
      method: 'POST',
      body: JSON.stringify({ settings }),
      headers: pinHeader(pin),
    }),
  saveCode: (pin: string, code: Partial<DiscountCode> & { code: string }) =>
    call<{ code: DiscountCode; tookFrom?: string | null }>('/api/admin/offers', {
      method: 'POST',
      body: JSON.stringify({ code }),
      headers: pinHeader(pin),
    }),
  deleteCode: (pin: string, code: string) =>
    call<{ removed: string }>('/api/admin/offers', {
      method: 'POST',
      body: JSON.stringify({ remove: code }),
      headers: pinHeader(pin),
    }),
  customers: (pin: string) => callList<Customer>('/api/admin/customers', { headers: pinHeader(pin) }),
  // CSV comes back as a file; the browser saves it (a plain link can't send the PIN header).
  async download(pin: string, kind: 'bills' | 'gst' | 'dishes' | 'customers', from = '', to = '') {
    const url0 =
      kind === 'customers' ? '/api/admin/customers?format=csv' : `/api/admin/export?kind=${kind}&from=${from}&to=${to}`;
    const r = await fetch(url0, {
      headers: pinHeader(pin),
      cache: 'no-store',
    });
    if (!r.ok)
      throw new ApiError(
        ((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`,
        r.status,
      );
    const url = URL.createObjectURL(await r.blob());
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: kind === 'customers' ? 'benne14-customers.csv' : `benne14-${kind}-${from}-to-${to}.csv`,
    });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};

// Owner app → Money (app/api/admin/money).
export interface MoneyReport {
  ready: boolean; // false until database update 0021_money is run
  today: string;
  summary: MoneySummary;
  tiles: Tile[];
  hiddenItems?: SpendItem[]; // taken off the list (missing from an older server)
  buyers: string[];
  costs: MonthlyCost[];
  trips: Trip[];
  counts: StockCount[]; // the owner's counts of food left, oldest first
  stockReady: boolean; // false until database update 0026_stock_counts is run
  usual: Usual[]; // the everyday rows the add sheet opens with
  repeat: Trip | null; // the latest bill of 4 or more lines, to repeat
}
export type MoneyChange =
  | {
      trip: {
        key: string;
        day: string;
        paidWith: PaidWith;
        buyer: string | null;
        lines: { itemId: string; qty: number | null; unit: Unit | null; amount: number }[];
      };
      replaces?: string | string[]; // saved purchases this one corrects or retries
    }
  | { removeTrip: string }
  | { item: { id?: string; name: string; kind: SpendKind; unit: Unit | null } }
  | { hideItem: string; on?: boolean }
  | { cost: Omit<MonthlyCost, 'id'> & { id?: string } }
  | { removeCost: string }
  | { quiet: string; on?: boolean }
  | { count: StockCount }
  | { uncount: string };
export type { SpendItem };
// Today → Closing (app/api/admin/closing)
export type ClosingChange =
  | { tick: string; by: string; day?: string }
  | { untick: string; day?: string }
  | { line: { id?: string; name: string; grp: Group } }
  | { hide: string; on?: boolean }
  | { order: { grp: Group; ids: string[] }[] };
// Today → Store (app/api/admin/shelf)
export type ShelfChange =
  | { key: string; by?: string; count: { thing: string; qty: number }[] }
  | { key: string; by?: string; bought: { thing: string; qty: number; paid?: number | null } }
  | { key: string; by?: string; threw: { thing: string; qty: number; why: 'spoiled' | 'broken' | 'spilled' } }
  | { key: string; by?: string; made: { thing: string; day: string; qty: number } }
  | { key: string; by?: string; tub: { id: string; qty: number } }
  | { key: string; by?: string; empty: string }
  | { key: string; by?: string; refill: { id: string; qty: number } }
  | { key: string; by?: string; night: { tub: string; qty: number | null }[] }
  | { done: ShelfId }
  | { unmove: string }
  | { thing: { id?: string; shelf: ShelfId; name: string; pic: string; unit: ShelfUnit; step?: number } }
  | { hide: string; on?: boolean }
  | { order: { shelf: ShelfId; ids: string[] }[] };
