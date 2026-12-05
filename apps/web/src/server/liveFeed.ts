import 'server-only';
import { Api, type TelegramClient } from 'telegram';
import { telegramMode } from './botSettings';
import { connect, historyAvailability, resolveChannel } from './history';
import * as repo from './repo';

/**
 * The dashboard feed's content, read live from Telegram.
 *
 * Tally's database only knows that a post exists (its id, time and a short
 * preview). The full text with its formatting, link previews and pictures are
 * read from Telegram over MTProto when someone opens the feed, kept in this
 * process's memory for a few minutes so scrolling and reloads stay quick, and
 * never written to the database or to disk.
 *
 * Only channels with a public @username are read this way: anyone can already
 * see their posts on t.me. A channel without one (private on Telegram) shows
 * the stored preview, as everywhere else on Tally.
 */

// ─── Shapes ──────────────────────────────────────────────────────────────────

export type EntityKind = 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'pre' | 'link' | 'spoiler' | 'quote';
export interface TextEntity {
  kind: EntityKind;
  /** UTF-16 offsets, as Telegram counts them (and JavaScript strings do). */
  offset: number;
  length: number;
  url?: string;
}

export type LiveMediaKind = 'photo' | 'video' | 'gif' | 'round' | 'sticker' | 'audio' | 'voice' | 'file' | 'poll';
export interface LiveMedia {
  messageId: number;
  kind: LiveMediaKind;
  /** A picture can be shown: the photo itself, or a video's or file's thumbnail. */
  image: { width: number; height: number } | null;
  /** File name, audio title or poll question. */
  label: string | null;
  durationSec: number | null;
}

export interface LiveLinkPreview {
  url: string;
  siteName: string | null;
  title: string | null;
  description: string | null;
  /** The preview has a picture, served from the post's own message id. */
  imageMessageId: number | null;
}

export interface LivePost {
  text: string;
  entities: TextEntity[];
  media: LiveMedia[];
  link: LiveLinkPreview | null;
  views: number | null;
  reactions: { emoji: string; count: number }[];
}

// ─── One shared MTProto client ───────────────────────────────────────────────

const IDLE_MS = 5 * 60_000;
const TEXT_TTL_MS = 5 * 60_000;
/** File references inside a message stay valid for hours; re-read after this to be safe. */
const RAW_TTL_MS = 30 * 60_000;
const IMAGE_TTL_MS = 60 * 60_000;
const IMAGE_CACHE_BYTES = 64 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 8_000;

interface State {
  client: Promise<TelegramClient> | null;
  idle: ReturnType<typeof setTimeout> | null;
  inputs: Map<string, Api.InputChannel>;
  raw: Map<string, { message: Api.Message; at: number }>;
  posts: Map<string, { post: LivePost | null; at: number }>;
  images: Map<string, { body: Buffer; at: number }>;
  imageBytes: number;
  downloads: Map<string, Promise<Buffer | null>>;
}
const g = globalThis as unknown as { __tallyLiveFeed?: State };
const s = (g.__tallyLiveFeed ??= { client: null, idle: null, inputs: new Map(), raw: new Map(), posts: new Map(), images: new Map(), imageBytes: 0, downloads: new Map() });

function dropClient() {
  const c = s.client;
  s.client = null;
  if (s.idle) clearTimeout(s.idle);
  s.idle = null;
  void c?.then((x) => x.disconnect()).catch(() => {});
}

/** Run with the shared client, connecting if needed; one retry on a fresh connection if the old one broke. */
async function withClient<T>(fn: (client: TelegramClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    s.client ??= connect();
    const pending = s.client;
    try {
      const client = await pending;
      const out = await fn(client);
      if (s.idle) clearTimeout(s.idle);
      s.idle = setTimeout(dropClient, IDLE_MS);
      s.idle.unref?.();
      return out;
    } catch (e) {
      if (s.client === pending) dropClient();
      if (attempt >= 1 || /CHANNEL_PRIVATE|CHANNEL_INVALID|FLOOD_WAIT/i.test(String(e))) throw e;
    }
  }
}

async function inputFor(client: TelegramClient, channel: repo.ChannelRecord): Promise<Api.InputChannel> {
  const known = s.inputs.get(channel.id);
  if (known) return known;
  const input = await resolveChannel(client, channel.externalId.replace(/^-100/, ''), channel.handle);
  s.inputs.set(channel.id, input);
  return input;
}

const key = (channelId: string, messageId: number) => `${channelId}:${messageId}`;

function prune(map: Map<string, { at: number }>, ttl: number, max: number, now = Date.now()) {
  for (const [k, v] of map) {
    if (map.size <= max && now - v.at < ttl) break;
    map.delete(k);
  }
}

