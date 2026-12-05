import 'server-only';
import type { ChannelVerification } from '@emberly/core';
import {
  parseTelegramExport,
  parseUpdate,
  simulateBotAdded,
  simulateChannelPost,
  simulateReactionCount,
  simulatedChannel,
  simulateStartCommand,
  inlineKeyboard,
  TelegramApiError,
  type TgCallbackQuery,
  type TgUpdate,
} from '@emberly/telegram';
import { randomToken, sha256 } from './auth';
import { telegramMode } from './botSettings';
import { applyInboundEvents, type IngestResult } from './ingest';
import { historyStatus, startHistoryFetch } from './history';
import { checkMedalsSafely } from './notify';
import { botReply, esc, handleBotCallback, type BotMessage } from './botCommands';
import { telegramBotUsername, telegramProvider } from './platforms';
import { handleTelegramLoginUpdate } from './telegramLogin';
import { handlePasswordResetUpdate } from './passwordReset';
import { refreshChannelPhoto } from './channelPhotos';
import { refreshChannelAdmins } from './contributors';
import * as repo from './repo';

/** Telegram-specific application services: linking, verifying, importing, simulating. */

const LINK_TOKEN_MINUTES = 30;

/** Process one webhook update end to end, including replies. Idempotent per update_id. */
/**
 * Connect a channel by forwarding any of its posts to the bot. Works for
 * private channels too (no @username or id to type): the forward carries the
 * channel, and Telegram confirms the sender owns or manages it.
 */
async function handleChannelForward(update: TgUpdate): Promise<boolean> {
  const m = update.message;
  if (!m || m.chat.type !== 'private' || !m.from || m.from.is_bot || m.forward_origin?.type !== 'channel') return false;
  const provider = telegramProvider();
  if (!provider) return true;
  const reply = (lines: string[]) => provider.sendReminder!({ recipientExternalUserId: String(m.from!.id), html: true, text: lines.join('\n') }).catch(() => {});
  const chat = m.forward_origin.chat;
  const title = esc(chat.title ?? chat.username ?? 'this channel');
  const user = repo.getUserByTelegramId(String(m.from.id));
  if (!user || user.suspendedAt) {
    await reply([`To add <b>${title}</b>, link this Telegram account to Tally first: open Tally → Channels → <b>Link Telegram</b>. Then forward the post again.`]);
    return true;
  }
  const mine = repo.findChannel('telegram', String(chat.id));
  if (mine?.userId === user.id) {
    await reply([`<b>${title}</b> is already in your Tally account.`]);
    return true;
  }
  let result: ChannelVerification;
  try {
    result = await verifyTelegramChannel(user, String(chat.id));
  } catch {
    await reply(['Telegram didn’t answer just now. Forward the post again in a minute.']);
    return true;
  }
  const saved = repo.findChannel('telegram', String(chat.id));
  if (result.ok && saved?.userId === user.id) {
    await reply([`✅ <b>${title}</b> is connected to your Tally account.`, '', 'Its past posts are being fetched. Open Tally to see it.']);
  } else if (saved?.userId && saved.userId !== user.id) {
    await reply([`<b>${title}</b> is connected to another Tally account. ${result.checks.find((c) => c.label.startsWith('You’re a contributor')) ? 'You’re a contributor on it, so you can see its stats under “Channels you help run”.' : 'Ask its owner, or an admin of this Tally server.'}`]);
  } else {
    const todo = result.checks.filter((c) => !c.passed).map((c) => `• ${esc(c.help ?? c.label)}`);
    await reply([`Couldn’t add <b>${title}</b> yet:`, ...todo]);
  }
  return true;
}

