import type { ChannelRef, ForwardOrigin, NormalizedPost, PostKind } from '@emberly/core';
import { preview, reactionsMetric } from './parse';

/**
 * Backfill from a Telegram Desktop export ("Export chat history" → JSON).
 *
 * The Bot API cannot read posts published before the bot joined, so this is
 * the practical way to fill in a creator's history. Reactions, views and
 * forwards are included only when the file itself contains them; we never estimate.
 */

interface ExportTextPart {
  text?: string;
}

interface ExportMessage {
  id: number;
  type: string;
  date?: string;
  date_unixtime?: string;
  edited_unixtime?: string;
  /** On service messages: what happened, e.g. "create_channel", "group_call" (a live stream), "edit_group_photo" or "edit_group_title". */
  action?: string;
  /** On "edit_group_title": the new name. */
  title?: string;
  /** On a "group_call" that ended: how long it ran, in seconds. */
  duration?: number;
  text?: string | (string | ExportTextPart)[];
  photo?: string;
  media_type?: string;
  file?: string;
  mime_type?: string;
  poll?: { question?: string };
  reactions?: { type?: string; count?: number; emoji?: string }[];
  /** Not in Telegram Desktop exports; filled in when history is fetched over MTProto. */
  views?: number;
  forwards?: number;
  /** Forwarded posts: the source's name, and in newer exports its id ("channel123…", "user123…"). */
  forwarded_from?: string | null;
  forwarded_from_id?: string;
  /** Filled in over MTProto only: the source's @username and the original post's id. */
  forwarded_from_username?: string;
  forwarded_message_id?: number;
  /** Not in Telegram Desktop exports: the album id, filled in over MTProto. */
  grouped_id?: string;
}

interface ExportFile {
  name?: string;
  type?: string;
  id?: number;
  messages?: ExportMessage[];
}

export interface ExportImportResult {
  channel: ChannelRef;
  posts: NormalizedPost[];
  skipped: number;
  /** When the channel was created, from its "channel created" service message; null when the export doesn't include it. */
  createdAt: string | null;
  /** Live streams (video chats): starts, and ends with their length. */
  liveStreams: { messageId: string; at: string; phase: 'started' | 'ended'; durationSec: number | null }[];
  /** New channel photos and names, and removed photos. */
  changes: ChannelChange[];
}

/** A channel's new photo or name, or its photo taken down, from the service message that announced it. */
export interface ChannelChange {
  messageId: string;
  at: string;
  kind: 'photo' | 'photo_removed' | 'renamed';
  /** For "renamed": the new name. */
  title: string | null;
}

export class ExportFormatError extends Error {}

function flattenText(text: ExportMessage['text']): string {
  if (!text) return '';
  if (typeof text === 'string') return text;
  return text.map((p) => (typeof p === 'string' ? p : p.text ?? '')).join('');
}

function kindOf(m: ExportMessage): PostKind {
  if (m.photo) return 'photo';
  switch (m.media_type) {
    case 'video_file':
    case 'animation':
    case 'video_message':
      return 'video';
    case 'voice_message':
      return 'voice';
    case 'audio_file':
      return 'audio';
    case 'sticker':
      return 'sticker';
  }
  if (m.poll) return 'poll';
  if (m.file) return 'document';
  return flattenText(m.text) ? 'text' : 'other';
}

/** A forward's origin from an export message, or null when it wasn't forwarded. */
function exportForwardOrigin(m: ExportMessage): ForwardOrigin | null {
  if (m.forwarded_from === undefined && !m.forwarded_from_id) return null;
  const id = m.forwarded_from_id ?? '';
  const channel = /^channel(\d+)$/.exec(id);
  const username = m.forwarded_from_username ?? null;
  const title = m.forwarded_from || username || 'Someone';
  if (channel) return { kind: 'channel', title, username, externalId: `-100${channel[1]}`, messageId: m.forwarded_message_id != null ? String(m.forwarded_message_id) : null };
  if (/^user\d+$/.test(id)) return { kind: 'user', title, username, externalId: null, messageId: null };
  // A name only: a hidden account, or an older export.
  return { kind: m.forwarded_from ? 'hidden' : 'user', title, username, externalId: null, messageId: null };
}

/** Which album items can share an album: Telegram mixes photos with videos, but files and music only with their own kind. */
const ALBUM_FAMILY: Partial<Record<PostKind, string>> = { photo: 'visual', video: 'visual', document: 'document', audio: 'audio' };

/**
 * Album ids by message id. Over MTProto we get Telegram's own ids. Telegram
 * Desktop exports leave them out, so there an album is recognised the way it
 * looks: media of one family with consecutive ids, sent in the same second.
 */
