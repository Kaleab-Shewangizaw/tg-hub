import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Channel, ConnectionStatus, DataSource, MetricKey, MetricValue, NormalizedPost, PlatformId, Post, SettingsInput } from '@emberly/core';
import { getDb, transaction } from './db';
import { uniqueHandle } from './handles';
import { isSystemUser, TALLY_USER_ID } from './system';

/** The only module that talks SQL. Swap this out to change databases. */

export type UserSettings = SettingsInput;

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  settings: UserSettings;
  telegramUserId: string | null;
  telegramName: string | null;
  /** Public @username of the linked Telegram account, without the @. '' when they have none, null when not known yet. */
  telegramUsername: string | null;
  createdAt: string;
  /** Public profile URL segment: /u/<handle>. */
  handle: string;
  bio: string | null;
  profilePublic: boolean;
  role: UserRole;
  suspendedAt: string | null;
  lastSeenAt: string | null;
  /** Send a Telegram message when a medal or tier is earned. */
  notifyMedals: boolean;
  /** Receive announcements admins send through the bot. */
  notifyAnnouncements: boolean;
  /** Uploaded profile picture (/media URL), or null for the initial. */
  avatarUrl: string | null;
  /** Profile links: a website and up to four social account URLs. */
  website: string | null;
  socials: string[];
}

export type UserRole = 'user' | 'admin';

type Row = Record<string, unknown>;
const nowIso = () => new Date().toISOString();
const str = (v: unknown) => (v == null ? null : String(v));

export function defaultSettings(timeZone: string): UserSettings {
  return {
    cadence: { kind: 'weekly', postsPerWeek: 3 },
    timeZone,
    weekStartsOn: 1,
    pauses: [],
    reminders: { enabled: true, time: '18:00', days: [1, 2, 3, 4, 5], quietHours: { start: '22:00', end: '08:00' } },
  };
}

// ─── Users & sessions ────────────────────────────────────────────────────────

