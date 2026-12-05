import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { channelPath } from '@/components/channelPath';
import { config } from '@/server/config';
import * as repo from '@/server/repo';

/**
 * /sitemap.xml: the public pages, every public creator who tracks a channel,
 * and their channel pages. Read from the database on each request, so new
 * creators show up without a rebuild. Private and suspended accounts are left
 * out (their pages 404 for everyone else anyway).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const base = config.appUrl.replace(/\/$/, '');
  const { profiles, channels } = repo.listSitemapEntries();
  const at = (iso: string | null) => (iso ? new Date(iso) : undefined);
  return [
    { url: `${base}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${base}/explore`, changeFrequency: 'daily', priority: 0.8 },
    { url: `${base}/trending`, changeFrequency: 'hourly', priority: 0.8 },
    { url: `${base}/demo`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${base}/sign-up`, changeFrequency: 'yearly', priority: 0.4 },
    { url: `${base}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${base}/terms`, changeFrequency: 'yearly', priority: 0.2 },
    ...channels.map((c) => ({ url: `${base}${channelPath(c)}`, lastModified: at(c.lastPostAt), changeFrequency: 'daily' as const, priority: 0.7 })),
    ...profiles.flatMap((p) => [
      { url: `${base}/u/${encodeURIComponent(p.handle)}`, lastModified: at(p.lastPostAt), changeFrequency: 'daily' as const, priority: 0.6 },
      { url: `${base}/u/${encodeURIComponent(p.handle)}/channels`, lastModified: at(p.lastPostAt), changeFrequency: 'weekly' as const, priority: 0.4 },
    ]),
  ];
}
