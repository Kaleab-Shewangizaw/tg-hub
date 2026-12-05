import 'server-only';
import { buildDashboard, type DashboardModel } from '@emberly/core';
import { channelPhotos } from './channelPhotos';
import { refreshChannelAdminsIfStale } from './contributors';
import { withForwardLinks } from './forwards';
import { medalSettings } from './medals';
import { buildMilestones } from './milestones';
import * as repo from './repo';
import { TALLY_USER_ID } from './system';

/**
 * A channel's public page, like a GitHub repository page: who runs it, its
 * activity, recent posts and totals. Same visibility rules as the owner's
 * profile: hidden when the profile is private or suspended, except to the owner.
 */

export interface ChannelPerson {
  id: string;
  name: string;
  handle: string;
  avatarUrl: string | null;
}

export interface ChannelPage {
  id: string;
  title: string;
  /** The channel's Telegram photo (/media/channels/…), when we have one. */
  photoUrl: string | null;
  handle: string | null;
  memberCount: number | null;
  connectedAt: string;
  status: repo.ChannelRecord['status'];
  /** Kept to the people who run it; only they ever get this page. */
  hidden: boolean;
  owner: ChannelPerson;
  /** Other Tally members who help run the channel (its Telegram admins), public profiles only. */
  contributors: (ChannelPerson & { role: repo.ChannelAdminRole | 'bot' })[];
  /** Admins who aren't on Tally, or whose profiles are private. */
  otherAdmins: number;
  stars: number;
  starredByViewer: boolean;
  isOwner: boolean;
  /** Whether the viewer may edit the README (the people who run the channel). */
  canEdit: boolean;
  readme: repo.ChannelReadme | null;
  /** Totals across every recorded post. */
  totals: { posts: number; reactions: number; views: number | null; forwards: number | null };
  /** Earliest post we hold, else when the channel was connected. */
  since: string;
  dashboard: DashboardModel;
}

/**
 * The people who run a channel may edit its page: its owner, and Tally members
 * who are admins of the channel on Telegram (its contributors).
 */
export function canEditChannel(channel: Pick<repo.ChannelRecord, 'id' | 'userId'>, user: Pick<repo.UserRecord, 'id' | 'suspendedAt'>): boolean {
  if (user.suspendedAt) return false;
  return channel.userId === user.id || repo.isChannelAdmin(channel.id, user.id);
}

const person = (u: ChannelPerson): ChannelPerson => ({ id: u.id, name: u.name, handle: u.handle, avatarUrl: u.avatarUrl });

/** Just enough for page titles and link previews; no dates involved, so it's safe in metadata. */
export function channelMeta(ref: string): { id: string; title: string; handle: string | null; ownerName: string; posts: number } | null {
  const channel = repo.findChannelByRef(ref);
  if (!channel?.userId) return null;
  const owner = repo.getUser(channel.userId);
  if (!owner?.profilePublic || owner.suspendedAt || channel.hidden) return null;
  return { id: channel.id, title: channel.title, handle: channel.handle, ownerName: owner.name, posts: repo.channelPostStats([channel.id]).get(channel.id)?.posts ?? 0 };
}

export function loadChannelPage(ref: string, viewer: repo.UserRecord | null, now = new Date(), year: number | null = null): ChannelPage | null {
  const channel = repo.findChannelByRef(ref);
  if (!channel?.userId) return null; // Unclaimed channels have no page.
  const owner = repo.getUser(channel.userId);
  if (!owner) return null;
  const isOwner = viewer?.id === owner.id;
  if ((!owner.profilePublic || owner.suspendedAt) && !isOwner) return null;
  // A hidden channel is kept to the people who run it.
  if (channel.hidden && !(viewer && canEditChannel(channel, viewer))) return null;

  refreshChannelAdminsIfStale(channel);
  const team = repo.channelContributors(channel.id, { ownerTelegramId: owner.telegramUserId ?? channel.addedByExternalUser });
  const shown = team.people.filter((p) => p.id !== owner.id && p.profilePublic && !p.suspended);
  const hidden = team.people.filter((p) => p.id !== owner.id).length - shown.length;
  const posts = withForwardLinks(repo.listPostsForChannel(channel.id));
  const milestones = buildMilestones({ timeZone: owner.settings.timeZone, channels: [channel], liveStreams: repo.listLiveStreams([channel.id]), changes: repo.listChannelChanges([channel.id]) });
  const dashboard = buildDashboard({ posts, channels: [channel], schedule: owner.settings, now, year, medalSettings: medalSettings(), milestones });
  const { counts, mine } = repo.channelStars([channel.id], viewer?.id ?? null);
  const sum = (k: 'views' | 'forwards') => {
    const withMetric = posts.filter((p) => p.metrics[k]);
    return withMetric.length ? withMetric.reduce((n, p) => n + p.metrics[k]!.value, 0) : null;
  };

  return {
    id: channel.id,
    title: channel.title,
    photoUrl: channelPhotos([channel]).get(channel.id) ?? null,
    handle: channel.handle,
    memberCount: channel.memberCount,
    connectedAt: channel.connectedAt,
    status: channel.status,
    hidden: channel.hidden,
    owner: person(owner),
    contributors: [...shown.map((p) => ({ ...person(p), role: p.role })), ...tallyContributor()],
    otherAdmins: team.otherAdmins + hidden,
    stars: counts.get(channel.id) ?? 0,
    starredByViewer: mine.has(channel.id),
    isOwner,
    canEdit: !!viewer && canEditChannel(channel, viewer),
    readme: repo.getChannelReadme(channel.id),
    totals: { posts: posts.length, reactions: dashboard.totals.reactions, views: sum('views'), forwards: sum('forwards') },
    since: [posts[0]?.publishedAt, channel.connectedAt].filter((x): x is string => !!x).sort()[0]!,
    dashboard,
  };
}

/** Tally's own account: its bot is an admin of every channel it tracks (see system.ts). */
function tallyContributor(): (ChannelPerson & { role: 'bot' })[] {
  const tally = repo.getUser(TALLY_USER_ID);
  return tally?.profilePublic && !tally.suspendedAt ? [{ ...person(tally), role: 'bot' }] : [];
}