function parseList(v: unknown): string[] {
  try {
    const a = JSON.parse(String(v ?? '[]')) as unknown;
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function toUser(r: Row): UserRecord {
  return {
    id: String(r.id),
    email: String(r.email),
    name: String(r.name),
    settings: JSON.parse(String(r.settings_json)) as UserSettings,
    telegramUserId: str(r.telegram_user_id),
    telegramName: str(r.telegram_name),
    telegramUsername: str(r.telegram_username),
    createdAt: String(r.created_at),
    handle: String(r.handle ?? ''),
    bio: str(r.bio),
    profilePublic: r.profile_public == null ? true : Number(r.profile_public) === 1,
    role: r.role === 'admin' ? 'admin' : 'user',
    suspendedAt: str(r.suspended_at),
    lastSeenAt: str(r.last_seen_at),
    notifyMedals: r.notify_medals == null ? true : Number(r.notify_medals) === 1,
    notifyAnnouncements: r.notify_announcements == null ? true : Number(r.notify_announcements) === 1,
    avatarUrl: str(r.avatar_url),
    website: str(r.website),
    socials: parseList(r.socials_json),
  };
}

export function createUser(input: { email: string; name: string; passwordHash: string; settings: UserSettings }): UserRecord | null {
  const id = randomUUID();
  const handle = uniqueHandle(input.name, (h) => handleTaken(h));
  try {
    getDb()
      .prepare('INSERT INTO users (id, email, name, password_hash, settings_json, created_at, handle) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, input.email.trim(), input.name.trim(), input.passwordHash, JSON.stringify(input.settings), nowIso(), handle);
  } catch (e) {
    if (e instanceof Error && /UNIQUE/.test(e.message)) return null;
    throw e;
  }
  return getUser(id);
}

export function getUser(id: string): UserRecord | null {
  const r = getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) as Row | undefined;
  return r ? toUser(r) : null;
}

export function getUserCredentials(email: string): { id: string; passwordHash: string; suspended: boolean } | null {
  // The Tally account (system.ts) never signs in.
  const r = getDb().prepare('SELECT id, password_hash, suspended_at FROM users WHERE email = ? AND id <> ?').get(email.trim(), TALLY_USER_ID) as Row | undefined;
  return r ? { id: String(r.id), passwordHash: String(r.password_hash), suspended: r.suspended_at != null } : null;
}

/** The stored password hash, or null when the account has none (made with Telegram). Never the Tally account. */
export function getPasswordHash(userId: string): string | null {
  const r = getDb().prepare('SELECT password_hash FROM users WHERE id = ? AND id <> ?').get(userId, TALLY_USER_ID) as Row | undefined;
  return r && String(r.password_hash).startsWith('scrypt$') ? String(r.password_hash) : null;
}

export function getUserByTelegramId(telegramUserId: string): UserRecord | null {
  const r = getDb().prepare('SELECT * FROM users WHERE telegram_user_id = ?').get(telegramUserId) as Row | undefined;
  return r ? toUser(r) : null;
}

export function listUsersWithRemindersEnabled(): UserRecord[] {
  return (getDb().prepare("SELECT * FROM users WHERE json_extract(settings_json, '$.reminders.enabled') = 1").all() as Row[]).map(toUser);
}

export function saveSettings(userId: string, settings: UserSettings) {
  getDb().prepare('UPDATE users SET settings_json = ? WHERE id = ?').run(JSON.stringify(settings), userId);
}

export type TelegramLinkResult = 'linked' | 'already-linked' | 'taken';

/**
 * Link a Telegram account, once and for good. Each Tally account gets one
 * Telegram account and each Telegram account belongs to one Tally account;
 * neither can be moved or unlinked. Otherwise unlinking and then signing in
 * with Telegram would mint a fresh account every time.
 * Re-linking the same Telegram account only refreshes its name and @username.
 */
export function linkTelegramAccount(userId: string, telegram: { id: string; name: string; username: string | null }): TelegramLinkResult {
  // Synchronous on one connection, so nothing can slip in between the checks and the write.
  // (Called inside the ingest transaction, so it doesn't open its own.)
  const db = getDb();
  const me = db.prepare('SELECT telegram_user_id FROM users WHERE id = ?').get(userId) as Row | undefined;
  if (!me) return 'taken';
  if (me.telegram_user_id != null && String(me.telegram_user_id) !== telegram.id) return 'already-linked';
  const owner = db.prepare('SELECT id FROM users WHERE telegram_user_id = ? AND id <> ?').get(telegram.id, userId) as Row | undefined;
  if (owner) return 'taken';
  releaseTelegramUsername(telegram.username, userId);
  db.prepare('UPDATE users SET telegram_user_id = ?, telegram_name = ?, telegram_username = ? WHERE id = ?').run(telegram.id, telegram.name, telegram.username ?? '', userId);
  return 'linked';
}

/**
 * Telegram usernames can be changed and then taken by someone else. When an
 * account shows up with an @username another account still has stored, that
 * one is out of date: clear it, so the username only ever finds its current
 * owner (for sign-in and password reset).
 */
function releaseTelegramUsername(username: string | null, keepUserId: string) {
  if (!username) return;
  getDb().prepare("UPDATE users SET telegram_username = '' WHERE telegram_username = ? COLLATE NOCASE AND id <> ?").run(username, keepUserId);
}

/** The account linked to this Telegram @username (without the @; any case). Never the Tally account. */
export function getUserByTelegramUsername(username: string): UserRecord | null {
  const r = getDb().prepare("SELECT * FROM users WHERE telegram_username = ? COLLATE NOCASE AND telegram_username <> '' AND telegram_user_id IS NOT NULL AND id <> ?").get(username, TALLY_USER_ID) as Row | undefined;
  return r ? toUser(r) : null;
}

/** Refresh the stored name and @username of an already-linked Telegram account. `username` '' means "they have none". */
export function setTelegramIdentity(userId: string, name: string, username: string) {
  releaseTelegramUsername(username, userId);
  getDb().prepare('UPDATE users SET telegram_name = ?, telegram_username = ? WHERE id = ? AND telegram_user_id IS NOT NULL').run(name, username, userId);
}

export function insertSession(tokenHash: string, userId: string, kind: 'web' | 'mobile', expiresAt: Date) {
  getDb().prepare('INSERT INTO sessions (token_hash, user_id, kind, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(tokenHash, userId, kind, nowIso(), expiresAt.toISOString());
}

/** Suspended accounts never resolve to a session. Also records "last seen" (at most every 5 minutes). */
export function findSessionUser(tokenHash: string): UserRecord | null {
  const db = getDb();
  const now = nowIso();
  const r = db
    .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.suspended_at IS NULL')
    .get(tokenHash, now) as Row | undefined;
  if (!r) return null;
  const stale = new Date(Date.now() - 5 * 60_000).toISOString();
  if (!r.last_seen_at || String(r.last_seen_at) < stale) {
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now, String(r.id));
    r.last_seen_at = now;
  }
  return toUser(r);
}

export function deleteSession(tokenHash: string) {
  getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

// ─── Account link tokens (Telegram deep links) ───────────────────────────────

export function insertLinkToken(tokenHash: string, userId: string, platform: PlatformId, expiresAt: Date) {
  const db = getDb();
  db.prepare('DELETE FROM link_tokens WHERE user_id = ? AND platform = ? AND used_at IS NULL').run(userId, platform);
  db.prepare('INSERT INTO link_tokens (token_hash, user_id, platform, expires_at) VALUES (?, ?, ?, ?)').run(tokenHash, userId, platform, expiresAt.toISOString());
}

/** Atomically consume a token; returns the user id if it was valid. */
export function consumeLinkToken(tokenHash: string, platform: PlatformId): string | null {
  const r = getDb()
    .prepare('UPDATE link_tokens SET used_at = ? WHERE token_hash = ? AND platform = ? AND used_at IS NULL AND expires_at > ? RETURNING user_id')
    .get(nowIso(), tokenHash, platform, nowIso()) as Row | undefined;
  return r ? String(r.user_id) : null;
}

// ─── Channels ────────────────────────────────────────────────────────────────

export interface ChannelRecord extends Channel {
  userId: string | null;
  addedByExternalUser: string | null;
  /** When the channel was created on Telegram, once a history import or fetch has seen it. */
  telegramCreatedAt: string | null;
  /** How new posts arrive: pushed to the bot as an admin, or read every few minutes (proven with a description code). */
  trackedBy: TrackedBy;
  /** Kept to the people who run it: off the profile, explore, feeds and search for everyone else. */
  hidden: boolean;
}

export type TrackedBy = 'bot' | 'description';

function toChannel(r: Row): ChannelRecord {
  return {
    id: String(r.id),
    userId: str(r.user_id),
    platform: r.platform as PlatformId,
    externalId: String(r.external_id),
    title: String(r.title),
    handle: str(r.handle),
    status: r.status as ConnectionStatus,
    statusDetail: str(r.status_detail),
    source: r.source as DataSource,
    addedByExternalUser: str(r.added_by_external_user),
    connectedAt: String(r.connected_at),
    lastEventAt: str(r.last_event_at),
    memberCount: r.member_count == null ? null : Number(r.member_count),
    telegramCreatedAt: str(r.tg_created_at),
    trackedBy: r.tracked_by === 'description' ? 'description' : 'bot',
    hidden: Number(r.hidden ?? 0) === 1,
  };
}

export interface LiveStream {
  channelId: string;
  startedAt: string;
  endedAt: string | null;
  durationSec: number | null;
}

export interface ChannelChange {
  channelId: string;
  kind: 'photo' | 'photo_removed' | 'renamed';
  at: string;
  /** The Telegram service message that announced it. */
  messageId: string;
  /** For "renamed": the new name. */
  title: string | null;
}

/**
 * Record a live stream's start or end. An end closes the stream that started
 * before it; one whose start we never saw is added, starting `duration` earlier.
 * Each Telegram message is recorded once, however often it arrives.
 */
export function recordLiveStream(channelId: string, e: { messageId: string; at: string; phase: 'started' | 'ended'; durationSec: number | null }) {
  const db = getDb();
  transaction(() => {
    const seen = db.prepare('SELECT 1 FROM live_streams WHERE channel_id = ? AND (start_message_id = ? OR end_message_id = ?)').get(channelId, e.messageId, e.messageId);
    if (seen) return;
    if (e.phase === 'started') {
      db.prepare('INSERT INTO live_streams (id, channel_id, started_at, start_message_id) VALUES (?, ?, ?, ?)').run(randomUUID(), channelId, e.at, e.messageId);
      return;
    }
    const open = db.prepare('SELECT id FROM live_streams WHERE channel_id = ? AND ended_at IS NULL AND started_at <= ? ORDER BY started_at DESC LIMIT 1').get(channelId, e.at) as Row | undefined;
    if (open) {
      db.prepare('UPDATE live_streams SET ended_at = ?, duration_sec = ?, end_message_id = ? WHERE id = ?').run(e.at, e.durationSec, e.messageId, String(open.id));
    } else {
      const startedAt = new Date(Date.parse(e.at) - (e.durationSec ?? 0) * 1000).toISOString();
      db.prepare('INSERT INTO live_streams (id, channel_id, started_at, ended_at, duration_sec, end_message_id) VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), channelId, startedAt, e.at, e.durationSec, e.messageId);
    }
  });
}

export function listLiveStreams(channelIds: string[]): LiveStream[] {
  if (channelIds.length === 0) return [];
  const rows = getDb()
    .prepare(`SELECT channel_id, started_at, ended_at, duration_sec FROM live_streams WHERE channel_id IN (${channelIds.map(() => '?').join(',')}) ORDER BY started_at`)
    .all(...channelIds) as Row[];
  return rows.map((r) => ({ channelId: String(r.channel_id), startedAt: String(r.started_at), endedAt: str(r.ended_at), durationSec: r.duration_sec == null ? null : Number(r.duration_sec) }));
}

/** A channel's new photo or name, or its photo taken down, once per Telegram message however often it's seen (webhook, history fetch, import). */
export function recordChannelChange(channelId: string, c: { messageId: string; at: string; kind: ChannelChange['kind']; title: string | null }) {
  getDb().prepare('INSERT OR IGNORE INTO channel_changes (id, channel_id, kind, at, message_id, title) VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), channelId, c.kind, c.at, c.messageId, c.title);
}

export function listChannelChanges(channelIds: string[]): ChannelChange[] {
  if (channelIds.length === 0) return [];
  const rows = getDb()
    .prepare(`SELECT channel_id, kind, at, message_id, title FROM channel_changes WHERE channel_id IN (${channelIds.map(() => '?').join(',')}) ORDER BY at`)
    .all(...channelIds) as Row[];
  return rows.map((r): ChannelChange => ({
    channelId: String(r.channel_id),
    kind: r.kind === 'renamed' || r.kind === 'photo_removed' ? r.kind : 'photo',
    at: String(r.at),
    messageId: String(r.message_id),
    title: str(r.title),
  }));
}

/** Whether this message announced a new photo for the channel (so its picture may be shown). */
export function channelHasPhotoChange(channelId: string, messageId: string): boolean {
  return !!getDb().prepare("SELECT 1 FROM channel_changes WHERE channel_id = ? AND message_id = ? AND kind = 'photo'").get(channelId, messageId);
}

/** The channel's name, as Telegram just announced it. */
export function setChannelTitle(channelId: string, title: string) {
  getDb().prepare('UPDATE channels SET title = ? WHERE id = ?').run(title, channelId);
}

/** Record when the channel was created on Telegram (kept once known). */
export function setTelegramCreatedAt(channelId: string, iso: string) {
  getDb().prepare('UPDATE channels SET tg_created_at = COALESCE(tg_created_at, ?) WHERE id = ?').run(iso, channelId);
}

export function listChannels(userId: string): ChannelRecord[] {
  return (getDb().prepare('SELECT * FROM channels WHERE user_id = ? ORDER BY connected_at').all(userId) as Row[]).map(toChannel);
}

export function getChannel(id: string): ChannelRecord | null {
  const r = getDb().prepare('SELECT * FROM channels WHERE id = ?').get(id) as Row | undefined;
  return r ? toChannel(r) : null;
}

export function findChannel(platform: PlatformId, externalId: string): ChannelRecord | null {
  const r = getDb().prepare('SELECT * FROM channels WHERE platform = ? AND external_id = ?').get(platform, externalId) as Row | undefined;
  return r ? toChannel(r) : null;
}

export function upsertChannel(input: {
  platform: PlatformId;
  externalId: string;
  title: string;
  handle: string | null;
  status: ConnectionStatus;
  statusDetail: string | null;
  source: DataSource;
  userId?: string | null;
  addedByExternalUser?: string | null;
  memberCount?: number | null;
  at?: string;
}): ChannelRecord {
  const existing = findChannel(input.platform, input.externalId);
  const at = input.at ?? nowIso();
  const db = getDb();
  if (existing) {
    db.prepare(
      `UPDATE channels SET title = ?, handle = ?, status = ?, status_detail = ?,
         user_id = COALESCE(user_id, ?),
         added_by_external_user = COALESCE(?, added_by_external_user),
         member_count = COALESCE(?, member_count),
         source = CASE WHEN ? = 'live' THEN 'live' ELSE source END,
         last_event_at = ?
       WHERE id = ?`,
    ).run(input.title, input.handle, input.status, input.statusDetail, input.userId ?? null, input.addedByExternalUser ?? null, input.memberCount ?? null, input.source, at, existing.id);
    return getChannel(existing.id)!;
  }
  const id = randomUUID();
  db.prepare(
    `INSERT INTO channels (id, user_id, platform, external_id, title, handle, status, status_detail, source, added_by_external_user, connected_at, last_event_at, member_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, input.userId ?? null, input.platform, input.externalId, input.title, input.handle, input.status, input.statusDetail, input.source, input.addedByExternalUser ?? null, at, at, input.memberCount ?? null);
  return getChannel(id)!;
}

export function touchChannel(id: string, at: string) {
  getDb().prepare('UPDATE channels SET last_event_at = ? WHERE id = ?').run(at, id);
}

/** Claim unowned channels that this platform user added the bot to. */
export function claimChannelsAddedBy(platform: PlatformId, externalUserId: string, userId: string): number {
  const r = getDb()
    .prepare('UPDATE channels SET user_id = ? WHERE platform = ? AND added_by_external_user = ? AND user_id IS NULL')
    .run(userId, platform, externalUserId);
  return Number(r.changes);
}

export function setChannelTrackedBy(id: string, trackedBy: TrackedBy) {
  getDb().prepare('UPDATE channels SET tracked_by = ? WHERE id = ?').run(trackedBy, id);
}

/** Show a channel to everyone, or keep it to the people who run it. */
export function setChannelHidden(id: string, hidden: boolean): void {
  getDb().prepare('UPDATE channels SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id);
}

export function setChannelStatus(id: string, status: ConnectionStatus, detail: string | null) {
  getDb().prepare('UPDATE channels SET status = ?, status_detail = ? WHERE id = ?').run(status, detail, id);
}

export function deleteChannel(id: string) {
  getDb().prepare('DELETE FROM channels WHERE id = ?').run(id);
}

// ─── Posts ───────────────────────────────────────────────────────────────────

function toPost(r: Row): Post {
  return {
    id: String(r.id),
    channelId: String(r.channel_id),
    platform: r.platform as PlatformId,
    externalId: String(r.external_id),
    publishedAt: String(r.published_at),
    editedAt: str(r.edited_at),
    kind: r.kind as Post['kind'],
    textPreview: str(r.text_preview),
    url: str(r.url),
    source: r.source as DataSource,
    metrics: JSON.parse(String(r.metrics_json)) as Post['metrics'],
    forwardedFrom: r.forwarded_from ? (JSON.parse(String(r.forwarded_from)) as Post['forwardedFrom']) : null,
    ...(Number(r.media_count) > 1 ? { mediaCount: Number(r.media_count) } : {}),
  };
}

/** Tally channels among a set of platform ids (forward sources), so a forward can link to its Tally page. */
export function channelsByExternalId(externalIds: string[]): Map<string, { id: string; handle: string | null }> {
  const out = new Map<string, { id: string; handle: string | null }>();
  const ids = [...new Set(externalIds)];
  if (ids.length === 0) return out;
  const rows = getDb()
    .prepare(`SELECT id, handle, external_id FROM channels WHERE platform = 'telegram' AND user_id IS NOT NULL AND external_id IN (${ids.map(() => '?').join(',')})`)
    .all(...ids) as Row[];
  for (const r of rows) out.set(String(r.external_id), { id: String(r.id), handle: str(r.handle) });
  return out;
}

export function listPostsForUser(userId: string): Post[] {
  return (
    getDb()
      .prepare(
        `SELECT p.*, c.platform FROM posts p JOIN channels c ON c.id = p.channel_id
         WHERE c.user_id = ? ORDER BY p.published_at`,
      )
      .all(userId) as Row[]
  ).map(toPost);
}

/** Insert or update a post. Returns true when it was new. */
export function listPostsForChannel(channelId: string): Post[] {
  return (
    getDb()
      .prepare(`SELECT p.*, c.platform FROM posts p JOIN channels c ON c.id = p.channel_id WHERE c.id = ? ORDER BY p.published_at`)
      .all(channelId) as Row[]
  ).map(toPost);
}

/** A channel by its public @handle (any case) or its Tally id, as used in /c/<ref> links. */
export function findChannelByRef(ref: string): ChannelRecord | null {
  const clean = ref.replace(/^@/, '');
  const r = getDb().prepare('SELECT * FROM channels WHERE id = ? OR (handle IS NOT NULL AND handle = ? COLLATE NOCASE) ORDER BY id = ? DESC LIMIT 1').get(clean, clean, clean) as
    | Row
    | undefined;
  return r ? toChannel(r) : null;
}

export function upsertPost(channelId: string, post: NormalizedPost, source: DataSource): boolean {
  const db = getDb();
  // An item of an album we already hold (an edit, a re-import) updates that album.
  const member = db.prepare('SELECT post_id FROM post_members WHERE channel_id = ? AND external_id = ?').get(channelId, post.externalId) as Row | undefined;
  if (post.groupId || member) return savepoint(() => upsertAlbumItem(channelId, post, source, member ? String(member.post_id) : null));
  const existing = db.prepare('SELECT id, metrics_json FROM posts WHERE channel_id = ? AND external_id = ?').get(channelId, post.externalId) as Row | undefined;
  if (existing) {
    const metrics = { ...(JSON.parse(String(existing.metrics_json)) as object), ...(post.metrics ?? {}) };
    db.prepare('UPDATE posts SET edited_at = COALESCE(?, edited_at), kind = ?, text_preview = ?, url = COALESCE(?, url), metrics_json = ?, forwarded_from = COALESCE(?, forwarded_from) WHERE id = ?').run(
      post.editedAt ?? null,
      post.kind,
      post.textPreview,
      post.url,
      JSON.stringify(metrics),
      post.forwardedFrom ? JSON.stringify(post.forwardedFrom) : null,
      String(existing.id),
    );
    return false;
  }
  db.prepare(
    `INSERT INTO posts (id, channel_id, external_id, published_at, edited_at, kind, text_preview, url, source, metrics_json, forwarded_from)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    randomUUID(),
    channelId,
    post.externalId,
    post.publishedAt,
    post.editedAt ?? null,
    post.kind,
    post.textPreview,
    post.url,
    source,
    JSON.stringify(post.metrics ?? {}),
    post.forwardedFrom ? JSON.stringify(post.forwardedFrom) : null,
  );
  return true;
}

// ─── Albums ─────────────────────────────────────────────────────────────────
//
// Telegram sends an album (photos, videos or files sent together) as one
// message per item, sharing a group id. Tally stores it as one post, as
// Telegram shows it: one row in `posts` with a row per item in
// `post_members`. The post's id, time, caption, kind and metrics are derived
// from its items (see recomputeAlbum).

type Metrics = Partial<Record<MetricKey, MetricValue>>;

/** Run album writes atomically, whether or not the caller is already in a transaction. */
function savepoint<T>(fn: () => T): T {
  const db = getDb();
  db.exec('SAVEPOINT album');
  try {
    const result = fn();
    db.exec('RELEASE album');
    return result;
  } catch (e) {
    db.exec('ROLLBACK TO album');
    db.exec('RELEASE album');
    throw e;
  }
}

/** The post that holds this message: an album it's an item of, or its own post. */
function postHolding(channelId: string, externalId: string): Row | undefined {
  return getDb()
    .prepare(
      `SELECT * FROM posts WHERE id = COALESCE(
         (SELECT post_id FROM post_members WHERE channel_id = ? AND external_id = ?),
         (SELECT id FROM posts WHERE channel_id = ? AND external_id = ?))`,
    )
    .get(channelId, externalId, channelId, externalId) as Row | undefined;
}

/** A post that was stored on its own becomes the first item of an album. */
function ensureItems(post: Row) {
  getDb()
    .prepare(
      `INSERT OR IGNORE INTO post_members (channel_id, external_id, post_id, published_at, edited_at, kind, text_preview, url, metrics_json)
       SELECT channel_id, external_id, id, published_at, edited_at, kind, text_preview, url, metrics_json FROM posts
       WHERE id = ? AND NOT EXISTS (SELECT 1 FROM post_members WHERE post_id = ?)`,
    )
    .run(String(post.id), String(post.id));
}

/** Group ids Tally made up for an import without them; Telegram's real id replaces one. */
const isGuessedGroup = (id: unknown) => typeof id !== 'string' || id.startsWith('export:');

/**
 * Put message `externalId`, if stored, into album `groupId`, moving it out of
 * any post it was in. Returns the album's post id, or null when neither the
 * album nor the message is stored yet.
 */
function joinAlbum(channelId: string, externalId: string, groupId: string): string | null {
  const db = getDb();
  const album = db.prepare('SELECT * FROM posts WHERE channel_id = ? AND group_id = ?').get(channelId, groupId) as Row | undefined;
  const holder = postHolding(channelId, externalId);
  if (!album) {
    if (!holder) return null;
    // The first item we see: its post becomes the album, unless it's already in a real one.
    if (!isGuessedGroup(holder.group_id)) return String(holder.id);
    ensureItems(holder);
    db.prepare('UPDATE posts SET group_id = ? WHERE id = ?').run(groupId, String(holder.id));
    return String(holder.id);
  }
  ensureItems(album);
  if (holder && holder.id !== album.id) {
    ensureItems(holder);
    db.prepare('UPDATE post_members SET post_id = ? WHERE channel_id = ? AND external_id = ?').run(String(album.id), channelId, externalId);
    // Fix up the post it left first, so the two never claim the same message id.
    recomputeAlbum(String(holder.id));
    recomputeAlbum(String(album.id));
  }
  return String(album.id);
}

function upsertAlbumItem(channelId: string, post: NormalizedPost, source: DataSource, memberOf: string | null): boolean {
  const db = getDb();
  let postId = post.groupId ? joinAlbum(channelId, post.externalId, post.groupId) : memberOf;
  let isNew = false;
  if (!postId) {
    postId = randomUUID();
    isNew = true;
    db.prepare(
      `INSERT INTO posts (id, channel_id, external_id, published_at, edited_at, kind, text_preview, url, source, metrics_json, forwarded_from, group_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)`,
    ).run(
      postId,
      channelId,
      post.externalId,
      post.publishedAt,
      post.editedAt ?? null,
      post.kind,
      post.textPreview,
      post.url,
      source,
      post.forwardedFrom ? JSON.stringify(post.forwardedFrom) : null,
      post.groupId ?? null,
    );
  } else if (post.forwardedFrom) {
    db.prepare('UPDATE posts SET forwarded_from = COALESCE(forwarded_from, ?) WHERE id = ?').run(JSON.stringify(post.forwardedFrom), postId);
  }
  const prev = db.prepare('SELECT metrics_json FROM post_members WHERE channel_id = ? AND external_id = ?').get(channelId, post.externalId) as Row | undefined;
  const metrics = { ...(prev ? (JSON.parse(String(prev.metrics_json)) as Metrics) : {}), ...(post.metrics ?? {}) };
  db.prepare(
    `INSERT INTO post_members (channel_id, external_id, post_id, published_at, edited_at, kind, text_preview, url, metrics_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (channel_id, external_id) DO UPDATE SET
       post_id = excluded.post_id, edited_at = COALESCE(excluded.edited_at, edited_at), kind = excluded.kind,
       text_preview = excluded.text_preview, url = COALESCE(excluded.url, url), metrics_json = excluded.metrics_json`,
  ).run(channelId, post.externalId, postId, post.publishedAt, post.editedAt ?? null, post.kind, post.textPreview, post.url, JSON.stringify(metrics));
  recomputeAlbum(postId);
  return isNew;
}

/**
 * An album's totals across its items. Every item carries the album's views,
 * so take the highest; reactions sit on individual items, so add them up.
 */
export function albumMetrics(items: Metrics[]): Metrics {
  const out: Metrics = {};
  for (const m of items) {
    for (const [key, v] of Object.entries(m) as [MetricKey, MetricValue][]) {
      const cur = out[key];
      if (!cur) {
        out[key] = { ...v, ...(v.breakdown ? { breakdown: v.breakdown.map((b) => ({ ...b })) } : {}) };
        continue;
      }
      const observedAt = v.observedAt > cur.observedAt ? v.observedAt : cur.observedAt;
      if (key === 'reactions') {
        const byLabel = new Map((cur.breakdown ?? []).map((b) => [b.label, b.count]));
        for (const b of v.breakdown ?? []) byLabel.set(b.label, (byLabel.get(b.label) ?? 0) + b.count);
        const breakdown = [...byLabel].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
        out[key] = { value: cur.value + v.value, ...(breakdown.length ? { breakdown } : {}), observedAt };
      } else {
        out[key] = { value: Math.max(cur.value, v.value), observedAt };
      }
    }
  }
  return out;
}

/** Re-derive an album post from its items; an album left with no items is deleted. */
function recomputeAlbum(postId: string) {
  const db = getDb();
  const items = db.prepare('SELECT * FROM post_members WHERE post_id = ? ORDER BY CAST(external_id AS INTEGER)').all(postId) as Row[];
  if (items.length === 0) {
    db.prepare('DELETE FROM posts WHERE id = ?').run(postId);
    return;
  }
  const first = items[0]!;
  const kinds = new Set(items.map((i) => String(i.kind)));
  // Telegram only mixes photos with videos; such an album counts as photos.
  const kind = kinds.size === 1 ? String(first.kind) : 'photo';
  const edited = items.map((i) => str(i.edited_at)).filter((x): x is string => !!x).sort().at(-1) ?? null;
  db.prepare(
    `UPDATE posts SET external_id = ?, published_at = ?, edited_at = COALESCE(?, edited_at), kind = ?, text_preview = ?,
       url = COALESCE(?, url), metrics_json = ?, media_count = ? WHERE id = ?`,
  ).run(
    String(first.external_id),
    items.map((i) => String(i.published_at)).sort()[0]!,
    edited,
    kind,
    // The caption, which Telegram keeps on whichever item it was typed under.
    items.map((i) => str(i.text_preview)).find((t) => !!t) ?? null,
    str(first.url) ?? items.map((i) => str(i.url)).find((u) => !!u) ?? null,
    JSON.stringify(albumMetrics(items.map((i) => JSON.parse(String(i.metrics_json)) as Metrics))),
    items.length,
    postId,
  );
}

/**
 * Regroup stored messages into albums, for posts stored before Tally knew
 * about albums. `items` pairs message ids with Telegram's album id.
 */
export function groupStoredMessages(channelId: string, items: { externalId: string; groupId: string }[]): number {
  let moved = 0;
  for (const { externalId, groupId } of items) {
    const before = postHolding(channelId, externalId);
    if (!before || before.group_id === groupId) continue;
    savepoint(() => joinAlbum(channelId, externalId, groupId));
    moved += 1;
  }
  return moved;
}

/** Merge metric values into a stored post. Returns false if the post is unknown. */
export function mergePostMetrics(channelId: string, externalId: string, metrics: Partial<Record<MetricKey, MetricValue>>): boolean {
  const db = getDb();
  const item = db.prepare('SELECT post_id, metrics_json FROM post_members WHERE channel_id = ? AND external_id = ?').get(channelId, externalId) as Row | undefined;
  if (item) {
    const merged = { ...(JSON.parse(String(item.metrics_json)) as object), ...metrics };
    savepoint(() => {
      db.prepare('UPDATE post_members SET metrics_json = ? WHERE channel_id = ? AND external_id = ?').run(JSON.stringify(merged), channelId, externalId);
      recomputeAlbum(String(item.post_id));
    });
    return true;
  }
  const r = db.prepare('SELECT id, metrics_json FROM posts WHERE channel_id = ? AND external_id = ?').get(channelId, externalId) as Row | undefined;
  if (!r) return false;
  const merged = { ...(JSON.parse(String(r.metrics_json)) as object), ...metrics };
  db.prepare('UPDATE posts SET metrics_json = ? WHERE id = ?').run(JSON.stringify(merged), String(r.id));
  return true;
}

export function parkMetrics(platform: PlatformId, channelExternalId: string, postExternalId: string, metrics: Partial<Record<MetricKey, MetricValue>>) {
  getDb()
    .prepare(
      `INSERT INTO pending_metrics (platform, channel_external_id, post_external_id, metrics_json, received_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (platform, channel_external_id, post_external_id) DO UPDATE SET metrics_json = excluded.metrics_json, received_at = excluded.received_at`,
    )
    .run(platform, channelExternalId, postExternalId, JSON.stringify(metrics), nowIso());
}

export function takeParkedMetrics(platform: PlatformId, channelExternalId: string, postExternalId: string): Partial<Record<MetricKey, MetricValue>> | null {
  const r = getDb()
    .prepare('DELETE FROM pending_metrics WHERE platform = ? AND channel_external_id = ? AND post_external_id = ? RETURNING metrics_json')
    .get(platform, channelExternalId, postExternalId) as Row | undefined;
  return r ? (JSON.parse(String(r.metrics_json)) as Partial<Record<MetricKey, MetricValue>>) : null;
}

/** Connected Telegram channels with real posts, for the background metrics refresh. */
/** Telegram channels the bot is in (it has heard from them live) that no account has claimed. */
export function listUnclaimedLiveChannels(limit = 50): ChannelRecord[] {
  return (
    getDb()
      .prepare("SELECT * FROM channels WHERE platform = 'telegram' AND source = 'live' AND user_id IS NULL AND status <> 'disconnected' ORDER BY COALESCE(last_event_at, connected_at) DESC LIMIT ?")
      .all(limit) as Row[]
  ).map(toChannel);
}

/**
 * What the sitemap lists: public, unsuspended creators who track at least one
 * channel, and those channels, each with its latest post time.
 */
export function listSitemapEntries(): { profiles: { handle: string; lastPostAt: string | null }[]; channels: { id: string; handle: string | null; lastPostAt: string | null }[] } {
  const db = getDb();
  const channels = (
    db
      .prepare(
        `SELECT c.id, c.handle, c.user_id, (SELECT MAX(p.published_at) FROM posts p WHERE p.channel_id = c.id) AS last_post_at
         FROM channels c JOIN users u ON u.id = c.user_id
         WHERE COALESCE(u.profile_public, 1) = 1 AND u.suspended_at IS NULL AND c.hidden = 0
         ORDER BY c.connected_at`,
      )
      .all() as Row[]
  ).map((r) => ({ id: String(r.id), handle: str(r.handle), userId: String(r.user_id), lastPostAt: str(r.last_post_at) }));
  const latest = new Map<string, string | null>();
  for (const c of channels) {
    const prev = latest.get(c.userId) ?? null;
    latest.set(c.userId, prev && (!c.lastPostAt || prev > c.lastPostAt) ? prev : c.lastPostAt);
  }
  const users = db.prepare(`SELECT id, handle FROM users WHERE id IN (${[...latest.keys()].map(() => '?').join(',') || 'NULL'})`).all(...latest.keys()) as Row[];
  return {
    profiles: users.map((u) => ({ handle: String(u.handle), lastPostAt: latest.get(String(u.id)) ?? null })),
    channels: channels.map(({ id, handle, lastPostAt }) => ({ id, handle, lastPostAt })),
  };
}

export function listLiveTelegramChannels(): ChannelRecord[] {
  return (
    getDb().prepare("SELECT * FROM channels WHERE platform = 'telegram' AND source = 'live' AND status = 'active' AND user_id IS NOT NULL ORDER BY connected_at").all() as Row[]
  ).map(toChannel);
}

/** Public channels connected with a description code: the bot isn't in them, so their new posts are read every few minutes. */
export function listDescriptionTrackedChannels(): ChannelRecord[] {
  return (
    getDb()
      .prepare("SELECT * FROM channels WHERE platform = 'telegram' AND source = 'live' AND status = 'active' AND user_id IS NOT NULL AND tracked_by = 'description' AND handle IS NOT NULL ORDER BY connected_at")
      .all() as Row[]
  ).map(toChannel);
}

/** Message ids of a channel's posts, oldest first; only those published at or after `since` when given. */
export function listPostMessageIds(channelId: string, since: string | null = null): number[] {
  // Every item of an album too: each has its own views and reactions.
  const rows = getDb()
    .prepare(
      `SELECT external_id FROM posts WHERE channel_id = ? AND published_at >= ?
       UNION SELECT external_id FROM post_members WHERE channel_id = ? AND published_at >= ?`,
    )
    .all(channelId, since ?? '', channelId, since ?? '') as Row[];
  return rows
    .map((r) => Number(r.external_id))
    .filter((n) => Number.isInteger(n) && n > 0)
    .sort((a, b) => a - b);
}

export function maxExternalPostId(channelId: string): number {
  const r = getDb()
    .prepare(
      `SELECT MAX(m) AS m FROM (SELECT MAX(CAST(external_id AS INTEGER)) AS m FROM posts WHERE channel_id = ?
       UNION ALL SELECT MAX(CAST(external_id AS INTEGER)) FROM post_members WHERE channel_id = ?)`,
    )
    .get(channelId, channelId) as Row;
  return Number(r.m ?? 0);
}

/** Record an inbound update id; false if we've already processed it. */
export function markUpdateProcessed(platform: PlatformId, updateId: string): boolean {
  const r = getDb().prepare('INSERT OR IGNORE INTO processed_updates (platform, update_id, received_at) VALUES (?, ?, ?)').run(platform, updateId, nowIso());
  return Number(r.changes) === 1;
}

// ─── Reminders ───────────────────────────────────────────────────────────────

export type ReminderStatus = 'sending' | 'sent' | 'retry' | 'failed' | 'no_recipient';
export const MAX_REMINDER_ATTEMPTS = 3;

export interface ReminderLogEntry {
  key: string;
  localDate: string;
  status: ReminderStatus;
  attempts: number;
  message: string;
  lastError: string | null;
  updatedAt: string;
}

const toLog = (r: Row): ReminderLogEntry => ({
  key: String(r.key),
  localDate: String(r.local_date),
  status: r.status as ReminderStatus,
  attempts: Number(r.attempts),
  message: String(r.message),
  lastError: str(r.last_error),
  updatedAt: String(r.updated_at),
});

/** Keys that should not be sent again (everything except retryable failures). */
export function settledReminderKeys(userId: string): Set<string> {
  const rows = getDb().prepare("SELECT key FROM reminder_log WHERE user_id = ? AND NOT (status = 'retry' AND attempts < ?)").all(userId, MAX_REMINDER_ATTEMPTS) as Row[];
  return new Set(rows.map((r) => String(r.key)));
}

/**
 * Claim the right to send a reminder. Inserts a new row, or re-claims a
 * retryable one. Only one caller can win, even with overlapping cron runs.
 */
export function claimReminder(key: string, userId: string, localDate: string, message: string): boolean {
  const db = getDb();
  const now = nowIso();
  const inserted = db
    .prepare("INSERT OR IGNORE INTO reminder_log (key, user_id, local_date, status, attempts, message, created_at, updated_at) VALUES (?, ?, ?, 'sending', 1, ?, ?, ?)")
    .run(key, userId, localDate, message, now, now);
  if (Number(inserted.changes) === 1) return true;
  const retried = db
    .prepare("UPDATE reminder_log SET status = 'sending', attempts = attempts + 1, updated_at = ? WHERE key = ? AND status = 'retry' AND attempts < ?")
    .run(now, key, MAX_REMINDER_ATTEMPTS);
  return Number(retried.changes) === 1;
}

export function finishReminder(key: string, status: Exclude<ReminderStatus, 'sending'>, error: string | null = null) {
  getDb().prepare('UPDATE reminder_log SET status = ?, last_error = ?, updated_at = ? WHERE key = ?').run(status, error, nowIso(), key);
}

export function recentReminders(userId: string, limit = 5): ReminderLogEntry[] {
  return (getDb().prepare('SELECT * FROM reminder_log WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?').all(userId, limit) as Row[]).map(toLog);
}

// ─── Development outbox ──────────────────────────────────────────────────────

export function addDevOutbox(userId: string, text: string) {
  getDb().prepare('INSERT INTO dev_outbox (user_id, text, created_at) VALUES (?, ?, ?)').run(userId, text, nowIso());
}

export function listDevOutbox(userId: string, limit = 5): { text: string; createdAt: string }[] {
  return (getDb().prepare('SELECT text, created_at FROM dev_outbox WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit) as Row[]).map((r) => ({
    text: String(r.text),
    createdAt: String(r.created_at),
  }));
}

// ─── Profiles, follows & stars ───────────────────────────────────────────────

export function handleTaken(handle: string, exceptUserId: string | null = null): boolean {
  const r = getDb().prepare('SELECT id FROM users WHERE handle = ?').get(handle) as Row | undefined;
  return !!r && r.id !== exceptUserId;
}

export function getUserByHandle(handle: string): UserRecord | null {
  const r = getDb().prepare('SELECT * FROM users WHERE handle = ?').get(handle) as Row | undefined;
  return r ? toUser(r) : null;
}

/** Returns false when the handle is already taken. */
export function updateProfile(
  userId: string,
  input: { name: string; handle: string; bio: string | null; profilePublic: boolean; website: string | null; socials: string[] },
): boolean {
  if (handleTaken(input.handle, userId)) return false;
  try {
    getDb()
      .prepare('UPDATE users SET name = ?, handle = ?, bio = ?, profile_public = ?, website = ?, socials_json = ? WHERE id = ?')
      .run(input.name, input.handle, input.bio, input.profilePublic ? 1 : 0, input.website, JSON.stringify(input.socials), userId);
  } catch (e) {
    if (e instanceof Error && /UNIQUE/.test(e.message)) return false;
    throw e;
  }
  return true;
}

export function setAvatar(userId: string, url: string | null) {
  getDb().prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(url, userId);
}

export function follow(followerId: string, followeeId: string) {
  if (followerId === followeeId) return;
  getDb().prepare('INSERT OR IGNORE INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)').run(followerId, followeeId, nowIso());
}

export function unfollow(followerId: string, followeeId: string) {
  getDb().prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').run(followerId, followeeId);
}

export function isFollowing(followerId: string, followeeId: string): boolean {
  return !!getDb().prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(followerId, followeeId);
}

/** Counts only public accounts, matching what the lists show. */
export function followCounts(userId: string): { followers: number; following: number } {
  const db = getDb();
  const followers = db
    .prepare('SELECT COUNT(*) AS n FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.followee_id = ? AND u.profile_public = 1')
    .get(userId) as { n: number };
  const following = db
    .prepare('SELECT COUNT(*) AS n FROM follows f JOIN users u ON u.id = f.followee_id WHERE f.follower_id = ? AND u.profile_public = 1')
    .get(userId) as { n: number };
  return { followers: Number(followers.n), following: Number(following.n) };
}

export interface ProfileSummary {
  id: string;
  name: string;
  handle: string;
  bio: string | null;
  avatarUrl: string | null;
  followers: number;
  posts: number;
}

const SUMMARY_COLUMNS = `u.id, u.name, u.handle, u.bio, u.avatar_url,
  (SELECT COUNT(*) FROM follows f2 JOIN users fu ON fu.id = f2.follower_id WHERE f2.followee_id = u.id AND fu.profile_public = 1) AS followers,
  (SELECT COUNT(*) FROM posts p JOIN channels c ON c.id = p.channel_id WHERE c.user_id = u.id) AS posts`;

function toSummary(r: Row): ProfileSummary {
  return { id: String(r.id), name: String(r.name), handle: String(r.handle), bio: str(r.bio), avatarUrl: str(r.avatar_url), followers: Number(r.followers), posts: Number(r.posts) };
}

export function listFollowers(userId: string, limit = 100): ProfileSummary[] {
  return (
    getDb()
      .prepare(
        `SELECT ${SUMMARY_COLUMNS} FROM follows f JOIN users u ON u.id = f.follower_id
         WHERE f.followee_id = ? AND u.profile_public = 1 ORDER BY f.created_at DESC LIMIT ?`,
      )
      .all(userId, limit) as Row[]
  ).map(toSummary);
}

export function listFollowing(userId: string, limit = 100): ProfileSummary[] {
  return (
    getDb()
      .prepare(
        `SELECT ${SUMMARY_COLUMNS} FROM follows f JOIN users u ON u.id = f.followee_id
         WHERE f.follower_id = ? AND u.profile_public = 1 ORDER BY f.created_at DESC LIMIT ?`,
      )
      .all(userId, limit) as Row[]
  ).map(toSummary);
}

/** Public creators who have at least one channel, most followed first. */
/**
 * Public people for Explore: channel owners, and contributors (people who help
 * run, as Telegram admins, a channel someone with a public profile connected).
 * Never the Tally account, which helps run every channel.
 */
export function listPublicProfiles(limit = 24): (ProfileSummary & { ownsChannel: boolean })[] {
  return (
    getDb()
      .prepare(
        `SELECT * FROM (
           SELECT ${SUMMARY_COLUMNS},
             EXISTS (SELECT 1 FROM channels c WHERE c.user_id = u.id AND c.hidden = 0) AS owns,
             EXISTS (SELECT 1 FROM channel_admins a JOIN channels c ON c.id = a.channel_id JOIN users o ON o.id = c.user_id
                     WHERE a.telegram_user_id = u.telegram_user_id AND o.id <> u.id AND o.profile_public = 1 AND o.suspended_at IS NULL AND c.hidden = 0) AS helps
           FROM users u
           WHERE u.profile_public = 1 AND u.suspended_at IS NULL AND u.id <> ?
         ) WHERE owns OR helps
         ORDER BY followers DESC, posts DESC LIMIT ?`,
      )
      .all(TALLY_USER_ID, limit) as Row[]
  ).map((r) => ({ ...toSummary(r), ownsChannel: Number(r.owns) === 1 }));
}

// ─── Search (Explore) ───────────────────────────────────────────────────────
//
// Finds what anyone can already open: people with a public profile, and the
// channels on their profiles. Matches handles, names and channel titles
// (never emails or linked Telegram accounts). Best first: an exact handle,
// then names starting with the term, then any match; ties by popularity.

/** The term for LIKE, with wildcards escaped; null when there's nothing to search for. */
function searchTerm(q: string): { exact: string; prefix: string; word: string; any: string } | null {
  const term = q.trim().replace(/^@/, '').slice(0, 60);
  if (!term) return null;
  const e = term.replace(/[%_\\]/g, (c) => `\\${c}`);
  return { exact: term, prefix: `${e}%`, word: `% ${e}%`, any: `%${e}%` };
}

export function searchPeople(q: string, limit = 20): ProfileSummary[] {
  const t = searchTerm(q);
  if (!t) return [];
  return (
    getDb()
      .prepare(
        `SELECT ${SUMMARY_COLUMNS},
           CASE WHEN u.handle = ?1 COLLATE NOCASE THEN 0
                WHEN u.handle LIKE ?2 ESCAPE '\\' OR u.name LIKE ?2 ESCAPE '\\' THEN 1
                WHEN u.name LIKE ?3 ESCAPE '\\' THEN 2 ELSE 3 END AS rank
         FROM users u
         WHERE u.profile_public = 1 AND u.suspended_at IS NULL AND (u.handle LIKE ?4 ESCAPE '\\' OR u.name LIKE ?4 ESCAPE '\\')
         ORDER BY rank, followers DESC, posts DESC, u.created_at DESC LIMIT ?5`,
      )
      .all(t.exact, t.prefix, t.word, t.any, limit) as Row[]
  ).map(toSummary);
}

export interface ChannelSearchResult {
  channel: ChannelRecord;
  owner: { name: string; handle: string };
  posts: number;
  stars: number;
}

export function searchChannels(q: string, limit = 20): ChannelSearchResult[] {
  const t = searchTerm(q);
  if (!t) return [];
  const rows = getDb()
    .prepare(
      `SELECT c.*, u.name AS owner_name, u.handle AS owner_handle,
         (SELECT COUNT(*) FROM posts p WHERE p.channel_id = c.id) AS post_count,
         (SELECT COUNT(*) FROM channel_stars s WHERE s.channel_id = c.id) AS star_count,
         CASE WHEN c.handle = ?1 COLLATE NOCASE THEN 0
              WHEN c.handle LIKE ?2 ESCAPE '\\' OR c.title LIKE ?2 ESCAPE '\\' THEN 1
              WHEN c.title LIKE ?3 ESCAPE '\\' THEN 2 ELSE 3 END AS rank
       FROM channels c JOIN users u ON u.id = c.user_id
       WHERE u.profile_public = 1 AND u.suspended_at IS NULL AND c.hidden = 0 AND (c.title LIKE ?4 ESCAPE '\\' OR c.handle LIKE ?4 ESCAPE '\\')
       ORDER BY rank, star_count DESC, c.member_count DESC NULLS LAST, post_count DESC LIMIT ?5`,
    )
    .all(t.exact, t.prefix, t.word, t.any, limit) as Row[];
  return rows.map((r) => ({ channel: toChannel(r), owner: { name: String(r.owner_name), handle: String(r.owner_handle) }, posts: Number(r.post_count), stars: Number(r.star_count) }));
}

/**
 * Channels for Explore: every channel on a public profile, most starred
 * first, then by subscribers and posts.
 */
export function listPublicChannels(limit = 24): ChannelRecord[] {
  return (
    getDb()
      .prepare(
        `SELECT c.*,
           (SELECT COUNT(*) FROM channel_stars s WHERE s.channel_id = c.id) AS star_count,
           (SELECT COUNT(*) FROM posts p WHERE p.channel_id = c.id) AS post_count
         FROM channels c JOIN users u ON u.id = c.user_id
         WHERE u.profile_public = 1 AND u.suspended_at IS NULL AND c.hidden = 0
         ORDER BY star_count DESC, c.member_count DESC NULLS LAST, post_count DESC, c.title COLLATE NOCASE LIMIT ?`,
      )
      .all(limit) as Row[]
  ).map(toChannel);
}

/**
 * Channels this person starred, most recent first: those on public profiles,
 * and their own. A channel whose owner went private or was suspended drops
 * out (its page wouldn't open) and comes back if that changes.
 */
export function listStarredChannels(userId: string): ChannelRecord[] {
  return (
    getDb()
      .prepare(
        `SELECT c.* FROM channel_stars s
         JOIN channels c ON c.id = s.channel_id
         JOIN users u ON u.id = c.user_id
         WHERE s.user_id = ? AND (u.id = ? OR (u.profile_public = 1 AND u.suspended_at IS NULL AND c.hidden = 0))
         ORDER BY s.created_at DESC`,
      )
      .all(userId, userId) as Row[]
  ).map(toChannel);
}

// ─── Overview: the feed ─────────────────────────────────────────────────────
//
// The dashboard's middle column: posts from the person's own channels, the
// channels they starred and the channels of creators they follow, with
// posts from other public channels mixed in as suggestions. Same visibility
// rule as above. The rows only say which posts exist; their full text and
// pictures are read from Telegram when the feed is shown (see
// server/liveFeed.ts) and never stored.

export interface FeedPostRow extends Post {
  /** Telegram message ids of every item, the post's own first (several for an album). */
  messageIds: number[];
  /** In one of the viewer's own channels. */
  yours: boolean;
  /** Reactions, for picking suggestions. */
  reactions: number;
  /** Likes and saves given on Tally, for ranking. */
  likeCount: number;
  saveCount: number;
  /** How many of the people the viewer follows liked it. */
  friendLikes: number;
  /** The viewer liked or saved it. */
  markedByMe: boolean;
}

const FEED_COLUMNS = `p.*, c.platform, c.user_id = ?1 AS yours,
  COALESCE(CAST(json_extract(p.metrics_json, '$.reactions.value') AS INTEGER), 0) AS reactions,
  (SELECT group_concat(m.external_id) FROM post_members m WHERE m.post_id = p.id) AS member_ids,
  (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS n_likes,
  (SELECT COUNT(*) FROM post_saves s WHERE s.post_id = p.id) AS n_saves,
  (SELECT COUNT(*) FROM post_likes l JOIN follows f ON f.followee_id = l.user_id AND f.follower_id = ?1 WHERE l.post_id = p.id) AS n_friend_likes,
  (EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = ?1) OR EXISTS (SELECT 1 FROM post_saves s WHERE s.post_id = p.id AND s.user_id = ?1)) AS marked_by_me`;
/** How much Tally's own likes and saves weigh against Telegram's reactions when picking posts: a like as 4 reactions, a save as 5. */
const TALLY_WEIGHT = `(reactions + 4 * n_likes + 5 * n_saves)`;
const FOLLOWED = `(c.id IN (SELECT channel_id FROM channel_stars WHERE user_id = ?1) OR c.user_id IN (SELECT followee_id FROM follows WHERE follower_id = ?1))`;

function toFeedRow(r: Row): FeedPostRow {
  const ids = [String(r.external_id), ...String(r.member_ids ?? '').split(',')].map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return {
    ...toPost(r),
    messageIds: [...new Set(ids)].sort((a, b) => a - b),
    yours: Number(r.yours) === 1,
    reactions: Number(r.reactions ?? 0),
    likeCount: Number(r.n_likes ?? 0),
    saveCount: Number(r.n_saves ?? 0),
    friendLikes: Number(r.n_friend_likes ?? 0),
    markedByMe: Number(r.marked_by_me ?? 0) === 1,
  };
}

/** Newest posts in your own channels and the ones you follow or starred, published in [since, before). */
export function followingPosts(userId: string, before: string | null, since: string, limit: number): FeedPostRow[] {
  return (
    getDb()
      .prepare(
        `SELECT ${FEED_COLUMNS}
         FROM posts p JOIN channels c ON c.id = p.channel_id JOIN users o ON o.id = c.user_id
         WHERE (c.user_id = ?1 OR (o.profile_public = 1 AND o.suspended_at IS NULL AND c.hidden = 0 AND ${FOLLOWED}))
           AND (?2 IS NULL OR p.published_at < ?2) AND p.published_at >= ?3
         ORDER BY p.published_at DESC LIMIT ?4`,
      )
      .all(userId, before, since, limit) as Row[]
  ).map(toFeedRow);
}

/** How long a post counts as seen in the For you feed. */
export const FEED_SEEN_DAYS = 14;

/** Posts the person scrolled past in the feed (ids of posts that exist; at most 200 at a time). */
export function markPostsSeen(userId: string, postIds: string[], at = nowIso()): number {
  const ids = [...new Set(postIds)].slice(0, 200);
  if (ids.length === 0) return 0;
  return Number(
    getDb()
      .prepare(
        `INSERT INTO feed_seen (user_id, post_id, seen_at)
         SELECT ?, id, ? FROM posts WHERE id IN (${ids.map(() => '?').join(',')})
         ON CONFLICT (user_id, post_id) DO UPDATE SET seen_at = excluded.seen_at`,
      )
      .run(userId, at, ...ids).changes,
  );
}

/** Posts the person has seen in the feed in the last two weeks. */
export function seenPostIds(userId: string, now = new Date()): Set<string> {
  const since = new Date(now.getTime() - FEED_SEEN_DAYS * DAY_MS).toISOString();
  const rows = getDb().prepare('SELECT post_id FROM feed_seen WHERE user_id = ? AND seen_at >= ?').all(userId, since) as Row[];
  return new Set(rows.map((r) => String(r.post_id)));
}

/** Every post from the channels you starred and those of creators you follow (not your own), older than `before`, newest first. */
export function followedOnlyPosts(userId: string, before: string | null, limit: number): FeedPostRow[] {
  return (
    getDb()
      .prepare(
        `SELECT ${FEED_COLUMNS}
         FROM posts p JOIN channels c ON c.id = p.channel_id JOIN users o ON o.id = c.user_id
         WHERE c.user_id != ?1 AND o.profile_public = 1 AND o.suspended_at IS NULL AND c.hidden = 0 AND ${FOLLOWED}
           AND (?2 IS NULL OR p.published_at < ?2)
         ORDER BY p.published_at DESC LIMIT ?3`,
      )
      .all(userId, before, limit) as Row[]
  ).map(toFeedRow);
}

// ─── Discover: channels and people to suggest ───────────────────────────────
//
// Candidates with the signals server/discover.ts scores them by. Channels:
// public, not yours, not starred yet, not run by someone you already follow
// (their posts already reach you). People: public, not you, not followed yet.

export interface ChannelCandidate {
  channel: ChannelRecord;
  /** Posts, reactions, views and forwards since `since`. */
  posts: number;
  reactions: number;
  views: number;
  forwards: number;
  stars: number;
  /** How many people you follow starred it, and one of their names. */
  starredByFollowed: number;
  starredByName: string | null;
}

export function discoverChannelCandidates(userId: string, since: string, limit = 300): ChannelCandidate[] {
  const metric = (k: string) => `COALESCE(SUM(CAST(json_extract(p.metrics_json, '$.${k}.value') AS INTEGER)), 0)`;
  return (
    getDb()
      .prepare(
        `SELECT c.*, COUNT(p.id) AS n_posts, ${metric('reactions')} AS n_reactions, ${metric('views')} AS n_views, ${metric('forwards')} AS n_forwards,
           (SELECT COUNT(*) FROM channel_stars s WHERE s.channel_id = c.id) AS n_stars,
           (SELECT COUNT(*) FROM channel_stars s JOIN follows f ON f.followee_id = s.user_id AND f.follower_id = ?1 WHERE s.channel_id = c.id) AS n_friend_stars,
           (SELECT u.name FROM channel_stars s JOIN follows f ON f.followee_id = s.user_id AND f.follower_id = ?1 JOIN users u ON u.id = s.user_id
             WHERE s.channel_id = c.id AND u.profile_public = 1 ORDER BY s.created_at DESC LIMIT 1) AS friend_name
         FROM channels c JOIN users o ON o.id = c.user_id
         LEFT JOIN posts p ON p.channel_id = c.id AND p.published_at >= ?2
         WHERE c.user_id != ?1 AND o.profile_public = 1 AND o.suspended_at IS NULL AND c.hidden = 0 AND c.status != 'disconnected'
           AND c.id NOT IN (SELECT channel_id FROM channel_stars WHERE user_id = ?1)
           AND c.user_id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?1)
         GROUP BY c.id
         LIMIT ?3`,
      )
      .all(userId, since, limit) as Row[]
  ).map((r) => ({
    channel: toChannel(r),
    posts: Number(r.n_posts),
    reactions: Number(r.n_reactions),
    views: Number(r.n_views),
    forwards: Number(r.n_forwards),
    stars: Number(r.n_stars),
    starredByFollowed: Number(r.n_friend_stars),
    starredByName: str(r.friend_name),
  }));
}

export interface PersonCandidate {
  id: string;
  name: string;
  handle: string;
  avatarUrl: string | null;
  bio: string | null;
  createdAt: string;
  followers: number;
  /** They follow you. */
  followsYou: boolean;
  /** How many people you follow follow them, and one of their names. */
  followedByFollowed: number;
  followedByName: string | null;
  /** Reactions on their channels' posts since `since`. */
  reactions: number;
  channels: number;
}

export function discoverPeopleCandidates(userId: string, since: string, excludeIds: string[], limit = 300): PersonCandidate[] {
  const skip = [userId, ...excludeIds];
  return (
    getDb()
      .prepare(
        `SELECT u.id, u.name, u.handle, u.avatar_url, u.bio, u.created_at,
           (SELECT COUNT(*) FROM follows f JOIN users fu ON fu.id = f.follower_id WHERE f.followee_id = u.id AND fu.profile_public = 1 AND fu.suspended_at IS NULL) AS n_followers,
           EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = u.id AND f.followee_id = ?1) AS follows_you,
           (SELECT COUNT(*) FROM follows f JOIN follows mine ON mine.followee_id = f.follower_id AND mine.follower_id = ?1 WHERE f.followee_id = u.id) AS n_friend_follows,
           (SELECT fu.name FROM follows f JOIN follows mine ON mine.followee_id = f.follower_id AND mine.follower_id = ?1 JOIN users fu ON fu.id = f.follower_id
             WHERE f.followee_id = u.id AND fu.profile_public = 1 ORDER BY f.created_at DESC LIMIT 1) AS friend_name,
           (SELECT COALESCE(SUM(CAST(json_extract(p.metrics_json, '$.reactions.value') AS INTEGER)), 0)
             FROM posts p JOIN channels c ON c.id = p.channel_id WHERE c.user_id = u.id AND c.hidden = 0 AND p.published_at >= ?2) AS n_reactions,
           (SELECT COUNT(*) FROM channels c WHERE c.user_id = u.id AND c.hidden = 0 AND c.status != 'disconnected') AS n_channels
         FROM users u
         WHERE u.profile_public = 1 AND u.suspended_at IS NULL
           AND u.id NOT IN (${skip.map((_, i) => `?${i + 4}`).join(',')})
           AND u.id NOT IN (SELECT followee_id FROM follows WHERE follower_id = ?1)
         LIMIT ?3`,
      )
      .all(userId, since, limit, ...skip) as Row[]
  ).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    handle: String(r.handle),
    avatarUrl: str(r.avatar_url),
    bio: str(r.bio),
    createdAt: String(r.created_at),
    followers: Number(r.n_followers),
    followsYou: Number(r.follows_you) === 1,
    followedByFollowed: Number(r.n_friend_follows),
    followedByName: str(r.friend_name),
    reactions: Number(r.n_reactions),
    channels: Number(r.n_channels),
  }));
}

/**
 * Suggestions: posts from public channels that aren't yours and that you
 * neither starred nor follow the creator of, published in [after, before).
 * `by: 'reactions'` picks the liveliest in that span (reactions, and likes
 * and saves on Tally); `'time'` the newest.
 */
export function suggestedPosts(userId: string, opts: { before: string | null; after: string | null; limit: number; by: 'reactions' | 'time' }): FeedPostRow[] {
  return (
    getDb()
      .prepare(
        `SELECT ${FEED_COLUMNS}
         FROM posts p JOIN channels c ON c.id = p.channel_id JOIN users o ON o.id = c.user_id
         WHERE c.user_id != ?1 AND o.profile_public = 1 AND o.suspended_at IS NULL AND c.hidden = 0 AND NOT ${FOLLOWED}
           AND (?2 IS NULL OR p.published_at < ?2) AND (?3 IS NULL OR p.published_at >= ?3)
         ORDER BY ${opts.by === 'reactions' ? `${TALLY_WEIGHT} DESC, ` : ''}p.published_at DESC LIMIT ?4`,
      )
      .all(userId, opts.before, opts.after, opts.limit) as Row[]
  ).map(toFeedRow);
}

/**
 * Posts that people you follow liked, from public channels you don't follow
 * yet and that aren't yours, published since `since`: the most liked first.
 */
export function friendLikedPosts(userId: string, since: string, limit: number): FeedPostRow[] {
  return (
    getDb()
      .prepare(
        `SELECT ${FEED_COLUMNS}
         FROM posts p JOIN channels c ON c.id = p.channel_id JOIN users o ON o.id = c.user_id
         WHERE c.user_id != ?1 AND o.profile_public = 1 AND o.suspended_at IS NULL AND c.hidden = 0 AND NOT ${FOLLOWED}
           AND p.published_at >= ?2
           AND p.id IN (SELECT l.post_id FROM post_likes l JOIN follows f ON f.followee_id = l.user_id AND f.follower_id = ?1)
         ORDER BY n_friend_likes DESC, p.published_at DESC LIMIT ?3`,
      )
      .all(userId, since, limit) as Row[]
  ).map(toFeedRow);
}

/**
 * Trending candidates: posts since `since` with more than `minReactions`
 * reactions, or at least `minTally` likes and saves on Tally, from the
 * viewer's own channels and every channel whose page opens (public,
 * unsuspended owner). server/feed.ts ranks them. A null viewer (signed out)
 * sees public channels only.
 */
export function trendingCandidates(viewerId: string | null, since: string, minReactions: number, minTally: number, limit = 400): FeedPostRow[] {
  return (
    getDb()
      .prepare(
        `SELECT ${FEED_COLUMNS}
         FROM posts p JOIN channels c ON c.id = p.channel_id JOIN users o ON o.id = c.user_id
         WHERE (c.user_id = ?1 OR (o.profile_public = 1 AND o.suspended_at IS NULL AND c.hidden = 0)) AND p.published_at >= ?2
           AND (reactions > ?3 OR n_likes + n_saves >= ?5)
         ORDER BY p.published_at DESC LIMIT ?4`,
      )
      .all(viewerId ?? '', since, minReactions, limit, minTally) as Row[]
  ).map(toFeedRow);
}

/** One post of a channel by its Telegram message id; an album item's id finds its album. */
export function getFeedPost(channelId: string, externalId: string, viewerId: string | null): FeedPostRow | null {
  const r = getDb()
    .prepare(
      `SELECT ${FEED_COLUMNS} FROM posts p JOIN channels c ON c.id = p.channel_id
       WHERE p.channel_id = ?2 AND (p.external_id = ?3 OR p.id = (SELECT post_id FROM post_members WHERE channel_id = ?2 AND external_id = ?3))
       LIMIT 1`,
    )
    .get(viewerId ?? '', channelId, externalId) as Row | undefined;
  return r ? toFeedRow(r) : null;
}

/** A channel's newest posts, leaving one out (the post being viewed). */
export function channelRecentFeedPosts(channelId: string, excludePostId: string, viewerId: string | null, limit: number): FeedPostRow[] {
  return (
    getDb()
      .prepare(`SELECT ${FEED_COLUMNS} FROM posts p JOIN channels c ON c.id = p.channel_id WHERE p.channel_id = ?2 AND p.id != ?3 ORDER BY p.published_at DESC LIMIT ?4`)
      .all(viewerId ?? '', channelId, excludePostId, limit) as Row[]
  ).map(toFeedRow);
}

/** Whether this Telegram message id is one of the channel's stored posts (or an album item of one). */
export function channelHasMessage(channelId: string, externalId: string): boolean {
  return !!getDb()
    .prepare('SELECT 1 FROM posts WHERE channel_id = ?1 AND external_id = ?2 UNION SELECT 1 FROM post_members WHERE channel_id = ?1 AND external_id = ?2 LIMIT 1')
    .get(channelId, externalId);
}

/** Whether the channel's page opens for everyone: a public, unsuspended owner, and not hidden. */
export function channelOwnerVisible(channelId: string): boolean {
  return !!getDb()
    .prepare('SELECT 1 FROM channels c JOIN users u ON u.id = c.user_id WHERE c.id = ? AND u.profile_public = 1 AND u.suspended_at IS NULL AND c.hidden = 0')
    .get(channelId);
}

/** The people who followed this person most recently (public, unsuspended), newest first. */
export function recentFollowers(userId: string, limit = 5): { user: ProfileSummary; at: string }[] {
  return (
    getDb()
      .prepare(
        `SELECT ${SUMMARY_COLUMNS}, f.created_at AS followed_at FROM follows f JOIN users u ON u.id = f.follower_id
         WHERE f.followee_id = ? AND u.profile_public = 1 AND u.suspended_at IS NULL
         ORDER BY f.created_at DESC LIMIT ?`,
      )
      .all(userId, limit) as Row[]
  ).map((r) => ({ user: toSummary(r), at: String(r.followed_at) }));
}

/** Posts per channel published since `since`, and each channel's latest post (any time). */
export function recentPostCounts(channelIds: string[], since: string): Map<string, { posts: number; lastPostAt: string | null }> {
  const out = new Map<string, { posts: number; lastPostAt: string | null }>();
  if (channelIds.length === 0) return out;
  const marks = channelIds.map(() => '?').join(',');
  const rows = getDb()
    .prepare(
      `SELECT channel_id, SUM(CASE WHEN published_at >= ? THEN 1 ELSE 0 END) AS n, MAX(published_at) AS last
       FROM posts WHERE channel_id IN (${marks}) GROUP BY channel_id`,
    )
    .all(since, ...channelIds) as Row[];
  for (const id of channelIds) out.set(id, { posts: 0, lastPostAt: null });
  for (const r of rows) out.set(String(r.channel_id), { posts: Number(r.n ?? 0), lastPostAt: str(r.last) });
  return out;
}

/** Which of `userIds` the viewer follows. */
export function followedAmong(viewerId: string, userIds: string[]): Set<string> {
  if (userIds.length === 0) return new Set();
  const rows = getDb()
    .prepare(`SELECT followee_id FROM follows WHERE follower_id = ? AND followee_id IN (${userIds.map(() => '?').join(',')})`)
    .all(viewerId, ...userIds) as Row[];
  return new Set(rows.map((r) => String(r.followee_id)));
}

export function starChannel(userId: string, channelId: string) {
  getDb().prepare('INSERT OR IGNORE INTO channel_stars (user_id, channel_id, created_at) VALUES (?, ?, ?)').run(userId, channelId, nowIso());
}

export function unstarChannel(userId: string, channelId: string) {
  getDb().prepare('DELETE FROM channel_stars WHERE user_id = ? AND channel_id = ?').run(userId, channelId);
}

/** Star counts per channel, plus which ones the viewer has starred. */
export function channelStars(channelIds: string[], viewerId: string | null): { counts: Map<string, number>; mine: Set<string> } {
  const counts = new Map<string, number>();
  const mine = new Set<string>();
  if (channelIds.length === 0) return { counts, mine };
  const marks = channelIds.map(() => '?').join(',');
  const db = getDb();
  for (const r of db.prepare(`SELECT channel_id, COUNT(*) AS n FROM channel_stars WHERE channel_id IN (${marks}) GROUP BY channel_id`).all(...channelIds) as Row[]) {
    counts.set(String(r.channel_id), Number(r.n));
  }
  if (viewerId) {
    for (const r of db.prepare(`SELECT channel_id FROM channel_stars WHERE user_id = ? AND channel_id IN (${marks})`).all(viewerId, ...channelIds) as Row[]) {
      mine.add(String(r.channel_id));
    }
  }
  return { counts, mine };
}

/**
 * What a person can do to a post on Tally: like it (a public "this is good")
 * or save it (a private bookmark, to come back to). Both are counted on the
 * post; who did either is never shown.
 */
export type PostMark = 'like' | 'save';
const MARK_TABLE: Record<PostMark, string> = { like: 'post_likes', save: 'post_saves' };

/** How many people liked (or saved) a post, and whether the viewer did (null: signed out). */
export interface PostCount {
  count: number;
  mine: boolean | null;
}
export type PostLikes = PostCount;

/** Like or save a post, or take it back. */
export function markPost(kind: PostMark, userId: string, postId: string, on: boolean) {
  const db = getDb();
  const table = MARK_TABLE[kind];
  if (on) db.prepare(`INSERT OR IGNORE INTO ${table} (user_id, post_id, created_at) VALUES (?, ?, ?)`).run(userId, postId, nowIso());
  else db.prepare(`DELETE FROM ${table} WHERE user_id = ? AND post_id = ?`).run(userId, postId);
}

/** Likes (or saves) per post, with whether the viewer gave each. Every id in `postIds` gets an entry. */
export function postMarks(kind: PostMark, postIds: string[], viewerId: string | null): Map<string, PostCount> {
  const out = new Map<string, PostCount>(postIds.map((id) => [id, { count: 0, mine: viewerId ? false : null }]));
  if (postIds.length === 0) return out;
  const marks = postIds.map(() => '?').join(',');
  const table = MARK_TABLE[kind];
  const db = getDb();
  for (const r of db.prepare(`SELECT post_id, COUNT(*) AS n FROM ${table} WHERE post_id IN (${marks}) GROUP BY post_id`).all(...postIds) as Row[]) {
    out.get(String(r.post_id))!.count = Number(r.n);
  }
  if (viewerId) {
    for (const r of db.prepare(`SELECT post_id FROM ${table} WHERE user_id = ? AND post_id IN (${marks})`).all(viewerId, ...postIds) as Row[]) {
      out.get(String(r.post_id))!.mine = true;
    }
  }
  return out;
}

/** Like a post, or take the like back. */
export function likePost(userId: string, postId: string, liked: boolean) {
  markPost('like', userId, postId, liked);
}

/** Likes per post, with whether the viewer liked each. Every id in `postIds` gets an entry. */
export function postLikes(postIds: string[], viewerId: string | null): Map<string, PostLikes> {
  return postMarks('like', postIds, viewerId);
}

/**
 * The posts a person liked (or saved), most recently first, after the one
 * `before` names (its `cursor`: when it was marked, and its id, so two marked
 * in the same millisecond both show). Only posts they can still see: their
 * own channels', and public channels' (a hidden one's to its admins too).
 */
export function markedPosts(kind: PostMark, userId: string, before: string | null, limit: number): (FeedPostRow & { cursor: string })[] {
  const [beforeAt = null, beforeId = ''] = before ? before.split('|') : [];
  return (
    getDb()
      .prepare(
        `SELECT ${FEED_COLUMNS}, k.created_at AS marked_at
         FROM ${MARK_TABLE[kind]} k JOIN posts p ON p.id = k.post_id JOIN channels c ON c.id = p.channel_id JOIN users o ON o.id = c.user_id
         WHERE k.user_id = ?1
           AND (c.user_id = ?1 OR (o.profile_public = 1 AND o.suspended_at IS NULL AND (c.hidden = 0 OR c.id IN (
             SELECT a.channel_id FROM channel_admins a JOIN users me ON me.telegram_user_id = a.telegram_user_id WHERE me.id = ?1))))
           AND (?2 IS NULL OR k.created_at < ?2 OR (k.created_at = ?2 AND k.post_id < ?3))
         ORDER BY k.created_at DESC, k.post_id DESC LIMIT ?4`,
      )
      .all(userId, beforeAt, beforeId, limit) as Row[]
  ).map((r) => ({ ...toFeedRow(r), cursor: `${r.marked_at}|${r.id}` }));
}

/** The channel a stored post belongs to, or null when there's no such post. */
export function postChannelId(postId: string): string | null {
  const r = getDb().prepare('SELECT channel_id FROM posts WHERE id = ?').get(postId) as Row | undefined;
  return r ? String(r.channel_id) : null;
}

// ─── Admin ───────────────────────────────────────────────────────────────────

const daysAgoIso = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const count = (sql: string, ...args: (string | number)[]) => Number((getDb().prepare(sql).get(...args) as { n: number }).n);

export interface AdminStats {
  users: number;
  admins: number;
  suspended: number;
  newUsers7d: number;
  newUsers30d: number;
  active7d: number;
  creators: number;
  channels: number;
  channelsByStatus: Record<string, number>;
  unclaimedChannels: number;
  posts: number;
  posts7d: number;
  posts30d: number;
  follows: number;
  stars: number;
  activeSessions: number;
  remindersSent7d: number;
}

/** `extraAdminEmails`: admins granted by configuration rather than role. */
export function adminStats(): AdminStats {
  const d7 = daysAgoIso(7);
  const d30 = daysAgoIso(30);
  const byStatus: Record<string, number> = {};
  for (const r of getDb().prepare('SELECT status, COUNT(*) AS n FROM channels GROUP BY status').all() as Row[]) byStatus[String(r.status)] = Number(r.n);
  return {
    users: count('SELECT COUNT(*) AS n FROM users'),
    admins: count("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'"),
    suspended: count('SELECT COUNT(*) AS n FROM users WHERE suspended_at IS NOT NULL'),
    newUsers7d: count('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', d7),
    newUsers30d: count('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', d30),
    active7d: count('SELECT COUNT(*) AS n FROM users WHERE last_seen_at >= ?', d7),
    creators: count('SELECT COUNT(DISTINCT user_id) AS n FROM channels WHERE user_id IS NOT NULL'),
    channels: count('SELECT COUNT(*) AS n FROM channels'),
    channelsByStatus: byStatus,
    unclaimedChannels: count('SELECT COUNT(*) AS n FROM channels WHERE user_id IS NULL'),
    posts: count('SELECT COUNT(*) AS n FROM posts'),
    posts7d: count('SELECT COUNT(*) AS n FROM posts WHERE published_at >= ?', d7),
    posts30d: count('SELECT COUNT(*) AS n FROM posts WHERE published_at >= ?', d30),
    follows: count('SELECT COUNT(*) AS n FROM follows'),
    stars: count('SELECT COUNT(*) AS n FROM channel_stars'),
    activeSessions: count('SELECT COUNT(*) AS n FROM sessions WHERE expires_at > ?', nowIso()),
    remindersSent7d: count("SELECT COUNT(*) AS n FROM reminder_log WHERE status = 'sent' AND updated_at >= ?", d7),
  };
}

/** Daily counts (UTC days) for the last `days` days, oldest first, zero-filled. */
export function adminDailySeries(kind: 'signups' | 'posts', days = 30): { date: string; n: number }[] {
  const since = daysAgoIso(days - 1).slice(0, 10);
  const sql =
    kind === 'signups'
      ? 'SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS n FROM users WHERE created_at >= ? GROUP BY d'
      : 'SELECT substr(published_at, 1, 10) AS d, COUNT(*) AS n FROM posts WHERE published_at >= ? GROUP BY d';
  const map = new Map((getDb().prepare(sql).all(since) as Row[]).map((r) => [String(r.d), Number(r.n)]));
  return Array.from({ length: days }, (_, i) => {
    const date = daysAgoIso(days - 1 - i).slice(0, 10);
    return { date, n: map.get(date) ?? 0 };
  });
}

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  handle: string;
  role: UserRole;
  suspendedAt: string | null;
  profilePublic: boolean;
  createdAt: string;
  lastSeenAt: string | null;
  telegramName: string | null;
  avatarUrl: string | null;
  channels: number;
  posts: number;
  followers: number;
  lastPostAt: string | null;
}

