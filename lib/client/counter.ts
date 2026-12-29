'use client';
// The staff's counter app's two calls (app/counter, lib/counter.ts). Imported from here directly,
// not through '@/lib/client', so the kiosk, kitchen and TV never carry it (lib/notscreens.ts).
import type { CounterAction, CounterOrder } from '../counter';
import { staffHeaders } from './api';
import { call } from './http';

const isList = (v: unknown): v is CounterOrder[] =>
  Array.isArray(v) && v.every((o) => !!o && typeof o.id === 'string' && typeof o.total === 'number');

export const counterApi = {
  list: async (pin: string): Promise<CounterOrder[]> => {
    const v = await call<unknown>('/api/counter', { headers: staffHeaders(pin), timeoutMs: 8000 });
    if (!isList(v)) throw new Error('An answer that was not the shop’s');
    return v;
  },
  act: (pin: string, id: string, action: CounterAction, total: number) =>
    call<{ done: CounterAction; token: string; waiting: CounterOrder[] | null }>(`/api/counter/${id}`, {
      method: 'POST',
      headers: { ...staffHeaders(pin), 'content-type': 'application/json' },
      body: JSON.stringify({ action, total }),
      timeoutMs: 12000,
    }),
};
