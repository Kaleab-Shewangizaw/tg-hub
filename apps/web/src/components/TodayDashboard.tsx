import Link from 'next/link';
import { formatShortDate, type DashboardModel, type GridCell } from '@emberly/core';
import { ActivityGrid } from './ActivityGrid';
import { ActivityOverview } from './ActivityOverview';
import { ChannelAvatar } from './ChannelAvatar';
import { channelPath } from './channelPath';
import { activitySummary } from './Dashboard';
import { ago } from './postFormat';
import { IconCheck, IconChevron, IconFlame, IconLeaf, IconPause, IconTelegram } from './icons';
import { YearList } from './YearList';

export interface ChannelActivityRow {
  id: string;
  title: string;
  handle: string | null;
  photoUrl: string | null;
  /** Posts in the last 30 days. */
  posts: number;
  lastPostAt: string | null;
}

/**
 * The dashboard's wide middle column: the year of activity (with day details
 * and the year switcher), then recent activity as one line per channel, each
 * opening the channel's page and its posts. Today's progress sits in the left
 * column (ProgressCard), the activity overview chart in the right.
 */
export function CenterDashboard({ model, basePath, channels }: { model: DashboardModel; basePath: string; channels: ChannelActivityRow[] }) {
  return (
    <div className="today-dash">
      <section className="panel" aria-labelledby="activity-title">
        <div className="panel-head">
          <h2 className="panel-title" id="activity-title">
            Activity
          </h2>
          <p className="panel-sub">{activitySummary(model)}</p>
        </div>
        <div className="ag-with-years">
          <ActivityGrid key={model.grid.range.start} grid={model.grid} dayPosts={model.dayPosts} weekGoals={model.weekGoals} today={model.today} />
          <YearList years={model.years} active={model.grid.year} href={basePath} />
        </div>
      </section>
      <RecentActivity channels={channels} />
    </div>
  );
}

