import { adminDenied } from '@/lib/admin';
import { agreedToOffers } from '@/lib/loyalty';
import { customersCsv } from '@/lib/reports';
import { getStore } from '@/lib/store';
import { fail, json } from '@/lib/server';

export const dynamic = 'force-dynamic';

// Phone numbers customers gave at the kiosk, and whether each agreed to offers. ?format=csv downloads them.
export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const store = getStore();
    const [rows, consents, settings] = await Promise.all([
      store.listCustomers(),
      store.listConsents(),
      store.getSettings(),
    ]);
    const list = rows.map((c) => ({ ...c, offers: agreedToOffers(c, consents[c.phone], settings.stampsSince) }));
    if (new URL(req.url).searchParams.get('format') !== 'csv') return json(list);
    return new Response('﻿' + customersCsv(list), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="benne14-customers.csv"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return fail(e);
  }
}
