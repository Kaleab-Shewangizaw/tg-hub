import 'server-only';
import { parseTelegramExport, type ChannelChange } from '@emberly/telegram';
// Import from the package root only: Next.js loads `telegram` as an external
// package, and Node can't resolve its subpaths (no "exports" map).
import { Api, helpers, Logger, sessions, TelegramClient } from 'telegram';
import type { LogLevel } from 'telegram/extensions/Logger';
import { botSettings, KEYS } from './botSettings';
import { sha256 } from './auth';
import { checkMedals } from './notify';
import { consume } from './rateLimit';
import { connectReader, dropRevokedReader, isReaderRevoked, resolveChannelAsReader } from './reader';
import * as repo from './repo';

/**
 * Channel history from before the bot joined.
 *
 * The Bot API has no history method, but over MTProto a bot that is a member
 * of a channel may fetch its messages by id (`channels.getMessages`). We walk
 * ids 1, 2, 3… in batches of 100 until we are past the newest post we know
 * of and Telegram keeps answering "no such message". The messages are mapped
 * onto the Telegram Desktop export format and go through the same parser as
 * a manual import, so posts look identical whichever way they arrived.
 *
 * Needs an api_id and api_hash (my.telegram.org). They identify the app, not
 * a person; the bot still signs in with its own token. When a reader account
 * is signed in (reader.ts), channels it can see are read through it instead,
 * because only a user account gets reaction counts.
 */

const BATCH = 100;
/** Stop after this many batches in a row with no messages, once past the newest known post. */
const EMPTY_BATCHES_TO_STOP = 3;
const MAX_ID = 2_000_000;
const PAUSE_MS = 300;

export interface HistoryStatus {
  state: 'running' | 'done' | 'error';
  /** Posts found so far (running) or in total (done). */
  found: number;
  /** Of those, posts Tally didn't have yet. */
  added: number;
  /** Highest message id checked. */
  scannedTo: number;
  at: string;
  error?: string;
}

const statusKey = (channelId: string) => `history.${channelId}`;
const g = globalThis as unknown as { __tallyHistoryRuns?: Set<string> };
const running = (g.__tallyHistoryRuns ??= new Set());
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function historyStatus(channelId: string): HistoryStatus | null {
  const raw = repo.getAppSetting(statusKey(channelId));
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as HistoryStatus;
    // A run that was interrupted by a restart is no longer running.
    if (s.state === 'running' && !running.has(channelId)) return { ...s, state: 'error', error: 'Interrupted. Fetch again to finish.' };
    return s;
  } catch {
    return null;
  }
}

function setStatus(channelId: string, s: Omit<HistoryStatus, 'at'>) {
  repo.setAppSetting(statusKey(channelId), JSON.stringify({ ...s, at: new Date().toISOString() }));
}

/** Whether automatic history is set up, and if not, what's missing. */
export function historyAvailability(): { ok: true } | { ok: false; reason: string } {
  const s = botSettings();
  if (!s.botToken) return { ok: false, reason: 'No bot is connected.' };
  if (!s.apiId || !s.apiHash) return { ok: false, reason: 'Add an api_id and api_hash in Admin → Bot to fetch channel history.' };
  return { ok: true };
}

/**
 * Fetches are heavy (up to ~20,000 Telegram requests) and every channel shares
 * one bot, so manual fetches are paced: by default a channel can be re-fetched
 * once an hour (5 minutes after a failure) and each user gets 10 manual
 * fetches a day. Admins change these in Admin → Bot; 0 turns a limit off.
 * At most two fetches run at once across the server, always.
 */
export interface HistoryLimits {
  /** Minutes before a channel can be fetched again after a finished fetch. 0 = no wait. */
  cooldownMinutes: number;
  /** Minutes before a retry after a failed fetch. 0 = no wait. */
  retryMinutes: number;
  /** Manual fetches per user per day. 0 = unlimited. */
  dailyPerUser: number;
}
export const DEFAULT_HISTORY_LIMITS: HistoryLimits = { cooldownMinutes: 60, retryMinutes: 5, dailyPerUser: 10 };
export const HISTORY_LIMITS_MAX: HistoryLimits = { cooldownMinutes: 7 * 24 * 60, retryMinutes: 24 * 60, dailyPerUser: 1000 };
export const HISTORY_MAX_CONCURRENT = 2;
const LIMITS_KEY = 'settings.historyLimits';

