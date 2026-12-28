// Order storage. Supabase when its env vars are set; otherwise an in-memory store so the app runs
// (and tests pass) with no database. Only server code imports this.
import 'server-only';
import type { Customer, DiscountCode, KioskSettings } from '../discounts';
import type { Line as ClosingLine, SentKind, Tick } from '../closing';
import type { CustomItem, ExtrasLayout, Overrides, SectionsLayout } from '../menu';
import type { MonthlyCost, Spend, SpendItem } from '../money';
import type { StockCount } from '../stock';
import type { Marks, Move as ShelfMove, Thing as ShelfThing, Tub } from '../shelf';
import type { AdminEvent, Confirmer, GatewayPayment, Order, OrderEvent, OrderStatus, PlaceOrderInput } from '../orders';
import type { WaKind, WaRow, WaSettings, WaStatus } from '../whatsapp';
import type { Alert, Device, DeviceKind, ErrorEntry } from '../system';
import type { Seen } from '../seen';
import type { Visit } from '../visit';
import type { DbStats, Timing } from '../tech';
import { MemoryStore, StoreError } from './memory';
import { supabaseStore } from './supabase';

export interface Store {
  readonly kind: 'memory' | 'supabase';
  placeOrder(input: PlaceOrderInput): Promise<Order>; // idempotent on input.key
  // The latest order placed under this kiosk checkout key, with the request fingerprint it was stored
  // under (null for orders from before fingerprints). Lets the API tell a retry from a changed order.
  findByCheckout(key: string): Promise<{ order: Order; fingerprint: string | null } | null>;
  getOrder(id: string): Promise<Order | null>;
  listLive(): Promise<Order[]>; // unfinished orders from the last LIVE_HOURS (any date), plus just handed over
  listToday(): Promise<Order[]>; // every order placed today, newest first (kitchen history, dashboard)
  // today's last handed-over orders, newest first (TV); `waited`: ms it sat ready before that
  listCollected(limit: number): Promise<{ id: string; token: string; waited: number }[]>;
  // `from`: the status the caller last saw. If the order has moved on since (another tablet), the
  // change is refused with 409 instead of silently undoing the other tablet's tap.
  // `by`: who confirmed a card or cash payment, or cancelled it at the counter (recorded once).
  setStatus(id: string, to: OrderStatus, from?: OrderStatus, by?: Confirmer): Promise<Order>;
  // Kitchen ticks (migration 0008): `count` of line number `line` are ready to collect.
  // Only for orders on the kitchen rail (new, cooking), else 409; a tick on a new order starts it.
  // `from`: the count the tablet showed before the tap. If the line holds something else by now
  // (another tablet), the tick is refused with 409; if it already holds `count`, nothing changes.
  setGiven(id: string, line: number, count: number, from?: number): Promise<Order>;

  // A gateway says this order is paid: move it to the kitchen and keep the gateway's reference, in one
  // step. Harmless to repeat (the same payment again returns the order as it is). 409 when the order
  // can no longer be paid (cancelled): the caller records that for a refund.
  confirmPayment(id: string, p: GatewayPayment): Promise<Order>;
  // An order's own history, oldest first: placed, every change of state, a refund ([] before 0006 is run).
  listOrderEvents(id: string): Promise<OrderEvent[]>;