/** Recent activity: how much each channel posted lately; a line opens the channel's page. */
function RecentActivity({ channels }: { channels: ChannelActivityRow[] }) {
  const rows = [...channels].sort((a, b) => b.posts - a.posts || (b.lastPostAt ?? '').localeCompare(a.lastPostAt ?? ''));
  return (
    <section className="panel" aria-labelledby="recent-h">
      <div className="panel-head">
        <h2 className="panel-title" id="recent-h">
          Recent activity
        </h2>
        <p className="panel-sub">Last 30 days</p>
      </div>
      <ul className="recent-channels">
        {rows.map((c) => (
          <li key={c.id}>
            <Link href={channelPath(c)} className="recent-channel">
              <ChannelAvatar src={c.photoUrl} title={c.title} size={32} />
              <span className="recent-channel-text">
                <span>
                  <b>
                    {c.posts.toLocaleString('en-US')} {c.posts === 1 ? 'post' : 'posts'}
                  </b>{' '}
                  in <span className="recent-channel-name">{c.title}</span>
                </span>
                <span className="faint small" suppressHydrationWarning>
                  {c.lastPostAt ? `Last post ${ago(c.lastPostAt)}` : 'No posts yet'}
                </span>
              </span>
              <IconChevron size={16} className="recent-channel-go" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Right column: the mix of posts (written, forwarded, media, polls) over the grid's range. */
export function OverviewCard({ model }: { model: DashboardModel }) {
  return (
    <section className="panel ov-card" aria-labelledby="ovc-h">
      <div className="ov-side-head">
        <h2 id="ovc-h">Activity overview</h2>
        <span className="faint small">{model.grid.year ?? 'Last year'}</span>
      </div>
      <ActivityOverview overview={model.overview} />
    </section>
  );
}

/**
 * Left column: today at a glance. A small goal ring, what's left, the streak,
 * and this week as seven little squares.
 */
export function ProgressCard({ model, telegramUrl, channelTitle }: { model: DashboardModel; telegramUrl: string | null; channelTitle: string | null }) {
  const p = model.progress;
  const s = model.streaks;
  const calm = p.state === 'rest' || p.state === 'paused';
  const done = p.state === 'met';
  const streakUnit = s.unit === 'week' ? (s.current === 1 ? 'week' : 'weeks') : s.current === 1 ? 'day' : 'days';
  const when = p.unit === 'week' ? (p.daysLeft === 1 ? 'Last day of the week' : `${p.daysLeft} days left this week`) : 'Today';
  const week = model.grid.weeks.find((w) => w.some((c) => c.isToday)) ?? null;

  return (
    <section className={`progress-card is-${p.state}`} aria-labelledby="progress-h">
      <div className="progress-top">
        {calm ? (
          <span className="today-ring is-calm" aria-hidden>
            {p.state === 'paused' ? <IconPause size={18} /> : <IconLeaf size={18} />}
          </span>
        ) : (
          <Ring value={p.posted} max={p.target} done={done} />
        )}
        <div className="progress-text">
          <p id="progress-h" className="today-when">
            {when}
          </p>
          <p className="progress-headline">{p.headline}</p>
        </div>
      </div>
      <p className="progress-sub">
        {calm
          ? p.nextScheduledDay
            ? `Next goal day: ${formatShortDate(p.nextScheduledDay)}`
            : 'Enjoy the quiet.'
          : done
            ? 'Goal met. Anything more is a bonus.'
            : `${p.remaining} more ${p.remaining === 1 ? 'post' : 'posts'} to go`}
      </p>
      <p className={`progress-streak ${s.current > 0 ? 'is-hot' : ''}`}>
        <IconFlame size={14} /> {s.current} {streakUnit} streak <span className="faint">· best {s.best}</span>
      </p>
      {week ? <WeekStrip week={week} unit={p.unit} /> : null}
      <div className="progress-actions">
        {telegramUrl && !calm && !done ? (
          <a href={telegramUrl} target="_blank" rel="noopener noreferrer" className="btn btn-accent btn-sm">
            <IconTelegram size={14} /> Post in {channelTitle ?? 'Telegram'}
          </a>
        ) : null}
        <Link href="/dashboard/settings" className="btn btn-ghost btn-sm" title="Change your goal">
          {model.goalLabel}
        </Link>
      </div>
    </section>
  );
}

/** A small progress ring: posts so far out of the goal. */
function Ring({ value, max, done }: { value: number; max: number; done: boolean }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  const frac = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <span className={`today-ring ${done ? 'is-done' : ''}`} role="img" aria-label={`${value} of ${max} posts`}>
      <svg viewBox="0 0 48 48" width="48" height="48" aria-hidden>
        <circle cx="24" cy="24" r={r} className="today-ring-track" />
        <circle cx="24" cy="24" r={r} className="today-ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} transform="rotate(-90 24 24)" />
      </svg>
      <span className="today-ring-label">{done ? <IconCheck size={18} /> : `${value}/${max}`}</span>
    </span>
  );
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** This week, one small square per day: how much was posted, goal days met, today outlined. */
function WeekStrip({ week, unit }: { week: GridCell[]; unit: 'day' | 'week' }) {
  const posted = week.reduce((n, c) => n + c.count, 0);
  return (
    <div className="progress-week" role="group" aria-label={`This week: ${posted} ${posted === 1 ? 'post' : 'posts'}`}>
      <p className="progress-week-head">
        <span>This week</span>
        <span className="faint">
          {posted} {posted === 1 ? 'post' : 'posts'}
        </span>
      </p>
      <ol className="week-days">
        {week.map((c) => {
          const day = WEEKDAY[new Date(`${c.date}T12:00:00Z`).getUTCDay()]!;
          const met = unit === 'day' && c.goalMet;
          const label = `${day} ${formatShortDate(c.date)}: ${c.state === 'future' ? 'coming up' : `${c.count} ${c.count === 1 ? 'post' : 'posts'}`}${c.state === 'rest' ? ', rest day' : c.state === 'paused' ? ', on a break' : ''}${met ? ', goal met' : ''}`;
          return (
            <li key={c.date} className={`week-day ${c.isToday ? 'is-today' : ''} ${met ? 'is-met' : ''}`} aria-label={label} title={label}>
              <span className={`week-sq lv${c.state === 'future' ? 'x' : c.level}`} data-state={c.state} />
              <span className="week-name">{day.slice(0, 1)}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
