'use client';
// Sections of the Money tab (Money.tsx): where each ₹100 goes, each day against what it needs, and a
// purchase in the list with its edit and delete.
import { useState } from 'react';
import { KIND_NAME, PAID_NAME, qtyLabel, type MoneySummary, type Trip } from '@/lib/money';
import { Bin } from './MoneyAddParts';
import { Chevron, dayLabel, inr } from './shared';

const kInr = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

const PARTS = [
  ['food', 'Food & gas'],
  ['staff', 'Staff'],
  ['rent', 'Rent & bills'],
  ['other', 'Other'],
  ['kept', 'Kept'],
] as const;
export function Hundred({ s }: { s: MoneySummary }) {
  const h = s.per100!;
  return (
    <>
      <h2 className="i-h">Where each ₹100 goes</h2>
      <div className="i-card i-box" data-testid="money-hundred">
        <p className="i-lead">
          Food is <b>₹{h.food}</b> of every ₹100
        </p>
        <div className="mn-split">
          {PARTS.map(([k]) => (h[k] ? <i key={k} className={`mn-c-${k}`} style={{ flex: h[k] }} /> : null))}
        </div>
        <div className="mn-legend">
          {PARTS.map(([k, label]) => (
            <span key={k}>
              <i className={`mn-c-${k}`} />
              {label}
              <b>₹{h[k]}</b>
            </span>
          ))}
        </div>
      </div>
      <p className="i-foot">Many restaurants aim to keep food at ₹28 to ₹35 of every ₹100.</p>
    </>
  );
}

export function Days({ s }: { s: MoneySummary }) {
  const top = Math.max(...s.daily.map((x) => x.takings), s.needPerDay ?? 0, 1);
  const best = Math.max(...s.daily.map((x) => x.takings));
  return (
    <>
      <h2 className="i-h">Each day</h2>
      <div className="i-card i-box" data-testid="money-days">
        {s.needPerDay ? (
          <p className="i-lead">
            A day needs <b>{inr(s.needPerDay)}</b> to cover its costs
          </p>
        ) : (
          <p className="i-lead">Takings each day, after GST</p>
        )}
        <div className="mn-chart">
          {s.needPerDay && (
            <div className="mn-even" style={{ bottom: `${(s.needPerDay * 100) / top}%` }}>
              <span>{inr(s.needPerDay)}</span>
            </div>
          )}
          {s.daily.map((x) => (
            <div
              key={x.day}
              className={`mn-b ${s.needPerDay && x.takings < s.needPerDay ? 'low' : ''} ${x.takings === best && best > 0 ? 'top' : ''}`}
              style={{ height: `${Math.max(1, (x.takings * 100) / top)}%` }}
            >
              {x.takings > 0 && <small>{kInr(x.takings)}</small>}
            </div>
          ))}
        </div>
        <div className="mn-days">
          {s.daily.map((x) => (
            <span key={x.day}>{dayLabel(x.day, { weekday: 'short' })}</span>
          ))}
        </div>
      </div>
    </>
  );
}

export function TripRow({ t, edit, remove }: { t: Trip; edit: () => void; remove: () => void }) {
  const [open, setOpen] = useState(false);
  const one = t.lines.length === 1;
  return (
    <div className={`mn-trip ${open ? 'open' : ''}`} data-testid="money-trip">
      <button className="mn-it i-row" onClick={() => setOpen(!open)} aria-expanded={open}>
        <div className="i-t">
          {one ? t.lines[0].name : `Shopping trip · ${t.lines.length} items`}
          <small>
            {dayLabel(t.day, { weekday: 'short', day: 'numeric', month: 'short' })}
            {t.buyer ? ` · ${t.buyer}` : ''} · {PAID_NAME[t.paidWith]}
          </small>
        </div>
        <b className="i-v">{inr(t.total)}</b>
        <span className={`i-chev ${open ? 'open' : ''}`}>
          <Chevron />
        </span>
      </button>
      {open && (
        <div className="mn-lines">
          {t.lines.map((l) => (
            <div key={l.line}>
              <span>
                {l.name}
                <small>
                  {l.qty && l.unit ? qtyLabel(l.qty, l.unit) + ' · ' : ''}
                  {KIND_NAME[l.kind]}
                </small>
              </span>
              <b>{inr(l.amount)}</b>
            </div>
          ))}
          <div className="mn-acts">
            <button className="mn-edit" onClick={edit} data-testid="money-edit">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />
              </svg>
              Edit
            </button>
            <Bin label="Delete" sure={`Delete ${inr(t.total)}`} onConfirm={remove} testid="money-remove" />
          </div>
        </div>
      )}
    </div>
  );
}
