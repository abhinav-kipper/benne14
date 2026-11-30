import { Fit } from '@/components/Fit';
import { Started } from '@/components/Started';
import { StartWatch } from '@/components/StartWatch';
import Kitchen from './Kitchen';
import './kitchen.css';

export const metadata = { title: 'benne 14 — Kitchen', manifest: '/kitchen.webmanifest' };

export default function KitchenPage() {
  return (
    <>
      <StartWatch />
      <Started />
      <Fit w={1280} h={800} stretch>
        <Kitchen />
      </Fit>
    </>
  );
}
