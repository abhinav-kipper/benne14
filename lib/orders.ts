// Order model shared by the server, the kiosk, the kitchen and the board.
import type { PricedLine } from './pricing';

export type OrderType = 'dine_in' | 'takeaway';
export type PayMethod = 'upi' | 'card' | 'cash';

// pending_payment → (paid) new → cooking → ready → handed_over
// card and cash: awaiting_cash → new (paid at the counter, staff confirms)
export type OrderStatus =
  'pending_payment' | 'awaiting_cash' | 'new' | 'cooking' | 'ready' | 'handed_over' | 'cancelled';

export type Confirmer = 'owner' | 'counter';
export const CONFIRMER_NAME: Record<Confirmer, string> = { owner: 'Owner app', counter: 'Counter app' };
// Who to record for this move, if anyone: only an unpaid order being confirmed paid or cancelled,
// and only the first time (a later move never changes who confirmed it).
export function confirms(o: Pick<Order, 'status' | 'confirmedBy'>, to: OrderStatus, by?: Confirmer): Confirmer | null {
  if (!by || o.confirmedBy) return null;
  if (o.status !== 'awaiting_cash' && o.status !== 'pending_payment') return null;
  return to === 'new' || to === 'cancelled' ? by : null;
}

export interface Order {
  id: string;
  token: string; // today's order number: "42"
  tokenDay: string; // YYYY-MM-DD in IST
  type: OrderType;
  customerName: string | null;
  payMethod: PayMethod;
  status: OrderStatus;
  lines: PricedLine[];
  itemCount: number;
  subtotal: number;
  cgst: number;
  sgst: number;
  roundOff: number;
  total: number;
  savings: number; // discount taken off the item total (0 without a code)
  discountCode?: string | null;
  // Set when a payment gateway (not staff) confirmed the payment: which one, and its reference.
  payGateway?: string | null;
  payRef?: string | null;
  // Who moved an unpaid order on: the staff's counter app (card and cash only) or the owner app (any
  // payment, UPI included when the owner marks one paid) (migration 0032). Missing on orders Easebuzz
  // confirmed, on orders from before it, and on kitchen moves.
  confirmedBy?: Confirmer | null;
  // The customer's phone number is deliberately not part of an order as screens see it: orders are
  // read by the TV and the phone bill. The dashboard's customer list reads it through the store.
  // Kitchen ticks: how many of each line have already been given to the customer, one count per
  // line. Missing or short = nothing given for those lines. Read it through givenOf().
  given?: number[];
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
  // The GST invoice number, given once when the order is paid and never changed (migration 0015):
  // unique and without gaps within a financial year. Missing on unpaid orders and on old ones.
  invoiceNo?: string | null;
  readyAt: string | null;
  // Recorded from the owner's dashboard; the money itself goes back outside the app.
  refundedAt?: string | null;
  refundReason?: string | null;
  refundAmount?: number | null;
  // A test run's order (lib/store/testrun.ts): no money was taken, it is kept apart from the real
  // orders and counted nowhere. The kitchen and the TV show it marked TEST.
  test?: boolean;
}

// Paid and not cancelled: the orders that count as takings (unless refunded).
export const PAID: OrderStatus[] = ['new', 'cooking', 'ready', 'handed_over'];
export const isPaid = (o: Pick<Order, 'status'>) => PAID.includes(o.status);
// THE rule for takings, used by every screen and report: paid (or confirmed at the counter) and not
// refunded. Cancelled orders, unpaid UPI QRs and a test run's orders never count; refunds are reported separately.
export const counts = (o: Pick<Order, 'status' | 'refundedAt' | 'test'>) => isPaid(o) && !o.refundedAt && !o.test;

// One line of an order's own history: placed, each change of state, a refund. Written by the database
// in the same transaction as the change (migration 0006), so it can't disagree with the order.
export interface OrderEvent {
  at: string;
  kind: 'placed' | 'status' | 'refund';
  from: OrderStatus | null;
  to: OrderStatus | null;
  note: string | null;
}

