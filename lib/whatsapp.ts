// WhatsApp messages to a customer who typed their number at the kiosk under "Get your bill on
// WhatsApp" (owner's design, 2026-12-04): the bill once the order is paid, and one message after
// they have eaten asking for a Google review. Sent through Meta's WhatsApp Cloud API with message
// templates Meta has approved (the wording lives at Meta; docs/whatsapp.md has it to submit).
//
// Nothing here can hold up an order: a message is queued when the order is placed, and sent later
// by `sweep`, which runs after the kitchen's and the TV's polls. Each message is claimed in the
// database before it is sent, so two servers never send the same one, and one that failed is not
// tried again (a customer must never get the same message twice).
import { isPaid, type Order } from './orders';
import { NOTE } from './system';
import type { Store } from './store';

export interface WaSettings {
  bill: boolean; // the owner's switch: send the bill
  review: boolean; // the owner's switch: ask for a review afterwards (only to a number that got its bill)
  since: string | null; // the IST day the bill was first switched on: from then the number box is not "for offers"
}
export const WA_OFF: WaSettings = { bill: false, review: false, since: null };

export type WaKind = 'bill' | 'review';
export type WaStatus = 'queued' | 'sending' | 'sent' | 'failed' | 'skipped';
export interface WaRow {
  orderId: string;
  kind: WaKind;
  phone: string; // ten digits
  status: WaStatus;
  error: string | null;
  at: string; // when it was queued
}

// The templates as named at Meta. A greeting by name and one without are two templates: Meta takes
// no empty variable.
export const TEMPLATE = {
  bill: 'benne14_bill',
  billNamed: 'benne14_bill_named',
  review: 'benne14_review',
  reviewNamed: 'benne14_review_named',
} as const;

const env = (k: string) => (process.env[k] ?? '').trim();
// Are the account's keys set? Without them nothing is queued, sent or shown on the kiosk.
// Never on a Vercel preview: previews share the shop's database, and one with keys of its own would
// take the shop's queued messages and flip the shop's switches.
export const waReady = () => !!env('WHATSAPP_TOKEN') && !!env('WHATSAPP_PHONE_ID') && env('VERCEL_ENV') !== 'preview';
const apiBase = () => (env('WHATSAPP_API_URL') || 'https://graph.facebook.com/v21.0').replace(/\/$/, '');

// How long after the food is handed over the review request goes: time to eat it here, longer to
// get it home. WA_REVIEW_MIN shortens both in the browser tests.
export function reviewWaitMs(type: Order['type']): number {
  const forced = Number(env('WA_REVIEW_MIN'));
  if (env('WA_REVIEW_MIN') && Number.isFinite(forced) && forced >= 0) return forced * 60_000;
  return (type === 'takeaway' ? 45 : 30) * 60_000;
}
// A queued message nobody could send in this long is dropped: a bill hours late is noise.
export const WA_KEEP_MS = 3 * 3600_000;

// What the kiosk's number box is for, given the owner's switches. The stamp card has a box of its
// own, so with the card on nothing is promised on WhatsApp and nothing is sent.
export function waOnKiosk(s: WaSettings, stampsOn: boolean): { bill: boolean; review: boolean } {
  const bill = waReady() && s.bill && !stampsOn;
  return { bill, review: bill && s.review };
}

// A first name fit for a greeting: letters only, no line breaks (Meta refuses them in a variable).
export function greetName(name: string | null | undefined): string | null {
  const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
  const clean = first.replace(/[^\p{L}\p{M}'.-]/gu, '').slice(0, 24);
  return (clean.match(/\p{L}/gu) ?? []).length >= 2 ? clean : null;
}

const PAY = { upi: 'UPI', card: 'card', cash: 'cash' } as const;

export interface WaMessage {
  template: string;
  body: string[]; // the template's variables, in order
  button?: string; // the end of the button's address, where the template has one that varies
}

// The bill: "benne 14 · Order 31 / Thanks, Rahul. We have your order. / Paid ₹380 by UPI /
// 3 items · Takeaway / Watch the screen for number 31." and a button to the phone bill.
export function billMessage(
  o: Pick<Order, 'id' | 'token' | 'total' | 'payMethod' | 'itemCount' | 'type' | 'customerName'>,
): WaMessage {
  const name = greetName(o.customerName);
  const rest = [
    String(o.total),
    PAY[o.payMethod],
    `${o.itemCount} ${o.itemCount === 1 ? 'item' : 'items'} · ${o.type === 'takeaway' ? 'Takeaway' : 'Dine in'}`,
    o.token,
  ];
  return name
    ? { template: TEMPLATE.billNamed, body: [o.token, name, ...rest], button: o.id }
    : { template: TEMPLATE.bill, body: [o.token, ...rest], button: o.id };
}

// The review request: "How was your dosa, Rahul?" with a button to Google's review box (the link
// is part of the template, so nothing varies but the name).
export function reviewMessage(o: Pick<Order, 'customerName'>): WaMessage {
  const name = greetName(o.customerName);
  return name ? { template: TEMPLATE.reviewNamed, body: [name] } : { template: TEMPLATE.review, body: [] };
}

// What Meta's API is sent for one template message to an Indian mobile number.
export function payload(phone: string, m: WaMessage) {
  const components: unknown[] = [];
  if (m.body.length) components.push({ type: 'body', parameters: m.body.map((text) => ({ type: 'text', text })) });
  if (m.button)
    components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: m.button }] });
  return {
    messaging_product: 'whatsapp',
    to: `91${phone}`,
    type: 'template',
    template: { name: m.template, language: { code: 'en' }, ...(components.length ? { components } : {}) },
  };
}

