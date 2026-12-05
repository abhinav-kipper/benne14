'use client';
// Parts of "What did you buy?" (MoneyAdd.tsx): a row of the bill and how one is started, who paid
// how, the unit price as it is typed, an item's fields, the list arranged, and the two-tap delete
// used across Money.
import { useEffect, useState } from 'react';
import {
  KIND_NAME,
  MAX_LINES,
  PAID_NAME,
  PAID_WITH,
  SPEND_KINDS,
  unitPrice,
  unitsFor,
  type PaidWith,
  type SpendItem,
  type SpendKind,
  type Tile,
  type Trip,
  type Unit,
} from '@/lib/money';
import { dayLabel, inr } from './shared';

// A row of the bill. `fresh: false` is a row that arrived with last time's figures and has not been
// looked at yet: it shows grey until it is touched.
export interface Row {
  tile: Tile;
  qty: number | null;
  unit: Unit | null;
  amount: number; // 0: not typed yet
  fresh: boolean;
}
export const asTile = (i: SpendItem): Tile => ({ ...i, times: 0, last: null });
// A name typed that is not on the list yet: made into an item when the bill is saved.
export const NEW = 'new:';
export const newTile = (name: string): Tile => asTile({ id: NEW + name.toLowerCase(), name, kind: 'food', unit: null });
// What is saved: the rows, and the new name typed under them when it has an amount and there is
// room. The slip's total and the Save button both read this, so they cannot differ.
export const billOf = (rows: Row[], pending: Row | null) =>
  pending && rows.length < MAX_LINES ? [...rows, pending] : rows;
// The rows of a saved purchase being corrected, black: they are what was saved.
export const rowsOf = (ed: Trip | null, tiles: Tile[]): Row[] =>
  (ed?.lines ?? []).map((l) => ({
    tile: tiles.find((t) => t.id === l.itemId) ?? asTile({ id: l.itemId, name: l.name, kind: l.kind, unit: l.unit }),
    qty: l.qty,
    unit: l.unit,
    amount: l.amount,
    fresh: true,
  }));
// one name, whatever its case and spaces at the ends
export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const BUYER_KEY = 'benne14.buyer'; // the last person who bought, picked again next time
export const PAID_KEY = 'benne14.paidWith'; // and how this phone paid last
const remembered = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
// Who paid how, as this phone did last (a way of paying the app does not know is UPI).
export const lastChoice = () => ({
  paid: PAID_WITH.find((k) => k === remembered(PAID_KEY)) ?? 'upi',
  buyer: remembered(BUYER_KEY),
});
// A tile tapped: last time's quantity, unit and amount, grey (just the amount if that was all it
// had); or, never bought, 1 of its first unit and the amount to type.
export function rowFor(t: Tile): Row {
  const units = unitsFor(t.unit);
  const unit = t.last?.unit && units.includes(t.last.unit) ? t.last.unit : (units[0] ?? null);
  if (!t.last) return { tile: t, qty: unit ? 1 : null, unit, amount: 0, fresh: true };
  if (!t.last.qty) return { tile: t, qty: null, unit: null, amount: t.last.amount, fresh: false }; // just an amount
  const qty = unit ? (t.last.unit === unit ? t.last.qty : 1) : null;
  return { tile: t, qty, unit, amount: t.last.amount, fresh: false };
}
// What a tile says: "3 kg · ₹2,363", the amount for an item with no unit, or that it is new.
export const tileNote = (t: Tile) =>
  !t.last
    ? 'not bought yet'
    : t.last.qty && t.last.unit
      ? `${qtyShort(t.last.qty, t.last.unit)} · ${inr(t.last.amount)}`
      : inr(t.last.amount);
export const UNIT_SHORT: Record<Unit, string> = { kg: 'kg', g: 'g', litre: 'L', ml: 'ml', piece: 'pcs', packet: 'pkt' };
const qtyShort = (q: number, u: Unit) => `${Number(q.toFixed(3))} ${UNIT_SHORT[u]}`;

const short = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });

export function PaidBy(p: {
  paid: PaidWith;
  setPaid: (v: PaidWith) => void;
  buyer: string | null;
  setBuyer: (v: string | null) => void;
  buyers: string[];
}) {
  const { paid, setPaid, buyer, setBuyer } = p;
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
    </>
  );
}

// The unit price as it is typed, and how it compares with the last time when it differs.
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
      {diff !== null && diff !== 0 && (
        <span className={diff > 0 ? 'up' : 'down'}>
          {inr(Math.abs(diff))} a {now.unit} {diff > 0 ? 'more' : 'less'} than on {short(tile.last!.day)}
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
  from?: string; // a new name on the bill (NEW + name) that this makes into an item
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

export const qtyOk = (t: string) => /^\d{1,6}(\.\d{1,3})?$/.test(t) && Number(t) > 0 && Number(t) <= 100_000;

// "Rename or remove items": every tile changes its item when tapped; those taken off can be put back.
export function Arrange(p: {
  tiles: Tile[];
  hidden: SpendItem[];
  busy: boolean;
  change: (t: Tile) => void;
  putBack: (id: string) => void;
}) {
  return (
    <>
      <div className="was">Tap an item to rename it or take it off the list. Past purchases keep their name.</div>
      <div className="mn-tiles arranging">
        {p.tiles.map((t) => (
          <button key={t.id} className="mn-tile" onClick={() => p.change(t)} data-testid={`mn-tile-${t.id}`}>
            <b>{t.name}</b>
            <small>
              {KIND_NAME[t.kind]} · {t.unit ?? 'an amount'}
            </small>
          </button>
        ))}
      </div>
      {p.hidden.length > 0 && (
        <div className="mn-off" data-testid="mn-hidden">
          <div className="mn-grp">Taken off the list</div>
          {p.hidden.map((h) => (
            <div key={h.id}>
              <span>{h.name}</span>
              <button className="link" disabled={p.busy} onClick={() => p.putBack(h.id)}>
                Put back
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// A saved bill's rows, to repeat: as it was bought, grey; a unit the item no longer has becomes its
// first one. Items taken off the list since are still there to buy.
export function repeatRows(trip: Trip, tiles: Tile[], hidden: SpendItem[]): Row[] {
  return trip.lines.map((l) => {
    const t =
      tiles.find((x) => x.id === l.itemId) ??
      asTile(hidden.find((x) => x.id === l.itemId) ?? { id: l.itemId, name: l.name, kind: l.kind, unit: l.unit });
    const units = unitsFor(t.unit);
    const unit = !l.qty || !units.length ? null : l.unit && units.includes(l.unit) ? l.unit : units[0];
    return { tile: t, qty: unit ? (unit === l.unit ? l.qty : 1) : null, unit, amount: l.amount, fresh: false };
  });
}

// The item form in the sheet's body, with "Take off the list" for one already on it.
export function ItemBody(p: { d: ItemDraft; set: (d: ItemDraft) => void; busy: boolean; hide: (id: string) => void }) {
  return (
    <div className="mn-body">
      <ItemForm d={p.d} set={p.set} />
      {p.d.id && (
        <div className="mn-danger">
          <Bin
            label="Take off the list"
            sure={`Yes, take ${p.d.name || 'it'} off`}
            disabled={p.busy}
            onConfirm={() => p.hide(p.d.id!)}
            testid="mn-item-hide"
          />
        </div>
      )}
    </div>
  );
}
