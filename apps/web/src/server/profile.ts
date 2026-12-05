import 'server-only';
import { buildActivityGrid, buildDashboard, contributionsFrom, countPostsByDay, localDate, type ActivityGrid, type DashboardModel, type ProviderCapabilities } from '@emberly/core';
import { channelPhotos } from './channelPhotos';
import { buildMilestones } from './milestones';
import { withForwardLinks } from './forwards';
import { capabilitiesFor } from './platforms';
import { medalSettings } from './medals';
import * as repo from './repo';
import { isSystemUser } from './system';

/**
 * Public profile data. Only fields meant for other people leave this module:
 * never email, settings, Telegram ids or simulator internals.
 */

export interface PublicChannel {
  id: string;
  title: string;
  /** The channel's Telegram photo (/media/channels/…), when we have one. */
  photoUrl: string | null;
  handle: string | null;
  memberCount: number | null;
  stars: number;
  starredByViewer: boolean;
  posts: number;
  /** Earliest post we hold for this channel (imported history counts), else when it was connected. */
  since: string;
  lastPostAt: string | null;
  /** Set when someone else connected the channel and this person helps run it (a Telegram admin). */
  contributor: { ownerName: string; ownerHandle: string } | null;
  /** Kept to the people who run it: only they see it listed. */
  hidden: boolean;
}

export interface PublicProfile {
  id: string;
  name: string;
  avatarUrl: string | null;
  website: string | null;
  socials: string[];
  handle: string;
  bio: string | null;
  joinedAt: string;
  /** When their oldest channel started posting, as far as we know. Null without channels. */
  creatorSince: string | null;
  isPublic: boolean;
  isOwner: boolean;
  /** Tally's own account (a bot): no streaks or activity of its own, just the channels it helps run. */
  isBot: boolean;
  viewerFollows: boolean;
  followers: number;
  following: number;
  stars: number;
  channels: PublicChannel[];
  dashboard: DashboardModel;
  capabilities: ProviderCapabilities;
}

/** Null when the handle doesn't exist, or the profile is private and the viewer isn't its owner. */
export function loadPublicProfile(handle: string, viewer: repo.UserRecord | null, now = new Date(), year: number | null = null): PublicProfile | null {
  const owner = repo.getUserByHandle(handle);
  if (!owner) return null;
  const isOwner = viewer?.id === owner.id;
  if ((!owner.profilePublic || owner.suspendedAt) && !isOwner) return null;

  // Hidden channels, and their posts, are for the owner's eyes only: they don't count on the public profile.
  const channels = repo.listChannels(owner.id).filter((c) => isOwner || !c.hidden);
  const shownIds = new Set(channels.map((c) => c.id));
  const posts = withForwardLinks(repo.listPostsForUser(owner.id).filter((p) => shownIds.has(p.channelId)));
  const milestones = buildMilestones({ timeZone: owner.settings.timeZone, joinedAt: isSystemUser(owner.id) ? null : owner.createdAt, channels, liveStreams: repo.listLiveStreams(channels.map((c) => c.id)), changes: repo.listChannelChanges(channels.map((c) => c.id)) });
  const dashboard = buildDashboard({ posts, channels, schedule: owner.settings, now, year, stars: repo.starTimesForOwner(owner.id), medalSettings: medalSettings(), milestones });
  const { counts, mine } = repo.channelStars(
    channels.map((c) => c.id),
    viewer?.id ?? null,
  );
  const { followers, following } = repo.followCounts(owner.id);
  // Channels they help run, connected by someone whose profile is public. Listed, but not counted in this profile's stats.
  const helping = repo.listContributedChannels(owner.id).filter((h) => {
    const by = h.channel.userId ? repo.getUser(h.channel.userId) : null;
    return by && by.profilePublic && !by.suspendedAt && (isOwner || !h.channel.hidden);
  });
  const helpStars = repo.channelStars(
    helping.map((h) => h.channel.id),
    viewer?.id ?? null,
  );
  const stats = repo.channelPostStats([...channels, ...helping.map((h) => h.channel)].map((c) => c.id));
  const photos = channelPhotos([...channels, ...helping.map((h) => h.channel)]);
  const toPublic = (c: repo.ChannelRecord, stars: { counts: Map<string, number>; mine: Set<string> }, contributor: PublicChannel['contributor']): PublicChannel => {
    const st = stats.get(c.id);
    const since = [st?.firstPostAt, c.connectedAt].filter((x): x is string => !!x).sort()[0]!;
    return {
      id: c.id,
      title: c.title,
      photoUrl: photos.get(c.id) ?? null,
      handle: c.handle,
      memberCount: c.memberCount,
      stars: stars.counts.get(c.id) ?? 0,
      starredByViewer: stars.mine.has(c.id),
      posts: st?.posts ?? 0,
      since,
      lastPostAt: st?.lastPostAt ?? null,
      contributor,
      hidden: c.hidden,
    };
  };
  const ownChannels = channels.map((c) => toPublic(c, { counts, mine }, null));
  const helpChannels = helping.map((h) => toPublic(h.channel, helpStars, h.owner ? { ownerName: h.owner.name, ownerHandle: h.owner.handle } : null));
  return {
    id: owner.id,
    name: owner.name,
    avatarUrl: owner.avatarUrl,
    website: owner.website,
    socials: owner.socials,
    handle: owner.handle,
    bio: owner.bio,
    joinedAt: owner.createdAt,
    creatorSince: ownChannels.map((c) => c.since).sort()[0] ?? null,
    isPublic: owner.profilePublic,
    isOwner,
    isBot: isSystemUser(owner.id),
    viewerFollows: viewer && !isOwner ? repo.isFollowing(viewer.id, owner.id) : false,
    followers,
    following,
    stars: [...counts.values()].reduce((a, b) => a + b, 0),
    channels: [...ownChannels, ...helpChannels],
    dashboard,
    capabilities: capabilitiesFor('telegram'),
  };
}

