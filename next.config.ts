import type { NextConfig } from 'next';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** App version for accuracy-test downloads: package version, plus the git commit when known. */
function appVersion(): string {
  let version = 'unknown';
  try {
    version = JSON.parse(readFileSync('./package.json', 'utf8')).version ?? version;
  } catch {}
  let sha = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? '';
  if (!sha) {
    try {
      sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {}
  }
  return sha ? `${version}+${sha}` : version;
}

const csp = [
  "default-src 'self'",
  // Next.js injects inline bootstrap scripts.
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "connect-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_APP_VERSION: appVersion() },
  headers: async () => [
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        // Web Bluetooth is allowed for this origin by default; Chrome warns on a 'bluetooth' entry here.
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
        { key: 'Content-Security-Policy', value: csp },
      ],
    },
  ],
};

export default nextConfig;
