// Where a test run's orders are kept in the database: two small tables of their own (migration 0023),
// so nothing that reads the real orders can come across one. See lib/store/testrun.ts.
import type { Order } from '../../orders';
import { StoreError } from '../error';
import type { TestBackend } from '../testrun';
import { missing, type Db } from './shared';

const NEEDS = 'A test run needs database update 0023 (supabase/migrations/0023_test_run.sql)';
const bad = (e: { message: string; code?: string }) =>
  new StoreError(missing(e) ? NEEDS : e.message, missing(e) ? 503 : 500);
const orderOf = (r: { data: Order }) => ({ ...r.data, test: true });

export function supabaseTestBackend(db: Db): TestBackend {
  return {
    async getUntil() {
      const { data, error } = await db.from('test_run').select('until').eq('id', 1).maybeSingle();
      if (error && missing(error)) return null; // before 0023 there is no test run
      if (error) throw bad(error);
      return (data as { until: string | null } | null)?.until ?? null;
    },
    async setUntil(until) {
      const { error } = await db.from('test_run').upsert({ id: 1, until });
      if (error) throw bad(error);
    },
    async findByKey(key) {
      const { data, error } = await db.from('test_orders').select('data').eq('key', key).maybeSingle();
      if (error) throw bad(error);
      return data ? orderOf(data as { data: Order }) : null;
    },
    async insert(o, key) {
      const { error } = await db
        .from('test_orders')
        .insert({ id: o.id, key, day: o.tokenDay, data: o, created_at: o.createdAt });
      if (error) throw bad(error);
    },
    async get(id) {
      const { data, error } = await db.from('test_orders').select('data').eq('id', id).maybeSingle();
      if (error) throw bad(error);
      return data ? orderOf(data as { data: Order }) : null;
    },
    async save(o) {
      const { error } = await db.from('test_orders').update({ data: o }).eq('id', o.id);
      if (error) throw bad(error);
    },
    async listSince(iso) {
      const { data, error } = await db
        .from('test_orders')
        .select('data')
        .gt('created_at', iso)
        .order('created_at')
        .limit(200);
      if (error) throw bad(error);
      return (data as { data: Order }[]).map(orderOf);
    },
    async countDay(day) {
      const { count, error } = await db.from('test_orders').select('id', { count: 'exact', head: true }).eq('day', day);
      if (error) throw bad(error);
      return count ?? 0;
    },
    async clearBefore(day) {
      const { error } = await db.from('test_orders').delete().lt('day', day);
      if (error) throw bad(error);
    },
  };
}
