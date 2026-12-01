import 'server-only';
import type { Post } from '@emberly/core';
import * as repo from './repo';

/**
 * Forwarded posts link to where they came from: the source's Tally channel
 * page when it's tracked here too, otherwise (in the UI) its public t.me link.
 * This fills in `forwardedFrom.appPath` for sources that are on Tally.
 */
export function withForwardLinks<T extends Pick<Post, 'forwardedFrom'>>(posts: T[]): T[] {
  const ids = posts.flatMap((p) => (p.forwardedFrom?.externalId ? [p.forwardedFrom.externalId] : []));
  if (ids.length === 0) return posts;
  const tracked = repo.channelsByExternalId(ids);
  return posts.map((p) => {
    const f = p.forwardedFrom;
    const c = f?.externalId ? tracked.get(f.externalId) : undefined;
    return c ? { ...p, forwardedFrom: { ...f!, appPath: `/c/${c.handle ?? c.id}` } } : p;
  });
}
