import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@emberly/core', '@emberly/telegram'],
  // GramJS (MTProto, for channel history) uses Node APIs and dynamic requires; load it as-is.
  serverExternalPackages: ['telegram'],
  experimental: {
    // Telegram Desktop exports (JSON, without media) can be several MB.
    serverActions: { bodySizeLimit: '20mb' },
  },
};

export default nextConfig;
