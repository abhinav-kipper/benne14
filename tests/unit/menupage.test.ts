import { describe, expect, it } from 'vitest';
import { BASE_CATALOG, mergeCatalog, type Overrides } from '@/lib/menu';
import { menuPage } from '@/lib/menupage';

const none: Overrides = { items: {}, options: {} };

describe('the customers’ menu page', () => {
  it('lists the kiosk’s sections in order, with the house special on top and not repeated', () => {
    const { hero, sections } = menuPage(BASE_CATALOG);
    expect(hero?.id).toBe('ghee-podi-benne-dosa');
    expect(sections.map((s) => s.id)).toEqual(['dosa', 'idli', 'drinks']);
    expect(sections.flatMap((s) => s.items).some((i) => i.id === hero!.id)).toBe(false);
    expect(sections[0].items.map((i) => i.id)).toContain('masala-dosa');
  });
  it('never shows the payment test, whatever mode the server is in', () => {
    const all = menuPage(BASE_CATALOG).sections.flatMap((s) => s.items);
    expect(all.some((i) => i.testOnly)).toBe(false);
    expect(menuPage(BASE_CATALOG).sections.some((s) => s.id === 'test')).toBe(false);
  });
  it('shows the owner’s price and "sold out", and their own dishes and sections', () => {
    const cat = mergeCatalog({
      ...none,
      items: { 'masala-dosa': { price: 219, soldOut: true } },
      sections: { custom: [{ id: 's-abc123', name: 'Combo Deals' }] },
      custom: [
        {
          id: 'c-abc123',
          cat: 's-abc123',
          name: 'Idli + Tea',
          desc: '',
          price: 129,
          groups: [],
          photo: null,
          live: true,
        },
      ],
    });
    const { sections } = menuPage(cat);
    const dosa = sections.find((s) => s.id === 'dosa')!.items.find((i) => i.id === 'masala-dosa')!;
    expect(dosa.price).toBe(219);
    expect(dosa.soldOut).toBe(true);
    expect(sections.find((s) => s.id === 's-abc123')!.items.map((i) => i.name)).toEqual(['Idli + Tea']);
  });
  it('leaves out a section with nothing to show, and a hidden house special', () => {
    const cat = mergeCatalog({
      ...none,
      hidden: ['ghee-podi-benne-dosa'],
      sections: { custom: [{ id: 's-empty1', name: 'Soon' }] },
    });
    const { hero, sections } = menuPage(cat);
    expect(hero).toBeUndefined();
    expect(sections.some((s) => s.id === 's-empty1')).toBe(false);
  });
});
