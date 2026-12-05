import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { config } from '@/server/config';

/**
 * /robots.txt. The signed-in area, admin, API and sign-in pages have nothing
 * for search engines; their pages also say noindex, for crawlers that arrive
 * through a link. Built per request: the site's address is only known at run time.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  const base = config.appUrl.replace(/\/$/, '');
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/dashboard', '/admin', '/api/', '/sign-in', '/forgot-password', '/app'] },
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