  // Owner dashboard
  listRange(fromDay: string, toDay: string): Promise<Order[]>; // orders placed on these IST days, oldest first
  refund(id: string, reason: string): Promise<Order>; // paid, not yet refunded orders only (else 409)
  getOverrides(): Promise<Overrides>; // owner's menu changes; soldOut only for today
  // One menu edit: the dish's fields, any extras' prices and the history lines, saved together.
  saveMenuEdit(edit: MenuEdit): Promise<void>;
  // The owner's own dishes and the menu's layout (migration 0009). getOverrides() carries them:
  // custom (drafts included), hidden, order. Before 0009 is run there are none and these refuse (503).
  saveDish(d: CustomItem, event: Omit<AdminEvent, 'at'> | null): Promise<void>; // creates or replaces by id
  deleteDish(id: string, event: Omit<AdminEvent, 'at'>): Promise<void>; // 404 if there is no such dish
  // `sections` (migration 0010) replaces the whole sections layout; the other two are left alone.
  saveLayout(patch: LayoutPatch, event: Omit<AdminEvent, 'at'> | null): Promise<void>;
  savePhoto(jpeg: Uint8Array): Promise<string>; // stores a dish photo, returns the URL to show it from
  addEvent(e: Omit<AdminEvent, 'at'>): Promise<void>;
  listEvents(limit?: number): Promise<AdminEvent[]>; // newest first
  // Discount codes, the kiosk switches and the customer list (migration 0005). Before it is run a
  // Supabase store answers as if there were no codes and both switches were off.
  listCodes(): Promise<DiscountCode[]>; // newest first
  getCode(code: string): Promise<DiscountCode | null>;
  // creates or replaces by code; saving one with `auto` (the open offer, migration 0020) takes it off every other
  saveCode(c: DiscountCode, event: Omit<AdminEvent, 'at'>): Promise<void>;
  // Removes a code for good. Orders that used it keep its name and their discount (they are snapshots).
  deleteCode(code: string, event: Omit<AdminEvent, 'at'>): Promise<void>; // 404 if there is no such code
  getSettings(): Promise<KioskSettings>;
  saveSettings(patch: Partial<KioskSettings>, events: Omit<AdminEvent, 'at'>[]): Promise<KioskSettings>;
  listCustomers(): Promise<Customer[]>; // phone numbers on paid orders, latest order first
  // The stamp card (lib/loyalty.ts, migration 0019). The number stays out of the Order itself, so
  // these are the only ways from a number to its orders and back.
  listByPhone(phone: string, fromDay: string): Promise<Order[]>; // this number's orders placed on or after that IST day, oldest first
  phoneOf(orderId: string): Promise<string | null>; // the number given with an order, if any
  setPhone(orderId: string, phone: string): Promise<void>; // only for an order that has none (else 409; 404 if no such order)
  // Did this number agree to offers on WhatsApp? A yes stays a yes: the box starts unticked on every
  // visit, so leaving it alone is not taking the yes back (ok = false is kept only for a number with
  // no answer yet). Before 0019 is run nothing is kept and nothing is listed.
  saveConsent(phone: string, ok: boolean): Promise<void>;
  // WhatsApp messages to customers (lib/whatsapp.ts, migration 0024). Before it is run: both switches
  // read as off, nothing can be queued, and no list ever throws for that reason.
  getWa(): Promise<WaSettings>;
  saveWa(patch: Partial<WaSettings>, events: Omit<AdminEvent, 'at'>[]): Promise<WaSettings>;
  waQueue(orderId: string, kind: WaKind, phone: string): Promise<void>; // once per order and kind; a second call does nothing
  waRows(sinceIso: string, status?: WaStatus): Promise<WaRow[]>; // queued since then (in that state only, if given), oldest first
  // Move one message from one state to another; false when it was not in `from` (someone else has it),
  // and for a review request going to "sending" while the same number has another being sent or sent.
  waMove(orderId: string, kind: WaKind, from: WaStatus, to: WaStatus, error: string | null): Promise<boolean>;
  waReviewed(phone: string): Promise<boolean>; // has this number been sent a review request (or is one going now)?
  listConsents(): Promise<Record<string, boolean>>;
  // Money out (owner app → Money, lib/money.ts, migration 0021). Before it is run the lists are empty
  // and the writes refuse (503), so the Money tab can say the update is needed.
  listSpends(fromDay: string, toDay: string): Promise<Spend[]>; // purchases on these IST days, oldest first
  addTrip(lines: Spend[]): Promise<void>; // the lines of one trip, together; a trip key already saved is left as it is
  removeTrip(trip: string): Promise<void>; // every line of it; 404 if there is none
  listSpendItems(): Promise<SpendItem[]>; // the owner's own items, and changes to the usual ones (same id)
  saveSpendItem(i: SpendItem): Promise<void>; // creates or replaces by id; `hidden` (0022) is left as it was unless given
  listMonthlyCosts(): Promise<MonthlyCost[]>;
  saveMonthlyCost(c: MonthlyCost): Promise<void>; // creates or replaces by id
  removeMonthlyCost(id: string): Promise<void>; // 404 if there is none
  listQuietDays(fromDay: string, toDay: string): Promise<string[]>; // days marked "nothing bought"
  setQuietDay(day: string, on: boolean): Promise<void>;
  // The owner's counts of the food left at the end of a day (lib/stock.ts, migration 0026). Before it
  // is run there are none and a save refuses (503).
  stockCounts(): Promise<StockCount[]>; // oldest first
  saveStockCount(c: StockCount): Promise<void>; // creates or replaces by day
  removeStockCount(day: string): Promise<void>; // nothing there is not an error
  firstOrderDay(): Promise<string | null>; // IST day of the earliest order that counts() (lib/orders.ts)
  // The closing checklist (lib/closing.ts, migration 0027). Before it is run the lists are empty, the
  // writes refuse (503) and markClosingSent answers false, so no notification goes.
  listClosingLines(): Promise<ClosingLine[]>; // the owner's own lines, and changes to the usual ones (same id)
  saveClosingLines(lines: ClosingLine[]): Promise<void>; // creates or replaces each by id, all together
  closingTicks(day: string): Promise<Tick[]>; // that night's ticks, oldest first
  tickClosing(day: string, t: Tick): Promise<void>; // a line already ticked keeps its first tick
  untickClosing(day: string, lineId: string): Promise<void>; // nothing there is not an error
  closingSent(day: string): Promise<SentKind[]>; // which of the night's notifications went out
  markClosingSent(day: string, kind: SentKind): Promise<boolean>; // true only for the first to mark it
  // The store and the fridge (lib/shelf.ts, migration 0031). Before it is run the lists are empty,
  // the marks too, the writes refuse (503) and markShelfSent answers false, so no reminder goes.
  listShelfThings(): Promise<ShelfThing[]>; // the owner's own things, and changes to the usual ones (same id)
  saveShelfThings(t: ShelfThing[]): Promise<void>; // creates or replaces each by id, all together
  shelfMoves(sinceIso: string): Promise<ShelfMove[]>; // counts, buys, made and thrown since then, oldest first
  addShelfMoves(m: ShelfMove[]): Promise<void>; // a key already saved is left as it is
  removeShelfMove(key: string): Promise<void>; // that change's moves (the key and every `key:…`); nothing there is not an error
  listTubs(sinceIso: string): Promise<Tub[]>; // the fridge's tubs, and those emptied since then; oldest first
  saveTubs(t: Tub[]): Promise<void>; // creates or replaces each by id
  shelfMarks(): Promise<Marks>;
  setShelfMark(key: string, value: string): Promise<void>;
  markShelfSent(day: string, kind: string): Promise<boolean>; // true only for the first to mark it
  // Watching the system (migration 0012). Before it is run these do nothing and list nothing:
  // a screen saying "I'm here" must never be what breaks the screen.
  beat(d: { id: string; kind: DeviceKind; screen: string | null; build: string | null }): Promise<void>;
  listDevices(): Promise<Device[]>; // every screen seen in the last two weeks, most recent first
  markDevice(id: string, shop: boolean): Promise<void>; // the shop's own screen of its kind (one each)
  forgetDevices(id: string | null): Promise<number>; // one device, or (null) every one that is not a shop screen
  logError(e: Omit<ErrorEntry, 'at'>): Promise<void>;
  listErrors(limit?: number): Promise<ErrorEntry[]>; // newest first
  // The technical page (migration 0014). Before it is run: nothing is kept, nothing is listed, and
  // the database's size is unknown. Like the two above, logTiming never throws.
  logTiming(t: Omit<Timing, 'at'>): Promise<void>;
  listTimings(limit?: number): Promise<Timing[]>; // newest first
  dbStats(): Promise<DbStats>;
  // Menus opened from the table card (lib/seen.ts, migration 0028). Before it is run nothing is kept
  // and nothing is listed. noteSeen never throws: counting must never be what breaks a customer's page.
  noteSeen(what: Seen): Promise<void>;
  // A wrong PIN (migration 0030): keeps it under `who` (a scramble of the address, 16 hex) and says
  // how many wrong PINs came since `sinceIso`, from that address and from anywhere. Before the
  // migration is run nothing is kept and both counts are 0 (the server's own memory still counts).
  pinFail(who: string, sinceIso: string): Promise<{ mine: number; all: number }>;
  listSeen(sinceIso: string): Promise<{ at: string; what: string }[]>; // every open since then, any order
  // Kiosk visits' diaries (lib/visit.ts, migration 0029). Before it is run nothing is kept and nothing
  // is listed. saveVisits never throws, and a visit sent twice is kept once: watching how the kiosk is
  // used must never be what fails anything. It answers false only when the database could not take
  // them just now (the kiosk then keeps them for its next try).
  saveVisits(visits: Visit[]): Promise<boolean>;
  // every visit started from `sinceIso` on (and before `untilIso`, when given), newest first
  listVisits(sinceIso: string, untilIso?: string): Promise<Visit[]>;
  // Alerts to the owner's phone (migration 0013). Before it is run: no phones, no alerts, no keys.
  listSubs(): Promise<PushSub[]>;
  saveSub(s: PushSub): Promise<void>;
  dropSub(endpoint: string): Promise<void>;
  // Open an alert for a problem. True only for the caller that opened it (it was not open already),
  // so two servers noticing the same problem send one notification between them.
  openAlert(a: Pick<Alert, 'key' | 'level' | 'text' | 'hint'>): Promise<boolean>;
  clearAlerts(keys: string[]): Promise<void>;
  listAlerts(limit?: number): Promise<Alert[]>; // open ones first, then the latest cleared
  // A value the app keeps for itself. setKeyOnce stores it only if nothing is there yet and
  // answers with what is stored, so every server ends up with the same value.
  getKey(name: string): Promise<string | null>;
  setKeyOnce(name: string, value: string): Promise<string>;
  // A test run (lib/store/testrun.ts, migration 0023): for half an hour the kiosk places test orders.
  // They are kept apart from the real orders: of everything above, only getOrder, listLive, setStatus
  // and setGiven know them. Before 0023 is run there is no run, and starting one refuses (503).
  testRun(): Promise<{ until: string | null; orders: number }>; // until: when it switches itself off (null: no run on); orders: today's test orders
  testRunOn(): Promise<boolean>; // as the kiosk is told: may be a few seconds old, and "no" if it cannot be read
  setTestRun(until: string | null): Promise<void>;
  placeTestOrder(input: PlaceOrderInput): Promise<Order>; // idempotent on input.key; 409 once the run is over
  appliedMigrations(): Promise<string[]>; // names recorded in schema_migrations ([] before 0004 is run)
}

