import { Fit } from '@/components/Fit';
import { Started } from '@/components/Started';
import { StartWatch } from '@/components/StartWatch';
import Board from './Board';
import './board.css';

export const metadata = { title: 'benne 14 — Order board', manifest: '/board.webmanifest' };

export default function BoardPage() {
  return (
    <>
      <StartWatch />
      <Started />
      <Fit w={1920} h={1080}>
        <Board />
      </Fit>
    </>
  );
}
