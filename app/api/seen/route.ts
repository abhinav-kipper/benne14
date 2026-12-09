import { getStore } from '@/lib/store';
import { clientKey, json, limited, readJson } from '@/lib/server';
import { seenFrom } from '@/lib/seen';

export const dynamic = 'force-dynamic';

// A customer's phone saying "the menu was opened here" (app/menu/Seen.tsx), so the owner can see
// whether the table cards are used. Open on purpose: the customer has no PIN and no key. So it takes
// one short word, keeps nothing about the phone, allows a table's worth a minute from one address
// (the shop's Wi-Fi is one address), and never fails the page that called it.
export async function POST(req: Request) {
  // A test link (a Vercel preview) shares the shop's database: its opens are not customers.
  if (process.env.VERCEL_ENV === 'preview') return json({ ok: true });
  try {
    if (limited(`seen:${clientKey(req)}`, 30, 60_000)) return json({ ok: false }, 429);
    const b = await readJson(req);
    if (b.what !== 'menu') return json({ error: 'Bad report' }, 400);
    await getStore().noteSeen(seenFrom(b.from));
    return json({ ok: true });
  } catch {
    return json({ ok: false });
  }
}