// ─── Who is read live ────────────────────────────────────────────────────────

export function liveFeedAvailable(): boolean {
  return telegramMode() === 'live' && historyAvailability().ok;
}

/** Public on Telegram, tracked by the bot, and its Tally page opens. */
export function isLiveReadable(channel: repo.ChannelRecord): boolean {
  return channel.platform === 'telegram' && channel.source === 'live' && !!channel.handle && liveFeedAvailable();
}

// ─── Reading posts ───────────────────────────────────────────────────────────

/**
 * Full content for these posts of one channel, keyed by the post's first
 * message id. Posts Telegram didn't return (deleted) map to null; on any
 * failure the result is empty and the caller shows the stored preview.
 */
export async function readPosts(channel: repo.ChannelRecord, posts: { messageIds: number[] }[]): Promise<Map<number, LivePost | null>> {
  const out = new Map<number, LivePost | null>();
  if (!isLiveReadable(channel) || posts.length === 0) return out;
  const now = Date.now();
  const missing = posts.filter((p) => {
    const hit = s.posts.get(key(channel.id, p.messageIds[0]!));
    if (hit && now - hit.at < TEXT_TTL_MS) {
      out.set(p.messageIds[0]!, hit.post);
      return false;
    }
    return true;
  });
  if (missing.length === 0) return out;

  const ids = [...new Set(missing.flatMap((p) => p.messageIds))].slice(0, 100);
  let messages: Map<number, Api.Message>;
  try {
    messages = await withTimeout(fetchMessages(channel, ids), FETCH_TIMEOUT_MS);
  } catch (e) {
    console.error('[live-feed] could not read', channel.id, e instanceof Error ? e.message : e);
    return out;
  }
  for (const p of missing) {
    const items = p.messageIds.map((id) => messages.get(id)).filter((m): m is Api.Message => !!m);
    const post = items.length ? toLivePost(items) : null;
    s.posts.set(key(channel.id, p.messageIds[0]!), { post, at: now });
    out.set(p.messageIds[0]!, post);
  }
  prune(s.posts, TEXT_TTL_MS, 2_000);
  return out;
}

