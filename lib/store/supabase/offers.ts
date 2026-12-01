// Discount codes, the kiosk's switches and the customer list.
import { DEFAULT_SETTINGS, type Customer, type DiscountCode, type KioskSettings } from '../../discounts';
import { type AdminEvent } from '../../orders';
import { StoreError } from '../memory';
import { eventRow, missing, noColumn, toCode, type CodeRow, type Db } from './shared';
import { addEvent } from './events';

// `auto` (the open offer) arrived with migration 0020: before it is run every code reads as not open.
const CODE_COLS = 'code,kind,value,min_order,max_discount,expires_on,active';

export async function listCodes(db: Db) {
  const read = (cols: string) => db.from('discount_codes').select(cols).order('created_at', { ascending: false });
  let { data, error } = await read(`${CODE_COLS},auto`);
  if (noColumn(error)) ({ data, error } = await read(CODE_COLS));
  if (missing(error)) return [];
  if (error) throw new StoreError(error.message, 500);
  return (data as unknown as CodeRow[]).map(toCode);
}

export async function getCode(db: Db, code: string) {
  const read = (cols: string) => db.from('discount_codes').select(cols).eq('code', code).maybeSingle();
  let { data, error } = await read(`${CODE_COLS},auto`);
  if (noColumn(error)) ({ data, error } = await read(CODE_COLS));
  if (missing(error)) return null;
  if (error) throw new StoreError(error.message, 500);
  return data ? toCode(data as unknown as CodeRow) : null;
}

// Saving a code as the open offer takes that off every other code in the same statement: the
// database does it (a trigger in migration 0020), so there is never a moment with two.
export async function saveCode(db: Db, c: DiscountCode, event: Omit<AdminEvent, 'at'>) {
  const row = {
    code: c.code,
    kind: c.kind,
    value: c.value,
    min_order: c.minOrder,
    max_discount: c.maxDiscount,
    expires_on: c.expiresOn,
    active: c.active,
    updated_at: new Date().toISOString(),
  };
  let { error } = await db.from('discount_codes').upsert({ ...row, auto: c.auto }, { onConflict: 'code' });
  if (noColumn(error)) {
    if (c.auto) throw new StoreError('Run supabase/migrations/0020_open_offer.sql in Supabase first', 503);
    ({ error } = await db.from('discount_codes').upsert(row, { onConflict: 'code' }));
  }
  if (missing(error))
    throw new StoreError('Run supabase/migrations/0005_discount_codes_and_phone.sql in Supabase first', 503);
  if (error) throw new StoreError(error.message, 500);
  await addEvent(db, event);
}

export async function deleteCode(db: Db, code: string, event: Omit<AdminEvent, 'at'>) {
  const { data, error } = await db.from('discount_codes').delete().eq('code', code).select('code');
  if (missing(error)) throw new StoreError('No such code', 404);
  if (error) throw new StoreError(error.message, 500);
  if (!(data as unknown[]).length) throw new StoreError('No such code', 404);
  await addEvent(db, event);
}

// The row as the database holds it. Columns arrived over time: cash (0016), card (0018), the stamp card (0019).
interface SettingsRow {
  codes?: boolean;
  phone?: boolean;
  cash?: boolean;
  card?: boolean;
  stamps?: boolean;
  stamps_since?: string | null;
}
const toSettings = ({ stamps_since, ...r }: SettingsRow): KioskSettings => ({
  ...DEFAULT_SETTINGS,
  ...r,
  stampsSince: stamps_since ?? null,
});

export async function getSettings(db: Db): Promise<KioskSettings> {
  // Newest columns first: before migration 0019 there is no stamp card, before 0018 no card switch,
  // before 0016 no cash switch. A switch whose column is not there yet reads as off.
  const read = (cols: string) => db.from('kiosk_settings').select(cols).eq('id', 1).maybeSingle();
  let { data, error } = await read('codes,phone,cash,card,stamps,stamps_since');
  if (noColumn(error)) ({ data, error } = await read('codes,phone,cash,card'));
  if (noColumn(error)) ({ data, error } = await read('codes,phone,cash'));
  if (noColumn(error)) ({ data, error } = await read('codes,phone'));
  // Before migration 0005 nothing can be stored, so the kiosk shows neither field.
  if (missing(error)) return { ...DEFAULT_SETTINGS, codes: false, phone: false };
  if (error) throw new StoreError(error.message, 500);
  return toSettings((data as SettingsRow | null) ?? {});
}

