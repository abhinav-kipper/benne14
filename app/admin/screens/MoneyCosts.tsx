'use client';
// Every month: rent, salaries and bills, entered once and changed when they change. The Money tab
// spreads them over the days (lib/money.ts).
import { useState } from 'react';
import { admin, ApiError } from '@/lib/client';
import { COST_KINDS, COST_NAME, type CostKind, type MonthlyCost } from '@/lib/money';
import { inr, type Ctx } from './shared';

type Draft = { id?: string; name: string; kind: CostKind | null; amount: string; varies: boolean };
const STARTERS: Draft[] = [
  { name: 'Rent', kind: 'rent', amount: '', varies: false },
  { name: 'Salary', kind: 'staff', amount: '', varies: false },
  { name: 'Electricity', kind: 'bills', amount: '', varies: true },
  { name: 'Water', kind: 'bills', amount: '', varies: true },
  { name: 'Internet', kind: 'bills', amount: '', varies: false },
];

export function MoneyCosts(
  p: Ctx & { costs: MonthlyCost[]; need: number | null; close: () => void; changed: () => Promise<unknown> },
) {
  const [edit, setEdit] = useState<Draft | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const total = p.costs.reduce((a, c) => a + c.amount, 0);
  const run = async (b: Parameters<typeof admin.moneyChange>[1]) => {
    setBusy(true);
    setErr(null);
    try {
      await admin.moneyChange(p.pin, b);
      await p.changed();
      setEdit(null);
      setSure(false);
    } catch (e) {
      p.onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Not saved: no internet.');
    }
    setBusy(false);
  };
  const amount = edit && /^\d{1,8}$/.test(edit.amount) ? Number(edit.amount) : null;
  const group = (varies: boolean) => p.costs.filter((c) => c.varies === varies);

  return (
    <>
      <div className="scrim" onClick={p.close} />
      <div className="sheet mn-sheet" data-testid="money-costs-sheet">
        <div className="grab" />
        <div className="hd">
          <div>
            <span className="eyebrow">Money</span>
            <div className="disp ttl">
              {edit ? (edit.id ? edit.name || 'Monthly cost' : 'New monthly cost') : 'Every month'}
            </div>
          </div>
          <button className="mn-x" onClick={p.close} aria-label="Close">
            ×
          </button>
        </div>

        {!edit && (
          <div className="mn-body">
            {p.costs.length === 0 && (
              <>
                <div className="was">
                  Enter what the shop pays every month. Tap one to start; each salary is its own line.
                </div>
                <div className="mn-chips wrap mn-starters">
                  {STARTERS.map((s) => (
                    <button key={s.name} onClick={() => setEdit(s)} data-testid={`mn-start-${s.name.toLowerCase()}`}>
                      + {s.name}
                    </button>
                  ))}
                </div>
              </>
            )}
            {[false, true].map((v) =>
              group(v).length ? (
                <div key={String(v)}>
                  <div className="mn-grp">{v ? 'Changes each month · put in the latest bill' : 'Fixed'}</div>
                  {group(v).map((c) => (
                    <button
                      key={c.id}
                      className="mn-cost"
                      onClick={() => setEdit({ ...c, amount: String(c.amount) })}
                      data-testid={`mn-cost-${c.name}`}
                    >
                      <div>
                        <b>{c.name}</b>
                        {c.name.toLowerCase() !== COST_NAME[c.kind].toLowerCase() && <small>{COST_NAME[c.kind]}</small>}
                      </div>
                      <strong>{inr(c.amount)}</strong>
                    </button>
                  ))}
                </div>
              ) : null,
            )}
            <button
              className="mn-more"
              onClick={() => setEdit({ name: '', kind: null, amount: '', varies: false })}
              data-testid="mn-cost-new"
            >
              + Add a monthly cost
            </button>
            {p.costs.length > 0 && (
              <div className="mn-cover" data-testid="mn-cover">
                {p.need ? (
                  <>
                    <div className="k">To cover these and the food, a day needs</div>
                    <div className="v">
                      <em>{inr(p.need)}</em> of takings
                    </div>
                    <p>
                      {inr(total)} a month is about {inr(Math.round((total * 12) / 365))} a day, and the food bought is
                      paid for out of each day&apos;s takings too.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="k">Every month</div>
                    <div className="v">
                      <em>{inr(total)}</em>
                    </div>
                    <p>About {inr(Math.round((total * 12) / 365))} a day before any food is bought.</p>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {edit && (
          <div className="mn-body">
            <div className="field">
              <label htmlFor="mn-cost-name">Name</label>
              <input
                id="mn-cost-name"
                className="in"
                maxLength={32}
                placeholder="e.g. Rent, Cook's salary"
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                data-testid="mn-cost-name"
              />
            </div>
            <div className="field">
              <label>What it is</label>
              <div className="mn-chips">
                {COST_KINDS.map((k) => (
                  <button key={k} className={edit.kind === k ? 'on' : ''} onClick={() => setEdit({ ...edit, kind: k })}>
                    {COST_NAME[k]}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label htmlFor="mn-cost-amount">A month</label>
              <div className="mn-amt">
                <i>₹</i>
                <input
                  id="mn-cost-amount"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0"
                  value={edit.amount}
                  onChange={(e) => setEdit({ ...edit, amount: e.target.value.replace(/\D/g, '').slice(0, 8) })}
                  data-testid="mn-cost-amount"
                />
              </div>
            </div>
            <div className="field">
              <label>Does it change each month?</label>
              <div className="mn-chips">
                <button className={!edit.varies ? 'on' : ''} onClick={() => setEdit({ ...edit, varies: false })}>
                  Same every month
                </button>
                <button className={edit.varies ? 'on' : ''} onClick={() => setEdit({ ...edit, varies: true })}>
                  Changes (a bill)
                </button>
              </div>
            </div>
            {edit.id && (
              <button
                className="link rm"
                disabled={busy}
                onClick={() => (sure ? run({ removeCost: edit.id! }) : setSure(true))}
                data-testid="mn-cost-remove"
              >
                {sure ? `Yes, remove ${edit.name}` : 'Remove'}
              </button>
            )}
          </div>
        )}

        {err && (
          <div className="err" data-testid="mn-cost-err">
            {err}
          </div>
        )}
        <div className="mn-foot">
          {edit ? (
            <>
              <button
                className="btn o"
                onClick={() => {
                  setEdit(null);
                  setSure(false);
                }}
              >
                Back
              </button>
              <button
                className="btn y"
                disabled={busy || !edit.name.trim() || !edit.kind || amount === null}
                onClick={() =>
                  run({
                    cost: {
                      ...(edit.id ? { id: edit.id } : {}),
                      name: edit.name.trim(),
                      kind: edit.kind!,
                      amount: amount!,
                      varies: edit.varies,
                    },
                  })
                }
                data-testid="mn-cost-save"
              >
                Save
              </button>
            </>
          ) : (
            <button className="btn o" onClick={p.close} data-testid="mn-costs-done">
              Done
            </button>
          )}
        </div>
      </div>
    </>
  );
}
