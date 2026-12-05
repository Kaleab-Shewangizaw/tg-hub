import 'server-only';
import { createHmac } from 'node:crypto';
import { channelRef, TelegramApiError, type TgChatFullInfo, type TgChatMember } from '@emberly/telegram';
import { randomToken } from './auth';
import { telegramMode } from './botSettings';
import { refreshChannelPhoto } from './channelPhotos';
import { historyAvailability } from './history';
import { telegramProvider } from './platforms';
import { consume } from './rateLimit';
import { readerAccount } from './reader';
import { fetchHistoryOnce } from './telegram';
import * as repo from './repo';

/**
 * Connecting a public channel without making the bot an admin: the creator
 * puts a code in the channel's description, and we read it back with getChat
 * (which works for any public channel, from outside). Only an admin allowed to
 * change the channel's info can edit the description, so it proves the same as
 * the admin check does.
 *
 * The code is an HMAC of the Tally account and the channel's id, so it needs
 * no storage and only ever works for the account it was made for.
 *
 * The bot isn't in the channel, so Telegram pushes nothing: new posts are read
 * every few minutes by the reader account instead (history.ts, pollNewPosts).
 * That's why this needs a reader account signed in on the server.
 */

const SECRET_KEY = 'runtime.descriptionCodeSecret';

function secret(): string {
  const saved = repo.getAppSetting(SECRET_KEY);
  if (saved) return saved;
  const made = randomToken(32);
  repo.setAppSetting(SECRET_KEY, made);
  return made;
}

/** The code this account puts in this channel's description. */
export function descriptionCode(userId: string, chatId: string): string {
  return `tally-${createHmac('sha256', secret()).update(`${userId}:${chatId}`).digest('hex').slice(0, 10)}`;
}

/** Whether this server can track a channel without the bot, and if not, why. */
export function descriptionClaimAvailability(): { ok: true } | { ok: false; reason: string } {
  if (telegramMode() !== 'live') return { ok: false, reason: 'Development mode: use the simulator.' };
  const history = historyAvailability();
  if (!history.ok) return history;
  if (!readerAccount()) return { ok: false, reason: 'Sign in a reader account in Admin → Bot. It reads the posts of channels the bot isn’t in.' };
  return { ok: true };
}

/** "@name", "name", "t.me/name" or "https://t.me/name/123" → "name". */
export function channelUsername(ref: string): string | null {
  const m = ref
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i, '')
    .replace(/^@/, '')
    .match(/^([a-zA-Z][a-zA-Z0-9_]{3,31})(\/.*)?$/);
  return m ? m[1]! : null;
}

export type DescriptionResult =
  | { ok: true; state: 'code'; title: string; handle: string; code: string }
  | { ok: true; state: 'connected'; title: string; handle: string }
  | { ok: false; error: string; code?: string; title?: string; handle?: string };

type Found = { ok: true; chat: TgChatFullInfo; handle: string } | { ok: false; error: string };

async function findPublicChannel(ref: string): Promise<Found> {
  const handle = channelUsername(ref);
  if (!handle) return { ok: false, error: 'Enter the channel’s @username or its t.me link.' };
  const provider = telegramProvider();
  if (!provider) return { ok: false, error: 'No Telegram bot is set up on this server.' };
  let chat: TgChatFullInfo;
  try {
    chat = await provider.client.call<TgChatFullInfo>('getChat', { chat_id: `@${handle}` });
  } catch (e) {
    if (e instanceof TelegramApiError && !e.retryable) return { ok: false, error: `Telegram has no public channel called @${handle}. Check the username.` };
    throw e;
  }
  if (chat.type !== 'channel') return { ok: false, error: `@${handle} isn’t a channel. Tally tracks Telegram channels.` };
  if (!chat.username) return { ok: false, error: 'This only works for public channels. For a private one, add the bot as an admin.' };
  return { ok: true, chat, handle: chat.username };
}

/** Someone else's channel can't be taken over with a code. */
function ownedByOther(userId: string, chatId: string): string | null {
  const existing = repo.findChannel('telegram', chatId);
  if (!existing?.userId || existing.userId === userId) return null;
  return 'This channel is already connected to another Tally account. If you help run it, link your Telegram and add the bot as an admin to join it as a contributor.';
}

/** Step 1: the code for this channel. */
export async function startDescriptionClaim(user: repo.UserRecord, ref: string): Promise<DescriptionResult> {
  const available = descriptionClaimAvailability();
  if (!available.ok) return { ok: false, error: available.reason };
  const found = await findPublicChannel(ref);
  if (!found.ok) return found;
  const chatId = String(found.chat.id);
  const taken = ownedByOther(user.id, chatId);
  if (taken) return { ok: false, error: taken };
  return { ok: true, state: 'code', title: found.chat.title ?? found.handle, handle: found.handle, code: descriptionCode(user.id, chatId) };
}

/** Step 2: read the description; if the code is there, the channel is connected to this account. */
export async function checkDescriptionClaim(user: repo.UserRecord, ref: string): Promise<DescriptionResult> {
  const available = descriptionClaimAvailability();
  if (!available.ok) return { ok: false, error: available.reason };
  if (!consume([{ key: `description-check:${user.id}`, max: 30, windowMs: 15 * 60_000 }]).ok) {
    return { ok: false, error: 'That’s a lot of checks. Wait a few minutes and try again.' };
  }
  const found = await findPublicChannel(ref);
  if (!found.ok) return found;
  const { chat, handle } = found;
  const chatId = String(chat.id);
  const title = chat.title ?? handle;
  const code = descriptionCode(user.id, chatId);
  const taken = ownedByOther(user.id, chatId);
  if (taken) return { ok: false, error: taken };
  if (!(chat.description ?? '').includes(code)) {
    return {
      ok: false,
      code,
      title,
      handle,
      error: `The code isn’t in @${handle}’s description yet. Save it there, then check again. Telegram can take a minute to show a new description.`,
    };
  }

  const provider = telegramProvider()!;
  const memberCount = await provider.client.call<number>('getChatMemberCount', { chat_id: chat.id }).catch(() => null);
  // Already an admin there? Then Telegram pushes posts to it and nothing needs to poll.
  const bot = await provider.getMe().catch(() => null);
  const botMember = bot ? await provider.client.call<TgChatMember>('getChatMember', { chat_id: chat.id, user_id: bot.id }).catch(() => null) : null;
  const botIsAdmin = botMember?.status === 'administrator' || botMember?.status === 'creator';

  const saved = repo.upsertChannel({ platform: 'telegram', ...channelRef(chat), memberCount, status: 'active', statusDetail: null, source: 'live', userId: user.id });
  const trackedBy = botIsAdmin ? 'bot' : 'description';
  repo.setChannelTrackedBy(saved.id, trackedBy);
  fetchHistoryOnce(saved.id);
  void refreshChannelPhoto({ ...saved, trackedBy }).catch(() => {});
  return { ok: true, state: 'connected', title, handle };
}
