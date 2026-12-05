// Shop details shown to customers, printed on the bill, and used to build UPI payment QRs.
// Everything here is public: it is on the shop's board, its bills and its Paytm standee.
export const SHOP = {
  name: 'benne 14',
  tagline: 'Authentic Bangalore Dosa',
  upiId: 'paytm.s3zpul3@pty',
  // Opening hours (24 h, IST): the shop opens at 1 pm (owner, 2026-12-04) and closes at the hour
  // closeOn() gives for the day (owner, 2026-12-05). They lay out the busy-hours charts (which
  // stretch to cover any order outside them), say when a silent screen is worth an alert
  // (lib/watch.ts): from `watchFrom`, noon, an hour before opening, when the screens are switched on
  // and set up (owner, 2026-12-04), and time the closing checklist's notifications (lib/closing.ts).
  // A release that reloads the shop's screens goes out before noon or after closing.
  hours: { open: 13, watchFrom: 12 },

  // What the law asks a food business to print on every bill (docs/tax-invoice.md):
  // name, address and GSTIN of the supplier (CGST Rule 46), and the 14-digit FSSAI number.
  // The address is as it stands on the FSSAI registration certificate.
  address: ['Ground Floor, Shop No. 1, Plot No. 15', 'Shakti Khand 3, Indirapuram', 'Ghaziabad, Uttar Pradesh 201014'],
  state: { name: 'Uttar Pradesh', code: '09' }, // also the first two digits of the GSTIN
  gstin: '09HQSPM1340E1ZM',
  fssai: { number: '22726105001944', feePaidUpto: '2027-08-17' }, // a registration (not a licence)
  phone: '7428671414',
  // Restaurant service: 5% GST (2.5% CGST + 2.5% SGST), no input tax credit. SAC heading 9963.
  sac: '9963',
};

// The hour the shop closes on an IST day (YYYY-MM-DD): 10 pm Monday to Friday, 11 pm on Saturday
// and Sunday (owner, 2026-12-05).
export function closeOn(day: string): number {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 Sunday … 6 Saturday
  return weekday === 0 || weekday === 6 ? 23 : 22;
}

export const phonePretty = (p: string) => `+91 ${p.slice(0, 5)} ${p.slice(5)}`;

// The check character at the end of a GSTIN, so a mistyped number is caught by a test and not by
// the tax office. (Each of the first 14 characters is weighted 1, 2, 1, 2… in base 36.)
export function gstinOk(g: string): boolean {
  const C = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(g)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const p = C.indexOf(g[i]) * (i % 2 ? 2 : 1);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return C[(36 - (sum % 36)) % 36] === g[14];
}
