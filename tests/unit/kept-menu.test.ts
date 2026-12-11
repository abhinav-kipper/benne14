import { describe, expect, it } from 'vitest';
import { savedMenu } from '@/components/Catalog';
import { saidWhy } from '@/lib/client/why';
import { BASE_CATALOG, type Overrides } from '@/lib/menu';

describe('the menu a kiosk kept from its last load', () => {
  const o: Overrides = {
    items: { 'masala-dosa': { price: 219, soldOut: false } },
    options: {},
    hidden: ['plain-dosa'],
    extras: { photos: { 'masala-dosa': 'https://photos.test/own.jpg' } },
  };

  it('gives back the owner’s menu: their price, their photo, their hidden dish gone', () => {
    const cat = savedMenu(JSON.stringify(o))!;
    const dosa = cat.items.find((i) => i.id === 'masala-dosa')!;
    expect(dosa.price).toBe(219);
    expect(dosa.photo).toBe('https://photos.test/own.jpg');
    expect(cat.items.some((i) => i.id === 'plain-dosa')).toBe(false);
    expect(BASE_CATALOG.items.some((i) => i.id === 'plain-dosa')).toBe(true);
  });

  it('is not there when nothing was kept or what was kept cannot be used', () => {
    for (const raw of [null, '', 'not json', 'null', '[]', '"menu"', '7', '{"items":7}', '{"custom":"x"}'])
      expect(savedMenu(raw), String(raw)).toBeNull();
  });

  it('an old copy with fewer fields than today’s still reads', () => {
    expect(savedMenu('{"items":{},"options":{}}')!.items.length).toBe(BASE_CATALOG.items.length);
  });
});

describe('why a screen’s page loaded', () => {
  const NOW = 1_800_000_000_000;
  const left = (why: string, ago = 2000) => JSON.stringify({ why, at: NOW - ago });

  it('says the reason the screen left for itself', () => {
    expect(saidWhy(left('version'), 'reload', false, NOW)).toMatch(/new version/);
    expect(saidWhy(left('held'), 'reload', false, NOW)).toMatch(/held the logo/);
    expect(saidWhy(left('crash'), 'reload', false, NOW)).toMatch(/after a crash/);
  });

  it('a reason from an earlier load, from the future, or not one of ours explains nothing', () => {
    for (const raw of [left('version', 120_000), left('version', -5000), left('because'), '{"why":"held"}', 'x', null])
      expect(saidWhy(raw, 'reload', false, NOW), String(raw)).toMatch(/refreshed/);
  });

  it('with nothing left, says what the browser knows', () => {
    expect(saidWhy(null, 'reload', true, NOW)).toMatch(/put the page away/);
    expect(saidWhy(null, 'navigate', false, NOW)).toMatch(/opened fresh/);
    expect(saidWhy(null, undefined, false, NOW)).toBe('not told');
  });
});
