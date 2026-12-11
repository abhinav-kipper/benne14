// A figure on the owner app, read out of the words it is drawn with, so it can be counted up to.
// No browser here: app/admin/motion.ts does the moving, this only says what the frames read.

export type Figure = { pre: string; n: number; dec: number; grouped: boolean; post: string };

// "₹43,580" → ₹ · 43580 · "". "78%" → "" · 78 · %. Anything with a second number in it (a date, "3 of 9")
// is not one figure and is left alone: null.
export function readFigure(text: string): Figure | null {
  const m = /^([^\d]*)(\d[\d,]*(?:\.\d+)?)([^\d]*)$/.exec(text);
  if (!m) return null;
  const n = Number(m[2].replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  return { pre: m[1], n, dec: (m[2].split('.')[1] ?? '').length, grouped: m[2].includes(',') || n < 1000, post: m[3] };
}

// The same figure part of the way there, written the way the real one is (Indian commas, same decimals).
export function figureAt(f: Figure, v: number): string {
  const s = f.grouped
    ? v.toLocaleString('en-IN', { minimumFractionDigits: f.dec, maximumFractionDigits: f.dec })
    : v.toFixed(f.dec);
  return f.pre + s + f.post;
}

// Where a count starts: from the figure it replaces (or from where a count of that figure was cut
// short, `mid`) when the two are the same kind of thing (same sign and unit), otherwise from nothing.
export function countFrom(was: string | null, to: Figure, mid: number | null = null): number {
  const a = was === null ? null : readFigure(was);
  return a && a.pre === to.pre && a.post === to.post ? (mid ?? a.n) : 0;
}
