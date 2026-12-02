'use client';
// "Add what you bought": tap the thing, say how much and what it cost, and who paid how. Several
// things bought on one trip are one purchase, saved together. Plain taps and a number pad.
import { useRef, useState } from 'react';
import { admin, ApiError, newKey } from '@/lib/client';
import {
  KIND_NAME,
  SPEND_KINDS,
  qtyLabel,
  unitPrice,
  unitsFor,
  type PaidWith,
  type SpendKind,
  type Tile,
  type Unit,
} from '@/lib/money';
import { PaidBy, Per } from './MoneyAddParts';
import { dayLabel, inr, type Ctx } from './shared';

interface Line {
  tile: Tile;
  qty: number | null;
  unit: Unit | null;
  amount: number;
}
const BUYER_KEY = 'benne14.buyer'; // the last person who bought, picked again next time
const short = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });
const QUICK: Partial<Record<Unit, number[]>> = {
  kg: [1, 2, 5, 10, 25],
  litre: [1, 2, 5, 10, 20],
  g: [100, 250, 500],
  ml: [250, 500],
  piece: [1, 2, 5, 10, 50, 100],
  packet: [1, 2, 5, 10],
};
const stepOf = (u: Unit | null) => (u === 'g' || u === 'ml' ? 50 : 1);

