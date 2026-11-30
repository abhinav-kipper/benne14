import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import type { NextConfig } from 'next';
import { isShopCode } from './lib/version';

// One id per build (see lib/version.ts). It must be the same when the app is built and when it is
// started, or every screen would think the server is newer and reload: so it comes from the git
// commit (Vercel provides it), never from the clock.
function buildId(): string {
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA;
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
}

// The shop screens' own version (lib/version.ts): a fingerprint of every committed file a screen runs
// or is served by, so it is the same at build and at start, and the same from one release to the next
// when none of those files changed. Without git it falls back to the build id: every release then
// reloads the screens, as before.
function screensId(build: string): string {
  try {
    const files = execSync('git ls-tree -r HEAD', { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 32 * 1024 * 1024 })
      .toString()
      .split('\n')
      .filter((line) => {
        const path = line.split('\t')[1];
        return !!path && isShopCode(path);
      });
    if (!files.length) return build;
    return createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 16);
  } catch {
    return build;
  }
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  env: { NEXT_PUBLIC_BUILD_ID: buildId(), NEXT_PUBLIC_SCREENS_ID: screensId(buildId()) },
};

export default nextConfig;