export type AdminUserFilter = 'all' | 'admins' | 'suspended' | 'creators' | 'no-channel' | 'private';
export type AdminUserSort = 'joined' | 'name' | 'posts' | 'followers' | 'seen';

const ADMIN_USER_SORT: Record<AdminUserSort, string> = {
  joined: 'u.created_at',
  name: 'u.name COLLATE NOCASE',
  posts: 'posts',
  followers: 'followers',
  seen: "COALESCE(u.last_seen_at, '')",
};

const ADMIN_USER_FILTER: Record<AdminUserFilter, string> = {
  all: '1 = 1',
  admins: "u.role = 'admin'",
  suspended: 'u.suspended_at IS NOT NULL',
  creators: 'EXISTS (SELECT 1 FROM channels c WHERE c.user_id = u.id)',
  'no-channel': 'NOT EXISTS (SELECT 1 FROM channels c WHERE c.user_id = u.id)',
  private: 'u.profile_public = 0',
};

export function adminListUsers(opts: { q?: string; filter?: AdminUserFilter; sort?: AdminUserSort; dir?: 'asc' | 'desc'; limit?: number; offset?: number }): {
  rows: AdminUserRow[];
  total: number;
} {
  const filter = ADMIN_USER_FILTER[opts.filter ?? 'all'] ?? ADMIN_USER_FILTER.all;
  const sort = ADMIN_USER_SORT[opts.sort ?? 'joined'] ?? ADMIN_USER_SORT.joined;
  const dir = opts.dir === 'asc' ? 'ASC' : 'DESC';
  const q = opts.q?.trim() ? `%${opts.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
  const where = `${filter}${q ? " AND (u.name LIKE ?1 ESCAPE '\\' OR u.email LIKE ?1 ESCAPE '\\' OR u.handle LIKE ?1 ESCAPE '\\')" : ''}`;
  const args = q ? [q] : [];
  const db = getDb();
  const total = Number((db.prepare(`SELECT COUNT(*) AS n FROM users u WHERE ${where}`).get(...args) as Row).n);
  const rows = db
    .prepare(
      `SELECT u.*,
         (SELECT COUNT(*) FROM channels c WHERE c.user_id = u.id) AS channels,
         (SELECT COUNT(*) FROM posts p JOIN channels c ON c.id = p.channel_id WHERE c.user_id = u.id) AS posts,
         (SELECT COUNT(*) FROM follows f WHERE f.followee_id = u.id) AS followers,
         (SELECT MAX(p.published_at) FROM posts p JOIN channels c ON c.id = p.channel_id WHERE c.user_id = u.id) AS last_post_at
       FROM users u WHERE ${where}
       ORDER BY ${sort} ${dir}, u.created_at DESC
       LIMIT ${Math.max(1, Math.min(opts.limit ?? 50, 200))} OFFSET ${Math.max(0, opts.offset ?? 0)}`,
    )
    .all(...args) as Row[];
  return {
    total,
    rows: rows.map((r) => {
      const u = toUser(r);
      return {
        id: u.id,
        name: u.name,
        email: u.email,
        handle: u.handle,
        role: u.role,
        suspendedAt: u.suspendedAt,
        profilePublic: u.profilePublic,
        createdAt: u.createdAt,
        lastSeenAt: u.lastSeenAt,
        telegramName: u.telegramName,
        avatarUrl: u.avatarUrl,
        channels: Number(r.channels),
        posts: Number(r.posts),
        followers: Number(r.followers),
        lastPostAt: str(r.last_post_at),
      };
    }),
  };
}

export interface AdminChannelRow extends ChannelRecord {
  ownerName: string | null;
  ownerHandle: string | null;
  /**
   * For an unclaimed channel, who most likely owns it: the account linked to
   * the Telegram user who added the bot, else the one it was last removed from.
   */
  suggestedOwnerHandle: string | null;
  posts: number;
  stars: number;
  lastPostAt: string | null;
}

export function adminListChannels(opts: { q?: string; status?: string; userId?: string } = {}): AdminChannelRow[] {
  const clauses: string[] = [];
  const args: string[] = [];
  if (opts.userId) {
    clauses.push('c.user_id = ?');
    args.push(opts.userId);
  }
  if (opts.status === 'unclaimed') clauses.push('c.user_id IS NULL');
  else if (opts.status) {
    clauses.push('c.status = ?');
    args.push(opts.status);
  }
  if (opts.q?.trim()) {
    clauses.push("(c.title LIKE ? ESCAPE '\\' OR c.handle LIKE ? ESCAPE '\\' OR u.name LIKE ? ESCAPE '\\')");
    const q = `%${opts.q.trim().replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`;
    args.push(q, q, q);
  }
  const rows = getDb()
    .prepare(
      `SELECT c.*, u.name AS owner_name, u.handle AS owner_handle,
         (SELECT COUNT(*) FROM posts p WHERE p.channel_id = c.id) AS posts,
         (SELECT COUNT(*) FROM channel_stars s WHERE s.channel_id = c.id) AS stars,
         (SELECT MAX(published_at) FROM posts p WHERE p.channel_id = c.id) AS last_post_at,
         CASE WHEN c.user_id IS NULL THEN COALESCE(
           (SELECT a.handle FROM users a WHERE a.telegram_user_id = c.added_by_external_user AND a.id <> ?),
           (SELECT substr(l.detail, 7) FROM admin_log l WHERE l.target_id = c.id AND l.action = 'Released channel' AND l.detail LIKE 'From @%' ORDER BY l.id DESC LIMIT 1)
         ) END AS suggested_owner
       FROM channels c LEFT JOIN users u ON u.id = c.user_id
       ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
       ORDER BY c.connected_at DESC LIMIT 500`,
    )
    .all(TALLY_USER_ID, ...args) as Row[];
  return rows.map((r) => ({
    ...toChannel(r),
    ownerName: str(r.owner_name),
    ownerHandle: str(r.owner_handle),
    suggestedOwnerHandle: str(r.suggested_owner),
    posts: Number(r.posts),
    stars: Number(r.stars),
    lastPostAt: str(r.last_post_at),
  }));
}

export function listUserSessions(userId: string): { kind: string; createdAt: string; expiresAt: string }[] {
  return (getDb().prepare('SELECT kind, created_at, expires_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC').all(userId, nowIso()) as Row[]).map((r) => ({
    kind: String(r.kind),
    createdAt: String(r.created_at),
    expiresAt: String(r.expires_at),
  }));
}

export function setUserRole(userId: string, role: UserRole) {
  getDb().prepare('UPDATE users SET role = ? WHERE id = ?').run(role, userId);
}

/** Suspending also signs the account out everywhere. */
export function setUserSuspended(userId: string, suspended: boolean) {
  transaction(() => {
    getDb().prepare('UPDATE users SET suspended_at = ? WHERE id = ?').run(suspended ? nowIso() : null, userId);
    if (suspended) revokeUserSessions(userId);
  });
}

export function revokeUserSessions(userId: string): number {
  return Number(getDb().prepare('DELETE FROM sessions WHERE user_id = ?').run(userId).changes);
}

/** Returns an error message, or null on success. */
export function adminUpdateUser(userId: string, input: { name: string; email: string; handle: string }): string | null {
  if (handleTaken(input.handle, userId)) return 'That handle is taken.';
  try {
    getDb().prepare('UPDATE users SET name = ?, email = ?, handle = ? WHERE id = ?').run(input.name, input.email, input.handle, userId);
  } catch (e) {
    if (e instanceof Error && /UNIQUE/.test(e.message)) return 'That email or handle is already in use.';
    throw e;
  }
  return null;
}

/** Deletes the account and everything it owns (sessions, channels, posts, follows). */
export function countAdmins(): number {
  return Number((getDb().prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND suspended_at IS NULL").get() as Row).n);
}

export function deleteUser(userId: string) {
  getDb().prepare('DELETE FROM users WHERE id = ?').run(userId);
}

/** Detach a channel from its owner so it can be claimed again. */
export function releaseChannel(channelId: string) {
  getDb().prepare('UPDATE channels SET user_id = NULL WHERE id = ?').run(channelId);
}

/** Give an unclaimed channel to an account. False if it already has an owner. */
export function assignChannel(channelId: string, userId: string): boolean {
  return Number(getDb().prepare('UPDATE channels SET user_id = ? WHERE id = ? AND user_id IS NULL').run(userId, channelId).changes) === 1;
}

export interface AdminLogEntry {
  id: number;
  adminId: string;
  adminName: string;
  action: string;
  targetId: string | null;
  targetLabel: string | null;
  detail: string | null;
  createdAt: string;
}

export function addAdminLog(entry: { adminId: string; adminName: string; action: string; targetId?: string | null; targetLabel?: string | null; detail?: string | null }) {
  getDb()
    .prepare('INSERT INTO admin_log (admin_id, admin_name, action, target_id, target_label, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(entry.adminId, entry.adminName, entry.action, entry.targetId ?? null, entry.targetLabel ?? null, entry.detail ?? null, nowIso());
}

export function listAdminLog(opts: { limit?: number; targetId?: string } = {}): AdminLogEntry[] {
  const rows = (
    opts.targetId
      ? getDb().prepare('SELECT * FROM admin_log WHERE target_id = ? ORDER BY id DESC LIMIT ?').all(opts.targetId, opts.limit ?? 50)
      : getDb().prepare('SELECT * FROM admin_log ORDER BY id DESC LIMIT ?').all(opts.limit ?? 50)
  ) as Row[];
  return rows.map((r) => ({
    id: Number(r.id),
    adminId: String(r.admin_id),
    adminName: String(r.admin_name),
    action: String(r.action),
    targetId: str(r.target_id),
    targetLabel: str(r.target_label),
    detail: str(r.detail),
    createdAt: String(r.created_at),
  }));
}

/** When each star on this user's channels was given (for the Starstruck medal). */
export function starTimesForOwner(userId: string): string[] {
  return (
    getDb()
      .prepare('SELECT s.created_at FROM channel_stars s JOIN channels c ON c.id = s.channel_id WHERE c.user_id = ? AND s.user_id <> ? ORDER BY s.created_at')
      .all(userId, userId) as Row[]
  ).map((r) => String(r.created_at));
}

// ─── App settings (managed in admin) ────────────────────────────────────────

export function getAppSetting(key: string): string | null {
  const r = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as Row | undefined;
  return r ? String(r.value) : null;
}

export function setAppSetting(key: string, value: string | null) {
  if (value == null) getDb().prepare('DELETE FROM app_settings WHERE key = ?').run(key);
  else getDb().prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').run(key, value, nowIso());
}

// ─── Medal notices ───────────────────────────────────────────────────────────

export function hasMedalNotices(userId: string): boolean {
  return !!getDb().prepare('SELECT 1 FROM medal_notices WHERE user_id = ? LIMIT 1').get(userId);
}

/** Claims the right to announce (user, medal, tier). True only the first time. */
export function claimMedalNotice(userId: string, medalId: string, tier: number): boolean {
  const r = getDb().prepare('INSERT OR IGNORE INTO medal_notices (user_id, medal_id, tier, created_at) VALUES (?, ?, ?, ?)').run(userId, medalId, tier, nowIso());
  return Number(r.changes) === 1;
}

/** How many creators have earned each medal (any tier), from the announcements we've recorded. */
export function medalNoticeCounts(): Map<string, number> {
  const rows = getDb().prepare("SELECT medal_id, COUNT(DISTINCT user_id) AS n FROM medal_notices WHERE tier >= 1 GROUP BY medal_id").all() as Row[];
  return new Map(rows.map((r) => [String(r.medal_id), Number(r.n)]));
}

export function setNotifyMedals(userId: string, on: boolean) {
  getDb().prepare('UPDATE users SET notify_medals = ? WHERE id = ?').run(on ? 1 : 0, userId);
}

/** Owners of the given channels (for medal checks after an update). */
export function ownersOfChannels(platform: PlatformId, externalIds: string[]): string[] {
  if (externalIds.length === 0) return [];
  const rows = getDb()
    .prepare(`SELECT DISTINCT user_id FROM channels WHERE platform = ? AND user_id IS NOT NULL AND external_id IN (${externalIds.map(() => '?').join(',')})`)
    .all(platform, ...externalIds) as Row[];
  return rows.map((r) => String(r.user_id));
}

export function setNotifyAnnouncements(userId: string, on: boolean) {
  getDb().prepare('UPDATE users SET notify_announcements = ? WHERE id = ?').run(on ? 1 : 0, userId);
}

// ─── Announcements ───────────────────────────────────────────────────────────

export type AnnouncementAudience = 'all' | 'owners' | 'one';
export type AnnouncementStatus = 'sending' | 'done' | 'failed';

export interface Announcement {
  id: string;
  adminName: string;
  text: string;
  buttonText: string | null;
  buttonUrl: string | null;
  audience: AnnouncementAudience;
  targetUserId: string | null;
  status: AnnouncementStatus;
  total: number;
  sent: number;
  failed: number;
  blocked: number;
  /** The last recipient handled (by user id), so a send cut short by a restart picks up after it. */
  cursor: string | null;
  createdAt: string;
  finishedAt: string | null;
}

function toAnnouncement(r: Row): Announcement {
  return {
    id: String(r.id),
    adminName: String(r.admin_name),
    text: String(r.text),
    buttonText: str(r.button_text),
    buttonUrl: str(r.button_url),
    audience: r.audience === 'owners' || r.audience === 'one' ? r.audience : 'all',
    targetUserId: str(r.target_user_id),
    status: r.status === 'done' || r.status === 'failed' ? r.status : 'sending',
    total: Number(r.total),
    sent: Number(r.sent),
    failed: Number(r.failed),
    blocked: Number(r.blocked),
    cursor: str(r.cursor),
    createdAt: String(r.created_at),
    finishedAt: str(r.finished_at),
  };
}

/**
 * Who an announcement goes to: people with a linked Telegram account who
 * haven't turned announcements off and aren't suspended (never the Tally
 * account). "owners": only those with a connected channel; "one": that
 * person alone, under the same rules. Ordered by id, after `cursor`.
 */
const AUDIENCE_SQL = `FROM users u WHERE u.telegram_user_id IS NOT NULL AND u.notify_announcements = 1 AND u.suspended_at IS NULL AND u.id != '${TALLY_USER_ID}'
  AND (?1 != 'owners' OR EXISTS (SELECT 1 FROM channels c WHERE c.user_id = u.id))
  AND (?1 != 'one' OR u.id = ?2)`;

export function countAudience(audience: AnnouncementAudience, targetUserId: string | null = null): number {
  return Number((getDb().prepare(`SELECT COUNT(*) AS n ${AUDIENCE_SQL}`).get(audience, targetUserId ?? '') as Row).n);
}

export function audienceAfter(audience: AnnouncementAudience, targetUserId: string | null, cursor: string | null, limit: number): { id: string; telegramUserId: string }[] {
  return (getDb().prepare(`SELECT u.id, u.telegram_user_id ${AUDIENCE_SQL} AND u.id > ?3 ORDER BY u.id LIMIT ?4`).all(audience, targetUserId ?? '', cursor ?? '', limit) as Row[]).map((r) => ({
    id: String(r.id),
    telegramUserId: String(r.telegram_user_id),
  }));
}

export function createAnnouncement(a: { adminId: string; adminName: string; text: string; buttonText: string | null; buttonUrl: string | null; audience: AnnouncementAudience; targetUserId: string | null; total: number }): Announcement {
  const id = randomUUID();
  getDb()
    .prepare(
      `INSERT INTO announcements (id, admin_id, admin_name, text, button_text, button_url, audience, target_user_id, status, total, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'sending', ?, ?)`,
    )
    .run(id, a.adminId, a.adminName, a.text, a.buttonText, a.buttonUrl, a.audience, a.targetUserId, a.total, nowIso());
  return getAnnouncement(id)!;
}

export function getAnnouncement(id: string): Announcement | null {
  const r = getDb().prepare('SELECT * FROM announcements WHERE id = ?').get(id) as Row | undefined;
  return r ? toAnnouncement(r) : null;
}

export function listAnnouncements(limit = 50): Announcement[] {
  return (getDb().prepare('SELECT * FROM announcements ORDER BY created_at DESC LIMIT ?').all(limit) as Row[]).map(toAnnouncement);
}

/** Announcements still going out (to pick up after a restart). */
export function sendingAnnouncements(): Announcement[] {
  return (getDb().prepare("SELECT * FROM announcements WHERE status = 'sending' ORDER BY created_at").all() as Row[]).map(toAnnouncement);
}

/** Record progress: counts added since the last call, and the last recipient handled. */
export function advanceAnnouncement(id: string, p: { sent: number; failed: number; blocked: number; cursor: string }) {
  getDb().prepare('UPDATE announcements SET sent = sent + ?, failed = failed + ?, blocked = blocked + ?, cursor = ? WHERE id = ?').run(p.sent, p.failed, p.blocked, p.cursor, id);
}

export function finishAnnouncement(id: string, status: 'done' | 'failed') {
  getDb().prepare('UPDATE announcements SET status = ?, finished_at = ? WHERE id = ?').run(status, nowIso(), id);
}

export function countTelegramLinked(): number {
  return Number((getDb().prepare('SELECT COUNT(*) AS n FROM users WHERE telegram_user_id IS NOT NULL').get() as Row).n);
}

/** First and last post time and post count, per channel. */
export function channelPostStats(channelIds: string[]): Map<string, { posts: number; firstPostAt: string | null; lastPostAt: string | null }> {
  const out = new Map<string, { posts: number; firstPostAt: string | null; lastPostAt: string | null }>();
  if (channelIds.length === 0) return out;
  const rows = getDb()
    .prepare(`SELECT channel_id, COUNT(*) AS n, MIN(published_at) AS first, MAX(published_at) AS last FROM posts WHERE channel_id IN (${channelIds.map(() => '?').join(',')}) GROUP BY channel_id`)
    .all(...channelIds) as Row[];
  for (const r of rows) out.set(String(r.channel_id), { posts: Number(r.n), firstPostAt: str(r.first), lastPostAt: str(r.last) });
  return out;
}

// ─── Rate limits ─────────────────────────────────────────────────────────────

/**
 * Count one hit against `key` in the current fixed window. Returns the count
 * so far (including this hit) and when the window ends.
 */
export function hitRateLimit(key: string, windowMs: number, now = Date.now()): { count: number; resetAt: number } {
  const start = Math.floor(now / windowMs) * windowMs;
  const resetAt = start + windowMs;
  const r = getDb()
    .prepare('INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?) ON CONFLICT (key) DO UPDATE SET count = count + 1 RETURNING count')
    .get(`${key}@${start}`, new Date(resetAt).toISOString()) as Row;
  return { count: Number(r.count), resetAt };
}

/** Hits so far in the current window, without counting a new one. */
export function peekRateLimit(key: string, windowMs: number, now = Date.now()): number {
  const start = Math.floor(now / windowMs) * windowMs;
  const r = getDb().prepare('SELECT count FROM rate_limits WHERE key = ?').get(`${key}@${start}`) as Row | undefined;
  return r ? Number(r.count) : 0;
}

// ─── Housekeeping ────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;

/**
 * Delete rows nothing needs any more. Each table keeps enough history for its
 * job: Telegram retries an update for about a day, reminder keys only matter
 * for the day they're for, parked metrics are for posts that never arrived.
 * Admin log, medal notices and posts are kept.
 */
export function purgeExpired(now = new Date()): Record<string, number> {
  const db = getDb();
  const iso = now.toISOString();
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
  const run = (sql: string, ...args: string[]) => Number(db.prepare(sql).run(...args).changes);
  return transaction(() => ({
    sessions: run('DELETE FROM sessions WHERE expires_at < ?', iso),
    linkTokens: run('DELETE FROM link_tokens WHERE expires_at < ?', ago(1)),
    rateLimits: run('DELETE FROM rate_limits WHERE expires_at < ?', iso),
    processedUpdates: run('DELETE FROM processed_updates WHERE received_at < ?', ago(7)),
    pendingMetrics: run('DELETE FROM pending_metrics WHERE received_at < ?', ago(30)),
    reminderLog: run('DELETE FROM reminder_log WHERE updated_at < ?', ago(90)),
    devOutbox: run('DELETE FROM dev_outbox WHERE created_at < ?', ago(30)),
    telegramLogins: run('DELETE FROM telegram_logins WHERE expires_at < ?', ago(1)),
    passwordResets: run('DELETE FROM password_resets WHERE expires_at < ?', iso),
    feedSeen: run('DELETE FROM feed_seen WHERE seen_at < ?', ago(FEED_SEEN_DAYS)),
  }));
}

// ─── Channel READMEs ─────────────────────────────────────────────────────────

export interface ChannelReadme {
  text: string;
  updatedAt: string;
  updatedBy: { name: string; handle: string } | null;
}

export function getChannelReadme(channelId: string): ChannelReadme | null {
  const r = getDb()
    .prepare('SELECT c.readme, c.readme_updated_at, u.name, u.handle FROM channels c LEFT JOIN users u ON u.id = c.readme_updated_by WHERE c.id = ?')
    .get(channelId) as Row | undefined;
  if (!r?.readme) return null;
  return { text: String(r.readme), updatedAt: String(r.readme_updated_at), updatedBy: r.handle ? { name: String(r.name), handle: String(r.handle) } : null };
}

/** Empty text removes the README. */
export function setChannelReadme(channelId: string, text: string, userId: string) {
  getDb()
    .prepare('UPDATE channels SET readme = ?, readme_updated_at = ?, readme_updated_by = ? WHERE id = ?')
    .run(text || null, text ? nowIso() : null, text ? userId : null, channelId);
}

// ─── Channel admins (contributors) ───────────────────────────────────────────

export type ChannelAdminRole = 'creator' | 'administrator';

export function adminsCheckedAt(channelId: string): string | null {
  const r = getDb().prepare('SELECT admins_checked_at FROM channels WHERE id = ?').get(channelId) as Row | undefined;
  return str(r?.admins_checked_at);
}

export function markAdminsChecked(channelId: string, at = nowIso()) {
  getDb().prepare('UPDATE channels SET admins_checked_at = ? WHERE id = ?').run(at, channelId);
}

/** Replace the stored admin list for a channel (Telegram user ids, bots excluded). */
export function replaceChannelAdmins(channelId: string, admins: { telegramUserId: string; role: ChannelAdminRole }[]) {
  transaction(() => {
    const db = getDb();
    db.prepare('DELETE FROM channel_admins WHERE channel_id = ?').run(channelId);
    const add = db.prepare('INSERT OR IGNORE INTO channel_admins (channel_id, telegram_user_id, role) VALUES (?, ?, ?)');
    for (const a of admins) add.run(channelId, a.telegramUserId, a.role);
    db.prepare('UPDATE channels SET admins_checked_at = ? WHERE id = ?').run(nowIso(), channelId);
  });
}

export interface ChannelContributor {
  id: string;
  name: string;
  handle: string;
  avatarUrl: string | null;
  role: ChannelAdminRole;
  profilePublic: boolean;
  suspended: boolean;
}

/** Tally members who are admins of the channel (matched by their linked Telegram account), and how many admins aren't. */
export function channelContributors(channelId: string, opts: { ownerTelegramId?: string | null } = {}): { people: ChannelContributor[]; otherAdmins: number } {
  const rows = getDb()
    .prepare(
      `SELECT a.role, a.telegram_user_id, u.id, u.name, u.handle, u.avatar_url, u.profile_public, u.suspended_at
       FROM channel_admins a LEFT JOIN users u ON u.telegram_user_id = a.telegram_user_id
       WHERE a.channel_id = ? ORDER BY a.role = 'creator' DESC, u.name COLLATE NOCASE`,
    )
    .all(channelId) as Row[];
  const people: ChannelContributor[] = [];
  let otherAdmins = 0;
  for (const r of rows) {
    if (!r.id) {
      // The owner's own Telegram account (the one that added the bot) isn't "another" admin,
      // even when they haven't linked it to their Tally account.
      if (opts.ownerTelegramId && String(r.telegram_user_id) === opts.ownerTelegramId) continue;
      otherAdmins += 1;
      continue;
    }
    people.push({
      id: String(r.id),
      name: String(r.name),
      handle: String(r.handle),
      avatarUrl: str(r.avatar_url),
      role: r.role === 'creator' ? 'creator' : 'administrator',
      profilePublic: Number(r.profile_public) === 1,
      suspended: r.suspended_at != null,
    });
  }
  return { people, otherAdmins };
}

/** Whether this Tally user is a recorded admin of the channel. */
export function isChannelAdmin(channelId: string, userId: string): boolean {
  return !!getDb()
    .prepare('SELECT 1 FROM channel_admins a JOIN users u ON u.telegram_user_id = a.telegram_user_id WHERE a.channel_id = ? AND u.id = ?')
    .get(channelId, userId);
}

export interface ContributedChannel {
  channel: ChannelRecord;
  role: ChannelAdminRole;
  owner: { name: string; handle: string } | null;
  posts: number;
  reactions: number;
  lastPostAt: string | null;
}

/** Channels someone else connected that this person helps run on Telegram (their contributor channels). */
export function listContributedChannels(userId: string): ContributedChannel[] {
  // Tally's bot is an admin of every channel it tracks, so its account helps run all of them.
  const rows = getDb()
    .prepare(
      isSystemUser(userId)
        ? `SELECT c.*, 'administrator' AS admin_role, o.name AS owner_name, o.handle AS owner_handle,
              (SELECT COUNT(*) FROM posts p WHERE p.channel_id = c.id) AS post_count,
              (SELECT COALESCE(SUM(json_extract(p.metrics_json, '$.reactions.value')), 0) FROM posts p WHERE p.channel_id = c.id) AS reaction_count,
              (SELECT MAX(p.published_at) FROM posts p WHERE p.channel_id = c.id) AS last_post_at
           FROM channels c JOIN users o ON o.id = c.user_id
           WHERE c.user_id <> ?
           ORDER BY c.title COLLATE NOCASE`
        : `SELECT c.*, a.role AS admin_role, o.name AS owner_name, o.handle AS owner_handle,
              (SELECT COUNT(*) FROM posts p WHERE p.channel_id = c.id) AS post_count,
              (SELECT COALESCE(SUM(json_extract(p.metrics_json, '$.reactions.value')), 0) FROM posts p WHERE p.channel_id = c.id) AS reaction_count,
              (SELECT MAX(p.published_at) FROM posts p WHERE p.channel_id = c.id) AS last_post_at
       FROM channel_admins a
       JOIN users me ON me.telegram_user_id = a.telegram_user_id AND me.id = ?
       JOIN channels c ON c.id = a.channel_id
       LEFT JOIN users o ON o.id = c.user_id
       WHERE c.user_id IS NOT NULL AND c.user_id <> me.id
       ORDER BY c.title COLLATE NOCASE`,
    )
    .all(userId) as Row[];
  return rows.map((r) => ({
    channel: toChannel(r),
    role: String(r.admin_role) as ChannelAdminRole,
    owner: r.owner_name != null ? { name: String(r.owner_name), handle: String(r.owner_handle) } : null,
    posts: Number(r.post_count),
    reactions: Number(r.reaction_count),
    lastPostAt: str(r.last_post_at),
  }));
}

// ─── Sign in with Telegram, password resets ─────────────────────────────────

export type TelegramLoginStatus = 'pending' | 'opened' | 'approved' | 'used' | 'cancelled';

export interface TelegramLogin {
  id: string;
  status: TelegramLoginStatus;
  telegramUserId: string | null;
  userId: string | null;
  createdAccount: boolean;
  timeZone: string;
  expiresAt: string;
}

const toLogin = (r: Row): TelegramLogin => ({
  id: String(r.id),
  status: String(r.status) as TelegramLoginStatus,
  telegramUserId: r.telegram_user_id == null ? null : String(r.telegram_user_id),
  userId: r.user_id == null ? null : String(r.user_id),
  createdAccount: Number(r.created_account) === 1,
  timeZone: String(r.time_zone),
  expiresAt: String(r.expires_at),
});

export function insertTelegramLogin(id: string, tokenHash: string, timeZone: string, expiresAt: Date) {
  getDb().prepare("INSERT INTO telegram_logins (id, token_hash, status, time_zone, created_at, expires_at) VALUES (?, ?, 'pending', ?, ?, ?)").run(id, tokenHash, timeZone, nowIso(), expiresAt.toISOString());
}

/** A login that hasn't expired, by its public id (from the bot) or by the browser's secret. */
export function findTelegramLogin(by: { id: string } | { tokenHash: string }): TelegramLogin | null {
  const [col, val] = 'id' in by ? ['id', by.id] : ['token_hash', by.tokenHash];
  const r = getDb().prepare(`SELECT * FROM telegram_logins WHERE ${col} = ? AND expires_at > ?`).get(val, nowIso()) as Row | undefined;
  return r ? toLogin(r) : null;
}

/** The first Telegram account to open the link owns it; later taps by others are refused. */
export function openTelegramLogin(id: string, telegramUserId: string): boolean {
  const r = getDb()
    .prepare("UPDATE telegram_logins SET status = 'opened', telegram_user_id = ? WHERE id = ? AND expires_at > ? AND (status = 'pending' OR (status = 'opened' AND telegram_user_id = ?))")
    .run(telegramUserId, id, nowIso(), telegramUserId);
  return Number(r.changes) === 1;
}

export function approveTelegramLogin(id: string, telegramUserId: string, userId: string, createdAccount: boolean): boolean {
  const r = getDb()
    .prepare("UPDATE telegram_logins SET status = 'approved', user_id = ?, created_account = ? WHERE id = ? AND status = 'opened' AND telegram_user_id = ? AND expires_at > ?")
    .run(userId, createdAccount ? 1 : 0, id, telegramUserId, nowIso());
  return Number(r.changes) === 1;
}

export function cancelTelegramLogin(id: string, telegramUserId: string): boolean {
  const r = getDb().prepare("UPDATE telegram_logins SET status = 'cancelled' WHERE id = ? AND status IN ('pending', 'opened') AND telegram_user_id = ?").run(id, telegramUserId);
  return Number(r.changes) === 1;
}

/** Turn an approved login into a session exactly once. Returns the account to sign in. */
export function redeemTelegramLogin(tokenHash: string): { userId: string; createdAccount: boolean } | null {
  const r = getDb()
    .prepare("UPDATE telegram_logins SET status = 'used' WHERE token_hash = ? AND status = 'approved' AND expires_at > ? RETURNING user_id, created_account")
    .get(tokenHash, nowIso()) as Row | undefined;
  return r?.user_id ? { userId: String(r.user_id), createdAccount: Number(r.created_account) === 1 } : null;
}

/** An account made from a Telegram profile: no usable password until one is set with a reset code. */
export function createTelegramUser(input: { telegramUserId: string; name: string; username: string | null; handleSeed: string; settings: UserSettings }): UserRecord {
  const id = randomUUID();
  const handle = uniqueHandle(input.handleSeed, (h) => handleTaken(h));
  transaction(() => {
    releaseTelegramUsername(input.username, id);
    getDb()
      .prepare('INSERT INTO users (id, email, name, password_hash, settings_json, created_at, handle, telegram_user_id, telegram_name, telegram_username) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, `telegram-${input.telegramUserId}@telegram.invalid`, input.name, '!', JSON.stringify(input.settings), nowIso(), handle, input.telegramUserId, input.name, input.username ?? '');
  });
  return getUser(id)!;
}

export function setPasswordHash(userId: string, passwordHash: string) {
  getDb().prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(passwordHash, userId);
}

export function setResetCode(userId: string, codeHash: string, expiresAt: Date) {
  getDb()
    .prepare('INSERT INTO password_resets (user_id, code_hash, attempts, expires_at) VALUES (?, ?, 0, ?) ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash, attempts = 0, expires_at = excluded.expires_at')
    .run(userId, codeHash, expiresAt.toISOString());
}

/**
 * Check a reset code. Each wrong guess counts; after `maxAttempts` the code
 * is gone and a new one must be requested. A right code is used up.
 */
export function takeResetCode(userId: string, codeHash: string, maxAttempts: number): 'ok' | 'wrong' | 'none' {
  return transaction(() => {
    const db = getDb();
    const r = db.prepare('SELECT code_hash, attempts FROM password_resets WHERE user_id = ? AND expires_at > ?').get(userId, nowIso()) as Row | undefined;
    if (!r || Number(r.attempts) >= maxAttempts) return 'none';
    if (String(r.code_hash) === codeHash) {
      db.prepare('DELETE FROM password_resets WHERE user_id = ?').run(userId);
      return 'ok';
    }
    db.prepare('UPDATE password_resets SET attempts = attempts + 1 WHERE user_id = ?').run(userId);
    return 'wrong';
  });
}
