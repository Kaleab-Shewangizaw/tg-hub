import Link from 'next/link';
import { formatShortDate, type DashboardModel, type GridCell, type ProviderCapabilities } from '@emberly/core';
import { ActivityGrid } from './ActivityGrid';
import { activitySummary, RecentPosts } from './Dashboard';
import { IconCheck, IconFlame, IconHeart, IconLeaf, IconPause, IconTelegram } from './icons';
import { YearList } from './YearList';

/**
 * The signed-in Overview, "today first": what to do today, how this week is
 * going, the year at a glance, then recent posts beside what's new.
 */
export function TodayDashboard({
  model,
  capabilities,
  basePath,
  telegramUrl,
  channelTitle,
  feed,
}: {
  model: DashboardModel;
  capabilities: ProviderCapabilities;
  basePath: string;
  /** A t.me link to post from, when the channel is public. */
  telegramUrl: string | null;
  channelTitle: string | null;
  feed: React.ReactNode;
}) {
  const week = model.grid.weeks.find((w) => w.some((c) => c.isToday)) ?? null;
  return (
    <div className="today-dash">
      <TodayCard model={model} telegramUrl={telegramUrl} channelTitle={channelTitle} />
      {week ? <WeekStrip week={week} unit={model.progress.unit} /> : null}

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

      <div className="today-split">
        <RecentPosts posts={model.recentPosts} capabilities={capabilities} />
        {feed}
      </div>
    </div>
  );
}

function TodayCard({ model, telegramUrl, channelTitle }: { model: DashboardModel; telegramUrl: string | null; channelTitle: string | null }) {
  const p = model.progress;
  const s = model.streaks;
  const t = model.totals;
  const calm = p.state === 'rest' || p.state === 'paused';
  const done = p.state === 'met';
  const streakUnit = s.unit === 'week' ? (s.current === 1 ? 'week' : 'weeks') : s.current === 1 ? 'day' : 'days';
  const when = p.unit === 'week' ? (p.daysLeft === 1 ? 'Last day of the week' : `${p.daysLeft} days left this week`) : 'Today';

  return (
    <section className={`today-card is-${p.state}`} aria-labelledby="today-h">
      <div className="today-goal">
        {calm ? (
          <span className="today-ring is-calm" aria-hidden>
            {p.state === 'paused' ? <IconPause size={26} /> : <IconLeaf size={26} />}
          </span>
        ) : (
          <Ring value={p.posted} max={p.target} done={done} />
        )}
        <div className="today-goal-text">
          <p id="today-h" className="today-when">
            {when}
          </p>
          <p className="today-headline">{p.headline}</p>
          <p className="today-sub">
            {calm
              ? p.nextScheduledDay
                ? `Next goal day: ${formatShortDate(p.nextScheduledDay)}`
                : 'Enjoy the quiet.'
              : done
                ? 'Goal met. Anything more is a bonus.'
                : `${p.remaining} more ${p.remaining === 1 ? 'post' : 'posts'} to go · goal: ${model.goalLabel.toLowerCase()}`}
          </p>
          <div className="today-actions">
            {telegramUrl && !calm && !done ? (
              <a href={telegramUrl} target="_blank" rel="noopener noreferrer" className="btn btn-accent btn-sm">
                <IconTelegram size={15} /> Post in {channelTitle ?? 'Telegram'}
              </a>
            ) : null}
            <Link href="/dashboard/settings" className="btn btn-ghost btn-sm">
              Change goal
            </Link>
          </div>
        </div>
      </div>

      <dl className="today-stats">
        <div className={s.current > 0 ? 'is-hot' : undefined}>
          <dt>
            <IconFlame size={14} /> Streak
          </dt>
          <dd>
            <span className="today-num">{s.current}</span> {streakUnit}
          </dd>
          <dd className="faint small">Best {s.best}</dd>
        </div>
        <div>
          <dt>
            <IconHeart size={14} /> Reactions
          </dt>
          <dd>
            <span className="today-num">{t.postsWithReactions > 0 ? compact(t.reactions) : '—'}</span>
          </dd>
          <dd className="faint small">{t.postsWithReactions > 0 ? `About ${Math.round(t.reactions / t.postsWithReactions)} per post` : 'None yet'}</dd>
        </div>
      </dl>
    </section>
  );
}

/** A progress ring: posts so far out of the goal. */
function Ring({ value, max, done }: { value: number; max: number; done: boolean }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const frac = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <span className={`today-ring ${done ? 'is-done' : ''}`} role="img" aria-label={`${value} of ${max} posts`}>
      <svg viewBox="0 0 72 72" width="72" height="72" aria-hidden>
        <circle cx="36" cy="36" r={r} className="today-ring-track" />
        <circle cx="36" cy="36" r={r} className="today-ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} transform="rotate(-90 36 36)" />
      </svg>
      <span className="today-ring-label">{done ? <IconCheck size={24} /> : `${value}/${max}`}</span>
    </span>
  );
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** This week, one square per day: how much was posted, goal days met, today outlined. */
function WeekStrip({ week, unit }: { week: GridCell[]; unit: 'day' | 'week' }) {
  const posted = week.reduce((n, c) => n + c.count, 0);
  return (
    <section className="panel today-week" aria-labelledby="week-h">
      <div className="panel-head">
        <h2 id="week-h" className="panel-title">
          This week
        </h2>
        <p className="panel-sub">
          {posted} {posted === 1 ? 'post' : 'posts'}
        </p>
      </div>
      <ol className="week-days">
        {week.map((c) => {
          const day = WEEKDAY[new Date(`${c.date}T12:00:00Z`).getUTCDay()]!;
          const label = `${day} ${formatShortDate(c.date)}: ${c.state === 'future' ? 'coming up' : `${c.count} ${c.count === 1 ? 'post' : 'posts'}`}${c.state === 'rest' ? ', rest day' : c.state === 'paused' ? ', on a break' : ''}${unit === 'day' && c.goalMet ? ', goal met' : ''}`;
          return (
            <li key={c.date} className={`week-day ${c.isToday ? 'is-today' : ''}`} aria-label={label} title={label}>
              <span className="week-name">{day}</span>
              <span className={`week-sq lv${c.state === 'future' ? 'x' : c.level}`} data-state={c.state}>
                {c.count > 0 ? c.count : ''}
              </span>
              <span className="week-mark" aria-hidden>
                {unit === 'day' && c.goalMet ? '•' : ''}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function compact(n: number) {
  return n >= 10_000 ? `${(n / 1000).toFixed(0)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}