export async function handleTelegramUpdate(update: TgUpdate, source: 'live' | 'simulated' = 'live'): Promise<IngestResult | null> {
  if (typeof update?.update_id !== 'number') return null;
  if (source === 'live' && !repo.markUpdateProcessed('telegram', String(update.update_id))) return null;
  // Sign in with Telegram: `/start login_…` and its Confirm / Cancel buttons.
  if (source === 'live' && (await handleTelegramLoginUpdate(update))) return null;
  // Forgot password: `/start reset` sends a code to the linked account that pressed it.
  if (source === 'live' && (await handlePasswordResetUpdate(update))) return null;
  // A post forwarded from a channel: connect that channel to the sender's account.
  if (source === 'live' && (await handleChannelForward(update))) return null;
  if (update.callback_query) {
    if (source === 'live') await answerButton(update.callback_query);
    return null;
  }
  const events = parseUpdate(update);
  const result = applyInboundEvents('telegram', events, source);
  const provider = telegramProvider();
  for (const reply of result.replies) {
    if (source === 'live' && provider) await provider.sendReminder!({ recipientExternalUserId: reply.externalUserId, ...reply.message });
  }
  // New posts and reaction counts can earn medals: tell the channel owners.
  const touched = events.flatMap((e) =>
    e.type === 'post_published' || e.type === 'post_edited' ? [e.channel.externalId] : e.type === 'metrics_updated' ? [e.channelExternalId] : [],
  );
  if (touched.length) await checkMedalsSafely(repo.ownersOfChannels('telegram', [...new Set(touched)]));
  // A new or removed channel photo: fetch it now rather than at the next hourly check.
  if (source === 'live') {
    for (const e of events) {
      if (e.type !== 'channel_photo_changed') continue;
      const c = repo.findChannel('telegram', e.channel.externalId);
      if (c) await refreshChannelPhoto(c).catch((err) => console.error('[channel-photo] refresh after change failed', c.id, err instanceof Error ? err.message : err));
    }
  }
  // A channel that just became tracked (bot added by a linked account, or claimed on linking): fetch its past posts.
  if (source === 'live') {
    const added = events.flatMap((e) => (e.type === 'channel_access_changed' && e.status === 'active' ? [repo.findChannel('telegram', e.channel.externalId)] : []));
    const claimed = result.linkedUserIds.flatMap((id) => repo.listChannels(id));
    for (const c of [...added, ...claimed]) {
      if (!c?.userId || c.status !== 'active') continue;
      fetchHistoryOnce(c.id);
      void refreshChannelPhoto(c).catch(() => {});
    }
  }
  // Direct messages to the bot (/start, /status, /help, anything else).
  const answer = botReply(update);
  if (answer && source === 'live' && provider) {
    const { chatId, ...message } = answer;
    await provider.sendReminder!({ recipientExternalUserId: String(chatId), ...message });
  }
  return result;
}