async function fetchMessages(channel: repo.ChannelRecord, ids: number[]): Promise<Map<number, Api.Message>> {
  const res = await withClient(async (client) => {
    const input = await inputFor(client, channel);
    return client.invoke(new Api.channels.GetMessages({ channel: input, id: ids.map((id) => new Api.InputMessageID({ id })) }));
  });
  const out = new Map<number, Api.Message>();
  const now = Date.now();
  for (const m of 'messages' in res ? res.messages : []) {
    if (!(m instanceof Api.Message)) continue;
    out.set(m.id, m);
    s.raw.set(key(channel.id, m.id), { message: m, at: now });
  }
  prune(s.raw, RAW_TTL_MS, 2_000);
  return out;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Timed out')), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

function toLivePost(items: Api.Message[]): LivePost {
  // An album's caption sits on one of its items, usually the first.
  const captioned = items.find((m) => m.message) ?? items[0]!;
  const media = items.map(toMedia).filter((m): m is LiveMedia => !!m);
  const web = items.map((m) => (m.media instanceof Api.MessageMediaWebPage && m.media.webpage instanceof Api.WebPage ? { m, page: m.media.webpage } : null)).find((x) => !!x);
  const reactions = new Map<string, number>();
  let views: number | null = null;
  for (const m of items) {
    if (typeof m.views === 'number') views = Math.max(views ?? 0, m.views);
    for (const r of m.reactions?.results ?? []) {
      const emoji = r.reaction instanceof Api.ReactionEmoji ? r.reaction.emoticon : r.reaction instanceof Api.ReactionPaid ? '⭐' : '❤️';
      reactions.set(emoji, (reactions.get(emoji) ?? 0) + r.count);
    }
  }
  return {
    text: captioned.message ?? '',
    entities: toEntities(captioned.message ?? '', captioned.entities ?? []),
    media,
    link: web
      ? {
          url: safeUrl(web.page.url) ?? `https://${web.page.displayUrl}`,
          siteName: web.page.siteName ?? null,
          title: web.page.title ?? null,
          description: web.page.description ?? null,
          imageMessageId: web.page.photo instanceof Api.Photo ? web.m.id : null,
        }
      : null,
    views,
    reactions: [...reactions].map(([emoji, count]) => ({ emoji, count })).sort((a, b) => b.count - a.count),
  };
}

function toMedia(m: Api.Message): LiveMedia | null {
  const base = { messageId: m.id, label: null, durationSec: null };
  if (m.media instanceof Api.MessageMediaPhoto && m.media.photo instanceof Api.Photo) {
    const size = pickSize(m.media.photo.sizes);
    return { ...base, kind: 'photo', image: size ? { width: size.w, height: size.h } : null };
  }
  if (m.media instanceof Api.MessageMediaPoll) {
    const q = m.media.poll.question as unknown;
    return { ...base, kind: 'poll', image: null, label: typeof q === 'string' ? q : ((q as { text?: string })?.text ?? null) };
  }
  const doc = m.media instanceof Api.MessageMediaDocument && m.media.document instanceof Api.Document ? m.media.document : null;
  if (!doc) return null;
  const video = doc.attributes.find((a): a is Api.DocumentAttributeVideo => a instanceof Api.DocumentAttributeVideo);
  const audio = doc.attributes.find((a): a is Api.DocumentAttributeAudio => a instanceof Api.DocumentAttributeAudio);
  const name = doc.attributes.find((a): a is Api.DocumentAttributeFilename => a instanceof Api.DocumentAttributeFilename);
  const kind: LiveMediaKind = m.sticker ? 'sticker' : m.gif ? 'gif' : m.videoNote ? 'round' : m.voice ? 'voice' : m.video ? 'video' : m.audio ? 'audio' : 'file';
  const thumb = pickSize(doc.thumbs ?? []);
  // Show the video's own shape; its thumbnail is small but has the same proportions.
  const shape = video && video.w && video.h ? { width: video.w, height: video.h } : thumb ? { width: thumb.w, height: thumb.h } : null;
  return {
    messageId: m.id,
    kind,
    image: thumb ? shape : null,
    label: audio ? [audio.performer, audio.title].filter(Boolean).join(' – ') || name?.fileName || null : (name?.fileName ?? null),
    durationSec: video?.duration ?? audio?.duration ?? null,
  };
}

type SizedPhoto = (Api.PhotoSize | Api.PhotoSizeProgressive) & { w: number; h: number };

/** The largest real picture size no bigger than `max` px (1280 is Telegram's "y", 320 its "m"), else the smallest there is. */
function pickSize(sizes: Api.TypePhotoSize[], max = 1280): SizedPhoto | null {
  const real = sizes.filter((x): x is SizedPhoto => x instanceof Api.PhotoSize || x instanceof Api.PhotoSizeProgressive).sort((a, b) => a.w * a.h - b.w * b.h);
  return real.filter((x) => Math.max(x.w, x.h) <= max).at(-1) ?? real[0] ?? null;
}

function safeUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`);
    return u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'mailto:' ? u.toString() : null;
  } catch {
    return null;
  }
}

function toEntities(text: string, entities: Api.TypeMessageEntity[]): TextEntity[] {
  const out: TextEntity[] = [];
  for (const e of entities) {
    const at = { offset: e.offset, length: e.length };
    const slice = text.slice(e.offset, e.offset + e.length);
    if (e instanceof Api.MessageEntityBold) out.push({ kind: 'bold', ...at });
    else if (e instanceof Api.MessageEntityItalic) out.push({ kind: 'italic', ...at });
    else if (e instanceof Api.MessageEntityUnderline) out.push({ kind: 'underline', ...at });
    else if (e instanceof Api.MessageEntityStrike) out.push({ kind: 'strike', ...at });
    else if (e instanceof Api.MessageEntityCode) out.push({ kind: 'code', ...at });
    else if (e instanceof Api.MessageEntityPre) out.push({ kind: 'pre', ...at });
    else if (e instanceof Api.MessageEntitySpoiler) out.push({ kind: 'spoiler', ...at });
    else if (e instanceof Api.MessageEntityBlockquote) out.push({ kind: 'quote', ...at });
    else if (e instanceof Api.MessageEntityTextUrl || e instanceof Api.MessageEntityUrl) {
      const url = safeUrl(e instanceof Api.MessageEntityTextUrl ? e.url : slice);
      if (url) out.push({ kind: 'link', ...at, url });
    } else if (e instanceof Api.MessageEntityMention && /^@\w{4,32}$/.test(slice)) out.push({ kind: 'link', ...at, url: `https://t.me/${slice.slice(1)}` });
    else if (e instanceof Api.MessageEntityEmail) out.push({ kind: 'link', ...at, url: `mailto:${slice}` });
  }
  return out;
}

// ─── Pictures ────────────────────────────────────────────────────────────────

/**
 * The picture for one message: the photo, a video's or file's thumbnail, or a
 * link preview's image; `small` for a thumbnail (320px). Downloaded from Telegram on first request and kept in
 * memory only (up to 64 MB across the server, an hour at most).
 */
