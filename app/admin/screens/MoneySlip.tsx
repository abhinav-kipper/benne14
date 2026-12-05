'use client';
// The bill, as a paper slip edited in place (MoneyAdd.tsx): one row per item, its quantity and
// unit, what it cost, and the total at the foot. A row that came with last time's figures is grey
// until it is touched.
import { useEffect, useRef, useState } from 'react';
import { PAID_NAME, unitsFor, type PaidWith, type Tile, type Unit } from '@/lib/money';
import { NEW, PaidBy, Per, qtyOk, UNIT_SHORT, type Row } from './MoneyAddParts';
import { inr } from './shared';

export const rupeesIn = (v: string) => Number(v.replace(/\D/g, '').replace(/^0+/, '').slice(0, 7) || 0);
export const rupeesOut = (n: number) => (n ? n.toLocaleString('en-IN') : '');

export function MoneySlip(p: {
  rows: Row[];
  set: (i: number, r: Row) => void;
  remove: (i: number) => void;
  rename: (t: Tile) => void; // the name tapped: change the item itself
  focus: { i: number; n: number } | null; // the row whose rupee box takes the cursor
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (p.focus) box.current?.querySelector<HTMLInputElement>(`[data-testid="mn-row-${p.focus.i}-amount"]`)?.focus();
  }, [p.focus]);
  return (
    <div className="mn-tripslip mn-slip" ref={box} data-testid="mn-slip">
      {p.rows.map((r, i) => {
        const set = (x: Partial<Row>) => p.set(i, { ...r, ...x, fresh: true });
        return (
          <div
            key={`${r.tile.id}:${p.rows.slice(0, i).filter((x) => x.tile.id === r.tile.id).length}`}
            className={`mn-r ${r.fresh ? '' : 'mn-was'}`}
            onPointerDown={() => !r.fresh && set({})}
            data-testid={`mn-row-${i}`}
          >
            <div className="n">
              <button className="mn-r-name" onClick={() => p.rename(r.tile)}>
                {r.tile.id.startsWith(NEW) ? `New: ${r.tile.name}` : r.tile.name}
              </button>
              {!r.fresh ? (
                <small>From last time. Tap to change.</small>
              ) : !r.unit ? (
                <small>just the amount</small>
              ) : (
                <Per line={r.amount ? r : null} tile={r.tile} />
              )}
            </div>
            {r.unit && <Qty r={r} set={set} id={`mn-row-${i}-qty`} />}
            <label className="mn-box">
              <i>₹</i>
              <input
                inputMode="numeric"
                autoComplete="off"
                placeholder="0"
                aria-label={`${r.tile.name}: what it cost`}
                value={rupeesOut(r.amount)}
                onChange={(e) => set({ amount: rupeesIn(e.target.value) })}
                data-testid={`mn-row-${i}-amount`}
              />
            </label>
            <button
              className="mn-r-x"
              aria-label={`Take out ${r.tile.name}`}
              onClick={() => p.remove(i)}
              data-testid={`mn-row-${i}-x`}
            >
              ×
            </button>
          </div>
        );
      })}
      <div className="mn-tot">
        <span>Total</span>
        <b data-testid="mn-trip-total">{inr(p.rows.reduce((a, r) => a + r.amount, 0))}</b>
      </div>
    </div>
  );
}

// How much: the number, typed, and its unit; tapping the unit switches kg and g, or litre and ml.
function Qty({ r, set, id }: { r: Row; set: (x: Partial<Row>) => void; id: string }) {
  const [text, setText] = useState(String(r.qty ?? ''));
  const now = qtyOk(text) ? Number(text) : 0;
  useEffect(() => {
    if (now !== r.qty) setText(String(r.qty ?? '')); // changed from outside: the unit switched
  }, [r.qty, now]);
  const unit = r.unit!;
  const units = unitsFor(r.tile.unit).includes(unit) ? unitsFor(r.tile.unit) : [unit];
  const other = units[(units.indexOf(unit) + 1) % units.length];
  const swap = () => {
    const small = (u: Unit) => u === 'g' || u === 'ml';
    const q = small(other) ? (r.qty ?? 0) * 1000 : (r.qty ?? 0) / 1000;
    set({ unit: other, qty: qtyOk(String(q)) ? q : small(other) ? 500 : 1 });
  };
  return (
    <span className="mn-box q">
      <input
        inputMode="decimal"
        autoComplete="off"
        aria-label={`${r.tile.name}: how much`}
        value={text}
        onChange={(e) => {
          const t = e.target.value.replace(/[^\d.]/g, '').slice(0, 10);
          setText(t);
          set({ qty: qtyOk(t) ? Number(t) : 0 });
        }}
        data-testid={id}
      />
      {units.length > 1 ? (
        <button className="mn-u" onClick={swap} aria-label={`In ${other} instead`}>
          {UNIT_SHORT[unit]}
        </button>
      ) : (
        <i>{UNIT_SHORT[unit]}</i>
      )}
    </span>
  );
}

// The foot of the sheet: who paid how, with the chips to change it, and the one Save; or, when rows
// still have last time's figures, the question before saving them.
export function Go(p: {
  n: number; // rows to save
  grey: number; // asking about this many grey rows (0: not asking)
  label: string;
  can: boolean;
  save: () => void;
  check: () => void;
  paid: PaidWith;
  buyer: string | null;
  buyers: string[];
  choose: (c: { paid: PaidWith; buyer: string | null }) => void;
}) {
  const [open, setOpen] = useState(false);
  const { paid, buyer, grey } = p;
  if (grey)
    return (
      <div className="mn-grey" data-testid="mn-grey-ask">
        <p>
          {grey === 1
            ? "1 row still has last time's figures. Save it as it is?"
            : `${grey} rows still have last time's figures. Save them as they are?`}
        </p>
        <div>
          <button className="btn o" onClick={p.check} data-testid="mn-grey-check">
            Let me check
          </button>
          <button className="btn y" disabled={!p.can} onClick={p.save} data-testid="mn-grey-save">
            Save
          </button>
        </div>
      </div>
    );
  return (
    <>
      {p.n > 0 && (
        <div className="mn-who">
          <span data-testid="mn-paid">
            {paid === 'owes' ? 'Not paid yet' : `Paid by ${PAID_NAME[paid]}`}
            {buyer ? ` · ${buyer} bought it` : ''}
          </span>
          <button onClick={() => setOpen(!open)} data-testid="mn-paid-change">
            {open ? 'Done' : 'Change'}
          </button>
        </div>
      )}
      {p.n > 0 && open && (
        <PaidBy
          paid={paid}
          setPaid={(v) => p.choose({ paid: v, buyer })}
          buyer={buyer}
          setBuyer={(v) => p.choose({ paid, buyer: v })}
          buyers={p.buyers}
        />
      )}
      <button className="btn y mn-save" disabled={!p.can} onClick={p.save} data-testid="mn-save">
        {p.label}
      </button>
    </>
  );
}
