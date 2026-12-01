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

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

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
  let skipped = 0;
  for (const m of data.messages) {
    const ts = Number(m.date_unixtime);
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
    });
  }

  return {
    // Exports use the bare channel id; the Bot API prefixes channel ids with -100.
    channel: { externalId: `-100${data.id}`, title: data.name ?? 'Imported channel', handle: null },
    posts,
    skipped,
  };
}
