import { describe, expect, it } from 'vitest';
import { supabaseStore } from '@/lib/store/supabase';
import type { Store } from '@/lib/store';

// The Supabase store is assembled from one file per area. The real behaviour is tested against a
// real Postgres in CI (tests/integration); this only proves the assembly: every method reaches the
// database client it was given, with its arguments in place.
describe('supabase store assembly', () => {
  const calls: string[] = [];
  const fake: typeof fetch = async (input) => {
    calls.push(String(input));
    return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const store: Store = supabaseStore('http://db.test', 'key', fake);

  it('says what it is', () => {
    expect(store.kind).toBe('supabase');
  });

  it('sends each call to the table it belongs to, with its arguments', async () => {
    expect(await store.listEvents(7)).toEqual([]);
    expect(calls.at(-1)).toContain('/rest/v1/admin_events');
    expect(calls.at(-1)).toContain('limit=7');
    expect(await store.listCodes()).toEqual([]);
    expect(calls.at(-1)).toContain('/rest/v1/discount_codes');
    expect(await store.appliedMigrations()).toEqual([]);
    expect(calls.at(-1)).toContain('/rest/v1/schema_migrations');
  });

  it('lets one area call another (a read used by a write)', async () => {
    await expect(store.setStatus('00000000-0000-4000-8000-000000000000', 'cooking')).rejects.toMatchObject({
      status: 404,
    });
    expect(calls.at(-1)).toContain('/rest/v1/orders');
  });
});

// Supabase answers at most 1000 rows to one request, whatever limit is asked for.
describe('supabase store: long lists come whole', () => {
  const moves = Array.from({ length: 2500 }, (_, i) => ({
    key: 'move' + String(i).padStart(6, '0'),
    thing: 'bowls',
    kind: 'count',
    qty: i,
    paid: null,
    why: null,
    by: null,
    at: new Date(Date.UTC(2026, 9, 1) + i * 60_000).toISOString(),
  }));
  const capped: typeof fetch = async (input) => {
    const q = new URL(String(input)).searchParams;
    const from = Number(q.get('offset') ?? 0);
    const want = Math.min(Number(q.get('limit') ?? 1000), 1000);
    const body = JSON.stringify(moves.slice(from, from + want));
    return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const store: Store = supabaseStore('http://db.test', 'key', capped);

  it('reads every store entry, the newest included', async () => {
    const got = await store.shelfMoves('2026-01-01T00:00:00.000Z');
    expect(got).toHaveLength(2500);
    expect(got.at(-1)?.qty).toBe(2499);
  });
});
