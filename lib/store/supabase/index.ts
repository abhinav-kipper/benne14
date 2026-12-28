// Supabase-backed store. Server only: uses the service role key; tables have RLS with no public policies.
// One file per area (orders, menu, events, offers, system, money, closing, shelf, visits); each exports plain functions that take
// the database client first. This file gives them the client and presents them as one Store.
import { createClient } from '@supabase/supabase-js';
import type { Store } from '../index';
import * as closing from './closing';
import * as shelf from './shelf';
import * as events from './events';
import * as menu from './menu';
import * as money from './money';
import * as offers from './offers';
import * as orders from './orders';
import { isTestId } from '../../orders';
import { TestOrders } from '../testrun';
import { DB_TIMEOUT_MS, type Db } from './shared';
import { supabaseTestBackend } from './testrun';
import * as system from './system';
import * as visits from './visits';
import * as whatsapp from './whatsapp';

// (db, ...args) => result  becomes  (...args) => result
type Bound<T> = { [K in keyof T]: T[K] extends (db: Db, ...args: infer A) => infer R ? (...args: A) => R : never };
function bind<T extends object>(db: Db, fns: T): Bound<T> {
  const out: Record<string, unknown> = {};
  for (const [name, fn] of Object.entries(fns))
    out[name] = (...args: unknown[]) => (fn as (db: Db, ...args: unknown[]) => unknown)(db, ...args);
  return out as Bound<T>;
}

// `fetchImpl` is for the integration tests, which point the client at a bare PostgREST.
export function supabaseStore(url: string, serviceKey: string, fetchImpl?: typeof fetch): Store {
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false },
    // A database that stops answering must fail the request quickly (the kiosk then sends
    // customers to the counter) instead of holding it until the platform gives up.
    global: {
      fetch:
        fetchImpl ??
        ((input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(DB_TIMEOUT_MS) })),
    },
  });
  const real = bind(db, orders);
  // A test run's orders live in tables of their own (testrun.ts). Only these four know them: the
  // kitchen's and the TV's list gets them added, and an id that says "test" is looked up there first.
  const tests = new TestOrders(supabaseTestBackend(db));
  return {
    kind: 'supabase',
    ...real,
    getOrder: async (id) => (await tests.get(id)) ?? real.getOrder(id),
    listLive: async () => {
      const [live, test] = await Promise.all([real.listLive(), tests.live()]);
      return test.length ? [...live, ...test].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : live;
    },
    setStatus: async (id, to, from, by) =>
      (isTestId(id) ? await tests.setStatus(id, to, from) : null) ?? real.setStatus(id, to, from, by),
    setGiven: async (id, line, count, from) =>
      (isTestId(id) ? await tests.setGiven(id, line, count, from) : null) ?? real.setGiven(id, line, count, from),
    testRun: () => tests.run(),
    testRunOn: () => tests.on(),
    setTestRun: (until) => tests.setRun(until),
    placeTestOrder: (input) => tests.place(input),
    ...bind(db, menu),
    ...bind(db, events),
    ...bind(db, offers),
    ...bind(db, system),
    ...bind(db, money),
    ...bind(db, closing),
    ...bind(db, shelf),
    ...bind(db, whatsapp),
    ...bind(db, visits),
  };
}
