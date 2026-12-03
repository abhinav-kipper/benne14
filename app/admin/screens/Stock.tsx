'use client';
// A dish's stock, on its sheet: how many are left (typed, or one less or more), and a delivery added
// in one go. Each change saves at once, apart from the sheet's Save button. Empty = not counted.
import { useState } from 'react';
import { admin, ApiError } from '@/lib/client';
import { LOW_STOCK, MAX_STOCK, type MenuItem } from '@/lib/menu';
import type { Ctx } from './shared';

const digits = (v: string) => v.replace(/[^\d]/g, '').slice(0, String(MAX_STOCK).length);

export function StockField(p: Ctx & { item: MenuItem; changed: () => void }) {
  const [left, setLeft] = useState<number | null>(p.item.left ?? null);
  const [typed, setTyped] = useState(left === null ? '' : String(left));
  const [add, setAdd] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const show = (n: number | null) => {
    setLeft(n);
    setTyped(n === null ? '' : String(n));
  };
  const send = async (b: { stock?: number | null; add?: number }) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await admin.stock(p.pin, { itemId: p.item.id, seen: left, ...b });
      show(r.left);
      p.changed();
      return true;
    } catch (e) {
      p.onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Not saved: no internet.');
      setTyped(left === null ? '' : String(left));
      // the count moved under us (a sale, or a change that did save before its reply was lost): show it as it is now
      if (e instanceof ApiError && e.status === 409)
        await admin
          .dishes(p.pin)
          .then((o) => show(o.items[p.item.id]?.stock ?? null))
          .catch(() => {});
      return false;
    } finally {
      setBusy(false);
    }
  };
  // the typed count, when the owner leaves the box: empty stops counting
  const commit = () => {
    const v = typed === '' ? null : Number(typed);
    if (v !== left) void send({ stock: v });
  };
  const n = Number(add);
  return (
    <div className="field stock" data-testid="stock">
      <label htmlFor="stock-left">Stock</label>
      <div className="stockrow">
        <button
          className="sbtn"
          aria-label="One less"
          disabled={busy || !left}
          onClick={() => send({ add: -1 })}
          data-testid="stock-less"
        >
          −
        </button>
        <input
          id="stock-left"
          className={`in ${left !== null && left <= LOW_STOCK ? 'low' : ''}`}
          inputMode="numeric"
          placeholder="Not counted"
          value={typed}
          disabled={busy}
          onChange={(e) => setTyped(digits(e.target.value))}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          data-testid="stock-left"
        />
        <button
          className="sbtn"
          aria-label="One more"
          disabled={busy}
          onClick={() => send({ add: 1 })}
          data-testid="stock-more"
        >
          +
        </button>
      </div>
      <div className="stockadd">
        <span>Delivery came</span>
        <input
          className="in"
          inputMode="numeric"
          placeholder="How many"
          aria-label="How many came"
          value={add}
          disabled={busy}
          onChange={(e) => setAdd(digits(e.target.value))}
          data-testid="stock-add"
        />
        <button
          className="btn y"
          disabled={busy || !n}
          onClick={async () => (await send({ add: n })) && setAdd('')}
          data-testid="stock-add-go"
        >
          Add
        </button>
      </div>
      {err && <div className="err">{err}</div>}
      <div className="was">
        {left === 0
          ? 'Sold out on the kiosk until you add more.'
          : 'Goes down with each paid order; at 0 the kiosk shows Sold out. Leave empty for dishes you don’t count.'}
      </div>
    </div>
  );
}
