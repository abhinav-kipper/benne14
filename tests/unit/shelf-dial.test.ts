import { describe, expect, it } from 'vitest';
import { dialFigure, dialMax, project, rubber, snapTo } from '@/app/admin/screens/dial';

describe('the dial', () => {
  it('settles on a mark, never below 0', () => {
    expect(snapTo(437, 10)).toBe(440);
    expect(snapTo(433, 10)).toBe(430);
    expect(snapTo(-3, 10)).toBe(0);
  });
  it('throws a flick on by its speed, and a still finger not at all', () => {
    expect(project(0)).toBe(0);
    expect(project(2)).toBe(240);
    expect(project(-1)).toBe(-120);
  });
  it('gives less and less past the end', () => {
    const a = rubber(100, 400);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(100);
    expect(rubber(200, 400)).toBeLessThan(2 * a);
  });
  it('reaches well past what is there, in whole sets of five marks', () => {
    expect(dialMax(300, 10)).toBe(500);
    expect(dialMax(3000, 10)).toBe(4200);
    expect(dialMax(null, 1000)).toBe(50000);
  });
  it('shows the figure the way a person says it', () => {
    expect(dialFigure(1500, 'g')).toEqual({ n: '1.5', u: 'kg' });
    expect(dialFigure(600, 'g')).toEqual({ n: '600', u: 'g' });
    expect(dialFigure(8000, 'ml')).toEqual({ n: '8', u: 'L' });
    expect(dialFigure(130, 'pc')).toEqual({ n: '130', u: '' });
  });
});
