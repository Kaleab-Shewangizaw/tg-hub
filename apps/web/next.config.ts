import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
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
