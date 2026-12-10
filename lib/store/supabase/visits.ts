// Kiosk visits' diaries (lib/visit.ts, migration 0029). Apart from everything else on purpose:
// nothing here reads or writes an order, and saving never throws.
import type { Visit } from '../../visit';
import { VISIT_DAYS } from '../memory-system';
import { StoreError } from '../error';
import { missing, type Db } from './shared';

interface Row {
  id: string;
  started_at: string;
  secs: number;
  ended: string;
  reached: string;
  orders: string[];
  total: number;
  items: number;
  steps: Visit['steps'];
}
const COLS = 'id,started_at,secs,ended,reached,orders,total,items,steps';

// A visit that cannot be saved is dropped (and before migration 0029 nothing is kept). The same
// visit sent again replaces itself. Now and then the visits older than VISIT_DAYS are cleared.
export async function saveVisits(db: Db, visits: Visit[]) {
  try {
    if (!visits.length) return;
    const rows: Row[] = visits.map((v) => ({
      id: v.id,
      started_at: v.startedAt,
      secs: v.secs,
      ended: v.end,
      reached: v.reached,
      orders: v.orders,
      total: v.total,
      items: v.items,
      steps: v.steps,
    }));
    const { error } = await db.from('kiosk_visits').upsert(rows, { onConflict: 'id' });
    if (!error && Math.random() < 0.02)
      await db
        .from('kiosk_visits')
        .delete()
        .lt('started_at', new Date(Date.now() - VISIT_DAYS * 86_400_000).toISOString());
  } catch {
    // the database did not answer: the visit is lost, and nothing else is
  }
}

export async function listVisits(db: Db, sinceIso: string): Promise<Visit[]> {
  const out: Visit[] = [];
  // Supabase returns at most 1000 rows per request: page through.
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await db
      .from('kiosk_visits')
      .select(COLS)
      .gte('started_at', sinceIso)
      .order('started_at', { ascending: false })
      .range(from, from + 999);
    if (missing(error)) return [];
    if (error) throw new StoreError(error.message, 500);
    for (const r of data as Row[])
      out.push({
        id: r.id,
        startedAt: new Date(r.started_at).toISOString(),
        secs: r.secs,
        end: r.ended as Visit['end'],
        reached: r.reached as Visit['reached'],
        orders: r.orders ?? [],
        total: r.total,
        items: r.items,
        steps: r.steps ?? [],
      });
    if ((data ?? []).length < 1000) break;
  }
  return out;
}