/** A press on one of the bot's inline buttons: act, then confirm with a toast and/or update the message. */
async function answerButton(cq: TgCallbackQuery) {
  const provider = telegramProvider();
  if (!provider) return;
  const outcome = handleBotCallback(cq);
  const chatId = cq.message?.chat.id;
  const messageId = cq.message?.message_id;
  const ignoreUnchanged = (e: unknown) => {
    // Pressing Refresh when nothing changed is fine; anything else is worth a log line.
    if (!(e instanceof TelegramApiError && /not modified/i.test(e.description))) console.error('[bot] could not update message', e);
  };

  await provider.client.call('answerCallbackQuery', { callback_query_id: cq.id, ...(outcome.toast ? { text: outcome.toast } : {}) }).catch((e) => console.error('[bot] answerCallbackQuery failed', e));
  if (chatId != null && messageId != null && outcome.edit) {
    await provider.client.call('editMessageText', { chat_id: chatId, message_id: messageId, ...telegramBody(outcome.edit) }).catch(ignoreUnchanged);
  } else if (chatId != null && messageId != null && outcome.editButtons) {
    await provider.client.call('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: inlineKeyboard(outcome.editButtons) ?? { inline_keyboard: [] } }).catch(ignoreUnchanged);
  }
  if (outcome.send) await provider.sendReminder!({ recipientExternalUserId: String(cq.from.id), ...outcome.send });
}

function telegramBody(m: BotMessage) {
  return { text: m.text, parse_mode: 'HTML', reply_markup: inlineKeyboard(m.buttons) ?? { inline_keyboard: [] }, link_preview_options: { is_disabled: true } };
}

/** Fetch a channel's past posts the first time it's tracked (later runs are manual, from the Channels page). */
export function fetchHistoryOnce(channelId: string) {
  if (!historyStatus(channelId)) startHistoryFetch(channelId);
}

export interface LinkStart {
  /** Live mode: the t.me deep link to open. */
  url: string | null;
  /** Development mode: token the simulator can "send". */
  token: string;
  expiresInMinutes: number;
  /** Set instead of a link when the account can't be linked (it already is: links are one-time). */
  error?: string;
}

export async function startTelegramLink(userId: string): Promise<LinkStart> {
  if (repo.getUser(userId)?.telegramUserId) return { url: null, token: '', expiresInMinutes: 0, error: 'Your account is already linked to Telegram. A link is permanent.' };
  // Deep-link payloads allow A-Z a-z 0-9 _ - and up to 64 chars (Bot API docs).
  const token = randomToken(24);
  repo.insertLinkToken(sha256(token), userId, 'telegram', new Date(Date.now() + LINK_TOKEN_MINUTES * 60_000));
  const bot = await telegramBotUsername();
  return { url: bot ? `https://t.me/${bot}?start=${token}` : null, token, expiresInMinutes: LINK_TOKEN_MINUTES };
}

export async function verifyTelegramChannel(user: repo.UserRecord, channelRef: string): Promise<ChannelVerification> {
  const provider = telegramProvider();
  if (!provider) {
    return { ok: false, status: 'pending', checks: [{ label: 'A Telegram bot is configured', passed: false, help: 'Development mode: use the simulator below, or add TELEGRAM_BOT_TOKEN to go live.' }] };
  }
  const result = await provider.verifyChannel({ channelRef: channelRef.trim(), ownerExternalUserId: user.telegramUserId });
  if (result.channel && (result.ok || result.status !== 'pending')) {
    const existing = repo.findChannel('telegram', result.channel.externalId);
    if (existing?.userId && existing.userId !== user.id) return joinAsContributor(user, existing, result);
    if (result.ok) {
      const saved = repo.upsertChannel({ platform: 'telegram', ...result.channel, status: 'active', statusDetail: null, source: 'live', userId: user.id });
      repo.setChannelTrackedBy(saved.id, 'bot');
      fetchHistoryOnce(saved.id);
      void refreshChannelPhoto(saved).catch(() => {});
    }
  }
  return result;
}

/**
 * Someone else already connected this channel. It stays on their account, but
 * a Telegram admin of the channel joins it as a contributor: it shows on their
 * Channels page with its stats, and they can edit its README. Contributors come
 * from the channel's admin list on Telegram, so nobody can join a channel they
 * don't help run, and removing someone as admin on Telegram removes them here.
 */
async function joinAsContributor(user: repo.UserRecord, channel: repo.ChannelRecord, result: ChannelVerification): Promise<ChannelVerification> {
  const owner = channel.userId ? repo.getUser(channel.userId) : null;
  const ownedBy = owner ? `${owner.name} (@${owner.handle})` : 'another Tally account';
  if (!result.ok) {
    return {
      ...result,
      ok: false,
      checks: [...result.checks, { label: `Join as a contributor`, passed: false, help: `${ownedBy} already connected this channel. Its Telegram admins can join it as contributors once the checks above pass.` }],
    };
  }
  try {
    await refreshChannelAdmins(channel);
  } catch (e) {
    console.error('[contributors] could not read admins', channel.id, e);
  }
  const joined = repo.isChannelAdmin(channel.id, user.id);
  return {
    ...result,
    ok: joined,
    status: joined ? 'active' : 'pending',
    checks: [
      ...result.checks,
      joined
        ? { label: `You’re a contributor. ${ownedBy} owns it, and you can see its stats under “Channels you help run”.`, passed: true }
        : { label: 'Join as a contributor', passed: false, help: 'Telegram didn’t list you as an admin of this channel yet. Try again in a minute.' },
    ],
  };
}

export function importTelegramExport(user: repo.UserRecord, json: unknown): { channelTitle: string; added: number; updated: number; skipped: number } {
  const parsed = parseTelegramExport(json);
  const existing = repo.findChannel('telegram', parsed.channel.externalId);
  if (existing?.userId && existing.userId !== user.id) throw new Error('This channel is connected to another Tally account.');
  // Anyone can export a public channel's history, so a file proves nothing about
  // ownership. With a live bot, history only goes into a channel this account has
  // already verified (bot added as admin + getChatMember confirms you're an admin).
  if (telegramMode() === 'live' && !(existing?.userId === user.id && existing.source === 'live')) {
    throw new Error(`Connect and verify “${parsed.channel.title}” first (add the bot as an admin, then press Verify). After that, import its history here.`);
  }
  const channel =
    existing && existing.userId === user.id
      ? existing
      : repo.upsertChannel({
          platform: 'telegram',
          ...parsed.channel,
          status: existing?.status ?? 'pending',
          statusDetail: existing?.statusDetail ?? 'History imported. Add the bot as an administrator to keep tracking new posts.',
          source: 'import',
          userId: user.id,
        });
  let added = 0;
  let updated = 0;
  for (const post of parsed.posts) {
    if (repo.upsertPost(channel.id, post, 'import')) added += 1;
    else updated += 1;
  }
  if (parsed.createdAt) repo.setTelegramCreatedAt(channel.id, parsed.createdAt);
  for (const live of parsed.liveStreams) repo.recordLiveStream(channel.id, live);
  for (const change of parsed.changes) repo.recordChannelChange(channel.id, change);
  return { channelTitle: channel.title, added, updated, skipped: parsed.skipped };
}

// ─── Development simulator ───────────────────────────────────────────────────
// Every simulated payload is a real-shaped Telegram update run through the
// same parser and ingestion path. Data is stored with source = 'simulated'.

function assertDevelopment() {
  if (telegramMode() !== 'development') throw new Error('The simulator is only available in development mode.');
}

/** A stable fake Telegram user id for this account, used by the simulator. */
function simulatedTelegramUserId(userId: string): number {
  return 900_000_000 + (parseInt(sha256(userId).slice(0, 6), 16) % 99_999_999);
}

export async function simulateLink(user: repo.UserRecord) {
  assertDevelopment();
  const { token, error } = await startTelegramLink(user.id);
  if (error) return;
  await handleTelegramUpdate(simulateStartCommand(simulatedTelegramUserId(user.id), token, user.name), 'simulated');
}

export async function simulateAddChannel(user: repo.UserRecord, title: string) {
  assertDevelopment();
  const chat = simulatedChannel(title.trim() || 'My test channel');
  await handleTelegramUpdate(simulateBotAdded(chat, Number(user.telegramUserId ?? simulatedTelegramUserId(user.id))), 'simulated');
}

export async function simulatePost(user: repo.UserRecord, channelId: string, text: string) {
  assertDevelopment();
  const channel = repo.getChannel(channelId);
  if (!channel || channel.userId !== user.id) throw new Error('Channel not found');
  const chat = { id: Number(channel.externalId), type: 'channel' as const, title: channel.title };
  const messageId = repo.maxExternalPostId(channel.id) + 1;
  await handleTelegramUpdate(simulateChannelPost(chat, messageId, text.trim() || 'A simulated post'), 'simulated');
}

export async function simulateReactions(user: repo.UserRecord, channelId: string) {
  assertDevelopment();
  const channel = repo.getChannel(channelId);
  if (!channel || channel.userId !== user.id) throw new Error('Channel not found');
  const messageId = repo.maxExternalPostId(channel.id);
  if (!messageId) return;
  const chat = { id: Number(channel.externalId), type: 'channel' as const, title: channel.title };
  const r = () => Math.floor(Math.random() * 12);
  await handleTelegramUpdate(simulateReactionCount(chat, messageId, { '👍': r() + 1, '🔥': r(), '❤️': r() }), 'simulated');
}

/**
 * Accounts linked before we stored @usernames: ask Telegram once (getChat works
 * for anyone who has talked to the bot) and remember the answer, '' for none.
 * Best-effort; never slows the page by more than a few seconds.
 */
export async function backfillTelegramUsername(user: repo.UserRecord): Promise<repo.UserRecord> {
  // null: never asked. '' means we asked and they have no @username.
  if (!user.telegramUserId || user.telegramUsername != null || telegramMode() !== 'live') return user;
  const p = telegramProvider();
  if (!p) return user;
  try {
    const chat = await Promise.race([
      p.client.call<{ first_name?: string; last_name?: string; username?: string }>('getChat', { chat_id: user.telegramUserId }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
    ]);
    const name = [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim() || user.telegramName || 'Telegram user';
    repo.setTelegramIdentity(user.id, name.slice(0, 60), chat.username ?? '');
    return { ...user, telegramName: name, telegramUsername: chat.username ?? '' };
  } catch {
    return user;
  }
}
