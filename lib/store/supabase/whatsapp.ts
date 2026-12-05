// WhatsApp messages to customers in the database: the owner's switches and one row per message
// (migration 0024). Before it is run the switches read as off and nothing is queued or listed.
import type { AdminEvent } from '../../orders';
import type { InboxMsg } from '../../inbox';
import { WA_OFF, type WaKind, type WaRow, type WaSettings, type WaStatus } from '../../whatsapp';
import { StoreError } from '../error';
import { addEvent } from './events';
import { missing, type Db } from './shared';

const NEEDS = 'WhatsApp messages need database update 0024 (supabase/migrations/0024_whatsapp.sql)';

export async function getWa(db: Db): Promise<WaSettings> {
  const { data, error } = await db.from('wa_settings').select('bill,review,since').eq('id', 1).maybeSingle();
  if (missing(error)) return { ...WA_OFF };
  if (error) throw new StoreError(error.message, 500);
  return { ...WA_OFF, ...((data as Partial<WaSettings> | null) ?? {}) };
}

export async function saveWa(db: Db, patch: Partial<WaSettings>, events: Omit<AdminEvent, 'at'>[]) {
  const next = { ...(await getWa(db)), ...patch };
  const { error } = await db.from('wa_settings').upsert({ id: 1, ...next }, { onConflict: 'id' });
  if (missing(error)) throw new StoreError(NEEDS, 503);
  if (error) throw new StoreError(error.message, 500);
  for (const e of events) await addEvent(db, e);
  return next;
}

// Once per order and kind: the primary key turns a second call into nothing.
export async function waQueue(db: Db, orderId: string, kind: WaKind, phone: string) {
  const { error } = await db
    .from('wa_messages')
    .upsert({ order_id: orderId, kind, phone }, { onConflict: 'order_id,kind', ignoreDuplicates: true });
  if (missing(error)) return;
  if (error) throw new StoreError(error.message, 500);
}

interface MsgRow {
  order_id: string;
  kind: WaKind;
  phone: string;
  status: WaStatus;
  error: string | null;
  created_at: string;
}

export async function waRows(db: Db, sinceIso: string, status?: WaStatus): Promise<WaRow[]> {
  const out: WaRow[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from('wa_messages').select('order_id,kind,phone,status,error,created_at').gte('created_at', sinceIso);
    if (status) q = q.eq('status', status);
    const { data, error } = await q
      .order('created_at')
      .order('order_id')
      .order('kind')
      .range(from, from + 999);
    if (missing(error)) return [];
    if (error) throw new StoreError(error.message, 500);
    const rows = data as MsgRow[];
    out.push(
      ...rows.map((r) => ({
        orderId: r.order_id,
        kind: r.kind,
        phone: r.phone,
        status: r.status,
        error: r.error,
        at: r.created_at,
      })),
    );
    if (rows.length < 1000) return out;
  }
}

// The state it must be in is part of the update itself, so of two servers only one moves it.
export async function waMove(
  db: Db,
  orderId: string,
  kind: WaKind,
  from: WaStatus,
  to: WaStatus,
  error: string | null,
) {
  const res = await db
    .from('wa_messages')
    .update({ status: to, error, updated_at: new Date().toISOString() })
    .eq('order_id', orderId)
    .eq('kind', kind)
    .eq('status', from)
    .select('order_id');
  if (missing(res.error)) return false;
  // one review request per number: the database refuses a second one going out (unique index, 0024)
  if (res.error?.code === '23505') return false;
  if (res.error) throw new StoreError(res.error.message, 500);
  return (res.data as unknown[]).length > 0;
}

export async function waReviewed(db: Db, phone: string) {
  const { data, error } = await db
    .from('wa_messages')
    .select('order_id')
    .eq('kind', 'review')
    .in('status', ['sending', 'sent'])
    .eq('phone', phone)
    .limit(1);
  if (missing(error)) return false;
  if (error) throw new StoreError(error.message, 500);
  return (data as unknown[]).length > 0;
}

// Customers' messages and the owner's replies (migration 0026).
export async function inboxAdd(db: Db, m: InboxMsg) {
  const { data, error } = await db
    .from('wa_inbox')
    .upsert(
      { id: m.id, phone: m.phone, dir: m.dir, body: m.body, created_at: m.at },
      { onConflict: 'id', ignoreDuplicates: true },
    )
    .select('id');
  if (missing(error)) return false;
  if (error) throw new StoreError(error.message, 500);
  return (data as unknown[]).length > 0;
}

export async function inboxSince(db: Db, sinceIso: string, phone?: string): Promise<InboxMsg[]> {
  let q = db.from('wa_inbox').select('id,phone,dir,body,created_at').gte('created_at', sinceIso);
  if (phone) q = q.eq('phone', phone);
  // the newest 2000 are plenty for a month of a small shop's messages
  const { data, error } = await q.order('created_at', { ascending: false }).order('id').limit(2000);
  if (missing(error)) return [];
  if (error) throw new StoreError(error.message, 500);
  return (data as { id: string; phone: string; dir: 'in' | 'out'; body: string; created_at: string }[])
    .map((r) => ({ id: r.id, phone: r.phone, dir: r.dir, body: r.body, at: new Date(r.created_at).toISOString() }))
    .reverse();
}

export async function inboxDone(db: Db, phone: string, atIso: string) {
  const { error } = await db.from('wa_threads').upsert({ phone, done_at: atIso }, { onConflict: 'phone' });
  if (missing(error)) return;
  if (error) throw new StoreError(error.message, 500);
}

export async function inboxDones(db: Db): Promise<Record<string, string>> {
  const { data, error } = await db.from('wa_threads').select('phone,done_at').limit(5000);
  if (missing(error)) return {};
  if (error) throw new StoreError(error.message, 500);
  return Object.fromEntries(
    (data as { phone: string; done_at: string }[]).map((r) => [r.phone, new Date(r.done_at).toISOString()]),
  );
}
