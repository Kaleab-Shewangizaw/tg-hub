import type { DashboardModel, DayPost, ISODate, ReactionCount } from '@emberly/core';

/**
 * A channel's year in numbers, for the downloadable recap cards: posts and
 * posting days, the longest run of days in a row, reactions, the post people
 * reacted to most, and when the channel tends to post. Built from the same
 * dashboard the channel page shows, so the cards never disagree with it.
 */

export interface RecapCell {
  date: ISODate;
  posts: number;
  /** 0–4, the same levels as the page's grid. */
  level: number;
  /** Before tracking started, or after today. */
  state: 'tracked' | 'untracked' | 'future';
}

export interface RecapTopPost {
  date: ISODate;
  preview: string | null;
  kind: DayPost['kind'];
  reactions: number;
  breakdown: ReactionCount[];
  views: number | null;
}

export interface Recap {
  year: number;
  /** The year isn't over yet: "so far". */
  partial: boolean;
  posts: number;
  activeDays: number;
  /** Most days in a row with at least one post. */
  longestRun: number;
  /** The day with the most posts (the first such day on a tie). */
  bestDay: { date: ISODate; posts: number } | null;
  /** How many months had at least one post. */
  activeMonths: number;
  reactions: number;
  views: number | null;
  topPost: RecapTopPost | null;
  /** The reactions used most across the year, largest first. */
  topReactions: ReactionCount[];
  busiestMonth: { label: string; posts: number } | null;
  busiestWeekday: { label: string; posts: number } | null;
  /** Local hour (0–23) with the most posts. */
  peakHour: { hour: number; posts: number } | null;
  /** Posts per month, January first. */
  monthly: number[];
  /** Posts per weekday, Monday first. */
  weekdays: number[];
  /** Posts per local hour, midnight first. */
  hours: number[];
  /** Posts and reactions per channel this year, busiest first. */
  byChannel: { channelId: string; posts: number; reactions: number }[];
  /** Medals first earned this year. */
  medals: { name: string; mark: string }[];
  /** Week columns, Sunday or Monday first like the page's grid. */
  weeks: RecapCell[][];
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];

const DAY_MS = 86_400_000;
const toDate = (iso: ISODate) => new Date(`${iso}T00:00:00Z`);
const toIso = (d: Date): ISODate => d.toISOString().slice(0, 10) as ISODate;

/** The largest entry of a count map, or null when it's empty. */
function peak<K>(counts: Map<K, number>): [K, number] | null {
  let best: [K, number] | null = null;
  for (const [k, n] of counts) if (!best || n > best[1]) best = [k, n];
  return best;
}

/**
 * The recap for one calendar year. The dashboard must cover that year: the
 * rolling view does for the current year (53 weeks back always reaches
 * January), a ?year= view does for past years.
 */
