'use client';
// Every month: rent, each person's salary, bills and anything else, grouped with a total each, entered
// once and changed when they change. The Money tab spreads them over the days (lib/money.ts).
import { useState } from 'react';
import { admin, ApiError } from '@/lib/client';
import { COST_KINDS, type CostKind, type MonthlyCost } from '@/lib/money';
import { Bin } from './MoneyAddParts';
import { inr, type Ctx } from './shared';
import { Grab } from './Grab';

type Draft = { id?: string; name: string; kind: CostKind; amount: string; varies: boolean };
// How each group reads, and what a new line in it starts as.
const GROUPS: Record<CostKind, { title: string; add: string; start: Omit<Draft, 'kind'>; placeholder: string }> = {
  rent: { title: 'Rent', add: '+ Add rent', start: { name: 'Rent', amount: '', varies: false }, placeholder: 'Rent' },
  staff: {
    title: 'Staff',
    add: '+ Add a person',
    start: { name: '', amount: '', varies: false },
    placeholder: 'Name, e.g. Ravi (cook)',
  },
  bills: {
    title: 'Bills',
    add: '+ Add a bill',
    start: { name: '', amount: '', varies: true },
    placeholder: 'e.g. Electricity, Water, Internet',
  },
  other: {
    title: 'Other',
    add: '+ Add something else',
    start: { name: '', amount: '', varies: false },
    placeholder: 'e.g. Pest control, Software',
  },
};

export function MoneyCosts(
  p: Ctx & { costs: MonthlyCost[]; need: number | null; close: () => void; changed: () => Promise<unknown> },
) {
  const [edit, setEdit] = useState<Draft | null>(null);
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
    } catch (e) {
      p.onAuthError(e);
      setErr(e instanceof ApiError ? e.message : 'Not saved: no internet.');
    }
    setBusy(false);
  };
  const amount = edit && /^\d{1,8}$/.test(edit.amount) ? Number(edit.amount) : null;
  const g = edit && GROUPS[edit.kind];

  return (
    <>
      <div className="scrim" onClick={p.close} />
      <div className="sheet i-sheet mn-sheet" data-testid="money-costs-sheet">
        <Grab close={p.close} />
        <div className="hd">
          <div>
            <span className="eyebrow">{edit ? `Every month · ${GROUPS[edit.kind].title}` : 'Money'}</span>
            <div className="disp ttl">
              {edit
                ? edit.id
                  ? edit.name || 'Change'
                  : edit.kind === 'staff'
                    ? 'New person'
                    : 'New cost'
                : 'Every month'}
            </div>
          </div>
          <button className="mn-x" onClick={p.close} aria-label="Close">
            ×
          </button>
        </div>

        {!edit && (
          <div className="mn-body">
            {COST_KINDS.map((k) => {
              const rows = p.costs.filter((c) => c.kind === k);
              const sum = rows.reduce((a, c) => a + c.amount, 0);
              return (
                <div className="mn-cgroup" key={k} data-testid={`mn-group-${k}`}>
                  <div className="mn-ch">
                    <b>{GROUPS[k].title}</b>
                    {rows.length > 0 && (
                      <span data-testid={`mn-group-total-${k}`}>
                        {k === 'staff' ? `${rows.length} ${rows.length === 1 ? 'person' : 'people'} · ` : ''}
                        {inr(sum)}
                      </span>
                    )}
                  </div>
                  {rows.map((c) => (
                    <button
                      key={c.id}
                      className="mn-cost"
                      onClick={() => setEdit({ ...c, amount: String(c.amount) })}
                      data-testid={`mn-cost-${c.name}`}
                    >
                      <div>
                        <b>{c.name}</b>
                        {c.varies && <small>Changes each month · the latest bill</small>}
                      </div>
                      <strong>{inr(c.amount)}</strong>
                    </button>
                  ))}
                  <button
                    className="mn-addin"
                    onClick={() => setEdit({ ...GROUPS[k].start, kind: k })}
                    data-testid={`mn-add-${k}`}
                  >
                    {GROUPS[k].add}
                  </button>
                </div>
              );
            })}
            {p.costs.length > 0 && (
              <div className="mn-cover" data-testid="mn-cover">
                {p.need ? (
                  <>
                    <div className="k">To cover {inr(total)} a month and the food, a day needs</div>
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
                    <div className="k">Every month, all together</div>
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

        {edit && g && (
          <div className="mn-body">
            <div className="field">
              <label htmlFor="mn-cost-name">{edit.kind === 'staff' ? 'Name' : 'What it is'}</label>
              <input
                id="mn-cost-name"
                className="in"
                maxLength={32}
                placeholder={g.placeholder}
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                data-testid="mn-cost-name"
              />
            </div>
            <div className="field">
              <label htmlFor="mn-cost-amount">{edit.kind === 'staff' ? 'Salary a month' : 'A month'}</label>
              <div className="mn-amt">
                <i>₹</i>
                <input
                  id="mn-cost-amount"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="0"
                  value={edit.amount ? Number(edit.amount).toLocaleString('en-IN') : ''}
                  onChange={(e) => setEdit({ ...edit, amount: e.target.value.replace(/\D/g, '').slice(0, 8) })}
                  data-testid="mn-cost-amount"
                />
              </div>
            </div>
            {edit.kind !== 'staff' && (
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
            )}
            {edit.id && (
              <div className="mn-danger">
                <Bin
                  label="Delete"
                  sure={`Yes, delete ${edit.name}`}
                  disabled={busy}
                  onConfirm={() => run({ removeCost: edit.id! })}
                  testid="mn-cost-remove"
                />
              </div>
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
              <button className="btn o" onClick={() => setEdit(null)}>
                Back
              </button>
              <button
                className="btn y"
                disabled={busy || !edit.name.trim() || amount === null}
                onClick={() =>
                  run({
                    cost: {
                      ...(edit.id ? { id: edit.id } : {}),
                      name: edit.name.trim(),
                      kind: edit.kind,
                      amount: amount!,
                      varies: edit.kind === 'staff' ? false : edit.varies,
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
