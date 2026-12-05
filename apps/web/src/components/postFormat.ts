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

/** Albums by what they hold. Telegram only mixes photos with videos, and such albums are stored as photos. */
const ALBUM_LABELS: Partial<Record<PostKind, (n: number) => string>> = {
  photo: (n) => `Album · ${n} items`,
  video: (n) => `Album · ${n} videos`,
  document: (n) => `${n} files`,
  audio: (n) => `${n} audio files`,
};

/** "Photo", "Poll", … or, for an album, "Album · 4 items" / "3 files". */
export function kindLabel(kind: PostKind, mediaCount?: number): string {
  if (mediaCount && mediaCount > 1) return ALBUM_LABELS[kind]?.(mediaCount) ?? `${KIND_LABELS[kind]} · ${mediaCount} items`;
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

/** Post kinds that have a picture to show: the photo itself, or a video's or sticker's cover. */
export function hasPicture(kind: PostKind): boolean {
  return kind === 'photo' || kind === 'video' || kind === 'sticker';
}