export function buildRecap(d: DashboardModel, year: number): Recap {
  const prefix = `${year}-`;
  const days = Object.entries(d.dayPosts)
    .filter(([date]) => date.startsWith(prefix))
    .sort(([a], [b]) => a.localeCompare(b)) as [ISODate, DayPost[]][];
  const posts = days.flatMap(([, list]) => list);

  const perDay = new Map(days.map(([date, list]) => [date, list.length]));
  const months = new Map<number, number>();
  const weekdays = new Map<number, number>();
  const hours = new Map<number, number>();
  const emoji = new Map<string, number>();
  for (const [date, list] of days) {
    const month = Number(date.slice(5, 7)) - 1;
    const weekday = toDate(date).getUTCDay();
    months.set(month, (months.get(month) ?? 0) + list.length);
    weekdays.set(weekday, (weekdays.get(weekday) ?? 0) + list.length);
    for (const p of list) {
      const hour = Number(p.time.slice(0, 2));
      hours.set(hour, (hours.get(hour) ?? 0) + 1);
      for (const r of p.reactionBreakdown) emoji.set(r.label, (emoji.get(r.label) ?? 0) + r.count);
    }
  }

  let longestRun = 0;
  let run = 0;
  let prev: number | null = null;
  for (const [date] of days) {
    const t = toDate(date).getTime();
    run = prev != null && t - prev === DAY_MS ? run + 1 : 1;
    longestRun = Math.max(longestRun, run);
    prev = t;
  }

  let top: { date: ISODate; post: DayPost } | null = null;
  for (const [date, list] of days) {
    for (const p of list) if ((p.reactions ?? 0) > (top?.post.reactions ?? 0)) top = { date, post: p };
  }

  const withViews = posts.filter((p) => p.views);
  const month = peak(months);
  const weekday = peak(weekdays);
  const hour = peak(hours);

  return {
    year,
    partial: d.today < `${year}-12-31`,
    posts: posts.length,
    activeDays: days.length,
    longestRun,
    bestDay: days.reduce<{ date: ISODate; posts: number } | null>((best, [date, list]) => (list.length > (best?.posts ?? 0) ? { date, posts: list.length } : best), null),
    activeMonths: months.size,
    reactions: posts.reduce((n, p) => n + (p.reactions ?? 0), 0),
    views: withViews.length ? withViews.reduce((n, p) => n + p.views!.value, 0) : null,
    topPost: top
      ? {
          date: top.date,
          preview: top.post.preview,
          kind: top.post.kind,
          reactions: top.post.reactions!,
          breakdown: top.post.reactionBreakdown,
          views: top.post.views?.value ?? null,
        }
      : null,
    topReactions: [...emoji].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    busiestMonth: month ? { label: MONTHS[month[0]]!, posts: month[1] } : null,
    busiestWeekday: weekday ? { label: WEEKDAYS[weekday[0]]!, posts: weekday[1] } : null,
    peakHour: hour ? { hour: hour[0], posts: hour[1] } : null,
    byChannel: [...posts.reduce((m, p) => {
      const c = m.get(p.channelId) ?? { channelId: p.channelId, posts: 0, reactions: 0 };
      c.posts += 1;
      c.reactions += p.reactions ?? 0;
      return m.set(p.channelId, c);
    }, new Map<string, { channelId: string; posts: number; reactions: number }>()).values()].sort((a, b) => b.reactions - a.reactions || b.posts - a.posts),
    monthly: Array.from({ length: 12 }, (_, i) => months.get(i) ?? 0),
    weekdays: [1, 2, 3, 4, 5, 6, 0].map((i) => weekdays.get(i) ?? 0),
    hours: Array.from({ length: 24 }, (_, i) => hours.get(i) ?? 0),
    medals: d.medals.filter((m) => m.earned && m.earnedOn?.startsWith(prefix)).map((m) => ({ name: m.name, mark: m.mark })),
    weeks: yearWeeks(year, perDay, d),
  };
}

/** January to December in week columns, levelled with the page grid's buckets. */
function yearWeeks(year: number, perDay: Map<ISODate, number>, d: DashboardModel): RecapCell[][] {
  const weekStart = d.grid.rowWeekdays[0] ?? 0;
  const first = toDate(`${year}-01-01`);
  const start = new Date(first.getTime() - ((first.getUTCDay() - weekStart + 7) % 7) * DAY_MS);
  const end = toDate(`${year}-12-31`).getTime();
  const level = (n: number) => (n === 0 ? 0 : (d.grid.buckets.find((b) => n >= b.min && (b.max == null || n <= b.max))?.level ?? 4));

  const weeks: RecapCell[][] = [];
  for (let t = start.getTime(); t <= end; t += 7 * DAY_MS) {
    const col: RecapCell[] = [];
    for (let i = 0; i < 7; i++) {
      const date = toIso(new Date(t + i * DAY_MS));
      const posts = perDay.get(date) ?? 0;
      const outside = !date.startsWith(`${year}-`);
      col.push({
        date,
        posts,
        level: level(posts),
        state: outside || date > d.today ? 'future' : date < d.trackingStart && posts === 0 ? 'untracked' : 'tracked',
      });
    }
    weeks.push(col);
  }
  return weeks;
}

/** "9 PM", "12 AM". */
export function hourLabel(hour: number): string {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h} ${hour < 12 ? 'AM' : 'PM'}`;
}
