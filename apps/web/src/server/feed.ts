import 'server-only';
import { localDate, type PostKind } from '@emberly/core';
import { channelPhotos } from './channelPhotos';
import * as repo from './repo';

/**
 * The Overview's "What's new": the last 30 days around the viewer, newest
 * first. New posts are grouped per channel per day (in the viewer's time
 * zone), so a busy channel is one line, not twenty.
 */

export interface FeedPerson {
  name: string;
  handle: string;
  avatarUrl: string | null;
}
export interface FeedChannel {
  id: string;
  title: string;
  handle: string | null;
  photoUrl: string | null;
}

export type FeedItem =
  | { kind: 'posts'; at: string; channel: FeedChannel; count: number; preview: string | null; postKind: PostKind; mediaCount: number }
  | { kind: 'star'; at: string; actor: FeedPerson; channel: FeedChannel; yours: boolean }
  | { kind: 'follow'; at: string; actor: FeedPerson; target: FeedPerson | null }
  | { kind: 'channel'; at: string; actor: FeedPerson; channel: FeedChannel };

const FEED_DAYS = 30;

export function loadFeed(viewer: repo.UserRecord, now = new Date(), limit = 30): FeedItem[] {
  const since = new Date(now.getTime() - FEED_DAYS * 86_400_000).toISOString();
  const rows = repo.feedRows(viewer.id, since);

  const people = new Map<string, FeedPerson | null>();
  const person = (id: string): FeedPerson | null => {
    if (!people.has(id)) {
      const u = repo.getUser(id);
      people.set(id, u ? { name: u.name, handle: u.handle, avatarUrl: u.avatarUrl } : null);
    }
    return people.get(id)!;
  };
  const channelIds = [...new Set([...rows.posts.map((p) => p.channelId), ...rows.stars.map((s) => s.channelId), ...rows.channels.map((c) => c.channelId)])];
  const records = channelIds.map((id) => repo.getChannel(id)).filter((c): c is repo.ChannelRecord => !!c);
  const photos = channelPhotos(records);
  const channels = new Map(records.map((c) => [c.id, { channel: { id: c.id, title: c.title, handle: c.handle, photoUrl: photos.get(c.id) ?? null } as FeedChannel, ownerId: c.userId }]));

  const items: FeedItem[] = [];

  // Posts, one line per channel per day. Rows come newest first.
  const groups = new Map<string, Extract<FeedItem, { kind: 'posts' }>>();
  for (const p of rows.posts) {
    const ch = channels.get(p.channelId);
    if (!ch) continue;
    const key = `${p.channelId}:${localDate(new Date(p.publishedAt), viewer.settings.timeZone)}`;
    const g = groups.get(key);
    if (g) {
      g.count += 1;
      continue;
    }
    const item = { kind: 'posts' as const, at: p.publishedAt, channel: ch.channel, count: 1, preview: p.textPreview, postKind: p.kind as PostKind, mediaCount: p.mediaCount };
    groups.set(key, item);
    items.push(item);
  }

  for (const s of rows.stars) {
    const actor = person(s.actorId);
    const ch = channels.get(s.channelId);
    if (!actor || !ch) continue;
    items.push({ kind: 'star', at: s.at, actor, channel: ch.channel, yours: ch.ownerId === viewer.id });
  }
  for (const f of rows.follows) {
    const actor = person(f.actorId);
    if (!actor) continue;
    const target = f.targetId === viewer.id ? null : person(f.targetId);
    if (f.targetId !== viewer.id && !target) continue;
    items.push({ kind: 'follow', at: f.at, actor, target });
  }
  for (const c of rows.channels) {
    const actor = person(c.actorId);
    const ch = channels.get(c.channelId);
    if (!actor || !ch) continue;
    items.push({ kind: 'channel', at: c.at, actor, channel: ch.channel });
  }

  return items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, limit);
}

/** A few creators the viewer doesn't follow yet, most followed first (Explore's order). */
export function whoToFollow(viewer: repo.UserRecord, limit = 3): FeedPerson[] {
  const candidates = repo.listPublicProfiles(limit + 20).filter((p) => p.id !== viewer.id);
  const followed = repo.followedAmong(viewer.id, candidates.map((p) => p.id));
  return candidates
    .filter((p) => !followed.has(p.id))
    .slice(0, limit)
    .map((p) => ({ name: p.name, handle: p.handle, avatarUrl: p.avatarUrl }));
}
