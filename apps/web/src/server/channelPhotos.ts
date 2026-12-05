import 'server-only';
import { telegramMode, botSettings } from './botSettings';
import { telegramProvider } from './platforms';
import * as repo from './repo';
import { deleteImage, saveImage } from './uploads';

/**
 * Channel photos, copied from Telegram so pages can show them like profile
 * pictures. The bot reads the photo with getChat (it's an admin of every
 * tracked channel, private ones included) and we keep our own copy under
 * /media/channels/. Telegram's file_unique_id tells us when it changed, so
 * a refresh only downloads a new image when the channel's photo is new.
 *
 * Refreshed right away when Telegram says the photo changed (the channel's
 * "new photo" message), right after a channel is connected, and otherwise at
 * most once an hour in the background when a page shows the channel.
 */

const STALE_MS = 60 * 60_000;
const key = (channelId: string) => `channelPhoto.${channelId}`;
const g = globalThis as unknown as { __tallyPhotoRefresh?: Set<string> };
const inFlight = (g.__tallyPhotoRefresh ??= new Set());

interface Stored {
  url: string | null;
  fileUniqueId: string | null;
  checkedAt: string;
}

function read(channelId: string): Stored | null {
  try {
    const raw = repo.getAppSetting(key(channelId));
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

/** The channel's photo URL (/media/channels/…), or null when there's none yet. */
export function channelPhotoUrl(channelId: string): string | null {
  return read(channelId)?.url ?? null;
}

type ChannelRef = Pick<repo.ChannelRecord, 'id' | 'externalId' | 'platform' | 'source'> & { handle?: string | null; trackedBy?: repo.TrackedBy };

export async function refreshChannelPhoto(channel: ChannelRef): Promise<string | null> {
  if (channel.platform !== 'telegram' || telegramMode() !== 'live') return channelPhotoUrl(channel.id);
  const provider = telegramProvider();
  const token = botSettings().botToken;
  if (!provider || !token) return channelPhotoUrl(channel.id);
  const before = read(channel.id);
  const now = new Date().toISOString();

  // A channel connected with a description code doesn't have the bot in it: the bot can only find it by its @username.
  const chatId = channel.trackedBy === 'description' && channel.handle ? `@${channel.handle}` : channel.externalId;
  const chat = await provider.client.call<{ photo?: { big_file_id: string; big_file_unique_id: string } }>('getChat', { chat_id: chatId });
  const photo = chat.photo;
  if (!photo) {
    // The channel removed its photo.
    if (before?.url) deleteImage(before.url);
    repo.setAppSetting(key(channel.id), JSON.stringify({ url: null, fileUniqueId: null, checkedAt: now } satisfies Stored));
    return null;
  }
  if (before?.url && before.fileUniqueId === photo.big_file_unique_id) {
    repo.setAppSetting(key(channel.id), JSON.stringify({ ...before, checkedAt: now } satisfies Stored));
    return before.url;
  }

  const file = await provider.client.call<{ file_path?: string }>('getFile', { file_id: photo.big_file_id });
  if (!file.file_path) return before?.url ?? null;
  const res = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return before?.url ?? null;
  const saved = await saveImage('channels', new File([await res.arrayBuffer()], 'channel.jpg', { type: 'image/jpeg' }));
  if (!saved.ok) return before?.url ?? null;
  if (before?.url) deleteImage(before.url);
  repo.setAppSetting(key(channel.id), JSON.stringify({ url: saved.url, fileUniqueId: photo.big_file_unique_id, checkedAt: now } satisfies Stored));
  return saved.url;
}

/** Start a refresh when the stored photo is a day old (or missing). Never throws, never blocks. */
export function refreshChannelPhotoIfStale(channel: ChannelRef, now = Date.now()) {
  if (channel.source !== 'live' || inFlight.has(channel.id) || telegramMode() !== 'live') return;
  const stored = read(channel.id);
  if (stored && now - Date.parse(stored.checkedAt) < STALE_MS) return;
  inFlight.add(channel.id);
  void refreshChannelPhoto(channel)
    .catch((e) => {
      console.error('[channel-photo] could not refresh', channel.id, e instanceof Error ? e.message : e);
      // Don't retry on every view after a failure.
      repo.setAppSetting(key(channel.id), JSON.stringify({ url: stored?.url ?? null, fileUniqueId: stored?.fileUniqueId ?? null, checkedAt: new Date(now).toISOString() } satisfies Stored));
    })
    .finally(() => inFlight.delete(channel.id));
}

/** Photos for several channels at once, starting background refreshes for stale ones. */
export function channelPhotos(channels: ChannelRef[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const c of channels) {
    refreshChannelPhotoIfStale(c);
    out.set(c.id, channelPhotoUrl(c.id));
  }
  return out;
}
