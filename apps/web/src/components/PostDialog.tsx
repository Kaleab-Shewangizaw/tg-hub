'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CROWD_PLEASER_TIERS, formatLongDate, type DataSource, type MetricValue, type PostKind, type ReactionCount } from '@emberly/core';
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
export function PostButton({ post, className, children }: { post: PostDetails; className: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-haspopup="dialog">
        {children}
      </button>
      {open ? <PostDialog post={post} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PostDialog({ post, onClose }: { post: PostDetails; onClose: () => void }) {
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
  const tier = CROWD_PLEASER_TIERS.filter((t) => total >= t).length;
  const next = CROWD_PLEASER_TIERS[tier];
  const medal =
    next == null
      ? 'Crowd Pleaser ×4 earned. That’s the top tier.'
      : tier === 0
        ? `${next - total} more for Crowd Pleaser`
        : `Crowd Pleaser${tier > 1 ? ` ×${tier}` : ''} earned · ${next - total} more for ×${tier + 1}`;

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

      <p className="pd-meta faint small">
        {medal}
        {post.reactionsAt ? <> · updated {ago(post.reactionsAt, now)}</> : null}
      </p>
    </section>
  );
}