export function historyLimits(): HistoryLimits {
  try {
    const saved = JSON.parse(repo.getAppSetting(LIMITS_KEY) ?? '{}') as Partial<HistoryLimits>;
    const pick = (k: keyof HistoryLimits) => {
      const n = saved[k];
      return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= HISTORY_LIMITS_MAX[k] ? n : DEFAULT_HISTORY_LIMITS[k];
    };
    return { cooldownMinutes: pick('cooldownMinutes'), retryMinutes: pick('retryMinutes'), dailyPerUser: pick('dailyPerUser') };
  } catch {
    return DEFAULT_HISTORY_LIMITS;
  }
}

/** Null restores the defaults. */
export function setHistoryLimits(limits: HistoryLimits | null) {
  repo.setAppSetting(LIMITS_KEY, limits ? JSON.stringify(limits) : null);
}

/** When this channel may be fetched again, or null if it may be now. */
export function historyNextAllowedAt(status: HistoryStatus | null, now = Date.now(), limits = historyLimits()): string | null {
  if (!status || status.state === 'running') return null;
  const wait = (status.state === 'error' ? limits.retryMinutes : limits.cooldownMinutes) * 60_000;
  const next = Date.parse(status.at) + wait;
  return wait > 0 && next > now ? new Date(next).toISOString() : null;
}

export type StartResult = 'started' | 'running' | 'unavailable' | 'cooldown' | 'daily-limit' | 'busy';

/**
 * Start fetching a channel's history in the background. `requestedBy` marks a
 * manual fetch by that user, which is subject to the cooldown and daily cap;
 * the automatic first fetch when a channel connects is not.
 */
export function startHistoryFetch(channelId: string, requestedBy?: string): StartResult {
  if (!historyAvailability().ok) return 'unavailable';
  if (running.has(channelId)) return 'running';
  if (running.size >= HISTORY_MAX_CONCURRENT) return 'busy';
  if (requestedBy) {
    const limits = historyLimits();
    if (historyNextAllowedAt(historyStatus(channelId), Date.now(), limits)) return 'cooldown';
    if (limits.dailyPerUser > 0 && !consume([{ key: `history-user:${requestedBy}`, max: limits.dailyPerUser, windowMs: 24 * 60 * 60_000 }]).ok) return 'daily-limit';
  }
  running.add(channelId);
  setStatus(channelId, { state: 'running', found: 0, added: 0, scannedTo: 0 });
  void fetchHistory(channelId)
    .catch((e) => {
      console.error('[history] failed', channelId, e);
      const prev = historyStatus(channelId);
      setStatus(channelId, { state: 'error', found: prev?.found ?? 0, added: prev?.added ?? 0, scannedTo: prev?.scannedTo ?? 0, error: friendlyError(e) });
    })
    .finally(() => running.delete(channelId));
  return 'started';
}

function friendlyError(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  if (/API_ID_INVALID|API_ID_PUBLISHED_FLOOD/i.test(text)) return 'Telegram rejected the api_id / api_hash. Check them in Admin → Bot.';
  if (/ACCESS_TOKEN_INVALID|ACCESS_TOKEN_EXPIRED/i.test(text)) return 'Telegram rejected the bot token.';
  if (/CHANNEL_PRIVATE|CHANNEL_INVALID|CHAT_ADMIN_REQUIRED/i.test(text)) return 'The bot can’t see this channel. Make sure it’s still an admin.';
  if (/FLOOD_WAIT/i.test(text)) return 'Telegram asked us to slow down. Try again in a few minutes.';
  return `Could not reach Telegram over MTProto (${text.slice(0, 120)}). Try again later.`;
}

/** One MTProto session per bot token, kept so we don't log in on every run (Telegram limits bot logins). */
export async function connect(creds?: { apiId: string; apiHash: string }): Promise<TelegramClient> {
  const s = { ...botSettings(), ...creds };
  const tokenId = sha256(s.botToken!).slice(0, 16);
  let saved: { tokenId: string; session: string } | null = null;
  try {
    saved = JSON.parse(repo.getAppSetting(KEYS.mtprotoSession) ?? 'null');
  } catch {
    saved = null;
  }
  const session = new sessions.StringSession(saved?.tokenId === tokenId ? saved.session : '');
  const client = new TelegramClient(session, Number(s.apiId), s.apiHash!, { connectionRetries: 3, floodSleepThreshold: 120, baseLogger: new Logger('error' as LogLevel) });
  await client.start({ botAuthToken: s.botToken! });
  repo.setAppSetting(KEYS.mtprotoSession, JSON.stringify({ tokenId, session: client.session.save() as unknown as string }));
  return client;
}

