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

// Before migration 0029 nothing is kept (and that counts as done: there is nowhere to keep it). The
// same visit sent again replaces itself. Now and then the visits older than VISIT_DAYS are cleared.
// False: the database did not take them just now.
export async function saveVisits(db: Db, visits: Visit[]): Promise<boolean> {
  try {
    if (!visits.length) return true;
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
    if (missing(error)) return true;
    if (error) return false;
    if (Math.random() < 0.02)
      await db
        .from('kiosk_visits')
        .delete()
        .lt('started_at', new Date(Date.now() - VISIT_DAYS * 86_400_000).toISOString());
    return true;
  } catch {
    return false; // the database did not answer
  }
}

export async function listVisits(db: Db, sinceIso: string, untilIso?: string): Promise<Visit[]> {
  const out: Visit[] = [];
  // Supabase returns at most 1000 rows per request: page through.
  for (let from = 0; from < 20_000; from += 1000) {
    let q = db.from('kiosk_visits').select(COLS).gte('started_at', sinceIso);
    if (untilIso) q = q.lt('started_at', untilIso);
    const { data, error } = await q.order('started_at', { ascending: false }).range(from, from + 999);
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
