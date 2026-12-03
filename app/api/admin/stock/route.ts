import { adminDenied } from '@/lib/admin';
import { mergeCatalog } from '@/lib/menu';
import { nextStock } from '@/lib/stock';
import { getStore } from '@/lib/store';
import { fail, json, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

// How many of a dish are left (owner PIN): { itemId, seen, stock: number | null } sets it (null = stop
// counting), { itemId, seen, add: number } changes it by that many (a delivery, or a can more or less).
// `seen` is the count the owner was looking at: if it has changed since (a sale, or a retry of a
// change that did save), 409 and nothing is saved, so a can is never counted twice.
// Paid orders take their counted dishes off by themselves (migration 0023).
export async function POST(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const b = await readJson(req);
    const store = getStore();
    const item = mergeCatalog(await store.getOverrides(), true).items.find((i) => i.id === b.itemId && !i.testOnly);
    if (!item) return json({ error: 'Unknown dish' }, 400);
    const r = nextStock(b);
    if ('error' in r) return json({ error: r.error }, 400);
    const now = item.left ?? null;
    // a sale (or another phone) changed it since the owner looked: say so instead of counting a can twice
    if (now !== r.seen)
      return json({ error: `The count is now ${now ?? 'not counted'}. Check it and try again.`, left: now }, 409);
    if (r.left === now) return json({ left: now });
    const say = (n: number | null) => (n === null ? 'Not counted' : `${n} left`);
    const saved = await store.setStock(item.id, r.left, r.seen, {
      kind: 'menu',
      subject: item.name,
      before: say(now),
      after: say(r.left),
      note: typeof b.add === 'number' && b.add > 0 ? `+${b.add} added` : null,
    });
    if (!saved) return json({ error: 'The count changed just now. Check it and try again.' }, 409);
    return json({ left: r.left });
  } catch (e) {
    return fail(e);
  }
}
