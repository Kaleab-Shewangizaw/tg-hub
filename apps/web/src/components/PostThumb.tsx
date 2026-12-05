'use client';

import { useEffect, useRef, useState } from 'react';
import type { PostKind } from '@emberly/core';
import { IconCamera } from './icons';

/**
 * A small square picture for a post in a list: read live from Telegram
 * through /api/feed/media (never stored). Where it can't be shown (a channel
 * that's private on Telegram, a deleted post, Telegram unreachable) a camera
 * tile takes its place, so the row still says the post has pictures. Albums
 * show how many items they hold.
 */
export function PostThumb({ channelId, externalId, kind, mediaCount, size = 44 }: { channelId: string; externalId: string; kind: PostKind; mediaCount?: number; size?: number }) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // A picture that failed before React attached its onError handler.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth === 0) setFailed(true);
  }, []);
  const many = mediaCount && mediaCount > 1 ? mediaCount : 0;
  const label = many ? `${many} items` : kind === 'video' ? 'Video' : 'Photo';
  return (
    <span className={`pthumb ${failed ? 'is-icon' : ''}`} style={{ width: size, height: size }} title={label} aria-label={label} role="img">
      {failed ? (
        <IconCamera size={Math.round(size * 0.42)} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a 320px thumbnail read live from Telegram through our route; not stored
        <img ref={ref} src={`/api/feed/media/${channelId}/${encodeURIComponent(externalId)}?small=1`} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      )}
      {kind === 'video' && !failed ? <span className="pthumb-play">▶</span> : null}
      {many ? <span className="pthumb-count">{many}</span> : null}
    </span>
  );
}
