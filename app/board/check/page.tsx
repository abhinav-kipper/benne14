import { headers } from 'next/headers';
import Check from './Check';
import '../board.css';
import './check.css';

export const metadata = { title: 'benne 14 — TV sound check' };
export const dynamic = 'force-dynamic';

// A test page for the TV box (open it on the box itself): play each sound, test the speaker, and see
// what the browser allows. Nothing here touches orders; "Send report" leaves a note for the System page.
export default async function CheckPage() {
  const h = await headers();
  const net = {
    ip: h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown',
    city: [h.get('x-vercel-ip-city'), h.get('x-vercel-ip-country')]
      .filter((x): x is string => !!x)
      .map((x) => decodeURIComponent(x))
      .join(', '),
  };
  return <Check net={net} />;
}