function albumIds(messages: ExportMessage[]): Map<number, string> {
  const out = new Map<number, string>();
  if (messages.some((m) => m.grouped_id)) {
    for (const m of messages) if (m.grouped_id) out.set(m.id, m.grouped_id);
    return out;
  }
  let prev: ExportMessage | null = null;
  for (const m of messages) {
    const family = ALBUM_FAMILY[kindOf(m)];
    if (
      prev &&
      family &&
      m.type === 'message' &&
      m.id === prev.id + 1 &&
      m.date_unixtime === prev.date_unixtime &&
      family === ALBUM_FAMILY[kindOf(prev)] &&
      (m.forwarded_from ?? null) === (prev.forwarded_from ?? null)
    ) {
      const id = out.get(prev.id) ?? `export:${prev.id}`;
      out.set(prev.id, id);
      out.set(m.id, id);
    }
    prev = m.type === 'message' ? m : null;
  }
  return out;
}

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/** Service message actions in an export that change the channel's photo or name. */
const EXPORT_CHANGES = new Map<string, ChannelChange['kind']>([
  ['edit_group_photo', 'photo'],
  ['delete_group_photo', 'photo_removed'],
  ['edit_group_title', 'renamed'],
]);

export function parseTelegramExport(json: unknown, importedAt = new Date()): ExportImportResult {
  const data = json as ExportFile;
  if (!data || typeof data !== 'object' || !Array.isArray(data.messages)) {
    throw new ExportFormatError('This doesn’t look like a Telegram Desktop JSON export (missing "messages").');
  }
  if (data.type && !/channel/.test(data.type)) {
    throw new ExportFormatError('This export is from a chat or group, not a channel.');
  }
  if (typeof data.id !== 'number') throw new ExportFormatError('The export is missing the channel id.');

  const posts: NormalizedPost[] = [];
  const albums = albumIds(data.messages);
  let skipped = 0;
  let createdAt: string | null = null;
  const liveStreams: ExportImportResult['liveStreams'] = [];
  const changes: ChannelChange[] = [];
  for (const m of data.messages) {
    const ts = Number(m.date_unixtime);
    if (m.type === 'service' && m.action === 'create_channel' && Number.isFinite(ts)) createdAt = new Date(ts * 1000).toISOString();
    if (m.type === 'service' && m.action === 'group_call' && Number.isFinite(ts)) {
      const ended = typeof m.duration === 'number';
      liveStreams.push({ messageId: String(m.id), at: new Date(ts * 1000).toISOString(), phase: ended ? 'ended' : 'started', durationSec: ended ? m.duration! : null });
    }
    const change = m.type === 'service' ? EXPORT_CHANGES.get(m.action ?? '') : undefined;
    if (change && Number.isFinite(ts)) {
      changes.push({ messageId: String(m.id), at: new Date(ts * 1000).toISOString(), kind: change, title: change === 'renamed' ? (m.title ?? null) : null });
    }
    if (m.type !== 'message' || !Number.isFinite(ts)) {
      skipped += 1; // service messages (channel created, photo changed, …)
      continue;
    }
    const reactions = (m.reactions ?? [])
      .filter((r) => typeof r.count === 'number' && r.count >= 0)
      .map((r) => ({ label: r.type === 'emoji' && r.emoji ? r.emoji : r.type === 'paid' ? '⭐ Paid' : 'Custom emoji', count: r.count! }));
    posts.push({
      externalId: String(m.id),
      publishedAt: new Date(ts * 1000).toISOString(),
      editedAt: m.edited_unixtime ? new Date(Number(m.edited_unixtime) * 1000).toISOString() : null,
      kind: kindOf(m),
      textPreview: preview(flattenText(m.text) || m.poll?.question),
      url: null,
      metrics: {
        ...(m.reactions ? { reactions: reactionsMetric(reactions, importedAt.toISOString()) } : {}),
        ...(isCount(m.views) ? { views: { value: m.views, observedAt: importedAt.toISOString() } } : {}),
        ...(isCount(m.forwards) ? { forwards: { value: m.forwards, observedAt: importedAt.toISOString() } } : {}),
      },
      forwardedFrom: exportForwardOrigin(m),
      ...(albums.has(m.id) ? { groupId: albums.get(m.id) } : {}),
    });
  }

  return {
    // Exports use the bare channel id; the Bot API prefixes channel ids with -100.
    channel: { externalId: `-100${data.id}`, title: data.name ?? 'Imported channel', handle: null },
    posts,
    skipped,
    createdAt,
    liveStreams,
    changes,
  };
}