export function MoneyAdd(
  p: Ctx & {
    tiles: Tile[];
    buyers: string[];
    today: string;
    day: string;
    close: () => void;
    saved: () => void;
  },
) {
  const [tiles, setTiles] = useState(p.tiles);
  const [step, setStep] = useState<'pick' | 'item' | 'trip'>('pick');
  const [lines, setLines] = useState<Line[]>([]);
  const [tile, setTile] = useState<Tile | null>(null);
  const [qty, setQty] = useState(1);
  const [unit, setUnit] = useState<Unit | null>(null);
  const [amount, setAmount] = useState('');
  const [paid, setPaid] = useState<PaidWith>('upi');
  const [buyer, setBuyer] = useState<string | null>(() => {
    try {
      return localStorage.getItem(BUYER_KEY);
    } catch {
      return null;
    }
  });
  const [day, setDay] = useState(p.day);
  const [find, setFind] = useState('');
  const [kind, setKind] = useState<SpendKind | null>(null);
  const [fresh, setFresh] = useState<{ name: string; kind: SpendKind | null; unit: Unit | null | undefined } | null>(
    null,
  );
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The purchase's key. A retry of exactly what was sent keeps it (a lost reply is not saved twice);
  // anything changed after a failed save is a new purchase with a new key.
  const key = useRef(newKey().toLowerCase());
  const sent = useRef<string | null>(null);

  const open = (t: Tile) => {
    const units = unitsFor(t.unit);
    const lastUnit = t.last?.unit && units.includes(t.last.unit) ? t.last.unit : (units[0] ?? null);
    setTile(t);
    setUnit(lastUnit);
    setQty(t.last?.qty && t.last.unit === lastUnit ? t.last.qty : lastUnit === 'g' || lastUnit === 'ml' ? 500 : 1);
    setAmount('');
    setErr(null);
    setStep('item');
  };
  const rupees = /^\d{1,7}$/.test(amount) ? Number(amount) : 0;
  const current: Line | null = tile && rupees > 0 ? { tile, qty: unit ? qty : null, unit, amount: rupees } : null;
  const total = lines.reduce((a, l) => a + l.amount, 0);

  const save = async (all: Line[]) => {
    if (!all.length || busy) return;
    setBusy(true);
    setErr(null);
    const trip = {
      day,
      paidWith: paid,
      buyer,
      lines: all.map((l) => ({ itemId: l.tile.id, qty: l.qty, unit: l.unit, amount: l.amount })),
    };
    const sig = JSON.stringify(trip);
    if (sent.current !== null && sent.current !== sig) key.current = newKey().toLowerCase();
    sent.current = sig;
    try {
      await admin.moneyChange(p.pin, { trip: { key: key.current, ...trip } });
      try {
        if (buyer) localStorage.setItem(BUYER_KEY, buyer);
      } catch {
        // a remembered name is only a convenience
      }
      p.saved();
    } catch (e) {
      p.onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Not saved: no internet. Try again.');
      setBusy(false);
    }
  };
  const addItem = async () => {
    if (!fresh || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await admin.moneyChange<{ item: Tile }>(p.pin, {
        item: { name: fresh.name, kind: fresh.kind!, unit: fresh.unit ?? null },
      });
      const t: Tile = { ...r.item, times: 0, last: null };
      setTiles((cur) => [...cur, t]);
      setFresh(null);
      setFind('');
      open(t);
    } catch (e) {
      p.onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Not saved: no internet.');
    }
    setBusy(false);
  };

  const shown = tiles.filter(
    (t) => (!kind || t.kind === kind) && (!find.trim() || t.name.toLowerCase().includes(find.trim().toLowerCase())),
  );
  const by = { paid, setPaid, buyer, setBuyer, buyers: p.buyers, day, setDay, today: p.today };

  return (
    <>
      <div className="scrim" onClick={p.close} />
      <div className="sheet mn-sheet" data-testid="money-sheet">
        <div className="grab" />
        <div className="hd">
          <div>
            <span className="eyebrow">{step === 'trip' ? `Shopping trip · ${short(day)}` : 'Add what you bought'}</span>
            <div className="disp ttl">
              {step === 'pick'
                ? 'What was it?'
                : step === 'item'
                  ? tile!.name
                  : `${lines.length} ${lines.length === 1 ? 'item' : 'items'}`}
            </div>
          </div>
          <button className="mn-x" onClick={p.close} aria-label="Close">
            ×
          </button>
        </div>

        {step === 'pick' && !fresh && (
          <div className="mn-body">
            <input
              className="in mn-find"
              placeholder="Search or add an item"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              aria-label="Search items"
              data-testid="mn-find"
            />
            <div className="mn-kinds">
              <button className={!kind ? 'on' : ''} onClick={() => setKind(null)}>
                All
              </button>
              {SPEND_KINDS.map((k) => (
                <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(kind === k ? null : k)}>
                  {KIND_NAME[k]}
                </button>
              ))}
            </div>
            <div className="mn-tiles">
              {shown.map((t) => (
                <button key={t.id} className="mn-tile" onClick={() => open(t)} data-testid={`mn-tile-${t.id}`}>
                  <b>{t.name}</b>
                  <small>
                    {t.last
                      ? `${t.last.per ? `${inr(t.last.per.price)} a ${t.last.per.unit}` : `${inr(t.last.amount)} last time`} · ${short(t.last.day)}`
                      : 'Not bought yet'}
                  </small>
                </button>
              ))}
              <button
                className="mn-tile new"
                onClick={() => setFresh({ name: find.trim(), kind: kind, unit: undefined })}
                data-testid="mn-something-else"
              >
                <b>+ {find.trim() ? `Add “${find.trim()}”` : 'Something else'}</b>
              </button>
            </div>
          </div>
        )}

        {step === 'pick' && fresh && (
          <div className="mn-body">
            <div className="field">
              <label htmlFor="mn-new-name">What is it called?</label>
              <input
                id="mn-new-name"
                className="in"
                maxLength={32}
                value={fresh.name}
                onChange={(e) => setFresh({ ...fresh, name: e.target.value })}
                data-testid="mn-new-name"
              />
            </div>
            <div className="field">
              <label>What kind</label>
              <div className="mn-chips wrap">
                {SPEND_KINDS.map((k) => (
                  <button
                    key={k}
                    className={fresh.kind === k ? 'on' : ''}
                    onClick={() => setFresh({ ...fresh, kind: k })}
                  >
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
                    className={fresh.unit === u ? 'on' : ''}
                    onClick={() => setFresh({ ...fresh, unit: u })}
                    data-testid={`mn-new-unit-${u ?? 'none'}`}
                  >
                    {u === null ? 'Just an amount' : u}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 'item' && tile && (
          <div className="mn-body">
            {unit && (
              <div className="field">
                <label>How much</label>
                <div className="mn-qty">
                  <div className="mn-step">
                    <button onClick={() => setQty(Math.max(stepOf(unit), qty - stepOf(unit)))} aria-label="Less">
                      −
                    </button>
                    <span data-testid="mn-qty">{qty}</span>
                    <button onClick={() => setQty(Math.min(100_000, qty + stepOf(unit)))} aria-label="More">
                      +
                    </button>
                  </div>
                  {unitsFor(tile.unit).length > 1 && (
                    <div className="mn-chips">
                      {unitsFor(tile.unit).map((u) => (
                        <button
                          key={u}
                          className={unit === u ? 'on' : ''}
                          onClick={() => {
                            setUnit(u);
                            setQty(u === 'g' || u === 'ml' ? 500 : 1);
                          }}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  )}
                  {unitsFor(tile.unit).length === 1 && (
                    <span className="mn-unit">{qtyLabel(qty, unit).split(' ')[1]}</span>
                  )}
                </div>
                <div className="mn-quick">
                  {(QUICK[unit] ?? []).map((n) => (
                    <button key={n} className={qty === n ? 'on' : ''} onClick={() => setQty(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="field">
              <label htmlFor="mn-amount">Paid</label>
              <div className="mn-amt">
                <i>₹</i>
                <input
                  id="mn-amount"
                  autoFocus
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 7))}
                  data-testid="mn-amount"
                />
              </div>
              <Per line={current} tile={tile} />
            </div>
            {lines.length === 0 && <PaidBy {...by} />}
          </div>
        )}

        {step === 'trip' && (
          <div className="mn-body">
            <div className="mn-tripslip">
              {lines.map((l, i) => (
                <div className="mn-tl" key={i}>
                  <div>
                    {l.tile.name}
                    <small>
                      {l.qty && l.unit ? qtyLabel(l.qty, l.unit) : KIND_NAME[l.tile.kind]}
                      {unitPrice(l) ? ` · ${inr(unitPrice(l)!.price)} a ${unitPrice(l)!.unit}` : ''}
                    </small>
                  </div>
                  <b>{inr(l.amount)}</b>
                  <button
                    className="mn-x sm"
                    aria-label={`Take out ${l.tile.name}`}
                    onClick={() => {
                      const next = lines.filter((_, n) => n !== i);
                      setLines(next);
                      if (!next.length) setStep('pick');
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
              <div className="mn-tot">
                <span>Total</span>
                <b data-testid="mn-trip-total">{inr(total)}</b>
              </div>
            </div>
            <button className="mn-more" onClick={() => setStep('pick')} data-testid="mn-add-more">
              + Add another item
            </button>
            <PaidBy {...by} />
          </div>
        )}

        {err && (
          <div className="err" data-testid="mn-err">
            {err}
          </div>
        )}
        <div className="mn-foot">
          {step === 'pick' && fresh && (
            <>
              <button className="btn o" onClick={() => setFresh(null)}>
                Back
              </button>
              <button
                className="btn y"
                disabled={busy || !fresh.name.trim() || !fresh.kind || fresh.unit === undefined}
                onClick={addItem}
                data-testid="mn-new-save"
              >
                Add {fresh.name.trim() || 'it'}
              </button>
            </>
          )}
          {step === 'pick' && !fresh && lines.length > 0 && (
            <button className="btn y" onClick={() => setStep('trip')} data-testid="mn-review">
              {lines.length} {lines.length === 1 ? 'item' : 'items'} · {inr(total)} · Review and save
            </button>
          )}
          {step === 'item' && (
            <>
              <button
                className="btn o"
                disabled={!current}
                onClick={() => {
                  setLines([...lines, current!]);
                  setStep(lines.length ? 'trip' : 'pick');
                }}
                data-testid="mn-another"
              >
                {lines.length ? 'Add to the trip' : 'Add another item'}
              </button>
              <button
                className="btn y"
                disabled={!current || busy}
                onClick={() => save([...lines, current!])}
                data-testid="mn-save"
              >
                Save {inr(total + rupees)}
              </button>
            </>
          )}
          {step === 'trip' && (
            <button className="btn y" disabled={busy} onClick={() => save(lines)} data-testid="mn-save-trip">
              Save trip · {inr(total)}
            </button>
          )}
        </div>
      </div>
    </>
  );
}