export async function saveSettings(db: Db, patch: Partial<KioskSettings>, events: Omit<AdminEvent, 'at'>[]) {
  const next = { ...(await getSettings(db)), ...patch };
  const write = (row: SettingsRow) =>
    db.from('kiosk_settings').upsert({ id: 1, ...row, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  const upTo18: SettingsRow = { codes: next.codes, phone: next.phone, cash: next.cash, card: next.card };
  let { error } = await write({ ...upTo18, stamps: next.stamps, stamps_since: next.stampsSince });
  if (noColumn(error)) {
    if (patch.stamps !== undefined || patch.stampsSince !== undefined)
      throw new StoreError('Run supabase/migrations/0019_stamp_card.sql in Supabase first', 503);
    ({ error } = await write(upTo18));
  }
  if (noColumn(error)) {
    if (patch.card !== undefined)
      throw new StoreError('Run supabase/migrations/0018_card_switch.sql in Supabase first', 503);
    ({ error } = await write({ codes: next.codes, phone: next.phone, cash: next.cash }));
  }
  if (noColumn(error)) {
    if (patch.cash !== undefined)
      throw new StoreError('Run supabase/migrations/0016_cash_switch.sql in Supabase first', 503);
    ({ error } = await write({ codes: next.codes, phone: next.phone }));
  }
  if (missing(error))
    throw new StoreError('Run supabase/migrations/0005_discount_codes_and_phone.sql in Supabase first', 503);
  if (error) throw new StoreError(error.message, 500);
  if (events.length) {
    const ev = await db.from('admin_events').insert(events.map(eventRow));
    if (ev.error) throw new StoreError(ev.error.message, 500);
  }
  return next;
}

// Who agreed to offers on WhatsApp (migration 0019). Before it is run there is nowhere to keep an
// answer: saving does nothing and the list is empty, and neither ever throws for that reason.
export async function saveConsent(db: Db, phone: string, ok: boolean) {
  const { error } = await db
    .from('offer_consents')
    // an unticked box (ok = false) is only written for a number seen for the first time
    .upsert({ phone, ok, updated_at: new Date().toISOString() }, { onConflict: 'phone', ignoreDuplicates: !ok });
  if (missing(error)) return;
  if (error) throw new StoreError(error.message, 500);
}

export async function listConsents(db: Db): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = {};
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('offer_consents')
      .select('phone,ok')
      .order('phone')
      .range(from, from + 999);
    if (missing(error)) return {};
    if (error) throw new StoreError(error.message, 500);
    const rows = data as { phone: string; ok: boolean }[];
    for (const r of rows) out[r.phone] = r.ok;
    if (rows.length < 1000) return out;
  }
}

export async function listCustomers(db: Db): Promise<Customer[]> {
  const out: Customer[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('customers')
      .select('phone,name,orders,spent,first_order_at,last_order_at')
      .order('last_order_at', { ascending: false })
      .order('phone')
      .range(from, from + 999);
    if (missing(error)) return [];
    if (error) throw new StoreError(error.message, 500);
    const rows = data as {
      phone: string;
      name: string | null;
      orders: number;
      spent: string | number;
      first_order_at: string;
      last_order_at: string;
    }[];
    out.push(
      ...rows.map((r) => ({
        phone: r.phone,
        name: r.name,
        orders: +r.orders,
        spent: +r.spent,
        firstOrderAt: r.first_order_at,
        lastOrderAt: r.last_order_at,
      })),
    );
    if (rows.length < 1000) return out;
  }
}

// Watching the system. None of these may ever throw into a screen: a failed "I'm here" or a
