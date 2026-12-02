'use client';
// Parts of "Add what you bought" (MoneyAdd.tsx): who paid how and when, and the unit price as it is typed.
import { useState } from 'react';
import { addDays } from '@/lib/orders';
import { PAID_NAME, PAID_WITH, unitPrice, type PaidWith, type Tile, type Unit } from '@/lib/money';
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
              value={day}
              onChange={(e) => e.target.value && e.target.value <= p.today && setDay(e.target.value)}
              aria-label="Day it was bought"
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