async function fetchHistory(channelId: string) {
  const channel = repo.getChannel(channelId);
  if (!channel || channel.platform !== 'telegram') throw new Error('Channel not found');
  const bareId = channel.externalId.replace(/^-100/, '');

  const conns = new Connections();
  try {
    const { client, input } = await conns.channel(channel);

    const newestKnown = repo.maxExternalPostId(channel.id);
    const { messages: exported, scannedTo, createdAt, liveStreams, changes } = await scanMessages(
      async (from, count) => {
        const ids = Array.from({ length: count }, (_, i) => new Api.InputMessageID({ id: from + i }));
        const res = await client.invoke(new Api.channels.GetMessages({ channel: input, id: ids }));
        return 'messages' in res ? { messages: res.messages, peers: peerNames(res) } : [];
      },
      newestKnown,
      (found, to) => setStatus(channelId, { state: 'running', found, added: 0, scannedTo: to }),
    );

    const parsed = parseTelegramExport({ name: channel.title, type: 'private_channel', id: Number(bareId), messages: exported });
    let added = 0;
    for (const post of parsed.posts) {
      const url = channel.handle ? `https://t.me/${channel.handle}/${post.externalId}` : null;
      if (repo.upsertPost(channel.id, { ...post, url }, 'import')) added += 1;
    }
    if (createdAt) repo.setTelegramCreatedAt(channel.id, createdAt);
    for (const live of liveStreams) repo.recordLiveStream(channel.id, live);
    for (const change of changes) repo.recordChannelChange(channel.id, change);
    repo.setAppSetting(changesKey(channel.id), new Date().toISOString());
    setStatus(channelId, { state: 'done', found: parsed.posts.length, added, scannedTo });

    // Medals earned in the past are recorded quietly: no burst of messages for old posts.
    if (channel.userId) await checkMedals(channel.userId, { silent: true });
  } finally {
    await conns.close();
  }
}

const botAccess = ((globalThis as unknown as { __tallyBotAccess?: Map<string, string> }).__tallyBotAccess ??= new Map());

/**
 * The channel as the bot sees it. A bot may refer to a channel it's in with
 * access_hash 0 to get the real one; a public channel it isn't in (connected
 * with a description code) is looked up by its @username instead.
 */
export async function resolveChannel(client: TelegramClient, bareId: string, handle: string | null = null): Promise<Api.InputChannel> {
  const known = botAccess.get(bareId);
  if (known) return new Api.InputChannel({ channelId: helpers.returnBigInt(bareId), accessHash: helpers.returnBigInt(known) });
  let chat: Api.Channel | undefined;
  try {
    const found = await client.invoke(new Api.channels.GetChannels({ id: [new Api.InputChannel({ channelId: helpers.returnBigInt(bareId), accessHash: helpers.returnBigInt(0) })] }));
    chat = found.chats.find((c): c is Api.Channel => c instanceof Api.Channel);
  } catch (e) {
    if (!handle) throw e;
  }
  if (!chat?.accessHash && handle) {
    const r = await client.invoke(new Api.contacts.ResolveUsername({ username: handle }));
    chat = r.chats.find((c): c is Api.Channel => c instanceof Api.Channel && c.id.toString() === bareId);
  }
  if (!chat) throw new Error('CHANNEL_INVALID');
  if (chat.accessHash) botAccess.set(bareId, chat.accessHash.toString());
  return new Api.InputChannel({ channelId: chat.id, accessHash: chat.accessHash ?? helpers.returnBigInt(0) });
}

/**
 * The connections one run uses: the reader account, when one is signed in,
 * for every channel it can see (only it gets reaction counts), and the bot for
 * the rest. Each is opened on first use; close() ends both.
 */
export class Connections {
  private bot: Promise<TelegramClient> | null = null;
  private reader: Promise<TelegramClient | null> | null = null;

  async channel(channel: { externalId: string; handle: string | null }): Promise<{ client: TelegramClient; input: Api.InputChannel }> {
    const bareId = channel.externalId.replace(/^-100/, '');
    this.reader ??= connectReader().catch((e) => {
      noteFailure(e, '[reader] connect failed');
      return null;
    });
    const reader = await this.reader;
    if (reader) {
      try {
        return { client: reader, input: await resolveChannelAsReader(reader, bareId, channel.handle) };
      } catch (e) {
        // Not a member of this private channel: the bot reads it, as before.
        if (!/READER_NOT_MEMBER/.test(String(e))) noteFailure(e, `[reader] channel ${bareId} lookup failed`);
        if (isReaderRevoked(e)) this.reader = Promise.resolve(null);
      }
    }
    this.bot ??= connect();
    const bot = await this.bot;
    return { client: bot, input: await resolveChannel(bot, bareId, channel.handle) };
  }

  async close() {
    for (const pending of [this.reader, this.bot]) {
      const client = pending ? await pending.catch(() => null) : null;
      await client?.disconnect().catch(() => {});
    }
  }
}