// A payment a gateway has confirmed with us: who, their reference, and the UPI reference if any.
export interface GatewayPayment {
  gateway: string;
  ref: string;
  bankRef?: string | null;
}

// Change history shown on the dashboard.
export interface AdminEvent {
  at: string;
  kind:
    | 'price'
    | 'name'
    | 'desc'
    | 'sold_out'
    | 'back_on'
    | 'option_price'
    | 'refund'
    | 'discount'
    | 'setting'
    | 'payment'
    | 'menu';
  subject: string;
  before?: string | null;
  after?: string | null;
  note?: string | null;
}

export interface PlaceOrderInput {
  // Idempotency key: the kiosk's checkout key plus a fingerprint of the request (checkoutKey below),
  // so the same key with a different cart is never mistaken for a retry.
  key: string;
  type: OrderType;
  customerName: string | null;
  customerPhone?: string | null; // ten digits; given with the offers line shown, so it carries consent
  payMethod: PayMethod;
  priced: Omit<
    Order,
    | 'id'
    | 'token'
    | 'tokenDay'
    | 'type'
    | 'customerName'
    | 'payMethod'
    | 'status'
    | 'createdAt'
    | 'updatedAt'
    | 'paidAt'
    | 'readyAt'
    | 'refundedAt'
    | 'refundReason'
    | 'refundAmount'
    | 'payGateway'
    | 'payRef'
  > & { discountShort?: number };
}

// The note sent to the owner's phone when an order starts waiting for them to confirm its money:
// the kitchen cannot do it, so without this a card or cash customer waits on a pocketed phone.
export function counterNote(o: Pick<Order, 'id' | 'payMethod' | 'total' | 'itemCount'>) {
  const how = o.payMethod === 'upi' ? 'UPI' : o.payMethod === 'card' ? 'Card' : 'Cash';
  return {
    title: `${how} ₹${o.total} to confirm`,
    body:
      o.payMethod === 'upi'
        ? 'The customer says they paid. Check the soundbox, then tap Paid in the owner app.'
        : `${o.itemCount} ${o.itemCount === 1 ? 'item' : 'items'} waiting at the counter. Take the payment, then tap Paid in the owner app.`,
    tag: `pay-${o.id}`,
  };
}

// Handing a customer their bill later, from the owner app: the bill page's address, and a WhatsApp
// link that opens the shop's own WhatsApp with the message typed, for the owner to pick who gets it
// (an order as screens see it carries no phone number, on purpose). Nothing is sent by the app itself.
export function billShare(o: Pick<Order, 'id' | 'token' | 'total'>, origin: string) {
  const link = `${origin.replace(/\/$/, '')}/r/${o.id}`;
  const text = `Your bill from Benne 14: order ${o.token}, ₹${o.total}. ${link}`;
  return { link, text, whatsapp: `https://wa.me/?text=${encodeURIComponent(text)}` };
}

// Which status changes staff may make from which status.
export const NEXT: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ['new', 'awaiting_cash', 'cancelled'], // awaiting_cash: customer says "I've paid", staff checks
  awaiting_cash: ['new', 'cancelled'],
  // Once paid an order can't be cancelled: the money was taken, so it can only be refunded (which is
  // recorded with a reason). Cancelling here would make it vanish from the takings without a trace.
  new: ['cooking'],
  cooking: ['ready', 'new'],
  ready: ['handed_over', 'cooking'],
  handed_over: ['ready'],
  cancelled: [],
};

// How many of each line are already given: always one whole number per line, never more than ordered.
export const givenOf = (o: Pick<Order, 'lines' | 'given'>): number[] =>
  o.lines.map((l, i) => Math.max(0, Math.min(l.qty, Math.trunc(Number(o.given?.[i]) || 0))));