export async function readImage(channel: repo.ChannelRecord, messageId: number, small = false, from: 'post' | 'photo-change' = 'post'): Promise<Buffer | null> {
  if (!isLiveReadable(channel)) return null;
  const k = `${key(channel.id, messageId)}${small ? ':s' : ''}${from === 'post' ? '' : ':c'}`;
  const now = Date.now();
  const hit = s.images.get(k);
  if (hit && now - hit.at < IMAGE_TTL_MS) {
    // Most recently used goes last.
    s.images.delete(k);
    s.images.set(k, hit);
    return hit.body;
  }
  if (hit) {
    s.images.delete(k);
    s.imageBytes -= hit.body.length;
  }
  const running = s.downloads.get(k);
  if (running) return running;
  const job = (from === 'post' ? download(channel, messageId, small) : downloadChangedPhoto(channel, messageId, small))
    .then((body) => {
      if (body && body.length <= IMAGE_CACHE_BYTES / 8) {
        s.images.set(k, { body, at: Date.now() });
        s.imageBytes += body.length;
        for (const [old, v] of s.images) {
          if (s.imageBytes <= IMAGE_CACHE_BYTES && Date.now() - v.at < IMAGE_TTL_MS) break;
          s.images.delete(old);
          s.imageBytes -= v.body.length;
        }
      }
      return body;
    })
    .catch((e) => {
      console.error('[live-feed] picture failed', channel.id, messageId, e instanceof Error ? e.message : e);
      return null;
    })
    .finally(() => s.downloads.delete(k));
  s.downloads.set(k, job);
  return job;
}

/** The new picture from a "channel photo changed" service message. */
async function downloadChangedPhoto(channel: repo.ChannelRecord, messageId: number, small: boolean): Promise<Buffer | null> {
  const res = await withTimeout(
    withClient(async (client) => {
      const input = await inputFor(client, channel);
      return client.invoke(new Api.channels.GetMessages({ channel: input, id: [new Api.InputMessageID({ id: messageId })] }));
    }),
    FETCH_TIMEOUT_MS,
  );
  const m = 'messages' in res ? res.messages[0] : undefined;
  const photo = m instanceof Api.MessageService && m.action instanceof Api.MessageActionChatEditPhoto && m.action.photo instanceof Api.Photo ? m.action.photo : null;
  if (!photo) return (console.warn('[live-feed] no picture in photo change', channel.id, messageId), null);
  const size = pickSize(photo.sizes, small ? 320 : 1280);
  if (!size) return null;
  const media = new Api.MessageMediaPhoto({ photo });
  const body = await withTimeout(
    withClient((client) => client.downloadMedia(media, { thumb: size.type as unknown as number })),
    20_000,
  );
  return Buffer.isBuffer(body) && body.length > 0 ? body : null;
}

async function download(channel: repo.ChannelRecord, messageId: number, small: boolean): Promise<Buffer | null> {
  const cached = s.raw.get(key(channel.id, messageId));
  const message = cached && Date.now() - cached.at < RAW_TTL_MS ? cached.message : (await withTimeout(fetchMessages(channel, [messageId]), FETCH_TIMEOUT_MS)).get(messageId);
  const miss = (why: string) => (console.warn('[live-feed] no picture', channel.id, messageId, why), null);
  if (!message) return miss('message not found');

  let media: Api.TypeMessageMedia | undefined = message.media ?? undefined;
  let sizes: Api.TypePhotoSize[] = [];
  if (media instanceof Api.MessageMediaWebPage && media.webpage instanceof Api.WebPage && media.webpage.photo instanceof Api.Photo) {
    media = new Api.MessageMediaPhoto({ photo: media.webpage.photo });
  }
  if (media instanceof Api.MessageMediaPhoto && media.photo instanceof Api.Photo) sizes = media.photo.sizes;
  else if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) sizes = media.document.thumbs ?? [];
  else return miss(`no picture in ${media?.className ?? 'message'}`);
  const size = pickSize(sizes, small ? 320 : 1280);
  if (!size) return miss(`no usable size among ${sizes.map((x) => x.className).join(',')}`);

  const body = await withTimeout(
    // By its type letter ('x', 'y'…): gramjs returns an empty buffer when given
    // the size object itself. Its code takes a string; its types don't say so.
    withClient((client) => client.downloadMedia(media, { thumb: size.type as unknown as number })),
    20_000,
  );
  if (!Buffer.isBuffer(body) || body.length === 0) return miss(`empty download (size ${size.type})`);
  return body;
}
