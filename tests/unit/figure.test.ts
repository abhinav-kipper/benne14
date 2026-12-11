import { describe, expect, it } from 'vitest';
import { countFrom, figureAt, readFigure } from '@/app/admin/figure';

describe('a figure read from the words on the page', () => {
  it('reads rupees, a percentage and a plain count', () => {
    expect(readFigure('₹43,580')).toMatchObject({ pre: '₹', n: 43580, dec: 0, post: '' });
    expect(readFigure('78%')).toMatchObject({ pre: '', n: 78, post: '%' });
    expect(readFigure('94')).toMatchObject({ n: 94 });
    expect(readFigure('−₹1,200')).toMatchObject({ pre: '−₹', n: 1200 });
    expect(readFigure('₹2,075.24')).toMatchObject({ n: 2075.24, dec: 2 });
  });

  it('leaves alone anything that is not one figure', () => {
    for (const t of ['…', '–', '', '6 Dec – 12 Dec 2026', '3 of 9', '35 orders · ₹9,240', 'Loading'])
      expect(readFigure(t)).toBeNull();
  });

  it('writes a frame the way the real figure is written', () => {
    expect(figureAt(readFigure('₹1,43,580')!, 99999.6)).toBe('₹1,00,000');
    expect(figureAt(readFigure('₹2,075.24')!, 1000.5)).toBe('₹1,000.50');
    expect(figureAt(readFigure('78%')!, 12.4)).toBe('12%');
    // a figure written without commas is never given any on the way
    expect(figureAt(readFigure('1234')!, 1100.2)).toBe('1100');
  });

  it('ends on exactly the words it was given', () => {
    for (const t of ['₹43,580', '78%', '₹2,075.24', '−₹1,200', '0', '₹0']) {
      const f = readFigure(t)!;
      expect(figureAt(f, f.n)).toBe(t);
    }
  });

  it('counts from the old figure only when it is the same kind of thing', () => {
    const to = readFigure('₹5,610')!;
    expect(countFrom('₹43,580', to)).toBe(43580);
    expect(countFrom(null, to)).toBe(0);
    expect(countFrom('…', to)).toBe(0);
    expect(countFrom('78%', to)).toBe(0);
    expect(countFrom('−₹500', to)).toBe(0); // a loss turning into a gain starts again from nothing
    // a count cut short carries on from where it was, but never into a figure of another kind
    expect(countFrom('₹43,580', to, 20000)).toBe(20000);
    expect(countFrom('−₹500', to, 300)).toBe(0);
  });
});
