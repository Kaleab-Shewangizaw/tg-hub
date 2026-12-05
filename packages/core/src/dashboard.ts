import { describeCadence, progressDetail, progressHeadline, streakMessage } from './copy';
import { localDate, zonedParts, type Instant } from './dates';
import { buildActivityGrid, type ActivityGrid } from './grid';
import { evaluateMedals, postMedalRules, type MedalAward, type MedalSettings, type PostMedalRule } from './medals';
import {
  computeStreaks,
  countPostsByDay,
  currentProgress,
  evaluatePeriods,
  periodUnit,
  trackingStartFor,
  type GoalProgress,
  type PeriodStatus,
  type StreakSummary,
} from './periods';
import type { ProviderCapabilities } from './provider';
import type { Channel, ForwardOrigin, ISODate, MetricValue, Post, ReactionCount, Schedule } from './types';
import type { SettingsInput } from './validation';

/**
 * Everything the dashboard needs, computed in one place so the web app,
 * the API (for mobile) and demo mode all show identical numbers.
 */
export interface DayPost {
  id: string;
  /** The channel it was posted in. */
  channelId: string;
  /** The platform's own id (Telegram message_id): for the post's page and its pictures. */
  externalId: string;
  /** Local time, HH:MM. */
  time: string;
  kind: Post['kind'];
  /** Items in the post when it's an album (2 or more); absent otherwise. */
  mediaCount?: number;
  preview: string | null;
  /** Reaction total, or null when none have been recorded. */
  reactions: number | null;
  /** Reaction counts per emoji, largest first (empty when unknown). */
  reactionBreakdown: ReactionCount[];
  /** When the platform last reported the reaction counts. */
  reactionsAt: string | null;
  /** Views and forwards, when a history fetch recorded them. */
  views: MetricValue | null;
  forwards: MetricValue | null;
  url: string | null;
  publishedAt: string;
  edited: boolean;
  source: Post['source'];
  /** Where the post was forwarded from, when it's a forward. */
  forwardedFrom: ForwardOrigin | null;
}

/**
 * Days worth marking on an activity grid, besides posting: when the person
 * joined Tally, when they connected a channel to Tally, when a channel was
 * created on Telegram, went live, or got a new photo or name. Keyed by local
 * date by whoever builds them.
 */
export interface DayMilestone {
  kind: 'joined' | 'connected' | 'created' | 'live' | 'photo' | 'renamed';
  /** The channel, for every kind but "joined". */
  channelId: string | null;
  /** For "live": how long the stream ran, once it ended. */
  durationSec?: number | null;
  /** For "renamed": the new name, and the one before it when Tally knows it. */
  title?: string | null;
  from?: string | null;
  /** For "photo": the photo was taken down, not replaced. */
  removed?: boolean;
  /** For "photo": the Telegram message that announced it, to show the new picture (read live, never stored). */
  messageId?: string | null;
}

/**
 * The mix of posts in the grid's range, like GitHub's activity overview:
 * posts written in the channel (text, media, polls) and posts forwarded from
 * elsewhere. Each post counts once; a forward counts only as a forward.
 */
export interface ActivityOverview {
  total: number;
  written: number;
  media: number;
  /** Polls and live streams together (they share an axis). */
  polls: number;
  /** How many of `polls` were live streams. */
  live: number;
  forwards: number;
}

const MEDIA_KINDS = new Set<Post['kind']>(['photo', 'video', 'audio', 'voice', 'document', 'sticker']);

/** `live`: live streams in the same range; they count with polls. */
export function activityOverview(posts: Pick<Post, 'kind' | 'forwardedFrom'>[], live = 0): ActivityOverview {
  const o: ActivityOverview = { total: posts.length + live, written: 0, media: 0, polls: live, live, forwards: 0 };
  for (const p of posts) {
    if (p.forwardedFrom) o.forwards += 1;
    else if (p.kind === 'poll') o.polls += 1;
    else if (MEDIA_KINDS.has(p.kind)) o.media += 1;
    else o.written += 1;
  }
  return o;
}

export interface DashboardModel {
  today: ISODate;
  trackingStart: ISODate;
  goalLabel: string;
  progress: GoalProgress & { headline: string; detail: string };
  streaks: Omit<StreakSummary, 'timeline'> & { message: string };
  grid: ActivityGrid;
  /** Years with tracked activity, newest first (always includes the current year). */
  years: number[];
  /** Weekly cadences: goal status per week, keyed by week start date. */
  weekGoals: Record<ISODate, { status: PeriodStatus; posted: number; target: number }> | null;
  medals: MedalAward[];
  /** Single-post medals (reactions, views, forwards), for a post's progress in the post dialog. */
  postMedals: PostMedalRule[];
  /** Posts per local day within the grid range, for the day detail panel. */
  dayPosts: Record<ISODate, DayPost[]>;
  /** Written vs forwarded posts (and media, polls) within the grid range. */
  overview: ActivityOverview;
  recentPosts: Post[];
  totals: { posts: number; postsWithReactions: number; reactions: number };
  /** Milestones by local date (joined, connected, created, went live, new photo, renamed), for the grid's day details. */
  milestones: Record<ISODate, DayMilestone[]>;
}