/** Log a failed read; a reader session Telegram has ended is dropped and shown in Admin → Bot. */
function noteFailure(e: unknown, label: string) {
  if (isReaderRevoked(e)) dropRevokedReader(e);
  console.error(label, friendlyError(e));
}

// ─── Background refresh of views, forwards and reactions ─────────────────────

/**
 * Views and forwards only exist over MTProto, and they keep growing after a
 * post goes out, so the background worker re-reads them for posts we already
 * have: recent posts every hour, every post once a day. One request covers
 * 100 posts, so this is far lighter than a history fetch. Reactions come along
 * only through a reader account: Telegram leaves them out for bots.
 */
export const METRICS_RECENT_EVERY_MS = 60 * 60_000;
export const METRICS_FULL_EVERY_MS = 24 * 60 * 60_000;
export const METRICS_RECENT_DAYS = 14;
const METRICS_KEYS = { recent: 'runtime.metricsRecentAt', full: 'runtime.metricsFullAt' } as const;
const gm = globalThis as unknown as { __tallyMetricsRunning?: boolean };

type Metrics = NonNullable<ReturnType<typeof parseTelegramExport>['posts'][number]['metrics']>;

/** Views, forwards and reactions per message id, parsed exactly as a history fetch would. */
export function metricsFromMessages(messages: Api.TypeMessage[], observedAt = new Date()): Map<string, Metrics> {
  const exported = messages.filter((m): m is Api.Message => m instanceof Api.Message).map((m) => toExport(m));
  const parsed = parseTelegramExport({ type: 'private_channel', id: 0, messages: exported }, observedAt);
  const out = new Map<string, Metrics>();
  for (const p of parsed.posts) if (p.metrics && Object.keys(p.metrics).length) out.set(p.externalId, p.metrics);
  return out;
}

/** Message ids that belong to an album, with Telegram's album id. */
export function albumItems(messages: Api.TypeMessage[]): { externalId: string; groupId: string }[] {
  return messages.filter((m): m is Api.Message => m instanceof Api.Message && !!m.groupedId).map((m) => ({ externalId: String(m.id), groupId: m.groupedId!.toString() }));
}

/** Fetch these message ids in batches of 100 and return their metrics. */
export async function collectMetrics(ids: number[], getBatch: (ids: number[]) => Promise<Api.TypeMessage[]>, pauseMs = PAUSE_MS): Promise<Map<string, Metrics>> {
  const out = new Map<string, Metrics>();
  for (let i = 0; i < ids.length; i += BATCH) {
    for (const [id, m] of metricsFromMessages(await getBatch(ids.slice(i, i + BATCH)))) out.set(id, m);
    if (pauseMs && i + BATCH < ids.length) await sleep(pauseMs);
  }
  return out;
}

const gx = globalThis as unknown as { __tallyChangesTried?: Map<string, number>; __tallyChangesRunning?: boolean };
const changesKey = (channelId: string) => `channelChanges.${channelId}`;

/**
 * Catch up on a channel's past photo changes and renames (and photos taken
 * down) once: channels whose history was fetched before Tally kept these,
 * and channels never fetched at all. Only the service messages are kept, and
 * the walk is the history fetch's own (ids 1, 2, 3… in batches of 100). After
 * that, new changes arrive from Telegram as they happen. A channel that fails
 * is tried again an hour later.
 */
export async function backfillChannelChanges(now = Date.now()): Promise<number> {
  if (!historyAvailability().ok || gx.__tallyChangesRunning || gc.__tallyCreatedRunning || gm.__tallyMetricsRunning || running.size > 0) return 0;
  const tried = (gx.__tallyChangesTried ??= new Map());
  const todo = repo.listLiveTelegramChannels().filter((c) => !repo.getAppSetting(changesKey(c.id)) && now - (tried.get(c.id) ?? 0) >= CREATED_RETRY_MS);
  if (todo.length === 0) return 0;
  gx.__tallyChangesRunning = true;
  let found = 0;
  try {
    const conns = new Connections();
    try {
      for (const channel of todo) {
        tried.set(channel.id, now);
        try {
          const { client, input } = await conns.channel(channel);
          const { changes } = await scanMessages(async (from, count) => {
            const ids = Array.from({ length: count }, (_, i) => new Api.InputMessageID({ id: from + i }));
            const res = await client.invoke(new Api.channels.GetMessages({ channel: input, id: ids }));
            return 'messages' in res ? res.messages : [];
          }, repo.maxExternalPostId(channel.id));
          for (const change of changes) repo.recordChannelChange(channel.id, change);
          repo.setAppSetting(changesKey(channel.id), new Date().toISOString());
          found += changes.length;
        } catch (e) {
          noteFailure(e, `[channel-changes] catch-up failed ${channel.id}`);
        }
      }
    } finally {
      await conns.close();
    }
  } finally {
    gx.__tallyChangesRunning = false;
  }
  if (found) console.log(`[channel-changes] found ${found} past photo/name change(s)`);
  return found;
}