export const allGiven = (o: Pick<Order, 'lines' | 'given'>) => givenOf(o).every((g, i) => g === o.lines[i].qty);
// "Not ready after all": an order with every dish ticked that goes back to being made loses its ticks,
// or the TV would go on calling the customer for all of it. Part ticks stay.
export const unticked = (o: Pick<Order, 'lines' | 'given' | 'status'>, to: OrderStatus) =>
  o.status === 'ready' && to === 'cooking' && allGiven(o);
// A long order goes out in parts, a plate at a time: what the kitchen has given can be collected
// while the rest is still being made. `ready` is every line with at least one plate given (`given`
// of its `qty`: 2 of 5 dosas), `coming` the lines with none yet; `given` of `total` counts plates
// over the whole order.
export function parts(o: Pick<Order, 'lines' | 'given'>) {
  const given = givenOf(o);
  const all = o.lines.map((l, i) => ({ qty: l.qty, name: l.name, given: given[i] }));
  return {
    ready: all.filter((l) => l.given > 0),
    coming: all.filter((l) => l.given === 0),
    given: all.reduce((n, l) => n + l.given, 0),
    total: all.reduce((n, l) => n + l.qty, 0),
  };
}
// How the TV says a line: "5 × Masala Dosa" when all of it is ready or none is, "2 of 5 Masala Dosa" between.
export const partLabel = (l: { qty: number; name: string; given: number }) =>
  l.given > 0 && l.given < l.qty ? `${l.given} of ${l.qty} ${l.name}` : `${l.qty} × ${l.name}`;
// Part ready: still on the kitchen rail, with at least one plate given. The TV lists it under Ready.
export const isPartReady = (o: Pick<Order, 'status' | 'lines' | 'given'>) =>
  (o.status === 'new' || o.status === 'cooking') && parts(o).ready.length > 0;
// When the order last became (more) ready: what the TV sorts its Ready side by, newest first.
export const readySince = (o: Pick<Order, 'status' | 'readyAt' | 'updatedAt'>) =>
  (o.status === 'ready' ? o.readyAt : null) ?? o.updatedAt;
// One tap on a chit line: one more plate given, and a tap on a finished line takes the whole line back.
export const nextGiven = (given: number, qty: number) => (given >= qty ? 0 : given + 1);
// Ticks are for orders on the kitchen rail. Why a tick is refused, or null when it is fine.
export function tickProblem(o: Order, line: number, count: number): { message: string; status: number } | null {
  if (!Number.isInteger(line) || line < 0 || line >= o.lines.length) return { message: 'No such line', status: 400 };
  if (!Number.isInteger(count) || count < 0 || count > o.lines[line].qty)
    return { message: 'That is more than was ordered', status: 400 };
  if (o.status !== 'new' && o.status !== 'cooking')
    return { message: `Order ${o.token} is no longer in the kitchen`, status: 409 };
  return null;
}
// A tick says what the tablet saw (`from`) and what it should become (`count`). 'same': the count is
// already there (a retried request, harmless). 'stale': another screen changed the line since, so the
// tick is refused instead of overwriting that screen's plates. Without `from`, the tick is taken as it is.
export function tickAgainst(o: Order, line: number, count: number, from?: number): 'go' | 'same' | 'stale' {
  if (from === undefined) return 'go';
  const now = givenOf(o)[line];
  return now === from ? 'go' : now === count ? 'same' : 'stale';
}

export const canMove = (from: OrderStatus, to: OrderStatus) => NEXT[from].includes(to);

// Orders the kitchen and the board care about.
export const LIVE: OrderStatus[] = ['awaiting_cash', 'new', 'cooking', 'ready'];

// A UPI QR the customer hasn't confirmed yet is still checked with the gateway, and listed for the owner, for this long,
// so staff can match a soundbox announcement even if the customer forgot to tap "I've paid".
export const UPI_OPEN_MIN = 15;

