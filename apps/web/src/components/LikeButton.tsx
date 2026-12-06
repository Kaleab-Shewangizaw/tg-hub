'use client';

import Link from 'next/link';
import { useRef, useState, useTransition } from 'react';
import { likePostAction } from '@/app/actions/feed';
import type { PostLikes } from '@/server/repo';
import { IconSquareLike } from './icons';
import { compactCount } from './PostStats';
import { openTelegramPrompt, telegramNeeded } from './TelegramGate';

/**
 * Like a post without leaving the feed. Every post on Tally is a square on
 * someone's grid, so a like is one too: the square fills in the grid's
 * brightest shade and a few small squares burst out. The count changes on
 * the tap and settles on the server's answer; tapping again takes it back.
 * Signed-out visitors see the count, and the button leads to sign-in.
 */
export function LikeButton({ postId, likes }: { postId: string; likes: PostLikes }) {
  const [shown, setShown] = useState(likes);
  // Bumped on each like, so the burst plays again.
  const [burst, setBurst] = useState(0);
  const [, start] = useTransition();
  // Only the latest tap's answer counts, when several are on their way.
  const latest = useRef(0);
  const label = `${shown.count.toLocaleString('en-US')} ${shown.count === 1 ? 'like' : 'likes'}`;

  if (shown.mine === null) {
    return (
      <Link href="/sign-in" className="like-btn" aria-label={`${label}. Sign in to like`} title="Sign in to like">
        <IconSquareLike size={17} /> {compactCount(shown.count)}
      </Link>
    );
  }

  const toggle = () => {
    const before = shown;
    const liked = !before.mine;
    if (liked && telegramNeeded('like')) return;
    setShown({ count: before.count + (liked ? 1 : -1), mine: liked });
    if (liked) setBurst((b) => b + 1);
    const id = ++latest.current;
    start(async () => {
      const settled = await likePostAction(postId, liked).catch(() => null);
      if (id !== latest.current) return;
      if (settled === 'needs-telegram') openTelegramPrompt('like');
      setShown(settled && settled !== 'needs-telegram' ? settled : before);
    });
  };

  return (
    <button type="button" className={`like-btn ${shown.mine ? 'is-on' : ''}`} aria-pressed={shown.mine} aria-label={`Like (${label})`} title={shown.mine ? 'Take back your like' : 'Like'} onClick={toggle}>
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