/** Run the hourly (recent) or daily (all posts) refresh when one is due. Safe to call often. */
const gc = globalThis as unknown as { __tallyCreatedTried?: Map<string, number>; __tallyCreatedRunning?: boolean };
const CREATED_RETRY_MS = 60 * 60_000;

/**
 * Learn when channels were created, for the ones we don't know yet: one small
 * request each (their first message). Runs from the background loop, so new
 * and existing channels get their "created" day within minutes; a channel is
 * tried at most once an hour.
 */
export async function backfillCreationDates(now = Date.now()): Promise<number> {
  if (!historyAvailability().ok || gc.__tallyCreatedRunning || gm.__tallyMetricsRunning || running.size > 0) return 0;
  const tried = (gc.__tallyCreatedTried ??= new Map());
  const todo = repo.listLiveTelegramChannels().filter((c) => !c.telegramCreatedAt && now - (tried.get(c.id) ?? 0) >= CREATED_RETRY_MS);
  if (todo.length === 0) return 0;
  gc.__tallyCreatedRunning = true;
  let found = 0;
  try {
    const conns = new Connections();
    try {
      for (const channel of todo) {
        tried.set(channel.id, now);
        try {
          const { client, input } = await conns.channel(channel);
          const res = await client.invoke(new Api.channels.GetMessages({ channel: input, id: [new Api.InputMessageID({ id: 1 })] }));
          const createdAt = channelCreatedAt('messages' in res ? res.messages : []);
          if (createdAt) {
            repo.setTelegramCreatedAt(channel.id, createdAt);
            found += 1;
          }
        } catch (e) {
          noteFailure(e, `[created] lookup failed ${channel.id}`);
        }
      }
    } finally {
      await conns.close();
    }
  } finally {
    gc.__tallyCreatedRunning = false;
  }
  return found;
}

export async function runMetricsRefreshIfDue(now = new Date()): Promise<void> {
  if (!historyAvailability().ok || gm.__tallyMetricsRunning || running.size > 0) return;
  const due = (key: string, every: number) => {
    const last = repo.getAppSetting(key);
    return !last || now.getTime() - Date.parse(last) >= every;
  };
  // The first daily run records old posts' medals quietly, like a history fetch.
  const full = due(METRICS_KEYS.full, METRICS_FULL_EVERY_MS);
  if (!full && !due(METRICS_KEYS.recent, METRICS_RECENT_EVERY_MS)) return;

  gm.__tallyMetricsRunning = true;
  try {
    const since = full ? null : new Date(now.getTime() - METRICS_RECENT_DAYS * 86_400_000).toISOString();
    await refreshMetrics(since, { silent: full });
    repo.setAppSetting(METRICS_KEYS.recent, now.toISOString());
    if (full) repo.setAppSetting(METRICS_KEYS.full, now.toISOString());
  } finally {
    gm.__tallyMetricsRunning = false;
  }
}

async function refreshMetrics(since: string | null, opts: { silent: boolean }) {
  const channels = repo.listLiveTelegramChannels();
  if (channels.length === 0) return;
  const conns = new Connections();
  try {
    const owners = new Set<string>();
    for (const channel of channels) {
      const ids = repo.listPostMessageIds(channel.id, since);
      // The daily run also learns when channels were created, from their first message.
      const wantCreated = since === null && !channel.telegramCreatedAt;
      if (ids.length === 0 && !wantCreated) continue;
      try {
        const { client, input } = await conns.channel(channel);
        if (wantCreated) {
          const res = await client.invoke(new Api.channels.GetMessages({ channel: input, id: [new Api.InputMessageID({ id: 1 })] }));
          const createdAt = channelCreatedAt('messages' in res ? res.messages : []);
          if (createdAt) repo.setTelegramCreatedAt(channel.id, createdAt);
        }
        if (ids.length === 0) continue;
        const albums: { externalId: string; groupId: string }[] = [];
        const metrics = await collectMetrics(ids, async (batch) => {
          const res = await client.invoke(new Api.channels.GetMessages({ channel: input, id: batch.map((id) => new Api.InputMessageID({ id })) }));
          const messages = 'messages' in res ? res.messages : [];
          albums.push(...albumItems(messages));
          return messages;
        });
        // Albums stored as separate posts (before Tally grouped them) become one post.
        let changed = repo.groupStoredMessages(channel.id, albums);
        for (const [externalId, m] of metrics) if (repo.mergePostMetrics(channel.id, externalId, m)) changed += 1;
        if (changed && channel.userId) owners.add(channel.userId);
      } catch (e) {
        noteFailure(e, `[metrics] refresh failed ${channel.id}`);
      }
    }
    for (const userId of owners) {
      try {
        await checkMedals(userId, opts);
      } catch (e) {
        console.error('[medals] check failed', userId, e);
      }
    }
  } finally {
    await conns.close();
  }
}

