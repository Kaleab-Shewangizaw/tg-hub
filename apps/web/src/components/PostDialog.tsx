'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { formatLongDate, type DataSource, type MetricValue, type PostKind, type PostMedalRule, type ReactionCount } from '@emberly/core';
import { IconEye, IconForward, IconTelegram, IconX } from './icons';
import { ago, kindLabel } from './postFormat';

/** What the post dialog shows. Built from a dashboard Post or a DayPost. */
export interface PostDetails {
  kind: PostKind;
  preview: string | null;
  url: string | null;
  source: DataSource;
  publishedAt: string;
  edited: boolean;
  reactions: number | null;
  breakdown: ReactionCount[];
  reactionsAt: string | null;
  views: MetricValue | null;
  forwards: MetricValue | null;
  /** The creator's local date and HH:MM, when known; otherwise the viewer's clock is used. */
  localDate?: string;
  localTime?: string;
}

const SOURCE_LABEL: Partial<Record<DataSource, string>> = {
  import: 'Imported',
  simulated: 'Simulated',
  demo: 'Sample',
};

/**
 * A post row that opens a dialog with the post's details: its text, when it
 * went out, and its reactions broken down by emoji. "Open in Telegram" lives
 * inside the dialog instead of being the row's only action.
 */
export function PostButton({ post, medals = [], className, children }: { post: PostDetails; medals?: PostMedalRule[]; className: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-haspopup="dialog">
        {children}
      </button>
      {open ? <PostDialog post={post} medals={medals} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PostDialog({ post, medals, onClose }: { post: PostDetails; medals: PostMedalRule[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // The moment the dialog opened, for "updated 5m ago" and "still fresh" checks.
  const [now] = useState(() => Date.now());

  useEffect(() => {
    const el = ref.current;
    // No cleanup: closing here would fire `close` after Strict Mode's remount
    // and shut the dialog straight away. Unmounting removes it from the DOM anyway.
    if (el && !el.open) el.showModal();
  }, []);

  const when =
    post.localDate && post.localTime
      ? `${formatLongDate(post.localDate)} at ${post.localTime}`
      : new Date(post.publishedAt).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  const kind = kindLabel(post.kind);
  const source = SOURCE_LABEL[post.source];

  return (
    <dialog
      ref={ref}
      className="pd"
      aria-labelledby={titleId}
      onClose={onClose}
      // Clicks on the backdrop land on the <dialog> itself; clicks inside land on .pd-body.
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="pd-body">
        <header className="pd-head">
          <div className="pd-head-text">
            <p className="pd-kicker">
              {kind}
              {source ? <span className="chip">{source}</span> : null}
              {post.edited ? <span className="faint">· edited</span> : null}
            </p>
            <h2 id={titleId} className="pd-title">
              {when}
            </h2>
          </div>
          <button type="button" className="pd-close" aria-label="Close" onClick={() => ref.current?.close()}>
            <IconX size={18} />
          </button>
        </header>

        <p className={`pd-text ${post.preview ? '' : 'is-empty'}`}>{post.preview ?? `${kind} without a caption`}</p>

        <Reactions post={post} now={now} />

        {post.views || post.forwards ? (
          <section className="pd-stats" aria-label="Views and forwards">
            {post.views ? (
              <div className="pd-stat">
                <IconEye size={15} />
                <span className="pd-stat-num">{post.views.value.toLocaleString('en-US')}</span>
                <span className="faint small">views</span>
              </div>
            ) : null}
            {post.forwards ? (
              <div className="pd-stat">
                <IconForward size={15} />
                <span className="pd-stat-num">{post.forwards.value.toLocaleString('en-US')}</span>
                <span className="faint small">forwards</span>
              </div>
            ) : null}
            <span className="pd-stats-when faint small">as of {ago((post.views ?? post.forwards)!.observedAt, now)}</span>
          </section>
        ) : null}

        <MedalProgress post={post} medals={medals} />

        <footer className="pd-foot">
          {post.url ? (
            <a className="btn btn-accent" href={post.url} target="_blank" rel="noreferrer">
              <IconTelegram size={16} /> Open in Telegram
            </a>
          ) : (
            <p className="faint small">This post is in a private channel, so there’s no public link to it.</p>
          )}
        </footer>
      </div>
    </dialog>
  );
}

function Reactions({ post, now }: { post: PostDetails; now: number }) {
  const total = post.reactions ?? 0;

  if (!total) {
    const fresh = post.source === 'live' && now - Date.parse(post.publishedAt) < 3_600_000;
    return (
      <section className="pd-reacts" aria-label="Reactions">
        <h3 className="pd-label">Reactions</h3>
        <p className="day-empty">
          {fresh ? 'None yet. Telegram usually reports reactions within a few minutes.' : post.reactions === 0 ? 'This post has no reactions.' : 'No reactions recorded for this post.'}
        </p>
      </section>
    );
  }

  const top = post.breakdown[0]?.count ?? total;
  return (
    <section className="pd-reacts" aria-label="Reactions">
      <div className="pd-total">
        <h3 className="pd-label">Reactions</h3>
        <p>
          <span className="pd-total-num">{total.toLocaleString('en-US')}</span>
          {post.breakdown.length > 1 ? <span className="faint small">{post.breakdown.length} kinds</span> : null}
        </p>
      </div>

      {post.breakdown.length > 0 ? (
        <ul className="pd-bars">
          {post.breakdown.map((r) => {
            const isEmoji = [...r.label].length <= 3;
            return (
              <li key={r.label} className="pd-bar">
                <span className={`pd-emoji ${isEmoji ? '' : 'is-text'}`} title={r.label}>
                  {r.label}
                </span>
                <span className="pd-track" aria-hidden>
                  <span className="pd-fill" style={{ width: `${Math.max(3, (r.count / top) * 100)}%` }} />
                </span>
                <span className="pd-count">
                  {r.count.toLocaleString('en-US')}
                  <span className="faint"> · {Math.round((r.count / total) * 100)}%</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      {post.reactionsAt ? <p className="pd-meta faint small">Updated {ago(post.reactionsAt, now)}</p> : null}
    </section>
  );
}

/** How far this post is toward each single-post medal (Crowd Pleaser, Spotlight, Word of Mouth). */
function MedalProgress({ post, medals }: { post: PostDetails; medals: PostMedalRule[] }) {
  const value = (m: PostMedalRule) => (m.metric === 'reactions' ? post.reactions : m.metric === 'views' ? post.views?.value : post.forwards?.value) ?? null;
  const rows = medals.filter((m) => (value(m) ?? 0) > 0);
  if (rows.length === 0) return null;
  return (
    <section className="pd-medals" aria-label="Medal progress">
      <h3 className="pd-label">Medals</h3>
      <ul>
        {rows.map((m) => {
          const v = value(m)!;
          const tier = m.tiers.filter((t) => v >= t).length;
          const next = m.tiers[tier];
          const prev = tier > 0 ? m.tiers[tier - 1]! : 0;
          const pct = next == null ? 100 : Math.round(((v - prev) / (next - prev)) * 100);
          return (
            <li key={m.id}>
              <span className="pd-medal-name">
                {m.name}
                {tier > 0 ? <span className="chip chip-mint">{tier > 1 ? `×${tier}` : 'Earned'}</span> : null}
              </span>
              <span className="faint small">{next == null ? 'Top tier reached' : `${(next - v).toLocaleString('en-US')} more ${m.metric} for ${tier > 0 ? `×${tier + 1}` : 'the medal'}`}</span>
              <span className="pd-medal-meter" aria-hidden>
                <span style={{ width: `${Math.max(2, pct)}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
