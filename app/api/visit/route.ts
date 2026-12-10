import { getStore } from '@/lib/store';
import { json, kioskOk, limited, readJson } from '@/lib/server';
import { cleanVisit, MAX_VISITS, type Visit } from '@/lib/visit';

export const dynamic = 'force-dynamic';

// The kiosk handing over the diaries of visits that have ended (app/kiosk/visit.ts, lib/visit.ts).
// Kiosk key: only a tablet staff set up as the shop's kiosk may write here, so a stranger cannot
// fill the page with visits that never happened.
// Apart from ordering on purpose. Nothing the kiosk does waits for this answer, and it reads no
// order and writes none. Whatever goes wrong in here is an answer of "not kept", never an error the
// kiosk has to deal with, and it is not logged as one: a lost diary is not a fault in the shop.
export async function POST(req: Request) {
  // A test link (a Vercel preview) shares the shop's database: its visits are not customers.
  if (process.env.VERCEL_ENV === 'preview') return json({ ok: true, kept: 0 });
  try {
    if (!kioskOk(req)) return json({ ok: false }, 401);
    if (limited(`visit:${req.headers.get('x-kiosk-key')}`, 60, 60_000)) return json({ ok: false }, 429);
    if (Number(req.headers.get('content-length') ?? 0) > 300_000) return json({ ok: false }, 413);
    const b = await readJson(req);
    if (!Array.isArray(b.visits)) return json({ ok: false }, 400);
    const byId = new Map<string, Visit>(); // one of each: the same visit twice in a message is one visit
    for (const sent of b.visits.slice(0, MAX_VISITS)) {
      const v = cleanVisit(sent);
      if (v) byId.set(v.id, v);
    }
    const visits = [...byId.values()];
    const store = getStore();
    // The owner's test run is practice, not custom.
    if (await store.testRunOn().catch(() => false)) return json({ ok: true, kept: 0 });
    // The database could not take them just now: say so, and the kiosk keeps them for its next try.
    if (!(await store.saveVisits(visits))) return json({ ok: false }, 503);
    return json({ ok: true, kept: visits.length });
  } catch {
    return json({ ok: false });
  }
}
