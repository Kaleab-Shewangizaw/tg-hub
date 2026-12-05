'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { formatLongDate, WEEKDAY_SHORT, type ActivityGrid as Grid, type ActivityOverview as Overview, type DayMilestone, type DayPost, type GridCell, type PeriodStatus } from '@emberly/core';
import { ActivityOverview } from './ActivityOverview';
import { channelPath, postPath } from './channelPath';
import { IconEye, IconHeart } from './icons';
import { hasPicture, kindLabel } from './postFormat';
import { PostThumb } from './PostThumb';
import { MilestoneArt } from './MilestoneArt';

/**
 * Activity grid. Rows are weekdays, columns are weeks (newest right).
 *
 * Hovering a day shows a small tooltip ("3 posts on November 12"), like a
 * contribution graph. Clicking a day (or moving with the arrow keys) opens
 * what happened that day underneath: posts per channel, and milestones
 * (joined Tally, connected a channel, created one on Telegram). ARIA grid with a roving tab stop: Tab enters
 * once, arrows move, Home jumps to the first week, End back to today.
 */

interface Props {
  grid: Grid;
  dayPosts: Record<string, DayPost[]>;
  weekGoals: Record<string, { status: PeriodStatus; posted: number; target: number }> | null;
  today: string;
  /** The mix of posts, drawn right under the grid like GitHub's activity overview. */
  overview?: Overview;
  /** Channels the posts belong to, so a day can say "3 posts in Field Notes". */
  channels?: GridChannel[];
  /** Milestones by local date. */
  milestones?: Record<string, DayMilestone[]>;
}

export interface GridChannel {
  id: string;
  title: string;
  handle: string | null;
  photoUrl: string | null;
}

const dayName = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });

function tipText(cell: GridCell, milestones: DayMilestone[], channel: (id: string | null) => GridChannel | null): string {
  const on = dayName(cell.date, { month: 'long', day: 'numeric' });
  const marks = milestones.map((m) => milestoneTitle(m, channel(m.channelId))).join(' · ');
  return marks ? `${baseTip(cell, on)} · ${marks}` : baseTip(cell, on);
}

function baseTip(cell: GridCell, on: string): string {
  if (cell.state === 'untracked') return `Not tracked yet on ${on}`;
  if (cell.count > 0) return `${cell.count} post${cell.count === 1 ? '' : 's'} on ${on}${cell.goalMet ? ' · goal met' : ''}`;
  if (cell.state === 'paused') return `On a break on ${on}`;
  if (cell.state === 'rest') return `Rest day on ${on}`;
  return `No posts on ${on}`;
}

/** Today's cell, or for a past year its last day. */
function initialPosition(grid: Grid, today: string): { r: number; c: number } {
  const cols = grid.weeks.length;
  for (let c = cols - 1; c >= 0; c--) {
    const r = grid.weeks[c]!.findIndex((cell) => cell.date === today);
    if (r >= 0) return { r, c };
  }
  for (let c = cols - 1; c >= 0; c--) {
    for (let r = 6; r >= 0; r--) if (grid.weeks[c]![r]!.state !== 'future') return { r, c };
  }
  return { r: 0, c: cols - 1 };
}