/** Re-read every post's views, forwards and reactions now, e.g. after a reader account signs in. */
export function refreshAllMetricsNow() {
  repo.setAppSetting(METRICS_KEYS.full, null);
  void runMetricsRefreshIfDue().catch((e) => console.error('[metrics] refresh failed', e));
}

// ─── New posts of channels the bot isn't in ──────────────────────────────────

/**
 * A channel connected with a description code (descriptionClaim.ts) has no
 * bot in it, so Telegram pushes nothing. Every few minutes we ask for the
 * 100 message ids after the newest one we've seen (`channels.getMessages`,
 * which bots may call too, unlike `messages.getHistory`): one small request
 * per channel when nothing was posted. They go through the same parser as a
 * history fetch. Runs with the reminder loop, every 5 minutes (background.ts).
 */
/** At most this many batches of 100 ids per channel per run; anything newer waits for the next run. */
const NEW_POSTS_MAX_BATCHES = 5;
const gn = globalThis as unknown as { __tallyNewPostsRunning?: boolean };
const seenKey = (channelId: string) => `newPosts.${channelId}`;

/** Messages with ids after `after`, oldest first, and the names of what they forward from. */
export async function messagesAfter(
  getBatch: (ids: number[]) => Promise<{ messages: Api.TypeMessage[]; peers: PeerNames }>,
  after: number,
  maxBatches = NEW_POSTS_MAX_BATCHES,
): Promise<{ messages: Api.TypeMessage[]; peers: PeerNames }> {
  const messages: Api.TypeMessage[] = [];
  const peers: PeerNames = new Map();
  for (let b = 0; b < maxBatches; b++) {
    const from = after + 1 + b * BATCH;
    const ids = Array.from({ length: BATCH }, (_, i) => from + i);
    const res = await getBatch(ids);
    const real = res.messages.filter((m) => !(m instanceof Api.MessageEmpty) && m.id >= from);
    messages.push(...real);
    for (const [k, v] of res.peers) peers.set(k, v);
    // Ids that don't exist yet come back empty: unless the whole batch was used, that's the end.
    if (!real.some((m) => m.id === from + BATCH - 1)) break;
    await sleep(PAUSE_MS);
  }
  messages.sort((a, b) => a.id - b.id);
  return { messages, peers };
}

/** Read new posts of every channel connected with a description code. Returns how many were added. */
export async function pollNewPosts(): Promise<number> {
  if (!historyAvailability().ok || gn.__tallyNewPostsRunning) return 0;
  // A channel whose history is being fetched gets its newest posts from that fetch.
  const channels = repo.listDescriptionTrackedChannels().filter((c) => !running.has(c.id));
  if (channels.length === 0) return 0;
  gn.__tallyNewPostsRunning = true;
  const conns = new Connections();
  const owners = new Set<string>();
  let total = 0;
  try {
    for (const channel of channels) {
      try {
        const added = await readNewPosts(conns, channel);
        total += added;
        if (added && channel.userId) owners.add(channel.userId);
      } catch (e) {
        noteFailure(e, `[new-posts] read failed ${channel.id}`);
      }
    }
  } finally {
    await conns.close();
    gn.__tallyNewPostsRunning = false;
  }
  // Like posts the bot receives: new medals are announced.
  for (const userId of owners) {
    try {
      await checkMedals(userId);
    } catch (e) {
      console.error('[medals] check failed', userId, e);
    }
  }
  return total;
}

