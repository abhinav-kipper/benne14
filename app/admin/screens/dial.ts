// The dial's arithmetic (StoreDial.tsx): where a flick lands, how hard the ends pull back, how far
// the ruler reaches and how its figure reads. Values are whole numbers in the thing's unit.
import { qtyWords, type Unit } from '@/lib/shelf';

export const MARK_PX = 16; // one mark on the ruler: slow enough to stop where you mean
export const snapTo = (v: number, step: number) => Math.max(0, Math.round(v / step) * step);
// marks per ms at the moment of letting go → how many more marks it travels
export const project = (v: number) => v * 1000 * 0.12;
// past an end the ruler follows less and less (iOS's rubber band)
export const rubber = (over: number, size: number, c = 0.55) => (over * size * c) / (size + c * Math.abs(over));
// the top of the ruler: half as much again as there is, at least fifty marks, in sets of five
export function dialMax(n: number | null, step: number): number {
  const five = step * 5;
  return Math.max(step * 50, Math.ceil(((n ?? 0) * 1.4) / five) * five);
}
export function dialFigure(v: number, unit: Unit | 'rs'): { n: string; u: string } {
  if (unit === 'rs') return { n: v.toLocaleString('en-IN'), u: '' }; // the ₹ is drawn by the page
  if (unit === 'pc') return { n: v.toLocaleString('en-IN'), u: '' };
  const [n, u] = qtyWords(v, unit).split(' ');
  return { n, u };
}