export function ActivityGrid({ grid, dayPosts, weekGoals, today, overview, channels = [], milestones = {} }: Props) {
  const cols = grid.weeks.length;
  const byId = new Map(channels.map((c) => [c.id, c]));
  const channel = (id: string | null) => (id ? (byId.get(id) ?? null) : null);
  const initial = initialPosition(grid, today);

  const [pos, setPos] = useState(initial);
  const [tip, setTip] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const cellRefs = useRef(new Map<string, HTMLDivElement>());

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);

  const showTip = (el: HTMLElement, cell: GridCell) => {
    const box = root.current?.getBoundingClientRect();
    if (!box) return;
    const r = el.getBoundingClientRect();
    const below = r.top - box.top < 40;
    const x = Math.min(Math.max(r.left + r.width / 2 - box.left, 90), box.width - 90);
    setTip({ text: tipText(cell, milestones[cell.date] ?? [], channel), x, y: below ? r.bottom - box.top + 8 : r.top - box.top - 8, below });
  };

  const selected = grid.weeks[pos.c]![pos.r]!;

  const move = (dr: number, dc: number, to?: { r: number; c: number }) => {
    let r = Math.max(0, Math.min(6, to?.r ?? pos.r + dr));
    let c = Math.max(0, Math.min(cols - 1, to?.c ?? pos.c + dc));
    while (c >= 0 && grid.weeks[c]![r]!.state === 'future') {
      if (r > 0 && dc === 0) r -= 1;
      else c -= 1;
    }
    if (c < 0) return;
    setPos({ r, c });
    const el = cellRefs.current.get(`${r}:${c}`);
    el?.focus();
    if (el) showTip(el, grid.weeks[c]![r]!);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const keys: Record<string, () => void> = {
      ArrowLeft: () => move(0, -1),
      ArrowRight: () => move(0, 1),
      ArrowUp: () => move(-1, 0),
      ArrowDown: () => move(1, 0),
      Home: () => move(0, 0, { r: pos.r, c: 0 }),
      End: () => move(0, 0, initial),
    };
    const fn = keys[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };

  return (
    <div className="ag" ref={root}>
      <div className="ag-scroll" ref={scroller} onScroll={() => setTip(null)}>
        <div className="ag-frame" style={{ ['--cols' as string]: cols }}>
          <div className="ag-months" aria-hidden>
            {grid.months.map((m) => (
              <span key={`${m.column}-${m.label}`} style={{ gridColumn: m.column + 1 }}>
                {m.label}
              </span>
            ))}
          </div>
          <div className="ag-days" aria-hidden>
            {grid.rowWeekdays.map((wd, i) => (
              <span key={wd}>{i % 2 === 0 ? WEEKDAY_SHORT[wd] : ''}</span>
            ))}
          </div>
          <div
            className="ag-grid"
            role="grid"
            aria-label={`Posting activity from ${formatLongDate(grid.range.start)} to ${formatLongDate(grid.year ? grid.range.end : today)}. Use arrow keys to move between days.`}
            aria-readonly
            onKeyDown={onKeyDown}
            onMouseLeave={() => setTip(null)}
            onBlur={() => setTip(null)}
          >
            {Array.from({ length: 7 }, (_, r) => (
              <div role="row" className="ag-row" key={r}>
                {grid.weeks.map((week, c) => {
                  const cell = week[r]!;
                  if (cell.state === 'future') return <div role="gridcell" key={c} className={`ag-cell ${cell.outside ? 'is-outside' : 'is-future'}`} aria-hidden />;
                  const isSel = r === pos.r && c === pos.c;
                  return (
                    <div
                      role="gridcell"
                      key={c}
                      ref={(el) => {
                        if (el) cellRefs.current.set(`${r}:${c}`, el);
                      }}
                      tabIndex={isSel ? 0 : -1}
                      aria-label={cell.label}
                      aria-selected={isSel}
                      data-state={cell.state}
                      data-goal={cell.goalMet ? 'met' : undefined}
                      data-today={cell.isToday || undefined}
                      data-milestone={milestones[cell.date]?.length ? '' : undefined}
                      className={`ag-cell lv${cell.level}`}
                      onClick={() => setPos({ r, c })}
                      onMouseEnter={(e) => showTip(e.currentTarget, cell)}
                    />
                  );
                })}
              </div>
            ))}
          </div>
          {weekGoals ? (
            <div className="ag-weeks" aria-hidden>
              {grid.weeks.map((week, c) => (
                <span key={c} className={`ag-wk is-${weekGoals[week[0]!.date]?.status ?? 'none'}`} />
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {tip ? (
        <div className={`ag-tip ${tip.below ? 'is-below' : ''}`} style={{ left: tip.x, top: tip.y }} aria-hidden>
          {tip.text}
        </div>
      ) : null}

      <div className="ag-legend-row">
        <p className="ag-hint">Click a day to see what happened</p>
        <div className="ag-legend" aria-label={`Legend: no posts, ${grid.buckets.map((b) => b.label).join(', ')}. Outlined squares are rest days, striped are breaks.`}>
          <span>Less</span>
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={`ag-cell lv${l}`} aria-hidden title={l === 0 ? 'No posts' : grid.buckets[l - 1]?.label} />
          ))}
          <span>More</span>
          <span className="ag-legend-sep" />
          <span className="ag-cell" data-state="rest" aria-hidden /> <span>Rest</span>
          <span className="ag-cell" data-state="paused" aria-hidden /> <span>Break</span>
        </div>
      </div>

      {overview ? (
        <div className="ov-inline">
          <h3 className="ov-title">Activity overview</h3>
          <ActivityOverview overview={overview} />
        </div>
      ) : null}

      <DayDetail cell={selected} posts={dayPosts[selected.date] ?? []} milestones={milestones[selected.date] ?? []} channel={channel} />
    </div>
  );
}

/** "45 min", "1 h 20 min". */
function duration(sec: number): string {
  const min = Math.max(1, Math.round(sec / 60));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}

function milestoneTitle(m: DayMilestone, c: GridChannel | null): string {
  const name = c?.title ?? 'a channel';
  if (m.kind === 'joined') return 'Joined Tally';
  if (m.kind === 'connected') return `Connected ${name} to Tally`;
  if (m.kind === 'created') return `Created ${name} on Telegram`;
  if (m.kind === 'photo') return m.removed ? `Removed the photo of ${name}` : `New photo for ${name}`;
  if (m.kind === 'renamed') return m.from ? `Renamed “${m.from}” to “${m.title ?? name}”` : `Renamed ${m.title && m.title !== name ? name : 'the channel'} to “${m.title ?? name}”`;
  return `Went live on ${name}${m.durationSec ? ` for ${duration(m.durationSec)}` : ''}`;
}

const MILESTONE_TEXT: Record<DayMilestone['kind'], string> = {
  joined: 'The first day on Tally. Every square from here on is part of the story.',
  connected: 'Tally started following this channel, and every post since counts here.',
  created: 'The channel’s very first day on Telegram.',
  live: 'A live stream on Telegram, with the channel watching in real time.',
  photo: 'A new face for the channel on Telegram.',
  renamed: 'The channel took a new name on Telegram.',
};

/** What a day's milestone says under its title: a rename says what the channel was called before, when Tally knows. */
function milestoneText(m: DayMilestone): string {
  if (m.kind === 'renamed' && m.from) return `It was called “${m.from}” before.`;
  if (m.kind === 'photo' && m.removed) return 'The channel went without a picture on Telegram.';
  return MILESTONE_TEXT[m.kind];
}

/** A milestone's headline, with the channel's name linking to its page. */
function MilestoneHead({ m, c }: { m: DayMilestone; c: GridChannel | null }) {
  const link = c ? <Link href={channelPath(c)}>{c.title}</Link> : 'a channel';
  switch (m.kind) {
    case 'joined':
      return <>Joined Tally</>;
    case 'connected':
      return <>Connected {link} to Tally</>;
    case 'created':
      return <>Created {link} on Telegram</>;
    case 'photo':
      return m.removed ? <>Removed the photo of {link}</> : <>New photo for {link}</>;
    case 'renamed':
      // Today's name links to the channel; the one it took that day is quoted.
      return m.title && m.title !== c?.title ? (
        <>
          Renamed {link} to “{m.title}”
        </>
      ) : (
        <>Renamed {link}</>
      );
    case 'live':
      return (
        <>
          Went live on {link}
          {m.durationSec ? ` for ${duration(m.durationSec)}` : ''}
        </>
      );
  }
}

function DayDetail({ cell, posts, milestones, channel }: { cell: GridCell; posts: DayPost[]; milestones: DayMilestone[]; channel: (id: string | null) => GridChannel | null }) {
  const title = dayName(cell.date, { weekday: 'long', month: 'long', day: 'numeric' });
  const empty =
    cell.state === 'untracked'
      ? 'This was before tracking started.'
      : cell.state === 'paused'
        ? 'A planned break. It doesn’t count against the streak.'
        : cell.state === 'rest'
          ? 'A rest day. Nothing was expected.'
          : cell.isToday
            ? 'Nothing posted yet today.'
            : 'No posts this day.';

  // Posts that day, in order, each opening its own page.
  const sorted = [...posts].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  const manyChannels = new Set(posts.map((p) => p.channelId)).size > 1;

  return (
    <section className="day" aria-live="polite" aria-label={`What happened on ${title}`}>
      <header className="day-head">
        <h3>
          {title}
          {cell.isToday ? <span className="chip">Today</span> : null}
        </h3>
        <span className="faint small">
          {posts.length > 0 ? `${posts.length} post${posts.length === 1 ? '' : 's'}` : ''}
          {cell.goalMet ? ' · goal met' : ''}
        </span>
      </header>

      {milestones.length > 0 ? (
        <ul className="ms-list">
          {milestones.map((m, i) => {
            const c = channel(m.channelId);
            return (
              <li key={`${m.kind}:${m.channelId ?? ''}:${i}`} className={`ms is-${m.kind}`}>
                <MilestoneArt
                  kind={m.kind}
                  photoUrl={c?.photoUrl ?? null}
                  removed={!!m.removed}
                  // The new picture, read live from Telegram when the channel is public there; never stored.
                  pictureUrl={m.kind === 'photo' && m.messageId && m.channelId && c?.handle ? `/api/feed/media/${m.channelId}/${m.messageId}?small=1` : null}
                />
                <span className="ms-text">
                  <b>
                    <MilestoneHead m={m} c={c} />
                  </b>
                  <span className="small muted">{milestoneText(m)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {sorted.length === 0 ? (
        milestones.length > 0 ? null : <p className="day-empty">{empty}</p>
      ) : (
        <ol className="day-posts">
          {sorted.map((p) => {
            const c = channel(p.channelId);
            return (
              <li key={p.id}>
                <Link href={postPath(c ?? { id: p.channelId, handle: null }, p.externalId)} className={`day-post ${hasPicture(p.kind) ? 'has-thumb' : ''}`}>
                  <span className="day-time">{p.time}</span>
                  <span className="day-text">
                    <span className={`day-preview ${p.preview ? '' : 'is-kind'}`}>{p.preview ?? kindLabel(p.kind, p.mediaCount)}</span>
                    <span className="day-meta faint small">
                      {manyChannels && c ? <span className="day-meta-ch">{c.title}</span> : null}
                      {p.reactions ? (
                        <span>
                          <IconHeart size={11} /> {p.reactions.toLocaleString('en-US')}
                        </span>
                      ) : null}
                      {p.views ? (
                        <span>
                          <IconEye size={11} /> {p.views.value.toLocaleString('en-US')}
                        </span>
                      ) : null}
                    </span>
                  </span>
                  {hasPicture(p.kind) ? <PostThumb channelId={p.channelId} externalId={p.externalId} kind={p.kind} mediaCount={p.mediaCount} /> : null}
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
