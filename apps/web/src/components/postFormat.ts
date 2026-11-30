import { formatShortDate, type PostKind } from '@emberly/core';

/**
 * Post labels shared by server and client components. Kept out of any
 * 'use client' module so server components can call these directly.
 */

const KIND_LABELS: Record<PostKind, string> = {
  text: 'Text post',
  photo: 'Photo',
  video: 'Video',
  audio: 'Audio',
  voice: 'Voice note',
  document: 'File',
  poll: 'Poll',
  sticker: 'Sticker',
  other: 'Post',
};

export function kindLabel(kind: PostKind): string {
  return KIND_LABELS[kind];
}

/** "just now", "5m ago", "3h ago", "2d ago", then a short date. */
export function ago(iso: string, now = Date.now()): string {
  const mins = Math.round((now - Date.parse(iso)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return formatShortDate(iso.slice(0, 10));
}
