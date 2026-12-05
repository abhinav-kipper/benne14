import { after } from 'next/server';
import { ends, inboxReady, parseDelivery, signedByMeta, verifyChallenge, type InboxMsg } from '@/lib/inbox';
import { pushToAll } from '@/lib/push';
import { getStore } from '@/lib/store';
import { json } from '@/lib/server';

export const dynamic = 'force-dynamic';

// Where Meta delivers what customers write back on WhatsApp (lib/inbox.ts). Open on purpose: Meta
// cannot send a PIN. Every delivery is signed with the app's secret, and one that is not is refused
// before anything is read from it.

// Meta's one-time check when the address is saved in its dashboard.
export async function GET(req: Request) {
  const challenge = verifyChallenge(new URL(req.url).searchParams);
  if (challenge === null) return json({ error: 'Not allowed' }, 403);
  return new Response(challenge, { headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
}

export async function POST(req: Request) {
  if (!inboxReady()) return json({ error: 'Not set up' }, 503);
  const raw = await req.text();
  if (raw.length > 512_000) return json({ error: 'Too large' }, 413);
  if (!signedByMeta(raw, req.headers.get('x-hub-signature-256'))) return json({ error: 'Not allowed' }, 401);
  let payload: unknown = null;
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ ok: true }); // signed but unreadable: nothing to keep, and no point in Meta trying again
  }
  try {
    const store = getStore();
    const fresh: InboxMsg[] = [];
    for (const m of parseDelivery(payload)) if (await store.inboxAdd(m)) fresh.push(m);
    // The owner's phone is told once per delivery, after Meta has its answer.
    if (fresh.length)
      after(() =>
        pushToAll(store, {
          title: 'Customer message',
          body: `From the number ending ${ends(fresh[0].phone)}: ${fresh[0].body.slice(0, 80)}`,
          tag: `inbox-${fresh[0].phone}`,
        }).catch(() => {}),
      );
    return json({ ok: true });
  } catch (e) {
    console.error('whatsapp webhook failed', e instanceof Error ? e.message : e);
    return json({ error: 'Try again' }, 500); // Meta delivers it again later
  }
}
