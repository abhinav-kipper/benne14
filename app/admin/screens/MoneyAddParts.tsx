'use client';
// Parts of "Add what you bought" (MoneyAdd.tsx): who paid how and when, the unit price as it is typed,
// how much, an item's fields, and the two-tap delete used across Money.
import { useEffect, useState } from 'react';
import { addDays } from '@/lib/orders';
import {
  KIND_NAME,
  MAX_DAYS_BACK,
  PAID_NAME,
  PAID_WITH,
  SPEND_KINDS,
  qtyLabel,
  unitPrice,
  unitsFor,
  type PaidWith,
  type SpendKind,
  type Tile,
  type Unit,
} from '@/lib/money';
import { dayLabel, inr } from './shared';

const short = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });

export function PaidBy(p: {
  paid: PaidWith;
  setPaid: (v: PaidWith) => void;
  buyer: string | null;
  setBuyer: (v: string | null) => void;
  buyers: string[];
  day: string;
  setDay: (d: string) => void;
  today: string;
}) {
  const { paid, setPaid, buyer, setBuyer, day, setDay } = p;
  const [newBuyer, setNewBuyer] = useState<string | null>(null);
  const who = [...new Set([...(buyer ? [buyer] : []), ...p.buyers, 'Owner'])];
  return (
    <>
      <div className="field">
        <label>Paid with</label>
        <div className="mn-chips">
          {PAID_WITH.map((k) => (
            <button key={k} className={paid === k ? 'on' : ''} onClick={() => setPaid(k)} data-testid={`mn-paid-${k}`}>
              {PAID_NAME[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Who bought it</label>
        <div className="mn-chips wrap">
          {who.map((b) => (
            <button key={b} className={buyer === b ? 'on' : ''} onClick={() => setBuyer(buyer === b ? null : b)}>
              {b}
            </button>
          ))}
          {newBuyer === null ? (
            <button onClick={() => setNewBuyer('')} data-testid="mn-new-buyer">
              + Name
            </button>
          ) : (
            <input
              className="in"
              autoFocus
              maxLength={24}
              placeholder="Name"
              value={newBuyer}
              onChange={(e) => setNewBuyer(e.target.value)}
              onBlur={() => {
                if (newBuyer.trim()) setBuyer(newBuyer.trim());
                setNewBuyer(null);
              }}
              data-testid="mn-buyer-name"
            />
          )}
        </div>
      </div>
      <div className="field">
        <label>When</label>
        <div className="mn-chips">
          <button className={day === p.today ? 'on' : ''} onClick={() => setDay(p.today)}>
            Today
          </button>
          <button className={day === addDays(p.today, -1) ? 'on' : ''} onClick={() => setDay(addDays(p.today, -1))}>
            Yesterday
          </button>
          <label className={`mn-pickday ${day < addDays(p.today, -1) ? 'on' : ''}`}>
            {day < addDays(p.today, -1) ? short(day) : 'Pick a day'}
            <input
              type="date"
              max={p.today}
              min={addDays(p.today, -MAX_DAYS_BACK)}
              value={day}
              onChange={(e) =>
                e.target.value &&
                e.target.value <= p.today &&
                e.target.value >= addDays(p.today, -MAX_DAYS_BACK) &&
                setDay(e.target.value)
              }
              // a tap on the field opens the calendar; where the browser has showPicker, ask it outright too
              onClick={(e) => {
                try {
                  (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
                } catch {
                  // already open, or not allowed here: the tap itself opens it
                }
              }}
              aria-label="Day it was bought"
              data-testid="mn-pickday"
            />
          </label>
        </div>
      </div>
    </>
  );
}

// The unit price as it is typed, against the last time it was bought.
export function Per({
  line,
  tile,
}: {
  line: { qty: number | null; unit: Unit | null; amount: number } | null;
  tile: Tile;
}) {
  const now = line && unitPrice(line);
  const was = tile.last?.per;
  if (!now) return null;
  const diff = was && was.unit === now.unit ? now.price - was.price : null;
  return (
    <div className="mn-per" data-testid="mn-per">
      <b>
        {inr(now.price)} a {now.unit}
      </b>
      {diff !== null && (
        <span className={diff > 0 ? 'up' : diff < 0 ? 'down' : ''}>
          {diff === 0
            ? `Same as on ${short(tile.last!.day)}`
            : `${inr(Math.abs(diff))} a ${now.unit} ${diff > 0 ? 'more' : 'less'} than on ${short(tile.last!.day)}`}
        </span>
      )}
    </div>
  );
}

// Delete, in two taps: a bin, then the same button in red saying exactly what goes. It goes back to
// the bin by itself after a few seconds, so a stray first tap never stays armed.
export function Bin({
  label,
  sure,
  onConfirm,
  disabled,
  testid,
}: {
  label: string;
  sure: string;
  onConfirm: () => void;
  disabled?: boolean;
  testid?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      className={`mn-bin ${armed ? 'sure' : ''}`}
      disabled={disabled}
      onClick={() => {
        if (!armed) return setArmed(true);
        setArmed(false); // one confirm, one delete: a quick second tap starts over
        onConfirm();
      }}
      data-testid={testid}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
      </svg>
      {armed ? sure : label}
    </button>
  );
}

export interface ItemDraft {
  id?: string; // set when changing an item already on the list
  name: string;
  kind: SpendKind | null;
  unit: Unit | null | undefined; // undefined: not picked yet
}
// The fields of a new item, or of one being changed.
export function ItemForm({ d, set }: { d: ItemDraft; set: (d: ItemDraft) => void }) {
  return (
    <>
      <div className="field">
        <label htmlFor="mn-new-name">What is it called?</label>
        <input
          id="mn-new-name"
          className="in"
          maxLength={32}
          value={d.name}
          onChange={(e) => set({ ...d, name: e.target.value })}
          data-testid="mn-new-name"
        />
      </div>
      <div className="field">
        <label>What kind</label>
        <div className="mn-chips wrap">
          {SPEND_KINDS.map((k) => (
            <button key={k} className={d.kind === k ? 'on' : ''} onClick={() => set({ ...d, kind: k })}>
              {KIND_NAME[k]}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label>Counted in</label>
        <div className="mn-chips wrap">
          {(['kg', 'litre', 'piece', 'packet', null] as const).map((u) => (
            <button
              key={String(u)}
              className={d.unit === u ? 'on' : ''}
              onClick={() => set({ ...d, unit: u })}
              data-testid={`mn-new-unit-${u ?? 'none'}`}
            >
              {u === null ? 'Just an amount' : u}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

const QUICK: Partial<Record<Unit, number[]>> = {
  kg: [1, 2, 5, 10, 25],
  litre: [1, 2, 5, 10, 20],
  g: [100, 250, 500],
  ml: [250, 500],
  piece: [1, 2, 5, 10, 50, 100],
  packet: [1, 2, 5, 10],
};
const stepOf = (u: Unit | null) => (u === 'g' || u === 'ml' ? 50 : 1);
export const qtyOk = (t: string) => /^\d{1,6}(\.\d{1,3})?$/.test(t) && Number(t) > 0 && Number(t) <= 100_000;
// How much: a stepper whose number can also be typed, the units it comes in, and quick amounts.
export function HowMuch(p: {
  tile: Tile;
  unit: Unit;
  setUnit: (u: Unit) => void;
  qty: string;
  setQty: (q: string) => void;
}) {
  const n = qtyOk(p.qty) ? Number(p.qty) : 0;
  const step = stepOf(p.unit);
  const units = unitsFor(p.tile.unit);
  return (
    <div className="field">
      <label htmlFor="mn-qty">How much</label>
      <div className="mn-qty">
        <div className="mn-step">
          <button onClick={() => p.setQty(String(Math.max(step, n - step)))} aria-label="Less">
            −
          </button>
          <input
            id="mn-qty"
            inputMode="decimal"
            autoComplete="off"
            value={p.qty}
            onChange={(e) => p.setQty(e.target.value.replace(/[^\d.]/g, '').slice(0, 10))}
            data-testid="mn-qty"
          />
          <button onClick={() => p.setQty(String(Math.min(100_000, n + step)))} aria-label="More">
            +
          </button>
        </div>
        {units.length > 1 ? (
          <div className="mn-chips">
            {units.map((u) => (
              <button
                key={u}
                className={p.unit === u ? 'on' : ''}
                onClick={() => {
                  p.setUnit(u);
                  p.setQty(u === 'g' || u === 'ml' ? '500' : '1');
                }}
              >
                {u}
              </button>
            ))}
          </div>
        ) : (
          <span className="mn-unit">{qtyLabel(n || 2, p.unit).split(' ')[1]}</span>
        )}
      </div>
      <div className="mn-quick">
        {(QUICK[p.unit] ?? []).map((q) => (
          <button key={q} className={n === q ? 'on' : ''} onClick={() => p.setQty(String(q))}>
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}