async function readNewPosts(conns: Connections, channel: repo.ChannelRecord): Promise<number> {
  const { client, input } = await conns.channel(channel);
  const after = Math.max(repo.maxExternalPostId(channel.id), Number(repo.getAppSetting(seenKey(channel.id)) ?? 0));
  const { messages, peers } = await messagesAfter(async (ids) => {
    const res = await client.invoke(new Api.channels.GetMessages({ channel: input, id: ids.map((id) => new Api.InputMessageID({ id })) }));
    return 'messages' in res ? { messages: res.messages, peers: peerNames(res) } : { messages: [], peers: new Map() };
  }, after);
  if (messages.length === 0) return 0;

  const bareId = channel.externalId.replace(/^-100/, '');
  const exported = messages.filter((m): m is Api.Message => m instanceof Api.Message).map((m) => toExport(m, peers));
  const parsed = parseTelegramExport({ name: channel.title, type: 'private_channel', id: Number(bareId), messages: exported });
  let added = 0;
  for (const post of parsed.posts) {
    const url = channel.handle ? `https://t.me/${channel.handle}/${post.externalId}` : null;
    if (repo.upsertPost(channel.id, { ...post, url }, 'live')) added += 1;
  }
  for (const live of liveStreamMessages(messages)) repo.recordLiveStream(channel.id, live);
  for (const change of channelChangeMessages(messages)) {
    repo.recordChannelChange(channel.id, change);
    if (change.kind === 'renamed' && change.title) repo.setChannelTitle(channel.id, change.title);
  }
  // Service messages (a new photo, a live stream) aren't posts: remember them too, so they aren't read again.
  repo.setAppSetting(seenKey(channel.id), String(Math.max(...messages.map((m) => m.id))));
  repo.touchChannel(channel.id, new Date().toISOString());
  return added;
}

/** Sign the bot in over MTProto with these credentials, to check them before saving. */
export async function checkMtprotoCredentials(apiId: string, apiHash: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const client = await connect({ apiId, apiHash });
    await client.disconnect().catch(() => {});
    return { ok: true };
  } catch (e) {
    console.error('[history] MTProto sign-in failed', e);
    return { ok: false, error: friendlyError(e) };
  }
}

export interface LiveStreamMessage {
  messageId: string;
  at: string;
  phase: 'started' | 'ended';
  durationSec: number | null;
}

/** Live streams (group calls) among these messages: the one that ends a stream carries its length. */
export function liveStreamMessages(messages: Api.TypeMessage[]): LiveStreamMessage[] {
  return messages
    .filter((m): m is Api.MessageService => m instanceof Api.MessageService && m.action instanceof Api.MessageActionGroupCall)
    .map((m) => {
      const duration = (m.action as Api.MessageActionGroupCall).duration;
      return { messageId: String(m.id), at: new Date(m.date * 1000).toISOString(), phase: duration != null ? 'ended' : 'started', durationSec: duration ?? null };
    });
}

/** New channel photos and names among these messages, and photos taken down. */
export function channelChangeMessages(messages: Api.TypeMessage[]): ChannelChange[] {
  return messages.flatMap((m): ChannelChange[] => {
    if (!(m instanceof Api.MessageService)) return [];
    const at = new Date(m.date * 1000).toISOString();
    const messageId = String(m.id);
    if (m.action instanceof Api.MessageActionChatEditTitle) return [{ messageId, at, kind: 'renamed', title: m.action.title }];
    if (m.action instanceof Api.MessageActionChatEditPhoto) return [{ messageId, at, kind: 'photo', title: null }];
    if (m.action instanceof Api.MessageActionChatDeletePhoto) return [{ messageId, at, kind: 'photo_removed', title: null }];
    return [];
  });
}

/** When a channel was created, from its "channel created" service message (usually message 1). */
export function channelCreatedAt(messages: Api.TypeMessage[]): string | null {
  const created = messages.find((m): m is Api.MessageService => m instanceof Api.MessageService && m.action instanceof Api.MessageActionChannelCreate);
  return created ? new Date(created.date * 1000).toISOString() : null;
}

/**
 * Walk message ids 1, 2, 3… in batches. Stop once past the newest post we
 * already know of and several batches in a row come back with nothing.
 */
export async function scanMessages(
  /** A batch of messages, optionally with the names of the channels and people they mention (for forwards). */
  getBatch: (from: number, count: number) => Promise<Api.TypeMessage[] | { messages: Api.TypeMessage[]; peers: PeerNames }>,
  newestKnown: number,
  onProgress: (found: number, scannedTo: number) => void = () => {},
  pauseMs = PAUSE_MS,
): Promise<{ messages: ExportMessage[]; scannedTo: number; createdAt: string | null; liveStreams: LiveStreamMessage[]; changes: ChannelChange[] }> {
  const messages: ExportMessage[] = [];
  // The channel's first message is the "channel created" service message.
  let createdAt: string | null = null;
  const liveStreams: LiveStreamMessage[] = [];
  const changes: ChannelChange[] = [];
  let emptyRun = 0;
  let scannedTo = 0;
  for (let from = 1; from <= MAX_ID; from += BATCH) {
    const batch = await getBatch(from, BATCH);
    const list = Array.isArray(batch) ? batch : batch.messages;
    const peers = Array.isArray(batch) ? undefined : batch.peers;
    messages.push(...list.filter((m): m is Api.Message => m instanceof Api.Message).map((m) => toExport(m, peers)));
    createdAt ??= channelCreatedAt(list);
    liveStreams.push(...liveStreamMessages(list));
    changes.push(...channelChangeMessages(list));
    scannedTo = from + BATCH - 1;
    emptyRun = list.some((m) => !(m instanceof Api.MessageEmpty)) ? 0 : emptyRun + 1;
    onProgress(messages.length, scannedTo);
    if (scannedTo >= newestKnown && emptyRun >= EMPTY_BATCHES_TO_STOP) break;
    if (pauseMs) await sleep(pauseMs);
  }
  return { messages, scannedTo, createdAt, liveStreams, changes };
}

