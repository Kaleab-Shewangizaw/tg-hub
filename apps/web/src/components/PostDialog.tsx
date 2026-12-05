'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { formatLongDate, type DataSource, type ForwardOrigin, type MetricValue, type PostKind, type ReactionCount } from '@emberly/core';
import { IconEye, IconForward, IconHeart, IconTelegram, IconX } from './icons';
import { ForwardedFrom } from './ForwardedFrom';
import { ago, kindLabel } from './postFormat';
import { asEmoji, emojiSrc, ReactionEmoji } from './ReactionEmoji';

/** What the post dialog shows. Built from a dashboard Post or a DayPost. */
export interface PostDetails {
  kind: PostKind;
  /** Items in the post when it's an album. */
  mediaCount?: number;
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
  /** Where the post was forwarded from, when it's a forward. */
  forwardedFrom?: ForwardOrigin | null;
  /** The post's own page on Tally (the whole post and its pictures), when it has one. */
  path?: string | null;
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
  const kind = kindLabel(post.kind, post.mediaCount);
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

        {post.forwardedFrom ? <ForwardedFrom from={post.forwardedFrom} link className="pd-fwd" /> : null}

        <p className={`pd-text ${post.preview ? '' : 'is-empty'}`}>{post.preview ?? `${kind} without a caption`}</p>

        <Numbers post={post} />

        <Reactions post={post} now={now} />

        <footer className="pd-foot">
          {post.url ? null : <p className="faint small pd-foot-note">This post is in a private channel, so there’s no public link to it on Telegram.</p>}
          {post.path ? (
            // Closed first: a modal left open while the page changes stays in the top layer, so the
            // next page can't be clicked and the dialog comes back misplaced on returning.
            <Link className="btn btn-accent" href={post.path} onClick={() => ref.current?.close()}>
              See the post
            </Link>
          ) : null}
          {post.url ? (
            <a className={`btn ${post.path ? 'btn-ghost' : 'btn-accent'}`} href={post.url} target="_blank" rel="noreferrer">
              <IconTelegram size={16} /> Open in Telegram
            </a>
          ) : null}
        </footer>
      </div>
    </dialog>
  );
}

/** Reactions, views and forwards side by side, with a line on how the post landed. */
function Numbers({ post }: { post: PostDetails }) {
  const reactions = post.reactions ?? 0;
  const views = post.views?.value ?? null;
  const forwards = post.forwards?.value ?? null;
  const tiles = [
    { key: 'reactions', icon: <IconHeart size={15} />, value: post.reactions, label: 'Reactions' },
    { key: 'views', icon: <IconEye size={15} />, value: views, label: 'Views' },
    { key: 'forwards', icon: <IconForward size={15} />, value: forwards, label: 'Forwards' },
  ].filter((t) => t.value !== null);
  if (tiles.length === 0) return null;

  return (
    <section className="pd-numbers" aria-label="How the post did">
      <dl className="pd-tiles" style={{ gridTemplateColumns: `repeat(${tiles.length}, minmax(0, 1fr))` }}>
        {tiles.map((t) => (
          <div key={t.key} className={`pd-tile is-${t.key}`}>
            <dt>
              {t.icon} {t.label}
            </dt>
            <dd>{t.value!.toLocaleString('en-US')}</dd>
          </div>
        ))}
      </dl>
      <Insight reactions={reactions} views={views} forwards={forwards} top={post.breakdown[0] ?? null} />
    </section>
  );
}

/**
 * One plain sentence about how the post landed: "1 in 12 viewers reacted",
 * or without view counts, the favourite reaction ("👍 got half the reactions").
 */
function Insight({ reactions, views, forwards, top }: { reactions: number; views: number | null; forwards: number | null; top: ReactionCount | null }) {
  const parts: string[] = [];
  if (views && reactions > 0) {
    const every = Math.round(views / reactions);
    parts.push(every <= 1 ? 'Nearly every viewer reacted' : `1 in ${every.toLocaleString('en-US')} viewers reacted`);
  }
  if (views && forwards && forwards > 0) {
    const every = Math.round(views / forwards);
    parts.push(every <= 1 ? 'almost everyone shared it' : `1 in ${every.toLocaleString('en-US')} shared it`);
  }
  if (parts.length === 0 && top && reactions >= 5 && [...top.label].length <= 3) {
    const share = top.count / reactions;
    const of = share >= 0.95 ? 'nearly all' : share >= 0.45 && share <= 0.55 ? 'half' : `${Math.round(share * 100)}%`;
    parts.push(`${asEmoji(top.label)} got ${of} of the reactions`);
  }
  if (parts.length === 0) return null;
  const text = parts.join(' · ');
  return <p className="pd-insight">✨ {text.charAt(0).toUpperCase() + text.slice(1)}</p>;
}

/**
 * Emoji drifting up from the reactions when the dialog opens: the top three,
 * weighted by count. More reactions, more emoji (3 to 10), so one 🔥 stays modest.
 */
function Burst({ breakdown }: { breakdown: ReactionCount[] }) {
  const emoji = breakdown.filter((r) => emojiSrc(r.label) || [...r.label].length <= 3).slice(0, 3);
  if (emoji.length === 0) return null;
  const total = emoji.reduce((n, r) => n + r.count, 0);
  const size = Math.min(10, Math.max(3, Math.ceil(Math.log2(total + 1) * 2)));
  const pieces: string[] = [];
  for (const r of emoji) for (let i = 0; i < Math.max(1, Math.round((r.count / total) * size)); i++) pieces.push(r.label);
  return (
    <span className="pd-burst" aria-hidden>
      {pieces.slice(0, 10).map((e, i) => {
        const size = 18 + ((i * 7) % 4) * 3;
        return (
          <span
            key={i}
            style={{
              left: `${8 + ((i * 37) % 84)}%`,
              animationDelay: `${(i % 5) * 90 + Math.floor(i / 5) * 140}ms`,
              fontSize: `${size}px`,
              ['--drift' as string]: `${((i * 53) % 41) - 20}px`,
            }}
          >
            <ReactionEmoji label={e} size={size + 4} />
          </span>
        );
      })}
    </span>
  );
}

function Reactions({ post, now }: { post: PostDetails; now: number }) {
  const total = post.reactions ?? 0;

  if (!total) {
    const fresh = post.source === 'live' && now - Date.parse(post.publishedAt) < 3_600_000;
    return (
      <section className="pd-reacts" aria-label="Reactions">
        <p className="day-empty">
          {fresh ? 'No reactions yet.' : post.reactions === 0 ? 'This post has no reactions.' : 'No reactions recorded for this post.'}
        </p>
      </section>
    );
  }

  return (
    <section className="pd-reacts" aria-label="Reactions">
      {post.breakdown.length > 0 ? (
        <div className="pd-chips-wrap">
          <Burst breakdown={post.breakdown} />
          <ul className="pd-chips">
          {post.breakdown.map((r, i) => {
            const isEmoji = !!emojiSrc(r.label) || [...r.label].length <= 3;
            return (
              <li key={r.label} className={`pd-chip${i === 0 ? ' is-top' : ''}`} style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}>
                <span className={`pd-chip-emoji${isEmoji ? '' : ' is-text'}`} title={asEmoji(r.label)}>
                  {isEmoji ? <ReactionEmoji label={r.label} size={22} /> : r.label}
                </span>
                <span className="pd-chip-count">{r.count.toLocaleString('en-US')}</span>
              </li>
            );
          })}
          </ul>
        </div>
      ) : null}
      {post.reactionsAt ? <p className="pd-meta faint small">Updated {ago(post.reactionsAt, now)}</p> : null}
    </section>
  );
}
