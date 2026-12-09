// The customers' menu page (app/menu), opened from the QR on the table card: the kiosk's menu to
// read, nothing to order with. It lists what the kiosk lists, in the kiosk's order.
import { visibleItems, type Catalog, type MenuItem } from './menu';

export interface MenuSection {
  id: string;
  name: string;
  items: MenuItem[];
}

// The house special heads the page with a big photo, as on the kiosk. Unlike the kiosk it is not
// repeated in its section: a phone page is one long read. A section with nothing left to show has no heading and no tab. The payment test never
// shows: this page is for customers, test mode or not.
export function menuPage(cat: Catalog): { hero?: MenuItem; sections: MenuSection[] } {
  const items = visibleItems(false, cat);
  const hero = items.find((i) => i.hero);
  const sections = cat.cats
    .map((c) => ({ id: c.id, name: c.name, items: items.filter((i) => i.cat === c.id && i !== hero) }))
    .filter((s) => s.items.length > 0);
  return { hero, sections };
}
