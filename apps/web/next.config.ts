import path from 'node:path';
import type { NextConfig } from 'next';

const isProd = process.env.NODE_ENV === 'production';

/**
 * Security headers for every response. The CSP is deliberately narrow (no
 * script rules, which would need per-request nonces): it stops other sites
 * framing us (clickjacking), plugins, <base> hijacking and form posts to
 * other origins. HSTS only in production, where we're served over HTTPS.
 */
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  ...(isProd ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
];

const nextConfig: NextConfig = {
  // The signed-in area moved from /app to /dashboard; old links and bookmarks
  // (and links in bot messages already sent) keep working.
  async redirects() {
    return [
      { source: '/app', destination: '/dashboard', permanent: true },
      { source: '/app/:path*', destination: '/dashboard/:path*', permanent: true },
    ];
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      {
        // Uploaded images set their own, stricter policy.
        source: '/((?!media/).*)',
        headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" }],
      },
    ];
  },
  // A self-contained server (.next/standalone) for the Docker image. Tracing
  // starts at the monorepo root so the workspace packages are included.
  output: 'standalone',
  outputFileTracingRoot: path.join(__dirname, '../../'),
  cacheComponents: true,
  partialPrefetching: true,
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@emberly/core', '@emberly/telegram'],
  // GramJS (MTProto, for channel history) uses Node APIs and dynamic requires; load it as-is.
  serverExternalPackages: ['telegram'],
  experimental: {
    // Room for a medal save with four 1 MB coin images. Telegram exports (up
    // to 20 MB) go to /api/import/telegram, which enforces its own limit.
    serverActions: { bodySizeLimit: '5mb' },
  },
};

export default nextConfig;
