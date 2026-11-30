'use client';
// The owner app never reloads by itself (it would lose a half-edited dish or offer), and a release
// of the owner app alone tells no screen to reload. So when the live site is on a newer version than
// this page, a line above the tabs offers it: one tap, when the owner is ready.
import { useState } from 'react';
import { admin, usePoll } from '@/lib/client';
import { BUILD_ID } from '@/lib/version';

const ASK_EVERY_MS = 5 * 60_000;

export function Update() {
  const [newer, setNewer] = useState(false);
  usePoll(async () => {
    const v = await admin.version();
    setNewer(!!v.build && v.build !== BUILD_ID);
  }, ASK_EVERY_MS);
  if (!newer) return null;
  return (
    <button className="update" onClick={() => window.location.reload()} data-testid="update">
      <b>New version of this app</b>
      <span>Tap to update</span>
    </button>
  );
}