/** Milestones that count as contributions on the grid (connecting a channel doesn't). */
const CONTRIBUTING: ReadonlySet<DayMilestone['kind']> = new Set(['joined', 'created', 'live', 'photo', 'renamed']);

/** Contributions other than posts, per day: one for each milestone that counts. */
export function contributionsFrom(milestones: Record<ISODate, DayMilestone[]>): Map<ISODate, number> {
  const out = new Map<ISODate, number>();
  for (const [date, list] of Object.entries(milestones)) {
    const n = list.filter((m) => CONTRIBUTING.has(m.kind)).length;
    if (n > 0) out.set(date, n);
  }
  return out;
}

export function buildDashboard(input: {
  posts: Post[];
  channels: Pick<Channel, 'connectedAt'>[];
  schedule: Schedule;
  now: Instant;
  recentLimit?: number;
  /** When each star on the creator's channels was given, for the Starstruck medal. */
  stars?: string[];
  /** Calendar year for the grid; omitted or current year → rolling last 53 weeks. */
  year?: number | null;
  /** Admin overrides for medals. */
  medalSettings?: MedalSettings;
  /** Milestones by local date; all but connecting a channel count as contributions on the grid. */
  milestones?: Record<ISODate, DayMilestone[]>;
}): DashboardModel {
  const { posts, schedule } = input;
  const tz = schedule.timeZone;
  const today = localDate(input.now, tz);
  const connectedAt = input.channels.map((c) => c.connectedAt).sort()[0] ?? null;
  const trackingStart = trackingStartFor(connectedAt, posts, tz, today);
  const counts = countPostsByDay(posts, tz);

  const periods = evaluatePeriods({ schedule, counts, trackingStart, today });
  const streaks = computeStreaks(periods, periodUnit(schedule.cadence));
  const progress = currentProgress({ schedule, counts, today, trackingStart });
  const { timeline: _timeline, ...streakSummary } = streaks;

  const currentYear = Number(today.slice(0, 4));
  let firstYear = Number(trackingStart.slice(0, 4));
  const extra = contributionsFrom(input.milestones ?? {});
  for (const d of [...counts.keys(), ...extra.keys()]) if (d <= today) firstYear = Math.min(firstYear, Number(d.slice(0, 4)));
  const years = Array.from({ length: Math.max(1, currentYear - firstYear + 1) }, (_, i) => currentYear - i);
  const year = input.year != null && years.includes(input.year) && input.year !== currentYear ? input.year : null;

  const grid = buildActivityGrid({ counts, extra, schedule, today, trackingStart, year });
  const dayPosts: Record<ISODate, DayPost[]> = {};
  for (const p of posts) {
    const { date, minutes } = zonedParts(p.publishedAt, tz);
    if (date < grid.range.start || date > grid.range.end) continue;
    (dayPosts[date] ??= []).push({
      id: p.id,
      channelId: p.channelId,
      externalId: p.externalId,
      time: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
      kind: p.kind,
      ...(p.mediaCount ? { mediaCount: p.mediaCount } : {}),
      preview: p.textPreview,
      reactions: p.metrics.reactions?.value ?? null,
      reactionBreakdown: p.metrics.reactions?.breakdown ?? [],
      reactionsAt: p.metrics.reactions?.observedAt ?? null,
      views: p.metrics.views ?? null,
      forwards: p.metrics.forwards ?? null,
      url: p.url,
      publishedAt: p.publishedAt,
      edited: !!p.editedAt,
      source: p.source,
      forwardedFrom: p.forwardedFrom ?? null,
    });
  }
  // Each day's posts read top to bottom in the order they went out.
  for (const list of Object.values(dayPosts)) list.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));

  const withReactions = posts.filter((p) => p.metrics.reactions);
  return {
    today,
    trackingStart,
    goalLabel: describeCadence(schedule.cadence),
    progress: { ...progress, headline: progressHeadline(progress), detail: progressDetail(progress) },
    streaks: { ...streakSummary, message: streakMessage(streaks) },
    grid,
    years,
    milestones: input.milestones ?? {},
    weekGoals:
      schedule.cadence.kind === 'weekly'
        ? Object.fromEntries(periods.map((p) => [p.start, { status: p.status, posted: p.posted, target: p.target }]))
        : null,
    medals: evaluateMedals({ posts, timeZone: tz, stars: input.stars, settings: input.medalSettings }),
    postMedals: postMedalRules(input.medalSettings),
    dayPosts,
    overview: activityOverview(
      Object.values(dayPosts).flat(),
      Object.entries(input.milestones ?? {})
        .filter(([d]) => d >= grid.range.start && d <= grid.range.end && d <= today)
        .reduce((n, [, list]) => n + list.filter((m) => m.kind === 'live').length, 0),
    ),
    recentPosts: [...posts].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, input.recentLimit ?? 12),
    totals: {
      posts: posts.length,
      postsWithReactions: withReactions.length,
      reactions: withReactions.reduce((sum, p) => sum + (p.metrics.reactions?.value ?? 0), 0),
    },
  };
}

/** Response of GET /api/me/dashboard, shared by the web API and the mobile app. */
export interface DashboardResponse {
  user: { name: string; telegramLinked: boolean };
  mode: 'live' | 'development';
  channels: Channel[];
  capabilities: ProviderCapabilities;
  dashboard: DashboardModel;
  settings: SettingsInput;
  hasSimulatedData: boolean;
}