// ─── MTProto message → Telegram Desktop export message ───────────────────────

export interface ExportMessage {
  id: number;
  type: 'message';
  date_unixtime: string;
  edited_unixtime?: string;
  text: string;
  photo?: string;
  media_type?: string;
  file?: string;
  poll?: { question: string };
  reactions?: { type: string; emoji?: string; count: number }[];
  views?: number;
  forwards?: number;
  forwarded_from?: string | null;
  forwarded_from_id?: string;
  forwarded_from_username?: string;
  forwarded_message_id?: number;
  grouped_id?: string;
}

/** Names and @usernames of the channels and people a batch of messages mentions, by "channel123" / "user123". */
export type PeerNames = Map<string, { title: string; username: string | null }>;

export function peerNames(res: { chats?: Api.TypeChat[]; users?: Api.TypeUser[] }): PeerNames {
  const out: PeerNames = new Map();
  for (const c of res.chats ?? []) {
    if (c instanceof Api.Channel || c instanceof Api.Chat) out.set(`channel${c.id}`, { title: c.title, username: c instanceof Api.Channel ? (c.username ?? null) : null });
  }
  for (const u of res.users ?? []) {
    if (u instanceof Api.User) out.set(`user${u.id}`, { title: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username || 'Someone', username: u.username ?? null });
  }
  return out;
}

export function toExport(m: Api.Message, peers: PeerNames = new Map()): ExportMessage {
  const out: ExportMessage = { id: m.id, type: 'message', date_unixtime: String(m.date), text: m.message ?? '' };
  const fwd = m.fwdFrom;
  if (fwd) {
    const from = fwd.fromId;
    const id = from instanceof Api.PeerChannel ? `channel${from.channelId}` : from instanceof Api.PeerUser ? `user${from.userId}` : from instanceof Api.PeerChat ? `channel${from.chatId}` : undefined;
    const known = id ? peers.get(id) : undefined;
    out.forwarded_from = known?.title ?? fwd.fromName ?? null;
    if (id) out.forwarded_from_id = id;
    if (known?.username) out.forwarded_from_username = known.username;
    if (fwd.channelPost) out.forwarded_message_id = fwd.channelPost;
  }
  if (m.editDate) out.edited_unixtime = String(m.editDate);
  if (m.groupedId) out.grouped_id = m.groupedId.toString();

  if (m.media instanceof Api.MessageMediaPhoto) out.photo = '(photo)';
  else if (m.voice) Object.assign(out, { media_type: 'voice_message', file: '(voice)' });
  else if (m.videoNote) Object.assign(out, { media_type: 'video_message', file: '(video)' });
  else if (m.gif) Object.assign(out, { media_type: 'animation', file: '(animation)' });
  else if (m.video) Object.assign(out, { media_type: 'video_file', file: '(video)' });
  else if (m.audio) Object.assign(out, { media_type: 'audio_file', file: '(audio)' });
  else if (m.sticker) Object.assign(out, { media_type: 'sticker', file: '(sticker)' });
  else if (m.poll) {
    const q = m.poll.poll.question as unknown;
    out.poll = { question: typeof q === 'string' ? q : ((q as { text?: string })?.text ?? '') };
  } else if (m.document) out.file = '(file)';

  // Channel posts carry view and forward counters over MTProto (the Bot API has neither).
  if (typeof m.views === 'number') out.views = m.views;
  if (typeof m.forwards === 'number') out.forwards = m.forwards;

  const results = m.reactions?.results;
  if (results?.length) {
    out.reactions = results.map((r) =>
      r.reaction instanceof Api.ReactionEmoji ? { type: 'emoji', emoji: r.reaction.emoticon, count: r.count } : r.reaction instanceof Api.ReactionCustomEmoji ? { type: 'custom_emoji', count: r.count } : { type: 'paid', count: r.count },
    );
  }
  return out;
}