// Send one message. Throws with Meta's own words when it is refused, so the reason reaches the log.
export async function send(phone: string, m: WaMessage): Promise<void> {
  const res = await fetch(`${apiBase()}/${env('WHATSAPP_PHONE_ID')}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'content-type': 'application/json' },
    body: JSON.stringify(payload(phone, m)),
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  if (res.ok) return;
  const said = (await res.json().catch(() => null)) as { error?: { message?: string; code?: number } } | null;
  throw new Error(`WhatsApp refused the message: ${res.status} ${said?.error?.message ?? ''}`.trim());
}

// What to do now with one queued message, given its order. Pure: `sweep` acts on the answer.
export type Verdict = 'send' | 'wait' | 'skip';
export function verdict(
  row: Pick<WaRow, 'kind' | 'at'>,
  o: Pick<Order, 'status' | 'refundedAt' | 'updatedAt' | 'type' | 'test'> | null,
  s: WaSettings,
  now: number,
): Verdict {
  if (!o || o.test || o.status === 'cancelled' || o.refundedAt) return 'skip';
  if (now - Date.parse(row.at) > WA_KEEP_MS) return 'skip';
  if (row.kind === 'bill') {
    if (!s.bill) return 'skip';
    return isPaid(o) ? 'send' : 'wait';
  }
  if (!s.bill || !s.review) return 'skip';
  if (o.status !== 'handed_over') return 'wait';
  return now - Date.parse(o.updatedAt) >= reviewWaitMs(o.type) ? 'send' : 'wait';
}

type WaStore = Pick<Store, 'getWa' | 'waRows' | 'waMove' | 'waQueue' | 'waReviewed' | 'getOrder' | 'logError'>;

// Send what is due. Safe to run from many servers at once and as often as wanted.
export async function sweep(store: WaStore, now = Date.now()): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  if (!waReady()) return out;
  const s = await store.getWa();
  const rows = await store.waRows(new Date(now - WA_KEEP_MS - 3600_000).toISOString(), 'queued');
  for (const row of rows) {
    // a review request cannot be due sooner than the shortest wait after it was queued (it is queued
    // when the bill goes, before the food): until then its order is not even read
    if (row.kind === 'review' && now - Date.parse(row.at) < reviewWaitMs('dine_in')) continue;
    const o = await store.getOrder(row.orderId);
    const v = verdict(row, o, s, now);
    if (v === 'wait') continue;
    if (v === 'skip') {
      await store.waMove(row.orderId, row.kind, 'queued', 'skipped', null);
      continue;
    }
    // one review request per number, ever
    if (row.kind === 'review' && (await store.waReviewed(row.phone))) {
      await store.waMove(row.orderId, row.kind, 'queued', 'skipped', null);
      continue;
    }
    // Claimed first: whoever moves it out of "queued" is the only one to send it. For a review
    // request the store also refuses the claim while another for the same number is being sent or
    // was sent, so two orders of one customer handed over together still get one request.
    if (!(await store.waMove(row.orderId, row.kind, 'queued', 'sending', null))) continue;
    try {
      await send(row.phone, row.kind === 'bill' ? billMessage(o!) : reviewMessage(o!));
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      out.failed++;
      await store.waMove(row.orderId, row.kind, 'sending', 'failed', why.slice(0, 300)).catch(() => {});
      // Kept for the owner to read, as a note: WhatsApp refusing a message (a number not on
      // WhatsApp, a daily cap) is not an order failing, and must never raise that alarm.
      await store
        .logError({
          source: 'server',
          message: `${NOTE}WhatsApp ${row.kind} not sent`,
          detail: why,
          build: null,
          device: null,
        })
        .catch(() => {});
      continue;
    }
    // It went. Nothing after this may make it look as if it did not.
    out.sent++;
    await store.waMove(row.orderId, row.kind, 'sending', 'sent', null).catch(() => {});
    // the review request is only for someone who was sent their bill
    if (row.kind === 'bill' && s.review) await store.waQueue(row.orderId, 'review', row.phone).catch(() => {});
  }
  return out;
}

// The sweep runs after a poll, at most this often per server (WA_EVERY_MS shortens it in tests).
let last = 0;
export function sweepIsDue(now = Date.now()): boolean {
  if (!waReady()) return false;
  const every = Number(env('WA_EVERY_MS')) || 15_000;
  if (now - last < every) return false;
  last = now;
  return true;
}
export async function sweepQuietly(store: WaStore) {
  try {
    await sweep(store);
  } catch (e) {
    console.error('whatsapp sweep failed', e instanceof Error ? e.message : e); // tried again on the next poll
  }
}

// The day's messages in a line for the owner app.
export function waTally(rows: WaRow[]) {
  const n = (kind: WaKind, status: WaStatus) => rows.filter((r) => r.kind === kind && r.status === status).length;
  return {
    bills: n('bill', 'sent'),
    reviews: n('review', 'sent'),
    failed: n('bill', 'failed') + n('review', 'failed'),
    waiting: n('bill', 'queued') + n('review', 'queued'),
    // why the latest one was not sent, in WhatsApp's own words (no number is in them)
    lastError: [...rows].reverse().find((r) => r.status === 'failed')?.error ?? null,
  };
}

// From which IST day does a number need its own tick to count as "agreed to offers"? The earliest day
// the kiosk's number box stopped saying "for offers": the stamp card's first day, or the WhatsApp bill's.
export function offersTickSince(stampsSince: string | null, waSince: string | null): string | null {
  if (!stampsSince || !waSince) return stampsSince ?? waSince;
  return stampsSince < waSince ? stampsSince : waSince;
}
