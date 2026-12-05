'use client';
// The bill, as a paper slip edited in place (MoneyAdd.tsx): one row per item, its quantity and
// unit, what it cost, and the total at the foot. A row that came with last time's figures is grey
// until it is touched.
import { useEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import { PAID_NAME, unitsFor, type PaidWith, type Tile } from '@/lib/money';
import { swapQty } from '@/lib/money-add';
import { billOf, NEW, PaidBy, Per, qtyOk, UNIT_SHORT, type Row } from './MoneyAddParts';
import { inr } from './shared';

export const rupeesIn = (v: string) => Number(v.replace(/\D/g, '').replace(/^0+/, '').slice(0, 7) || 0);
export const rupeesOut = (n: number) => (n ? n.toLocaleString('en-IN') : '');
// A box holding last time's figure is selected whole when it gets the cursor, so what is typed
// replaces it (the mouse-up after a tap would otherwise drop the selection).
const selectAll = (grey: boolean) => ({
  onFocus: (e: FocusEvent<HTMLInputElement>) => {
    if (!grey) return;
    e.currentTarget.select();
    e.currentTarget.dataset.sel = '1';
  },
  onMouseUp: (e: MouseEvent<HTMLInputElement>) => {
    if (!e.currentTarget.dataset.sel) return;
    e.preventDefault();
    delete e.currentTarget.dataset.sel;
  },
});

export function MoneySlip(p: {
  rows: Row[];
  pending: Row | null; // a new name with an amount, typed under the slip: on the bill as it is saved
  set: (i: number, r: Row) => void;
  confirm: (i: number) => void; // a grey row tapped: it has been looked at
  remove: (i: number) => void;
  rename: (t: Tile) => void; // the name tapped: change the item itself
  focus: { i: number; n: number; qty?: boolean } | null; // the row whose rupee (or quantity) box takes the cursor
  focused: () => void; // that cursor has been placed
}) {
  const box = useRef<HTMLDivElement>(null);
  const bill = billOf(p.rows, p.pending); // what Save saves: the new name only when there is room
  const pending = bill.length > p.rows.length ? p.pending : null;
  const { focus: f, focused } = p;
  useEffect(() => {
    if (!f) return;
    box.current?.querySelector<HTMLInputElement>(`[data-testid="mn-row-${f.i}-${f.qty ? 'qty' : 'amount'}"]`)?.focus();
    focused(); // applied once: a later slip (rows removed, others typed) never takes the cursor back
  }, [f, focused]);
  return (
    <div className="mn-tripslip mn-slip" ref={box} data-testid="mn-slip">
      {p.rows.map((r, i) => {
        const set = (x: Partial<Row>) => p.set(i, { ...r, ...x, fresh: true });
        return (
          <div
            key={`${r.tile.id}:${p.rows.slice(0, i).filter((x) => x.tile.id === r.tile.id).length}`}
            className={`mn-r ${r.fresh ? '' : 'mn-was'}`}
            onClick={() => !r.fresh && p.confirm(i)}
            data-testid={`mn-row-${i}`}
          >
            <div className="n">
              <button
                className="mn-r-name"
                onClick={(e) => {
                  e.stopPropagation(); // renaming the item is not looking at the row's figures
                  p.rename(r.tile);
                }}
              >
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
                {...selectAll(!r.fresh)}
                data-testid={`mn-row-${i}-amount`}
              />
            </label>
            <button
              className="mn-r-x"
              aria-label={`Take out ${r.tile.name}`}
              onClick={(e) => {
                e.stopPropagation();
                p.remove(i);
              }}
              data-testid={`mn-row-${i}-x`}
            >
              ×
            </button>
          </div>
        );
      })}
      {pending && (
        <div className="mn-r" data-testid="mn-row-new">
          <div className="n">
            <button className="mn-r-name" onClick={() => p.rename(pending.tile)}>
              New: {pending.tile.name}
            </button>
            <small>Food · just the amount</small>
          </div>
          <b className="mn-r-amt">{inr(pending.amount)}</b>
        </div>
      )}
      <div className="mn-tot">
        <span>Total</span>
        <b data-testid="mn-trip-total">{inr(bill.reduce((a, r) => a + r.amount, 0))}</b>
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
    const q = swapQty(r.qty, other); // nothing typed: only the unit changes
    set({ unit: other, qty: q === null || qtyOk(String(q)) ? q : other === 'g' || other === 'ml' ? 500 : 1 });
  };
  return (
    <span className="mn-box q">
      <input
        inputMode="decimal"
        autoComplete="off"
        aria-label={`${r.tile.name}: how much`}
        value={text}
        {...selectAll(!r.fresh)}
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
