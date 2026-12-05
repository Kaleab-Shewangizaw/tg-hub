import 'server-only';
import { buildDashboard, type DashboardResponse } from '@emberly/core';
import { telegramMode } from './botSettings';
import { withForwardLinks } from './forwards';
import { capabilitiesFor } from './platforms';
import { medalSettings } from './medals';
import { buildMilestones } from './milestones';
import * as repo from './repo';

export type DashboardPayload = DashboardResponse;

/** Shared by the web dashboard and the mobile API so both show the same numbers. */
export function loadDashboard(user: repo.UserRecord, now = new Date(), year: number | null = null): DashboardPayload {
  const channels = repo.listChannels(user.id);
  const posts = withForwardLinks(repo.listPostsForUser(user.id));
  const milestones = buildMilestones({ timeZone: user.settings.timeZone, joinedAt: user.createdAt, channels, liveStreams: repo.listLiveStreams(channels.map((c) => c.id)), changes: repo.listChannelChanges(channels.map((c) => c.id)) });
  const dashboard = buildDashboard({ posts, channels, schedule: user.settings, now, year, stars: repo.starTimesForOwner(user.id), medalSettings: medalSettings(), milestones });
  return {
    user: { name: user.name, telegramLinked: !!user.telegramUserId },
    mode: telegramMode(),
    channels: channels.map(({ userId: _u, addedByExternalUser: _a, ...c }) => c),
    capabilities: capabilitiesFor('telegram'),
    dashboard,
    settings: user.settings,
    hasSimulatedData: channels.some((c) => c.source !== 'live') || posts.some((p) => p.source === 'simulated'),
  };
}

export interface ContributedDashboard {
  channel: repo.ChannelRecord;
  role: repo.ChannelAdminRole;
  owner: { name: string; handle: string } | null;
  payload: DashboardPayload;
}

/**
 * The dashboard of a channel someone else connected, for a contributor (a
 * Telegram admin of it). Streaks and goals follow the owner's schedule, so the
 * numbers match what the owner sees. Null when they don't help run it.
 */
export function loadContributedDashboard(user: repo.UserRecord, channelId: string, now = new Date(), year: number | null = null): ContributedDashboard | null {
  const entry = repo.listContributedChannels(user.id).find((h) => h.channel.id === channelId);
  if (!entry) return null;
  const owner = entry.channel.userId ? repo.getUser(entry.channel.userId) : null;
  const schedule = owner?.settings ?? user.settings;
  const posts = withForwardLinks(repo.listPostsForChannel(entry.channel.id));
  const milestones = buildMilestones({ timeZone: schedule.timeZone, channels: [entry.channel], liveStreams: repo.listLiveStreams([entry.channel.id]), changes: repo.listChannelChanges([entry.channel.id]) });
  const dashboard = buildDashboard({ posts, channels: [entry.channel], schedule, now, year, medalSettings: medalSettings(), milestones });
  const { userId: _u, addedByExternalUser: _a, ...channel } = entry.channel;
  return {
    channel: entry.channel,
    role: entry.role,
    owner: entry.owner,
    payload: {
      user: { name: user.name, telegramLinked: !!user.telegramUserId },
      mode: telegramMode(),
      channels: [channel],
      capabilities: capabilitiesFor('telegram'),
      dashboard,
      settings: schedule,
      hasSimulatedData: entry.channel.source !== 'live' || posts.some((p) => p.source === 'simulated'),
    },
  };
}