export interface PushSub {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface LayoutPatch {
  hidden?: string[];
  order?: string[];
  sections?: SectionsLayout;
  extras?: ExtrasLayout; // migration 0011; like sections, replaces the whole value
}

// undefined = leave as is; null = back to the menu in code.
export interface ItemPatch {
  name?: string | null;
  desc?: string | null;
  price?: number | null;
  soldOut?: boolean;
}
export interface MenuEdit {
  itemId: string;
  patch: ItemPatch;
  options: { groupId: string; optionId: string; price: number }[];
  events: Omit<AdminEvent, 'at'>[];
}

let store: Store | undefined;

export function getStore(): Store {
  if (store) return store;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Supabase's new "secret" key (sb_secret_…) or the legacy service_role key. Server-only, never NEXT_PUBLIC.
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (key?.startsWith('sb_publishable_'))
    throw new StoreError('SUPABASE_SECRET_KEY holds the publishable key; use the sb_secret_ key', 503);
  if (url && key) return (store = supabaseStore(url, key));
  // On Vercel every request can land on a different instance, so in-memory orders would vanish.
  if (process.env.VERCEL)
    throw new StoreError('Database not configured: set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY', 503);
  return (store = MemoryStore.shared());
}

// What kind of key is configured, without revealing it (for /api/health).
export function keyKind(): 'secret' | 'legacy-service-role' | 'publishable (wrong key)' | 'missing' {
  const k = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!k) return 'missing';
  if (k.startsWith('sb_secret_')) return 'secret';
  if (k.startsWith('sb_publishable_')) return 'publishable (wrong key)';
  return 'legacy-service-role';
}