export interface ExploreCard extends repo.ProfileSummary {
  streak: { current: number; unit: 'day' | 'week' };
  grid: DashboardModel['grid'];
  viewerFollows: boolean;
  isViewer: boolean;
  /** Set for people who only help run channels: how many. Their grid is those channels' activity. */
  contributorOf: number | null;
}

/** Creators to discover, each with a small activity preview: channel owners and contributors. */
export function loadExplore(viewer: repo.UserRecord | null, now = new Date()): ExploreCard[] {
  const people = repo.listPublicProfiles(24);
  const followed = viewer ? repo.followedAmong(viewer.id, people.map((p) => p.id)) : new Set<string>();
  return people.flatMap(({ ownsChannel, ...p }) => {
    const person = repo.getUser(p.id);
    if (!person) return [];
    let d;
    let contributorOf: number | null = null;
    if (ownsChannel) {
      const own = repo.listChannels(p.id).filter((c) => !c.hidden);
      const ownIds = new Set(own.map((c) => c.id));
      const milestones = buildMilestones({ timeZone: person.settings.timeZone, joinedAt: person.createdAt, channels: own, liveStreams: repo.listLiveStreams(own.map((c) => c.id)), changes: repo.listChannelChanges(own.map((c) => c.id)) });
      d = buildDashboard({ posts: repo.listPostsForUser(p.id).filter((post) => ownIds.has(post.channelId)), channels: own, schedule: person.settings, now, milestones });
    } else {
      // Same channels their profile lists: connected by someone whose profile is public.
      const helping = repo.listContributedChannels(p.id).filter((h) => {
        const by = h.channel.userId ? repo.getUser(h.channel.userId) : null;
        return by && by.profilePublic && !by.suspendedAt && !h.channel.hidden;
      });
      if (helping.length === 0) return [];
      contributorOf = helping.length;
      const channels = helping.map((h) => h.channel);
      d = buildDashboard({ posts: channels.flatMap((c) => repo.listPostsForChannel(c.id)), channels, schedule: person.settings, now });
    }
    return [{ ...p, streak: { current: d.streaks.current, unit: d.streaks.unit }, grid: d.grid, viewerFollows: followed.has(p.id), isViewer: viewer?.id === p.id, contributorOf }];
  });
}

export interface CreatorChannels {
  profile: PublicProfile;
  channels: (PublicChannel & { grid: ActivityGrid })[];
}