// Unfinished orders stay on the kitchen and TV this long after they were placed, whatever the date:
// a shop open past midnight keeps its orders on screen, and an order nobody finished doesn't stay forever.
export const LIVE_HOURS = 6;
// How long a handed-over order stays in the live list (for undo and the "collected" moment).
export const HANDED_MIN = 10;
// A ready order nobody marks as handed over moves to Collected by itself after this long, so the
// TV's Ready side holds only orders still on the counter. Part-ready orders are still being made
// and never move this way.
export const AUTO_COLLECT_MIN = 15;
export const dueForCollection = <T extends Pick<Order, 'status' | 'readyAt'>>(
  orders: T[],
  now: number,
  afterMs: number,
) => orders.filter((o) => o.status === 'ready' && !!o.readyAt && now - Date.parse(o.readyAt) >= afterMs);
// How long a collected order sat ready before it was handed over (0 when unknown). An order that
// waited the full time was moved by the clock, not by a person: the TV shows those in another colour.
export const waitedMs = (o: Pick<Order, 'readyAt' | 'updatedAt'>) =>
  o.readyAt ? Math.max(0, Date.parse(o.updatedAt) - Date.parse(o.readyAt)) : 0;

export function istDay(d = new Date()): string {
  return new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

export const istHour = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).getUTCHours();

// Calendar maths on YYYY-MM-DD strings (no time zones involved).
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86_400_000) + 1;
export const isDay = (s: unknown): s is string =>
  typeof s === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(s + 'T00:00:00Z')) &&
  new Date(Date.parse(s + 'T00:00:00Z')).toISOString().startsWith(s);

export const formatToken = (n: number) => String(n);
// The day's first order number (owner, 2026-12-04: a day starts at 10, not 1). The database's own
// counter says the same in migration 0025.
export const FIRST_TOKEN = 10;

// Orders placed before plain numbers were stored as "A-042"; show them as "42" too.
export const plainToken = (t: string) => t.replace(/^[A-Z]-0*(?=\d)/, '');

export const minutesSince = (iso: string, now = Date.now()) => Math.max(0, Math.floor((now - Date.parse(iso)) / 60000));

// The name is shown on the TV and called out: keep printable characters only (no control or
// direction-override characters that could garble the board), 24 at most.
export function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  return (
    v
      .replace(/[\p{Cc}\p{Cf}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 24)
      .trim() || null
  );
}

// Checkout keys. The kiosk sends one key per customer and reuses it for retries. The stored key is
// `<key>:<fingerprint of the request>`: a retry of the same request finds the same order, and the same
// key with a different cart or payment type is recognised as a changed order, not a retry.
export const isCheckoutKey = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(v);
export const storedKey = (key: string, fingerprint: string) => `${key}:${fingerprint}`;

// India's financial year runs April to March: 14 Nov 2026 is in "26-27", 2 Feb 2027 too.
export function financialYear(iso: string): string {
  const [y, m] = istDay(new Date(iso)).split('-').map(Number);
  const start = m < 4 ? y - 1 : y;
  const two = (n: number) => String(n % 100).padStart(2, '0');
  return `${two(start)}-${two(start + 1)}`;
}
// B14/26-27/000123: sixteen characters, the most a GST invoice number may have (CGST Rule 46(b)).
export const invoiceNumber = (fy: string, n: number) => `B14/${fy}/${String(n).padStart(6, '0')}`;

// A test run (owner app → System → Technical detail): for half an hour the kiosk places test orders
// in place of real ones. `until` is when it switches itself off.
export const TEST_RUN_MIN = 30;
export const testRunOn = (until: string | null, now = Date.now()) => !!until && Date.parse(until) > now;
// A test order's id says what it is, so the store knows where to look without asking twice.
export const TEST_ID = '7e570000-';
export const isTestId = (id: string) => id.toLowerCase().startsWith(TEST_ID);
