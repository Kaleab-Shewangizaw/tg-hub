'use client';

import Link from 'next/link';
import { useRef, useState, useTransition } from 'react';
import { markPostAction } from '@/app/actions/feed';
import type { PostCount, PostMark } from '@/server/repo';
import { IconBookmark, IconSquareLike } from './icons';
import { compactCount } from './PostStats';
import { openTelegramPrompt, telegramNeeded } from './TelegramGate';

/**
 * A like or a save, toggled on the tap: the count changes at once and
 * settles on the server's answer; only the latest tap's answer counts, when
 * several are on their way. Returns the count to show and the toggle, which
 * says whether it turned the mark on.
 */
function usePostMark(kind: PostMark, postId: string, initial: PostCount) {
  const [shown, setShown] = useState(initial);
  const [, start] = useTransition();
  const latest = useRef(0);

  const toggle = (): boolean => {
    const before = shown;
    const on = !before.mine;
    if (on && telegramNeeded(kind)) return false;
    setShown({ count: before.count + (on ? 1 : -1), mine: on });
    const id = ++latest.current;
    start(async () => {
      const settled = await markPostAction(kind, postId, on).catch(() => null);
      if (id !== latest.current) return;
      if (settled === 'needs-telegram') openTelegramPrompt(kind);
      setShown(settled && settled !== 'needs-telegram' ? settled : before);
    });
    return on;
  };
  return { shown, toggle };
}

/**
 * Like a post without leaving the feed. Every post on Tally is a square on
 * someone's grid, so a like is one too: the square fills in the grid's
 * brightest shade and a few small squares burst out. Tapping again takes it
 * back. Signed-out visitors see the count, and the button leads to sign-in.
 */
export function LikeButton({ postId, likes }: { postId: string; likes: PostCount }) {
  const { shown, toggle } = usePostMark('like', postId, likes);
  // Bumped on each like, so the burst plays again.
  const [burst, setBurst] = useState(0);
  const label = `${shown.count.toLocaleString('en-US')} ${shown.count === 1 ? 'like' : 'likes'}`;

  if (shown.mine === null) {
    return (
      <Link href="/sign-in" className="like-btn" aria-label={`${label}. Sign in to like`} title="Sign in to like">
        <IconSquareLike size={17} /> {compactCount(shown.count)}
      </Link>
    );
  }

  return (
    <button
      type="button"
      className={`like-btn ${shown.mine ? 'is-on' : ''}`}
      aria-pressed={shown.mine}
      aria-label={`Like (${label})`}
      title={shown.mine ? 'Take back your like' : 'Like'}
      onClick={() => toggle() && setBurst((b) => b + 1)}
    >
      <span className="like-sq">
        <IconSquareLike size={17} filled={shown.mine} />
        {shown.mine && burst > 0 ? (
          <span key={burst} className="like-burst" aria-hidden>
            <i />
            <i />
            <i />
            <i />
          </span>
        ) : null}
      </span>
      {compactCount(shown.count)}
    </button>
  );
}

/**
 * Save a post to find it again on the Saved page. The count is public, who
 * saved it isn't. Signed-out visitors see the count and are led to sign in.
 */
export function SaveButton({ postId, saves }: { postId: string; saves: PostCount }) {
  const { shown, toggle } = usePostMark('save', postId, saves);
  const label = `${shown.count.toLocaleString('en-US')} ${shown.count === 1 ? 'save' : 'saves'}`;

  if (shown.mine === null) {
    return (
      <Link href="/sign-in" className="like-btn save-btn" aria-label={`${label}. Sign in to save`} title="Sign in to save">
        <IconBookmark size={16} /> {compactCount(shown.count)}
      </Link>
    );
  }

  return (
    <button
      type="button"
      className={`like-btn save-btn ${shown.mine ? 'is-on' : ''}`}
      aria-pressed={shown.mine}
      aria-label={`Save (${label})`}
      title={shown.mine ? 'Remove from Saved' : 'Save for later'}
      onClick={toggle}
    >
      <span className="like-sq">
        <IconBookmark size={16} filled={shown.mine} />
      </span>
      {compactCount(shown.count)}
    </button>
  );
}
