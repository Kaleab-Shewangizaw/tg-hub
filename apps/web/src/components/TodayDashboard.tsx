import Link from 'next/link';
import { formatShortDate, type DashboardModel, type GridCell, type ProviderCapabilities } from '@emberly/core';
import { ActivityGrid } from './ActivityGrid';
import { activitySummary, RecentPosts } from './Dashboard';
import { IconCheck, IconFlame, IconLeaf, IconPause, IconTelegram } from './icons';
import { YearList } from './YearList';

/**
 * The dashboard's wide middle column: the year of activity (with day details
 * and the year switcher), then recent posts. Today's progress sits in the
 * left column (ProgressCard).
 */
export function CenterDashboard({ model, capabilities, basePath }: { model: DashboardModel; capabilities: ProviderCapabilities; basePath: string }) {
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
          <ActivityGrid key={model.grid.range.start} grid={model.grid} dayPosts={model.dayPosts} weekGoals={model.weekGoals} today={model.today} overview={model.overview} />
          <YearList years={model.years} active={model.grid.year} href={basePath} />
        </div>
      </section>
      <RecentPosts posts={model.recentPosts} capabilities={capabilities} />
    </div>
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
