import { describe, expect, it } from 'vitest';
import { BASE_CATALOG, mergeCatalog } from '@/lib/menu';
import { bestSellers, ROW, suggestFor, topUpFor } from '@/lib/suggest';

const ids = (cart: string[], popular: string[] = [], cat = BASE_CATALOG) =>
  suggestFor(cart, cat, popular).map((i) => i.id);
const catOf = (id: string) => BASE_CATALOG.items.find((i) => i.id === id)!.cat;

describe('cart suggestions ("Anything else?")', () => {
  it('offers what the order is missing: a dosa order gets a drink and a side first', () => {
    const s = ids(['masala-dosa']);
    expect(s).toHaveLength(3);
    expect(s.map(catOf)).toEqual(['drinks', 'idli', 'drinks']);
    expect(s).not.toContain('masala-dosa');
  });

  it('changes with the order', () => {
    expect(ids(['filter-coffee']).map(catOf)).toEqual(['idli', 'dosa', 'idli']); // only a drink: food first
    expect(ids(['masala-dosa', 'filter-coffee']).map(catOf)[0]).toBe('idli'); // has dosa and drink: a side
    expect(ids(['masala-dosa'])).not.toEqual(ids(['filter-coffee']));
  });

  it('puts the best sellers first within a section', () => {
    expect(ids(['masala-dosa'], ['masala-tea', 'medu-vada'])).toEqual(['masala-tea', 'medu-vada', 'filter-coffee']);
    expect(ids(['masala-dosa'], ['filter-coffee'])[0]).toBe('filter-coffee');
  });

  it('never offers a dish that is in the order, sold out, or only for testing', () => {
    const cat = mergeCatalog({
      items: { 'filter-coffee': { soldOut: true }, 'masala-tea': { soldOut: true } },
      options: {},
    });
    const s = ids(['masala-dosa', 'medu-vada'], [], cat);
    expect(s).not.toContain('filter-coffee');
    expect(s).not.toContain('masala-tea');
    expect(s).not.toContain('medu-vada');
    expect(s.every((id) => !BASE_CATALOG.items.find((i) => i.id === id)!.testOnly)).toBe(true);
    const everything = BASE_CATALOG.items.map((i) => i.id);
    expect(ids(everything)).toEqual([]); // nothing left to offer
  });

  it('ranks best sellers by quantity sold', () => {
    const o = (itemId: string, qty: number) => ({ lines: [{ itemId, qty }] });
    expect(bestSellers([o('masala-tea', 1), o('medu-vada', 3), o('masala-tea', 1), o('plain-dosa', 3)])).toEqual([
      'medu-vada',
      'plain-dosa',
      'masala-tea',
    ]);
  });

  it("offers dishes from the owner's own sections too, after the usual ones; never a hidden dish or section", () => {
    const sweet = {
      id: 'c-kesari0001',
      cat: 's-sweets01',
      name: 'Kesari Bath',
      desc: '',
      price: 79,
      groups: [],
      photo: null,
      live: true,
    };
    const o = {
      items: {},
      options: {},
      custom: [sweet],
      sections: { custom: [{ id: 's-sweets01', name: 'Sweets' }] },
    };
    const got = suggestFor(['masala-dosa'], mergeCatalog(o), [], 4).map((i) => i.id);
    expect(got).toContain('c-kesari0001'); // a dosa order is offered a sweet as well as a drink and a side
    expect(got.indexOf('c-kesari0001')).toBeGreaterThan(got.indexOf('filter-coffee'));
    const off = mergeCatalog({
      ...o,
      sections: { ...o.sections, hidden: ['s-sweets01', 'drinks'] },
      hidden: ['medu-vada'],
    });
    const left = suggestFor(['masala-dosa'], off, [], 9).map((i) => i.id);
    for (const id of ['c-kesari0001', 'filter-coffee', 'masala-tea', 'medu-vada']) expect(left).not.toContain(id);
  });
  it('never offers a combo or deal: the customer picks those themselves', () => {
    const combo = {
      id: 'c-combo00001',
      cat: 's-combos01',
      name: 'Idli + Tea',
      desc: '',
      price: 129,
      groups: [],
      photo: null,
      live: true,
    };
    const cat = mergeCatalog({
      items: {},
      options: {},
      custom: [combo],
      sections: { custom: [{ id: 's-combos01', name: 'Combo Deals' }] },
    });
    expect(suggestFor(['masala-dosa'], cat, [combo.id], 20).map((i) => i.id)).not.toContain(combo.id);
    // and an order of a combo alone is still offered the usual things
    expect(suggestFor([combo.id], cat, [], 3)).toHaveLength(3);
  });
});

describe("the open offer's row", () => {
  const price = (id: string) => BASE_CATALOG.items.find((i) => i.id === id)!.price;
  const row = (short: number, n?: number) => topUpFor(['masala-dosa'], BASE_CATALOG, [], short, n).map((i) => i.id);
  const usual = suggestFor(['masala-dosa'], BASE_CATALOG, [], BASE_CATALOG.items.length).map((i) => i.id);

  it('a little short: the usual drink and side lead, since each of them gets there', () => {
    expect(row(41).slice(0, 3)).toEqual(usual.slice(0, 3));
  });

  it('far short: up to three dishes that get there in one tap come first, then the usual order', () => {
    const r = row(191);
    const reach = usual.filter((id) => price(id) >= 191);
    expect(reach.length).toBeGreaterThan(0); // (the menu has dishes at ₹191 or more)
    const lead = reach.slice(0, 3);
    expect(r).toEqual([...lead, ...usual.filter((id) => !lead.includes(id))].slice(0, ROW));
    expect(usual.slice(0, 3)).not.toEqual(lead); // (so this order is not the usual one)
    expect(new Set(r).size).toBe(r.length);
    expect(r).not.toContain('masala-dosa');
  });

  it('nothing gets there alone: the usual order, untouched', () => {
    expect(row(5000)).toEqual(usual.slice(0, ROW));
  });

  it('holds a row of nine, or as many as asked for', () => {
    expect(row(41)).toHaveLength(Math.min(ROW, usual.length));
    expect(row(41, 4)).toHaveLength(4);
  });
});
