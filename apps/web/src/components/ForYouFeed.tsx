'use client';

import { Fragment, useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { moreForYou } from '@/app/actions/feed';

/** How long a card must stay at least 60% on screen to count as seen. */
const SEEN_AFTER_MS = 800;
const FLUSH_EVERY_MS = 4_000;

/**
 * The For you feed, endless: the first batch comes rendered from the server;
 * the next loads as you near the bottom. Cards you actually look at (60% on
 * screen for most of a second) are reported as seen, every few seconds and
 * when the tab is hidden, so the next visit leads with posts you haven't seen.
 * Signed out (the home page), nothing is reported: `trackSeen` is false.
 */
export function ForYouFeed({
  initial,
  initialIds,
  seed,
  done: initialDone,
  dividerShown: initialDivider,
  trackSeen = true,
}: {
  initial: React.ReactNode;
  initialIds: string[];
  seed: number;
  done: boolean;
  dividerShown: boolean;
  trackSeen?: boolean;
}) {
  const [chunks, setChunks] = useState<React.ReactNode[]>([]);
  const [done, setDone] = useState(initialDone);
  const [failed, setFailed] = useState(false);
  const [loading, startLoading] = useTransition();
  const shown = useRef<string[]>(initialIds);
  const divider = useRef(initialDivider);
  const list = useRef<HTMLOListElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(() => {
    if (done || loading) return;
    setFailed(false);
    startLoading(async () => {
      try {
        const next = await moreForYou(seed, shown.current, divider.current);
        shown.current = [...shown.current, ...next.ids];
        divider.current = next.dividerShown;
        setChunks((c) => [...c, next.node]);
        setDone(next.done || next.ids.length === 0);
      } catch {
        setFailed(true);
      }
    });
  }, [done, loading, seed]);

  // Load the next batch a screen or so before the end.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || done) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && loadMore(), { rootMargin: '0px 0px 1200px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore, done, chunks.length]);

  // Seen: cards that stay on screen, sent in small batches.
  const pending = useRef(new Set<string>());
  const sent = useRef(new Set<string>());
  useEffect(() => {
    if (!trackSeen) return;
    const timers = new Map<Element, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = (e.target as HTMLElement).dataset.feedId;
          if (!id || sent.current.has(id)) continue;
          if (e.isIntersecting) {
            timers.set(e.target, window.setTimeout(() => pending.current.add(id), SEEN_AFTER_MS));
          } else {
            window.clearTimeout(timers.get(e.target));
            timers.delete(e.target);
          }
        }
      },
      { threshold: 0.6 },
    );
    list.current?.querySelectorAll('[data-feed-id]').forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [chunks.length, trackSeen]);

  useEffect(() => {
    if (!trackSeen) return;
    const flush = (beacon: boolean) => {
      const ids = [...pending.current].slice(0, 200);
      if (ids.length === 0) return;
      ids.forEach((id) => (pending.current.delete(id), sent.current.add(id)));
      const body = JSON.stringify({ ids });
      if (beacon && navigator.sendBeacon) navigator.sendBeacon('/api/feed/seen', new Blob([body], { type: 'application/json' }));
      else void fetch('/api/feed/seen', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
    };
    const every = window.setInterval(() => flush(false), FLUSH_EVERY_MS);
    const hide = () => document.visibilityState === 'hidden' && flush(true);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.clearInterval(every);
      document.removeEventListener('visibilitychange', hide);
      flush(true);
    };
  }, [trackSeen]);

  return (
    <>
      <ol className="ffeed" ref={list}>
        {initial}
        {chunks.map((c, i) => (
          <Fragment key={i}>{c}</Fragment>
        ))}
      </ol>
      {done ? (
        <p className="ffeed-end small muted">That’s everything for now. Check back later for new posts.</p>
      ) : (
        <div ref={sentinel} className="ffeed-loading" aria-live="polite">
          {failed ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={loadMore}>
              Couldn’t load more. Try again
            </button>
          ) : (
            <span className="small muted">{loading ? 'Loading more posts…' : ''}</span>
          )}
        </div>
      )}
    </>
  );
}
