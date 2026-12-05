// What customers write back on WhatsApp, and the owner's replies (owner app → Today → Customer
// messages; owner's design, 2026-12-05). Meta delivers a customer's message to our webhook
// (app/api/whatsapp/webhook), signed with the app's secret; it is kept, the owner's phone is told,
// and the owner answers from the owner app. A free-form reply is allowed for 24 hours after the
// customer's last message (WhatsApp's rule), so the reply box closes then.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { waReady } from './whatsapp';

export interface InboxMsg {
  id: string; // Meta's id for the message: the same message delivered twice is kept once
  phone: string; // ten digits for an Indian mobile; "+" and the full number for any other
  dir: 'in' | 'out';
  body: string;
  at: string;
}

const env = (k: string) => (process.env[k] ?? '').trim();
// The inbox needs two more keys than sending does: the app's secret (proves a delivery is Meta's)
// and the word we gave Meta when the webhook was set up.
export const inboxReady = () => waReady() && !!env('WHATSAPP_APP_SECRET') && !!env('WHATSAPP_VERIFY_TOKEN');

export const REPLY_MS = 24 * 3600_000;
export const INBOX_DAYS = 30; // how far back the owner app shows messages
export const MAX_TEXT = 1000;

// Meta's one-time check when the webhook address is saved: it sends our word back to us.
export function verifyChallenge(q: URLSearchParams): string | null {
  const word = env('WHATSAPP_VERIFY_TOKEN');
  if (!word || q.get('hub.mode') !== 'subscribe' || q.get('hub.verify_token') !== word) return null;
  return q.get('hub.challenge') ?? '';
}

// Is this delivery really Meta's? The header is an HMAC of the exact bytes with the app's secret.
export function signedByMeta(raw: string, header: string | null, secret = env('WHATSAPP_APP_SECRET')): boolean {
  if (!secret || !header?.startsWith('sha256=')) return false;
  const want = Buffer.from(createHmac('sha256', secret).update(raw).digest('hex'));
  const got = Buffer.from(header.slice(7).toLowerCase());
  return want.length === got.length && timingSafeEqual(want, got);
}

// A WhatsApp id ("919876543210") as we keep numbers, and back again for sending.
export function fromWaId(id: string): string | null {
  const d = id.replace(/\D/g, '');
  if (d.length < 7 || d.length > 15) return null;
  return /^91[6-9]\d{9}$/.test(d) ? d.slice(2) : `+${d}`;
}
export const toWaId = (phone: string) => (phone.startsWith('+') ? phone.slice(1) : `91${phone}`);
export const isPhone = (s: unknown): s is string => typeof s === 'string' && /^([6-9]\d{9}|\+\d{7,15})$/.test(s);
export const ends = (phone: string) => phone.slice(-4);

// What a message says, for the kinds that are not plain text. Pictures and sound are not fetched.
const KIND: Record<string, string> = {
  image: 'Sent a photo',
  video: 'Sent a video',
  audio: 'Sent a voice message',
  document: 'Sent a file',
  sticker: 'Sent a sticker',
  location: 'Sent a location',
  contacts: 'Sent a contact',
};
type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {});
const str = (v: unknown) => (typeof v === 'string' ? v : '');

// The customers' messages in one delivery from Meta. Delivery receipts and anything malformed are
// passed over: a webhook must never fail on what it does not know.
export function parseDelivery(payload: unknown): InboxMsg[] {
  const out: InboxMsg[] = [];
  const entries = obj(payload).entry;
  for (const e of Array.isArray(entries) ? entries : []) {
    const changes = obj(e).changes;
    for (const c of Array.isArray(changes) ? changes : []) {
      const msgs = obj(obj(c).value).messages;
      for (const m of Array.isArray(msgs) ? msgs : []) {
        const r = obj(m);
        const id = str(r.id);
        const phone = fromWaId(str(r.from));
        const type = str(r.type);
        if (!id || id.length > 200 || !phone || type === 'reaction') continue;
        const caption = str(obj(r[type]).caption);
        const body =
          type === 'text'
            ? str(obj(r.text).body)
            : type === 'button'
              ? str(obj(r.button).text)
              : type === 'interactive'
                ? str(obj(obj(r.interactive).button_reply).title) || str(obj(obj(r.interactive).list_reply).title)
                : `${KIND[type] ?? 'Sent something this app cannot show'}${caption ? `: ${caption}` : ''}`;
        const secs = Number(str(r.timestamp));
        const at = Number.isFinite(secs) && secs > 0 ? new Date(secs * 1000).toISOString() : new Date().toISOString();
        const clean = body
          .replace(/\u0000/g, '')
          .trim()
          .slice(0, 2000);
        if (clean) out.push({ id, phone, dir: 'in', body: clean, at });
      }
    }
  }
  return out;
}

// One customer's messages, as the list shows them.
export interface ThreadLine {
  phone: string;
  last: InboxMsg;
  waiting: boolean; // their latest message has had no reply and was not put aside
  replyUntil: string | null; // until when a reply may be sent; null once that has passed
}
// `done`: when the owner put each number's messages aside without replying.
export function threads(msgs: InboxMsg[], done: Record<string, string>, now: number): ThreadLine[] {
  const by = new Map<string, InboxMsg[]>();
  for (const m of msgs) by.set(m.phone, [...(by.get(m.phone) ?? []), m]);
  const out: ThreadLine[] = [];
  for (const [phone, list] of by) {
    list.sort((a, b) => a.at.localeCompare(b.at));
    const last = list[list.length - 1];
    const lastIn = [...list].reverse().find((m) => m.dir === 'in');
    if (!lastIn) continue; // we never start a conversation here
    const waiting = last.dir === 'in' && !(done[phone] && done[phone] >= last.at);
    const until = Date.parse(lastIn.at) + REPLY_MS;
    out.push({ phone, last, waiting, replyUntil: until > now ? new Date(until).toISOString() : null });
  }
  // waiting first, then the newest
  return out.sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.last.at.localeCompare(a.last.at));
}

const apiBase = () => (env('WHATSAPP_API_URL') || 'https://graph.facebook.com/v21.0').replace(/\/$/, '');
// Send the owner's reply. Returns Meta's id for it. Throws with Meta's own words when refused.
export async function sendText(phone: string, text: string): Promise<string> {
  const res = await fetch(`${apiBase()}/${env('WHATSAPP_PHONE_ID')}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: toWaId(phone), type: 'text', text: { body: text } }),
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  });
  const said = (await res.json().catch(() => null)) as {
    messages?: { id?: string }[];
    error?: { message?: string };
  } | null;
  if (!res.ok) throw new Error(`WhatsApp refused the reply: ${res.status} ${said?.error?.message ?? ''}`.trim());
  return said?.messages?.[0]?.id || `out-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
