import 'server-only';
import type { PostKind } from '@emberly/core';
import { channelPhotos } from './channelPhotos';
import * as repo from './repo';

/**
 * The dashboard's "What's new": posts that took off (20 reactions or more)
 * in your own channels, channels you starred and creators you follow, in the
 * last 30 days,
 * and the few people who followed you most recently.
 */

export const POPULAR_REACTIONS = 20;
const FEED_DAYS = 30;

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
export interface PopularPost {
  at: string;
  channel: FeedChannel;
  preview: string | null;
  postKind: PostKind;
  mediaCount: number;
  url: string | null;
  reactions: number;
  /** Posted in one of your own channels. */
  yours: boolean;
}
export interface Feed {
  posts: PopularPost[];
  followers: (FeedPerson & { at: string; followsBack: boolean })[];
}

export function loadFeed(viewer: repo.UserRecord, now = new Date()): Feed {
  const since = new Date(now.getTime() - FEED_DAYS * 86_400_000).toISOString();
  const rows = repo.popularPostsFor(viewer.id, since, POPULAR_REACTIONS);
  const records = [...new Set(rows.map((r) => r.channelId))].map((id) => repo.getChannel(id)).filter((c): c is repo.ChannelRecord => !!c);
  const photos = channelPhotos(records);
  const channels = new Map(records.map((c) => [c.id, { id: c.id, title: c.title, handle: c.handle, photoUrl: photos.get(c.id) ?? null }]));
  const posts = rows.flatMap((r) => {
    const channel = channels.get(r.channelId);
    return channel ? [{ at: r.publishedAt, channel, preview: r.textPreview, postKind: r.kind as PostKind, mediaCount: r.mediaCount, url: r.url, reactions: r.reactions, yours: r.yours }] : [];
  });

  const recent = repo.recentFollowers(viewer.id, 5);
  const followingBack = repo.followedAmong(viewer.id, recent.map((f) => f.user.id));
  const followers = recent.map((f) => ({ name: f.user.name, handle: f.user.handle, avatarUrl: f.user.avatarUrl, at: f.at, followsBack: followingBack.has(f.user.id) }));
  return { posts, followers };
}

/** A few creators the viewer doesn't follow yet, most followed first (Explore's order). */
export function whoToFollow(viewer: repo.UserRecord, limit = 3): (FeedPerson & { bio: string | null })[] {
  const candidates = repo.listPublicProfiles(limit + 20).filter((p) => p.id !== viewer.id);
  const followed = repo.followedAmong(viewer.id, candidates.map((p) => p.id));
  return candidates
    .filter((p) => !followed.has(p.id))
    .slice(0, limit)
    .map((p) => ({ name: p.name, handle: p.handle, avatarUrl: p.avatarUrl, bio: p.bio }));
}