/** A creator's channels, each with its own activity grid. Same visibility rules as the profile. */
export function loadCreatorChannels(handle: string, viewer: repo.UserRecord | null, now = new Date()): CreatorChannels | null {
  const profile = loadPublicProfile(handle, viewer, now);
  if (!profile) return null;
  const owner = repo.getUser(profile.id)!;
  const tz = owner.settings.timeZone;
  const today = localDate(now, tz);
  const byChannel = new Map<string, ReturnType<typeof repo.listPostsForUser>>();
  const helped = profile.channels.filter((c) => c.contributor).flatMap((c) => repo.listPostsForChannel(c.id));
  for (const post of [...repo.listPostsForUser(owner.id), ...helped]) {
    const list = byChannel.get(post.channelId) ?? [];
    list.push(post);
    byChannel.set(post.channelId, list);
  }
  return {
    profile,
    channels: profile.channels.map((c) => ({
      ...c,
      grid: buildActivityGrid({ counts: countPostsByDay(byChannel.get(c.id) ?? [], tz), schedule: owner.settings, today, trackingStart: localDate(c.since, tz) }),
    })),
  };
}

export interface SearchResults {
  people: (repo.ProfileSummary & { viewerFollows: boolean; isViewer: boolean })[];
  channels: { id: string; title: string; handle: string | null; photoUrl: string | null; memberCount: number | null; posts: number; stars: number; owner: { name: string; handle: string } }[];
}

/** Explore search: public people and the channels on their profiles. */
export function searchExplore(q: string, viewer: repo.UserRecord | null): SearchResults {
  const people = repo.searchPeople(q);
  const followed = viewer ? repo.followedAmong(viewer.id, people.map((p) => p.id)) : new Set<string>();
  const found = repo.searchChannels(q);
  const photos = channelPhotos(found.map((f) => f.channel));
  return {
    people: people.map((p) => ({ ...p, viewerFollows: followed.has(p.id), isViewer: viewer?.id === p.id })),
    channels: found.map(({ channel: c, owner, posts, stars }) => ({
      id: c.id,
      title: c.title,
      handle: c.handle,
      photoUrl: photos.get(c.id) ?? null,
      memberCount: c.memberCount,
      posts,
      stars,
      owner,
    })),
  };
}

export interface ExploreChannel extends Omit<PublicChannel, 'contributor'> {
  owner: { name: string; handle: string };
  grid: ActivityGrid;
}

/** Channels to discover on Explore, each with its activity grid (in its owner's time zone). */
export function loadExploreChannels(viewer: repo.UserRecord | null, now = new Date()): ExploreChannel[] {
  return channelCards(repo.listPublicChannels(24), viewer, now);
}

/** The channels this person starred that they can still open, most recently starred first. */
export function loadStarredChannels(viewer: repo.UserRecord, now = new Date()): ExploreChannel[] {
  return channelCards(repo.listStarredChannels(viewer.id), viewer, now);
}

/** Channel cards (stats and activity grid) for any list of channels. */
export function channelCards(channels: repo.ChannelRecord[], viewer: repo.UserRecord | null, now: Date): ExploreChannel[] {
  const ids = channels.map((c) => c.id);
  const stats = repo.channelPostStats(ids);
  const photos = channelPhotos(channels);
  const { counts, mine } = repo.channelStars(ids, viewer?.id ?? null);
  const owners = new Map<string, repo.UserRecord | null>();
  return channels.flatMap((c) => {
    if (!owners.has(c.userId!)) owners.set(c.userId!, repo.getUser(c.userId!));
    const owner = owners.get(c.userId!);
    if (!owner) return [];
    const st = stats.get(c.id);
    const since = [st?.firstPostAt, c.connectedAt].filter((x): x is string => !!x).sort()[0]!;
    const tz = owner.settings.timeZone;
    return [
      {
        id: c.id,
        title: c.title,
        photoUrl: photos.get(c.id) ?? null,
        handle: c.handle,
        memberCount: c.memberCount,
        stars: counts.get(c.id) ?? 0,
        starredByViewer: mine.has(c.id),
        posts: st?.posts ?? 0,
        since,
        lastPostAt: st?.lastPostAt ?? null,
        hidden: c.hidden,
        owner: { name: owner.name, handle: owner.handle },
        grid: buildActivityGrid({
          counts: countPostsByDay(repo.listPostsForChannel(c.id), tz),
          extra: contributionsFrom(buildMilestones({ timeZone: tz, channels: [c], liveStreams: repo.listLiveStreams([c.id]), changes: repo.listChannelChanges([c.id]) })),
          schedule: owner.settings,
          today: localDate(now, tz),
          trackingStart: localDate(since, tz),
        }),
      },
    ];
  });
}
