import { adminDenied } from '@/lib/admin';
import { INBOX_DAYS, MAX_TEXT, inboxReady, isPhone, sendText, threads, type InboxMsg } from '@/lib/inbox';
import { istDay, type Order } from '@/lib/orders';
import { getStore, type Store } from '@/lib/store';
import { BadRequest, fail, json, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

// Owner app → Today → Customer messages: who wrote on WhatsApp, one conversation, and the reply.
const since = () => new Date(Date.now() - INBOX_DAYS * 24 * 3600_000).toISOString();
const dayBack = (n: number) => istDay(new Date(Date.now() - n * 24 * 3600_000));

// The order a customer is most likely writing about: their latest.
const about = (o: Order | undefined) =>
  o
    ? {
        token: o.token,
        day: o.tokenDay,
        at: o.createdAt,
        total: o.total,
        payMethod: o.payMethod,
        type: o.type,
        name: o.customerName,
        items: o.lines.map((l) => (l.qty > 1 ? `${l.name} × ${l.qty}` : l.name)).join(', '),
      }
    : null;
async function latestOrder(store: Store, phone: string) {
  if (phone.startsWith('+')) return null; // the kiosk only takes Indian mobile numbers
  const real = (await store.listByPhone(phone, dayBack(60)).catch(() => [])).filter((o) => !o.test);
  return about(real[real.length - 1]);
}

async function list(store: Store) {
  const [msgs, done] = await Promise.all([store.inboxSince(since()), store.inboxDones()]);
  const rows = threads(msgs, done, Date.now()).slice(0, 60);
  const withOrders = await Promise.all(rows.map(async (t) => ({ ...t, order: await latestOrder(store, t.phone) })));
  return { ready: true, waiting: rows.filter((t) => t.waiting).length, threads: withOrders };
}

async function one(store: Store, phone: string) {
  const [msgs, done, order, sent] = await Promise.all([
    store.inboxSince(since(), phone),
    store.inboxDones(),
    latestOrder(store, phone),
    store.waRows(since()).catch(() => []),
  ]);
  // what the app itself sent this number, shown in the conversation for context
  const auto: InboxMsg[] = sent
    .filter((r) => r.phone === phone && r.status === 'sent')
    .map((r) => ({ id: `${r.orderId}/${r.kind}`, phone, dir: 'out', body: r.kind, at: r.at }));
  const line = threads(msgs, done, Date.now())[0] ?? null;
  return {
    phone,
    order,
    waiting: line?.waiting ?? false,
    replyUntil: line?.replyUntil ?? null,
    msgs: [...msgs.map((m) => ({ ...m, auto: false })), ...auto.map((m) => ({ ...m, auto: true }))].sort((a, b) =>
      a.at.localeCompare(b.at),
    ),
  };
}

export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    // not set up: nothing is read, so the owner app's regular look costs nothing
    if (!inboxReady()) return json({ ready: false, waiting: 0, threads: [] });
    const phone = new URL(req.url).searchParams.get('phone');
    if (phone !== null && !isPhone(phone)) return json({ error: 'Bad number' }, 400);
    const store = getStore();
    return json(phone ? await one(store, phone) : await list(store));
  } catch (e) {
    return fail(e);
  }
}

// { phone, text } sends a reply; { phone, done: true } puts the messages aside without one.
export async function POST(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const b = await readJson(req);
    if (!isPhone(b.phone)) throw new BadRequest('Bad number');
    if (!inboxReady()) return json({ error: 'Customer messages are not set up yet.' }, 409);
    const store = getStore();
    const phone = b.phone;
    if (b.done === true) {
      await store.inboxDone(phone, new Date().toISOString());
      return json(await one(store, phone));
    }
    if (typeof b.text !== 'string') throw new BadRequest('Write a reply first');
    const text = b.text.replace(/\u0000/g, '').trim();
    if (!text) throw new BadRequest('Write a reply first');
    if (text.length > MAX_TEXT) throw new BadRequest(`Keep the reply under ${MAX_TEXT} letters`);
    const now = await one(store, phone);
    if (!now.replyUntil)
      return json(
        { error: 'WhatsApp allows a reply only for 24 hours after the customer’s last message. That time has passed.' },
        409,
      );
    let id: string;
    try {
      id = await sendText(phone, text);
    } catch (e) {
      // not kept: the customer did not get it, and the owner is told so
      return json({ error: e instanceof Error ? e.message : 'WhatsApp could not be reached. Try again.' }, 502);
    }
    await store.inboxAdd({ id, phone, dir: 'out', body: text, at: new Date().toISOString() });
    return json(await one(store, phone));
  } catch (e) {
    return fail(e);
  }
}
