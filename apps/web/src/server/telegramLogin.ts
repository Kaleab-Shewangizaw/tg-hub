import 'server-only';
import { isValidTimeZone } from '@emberly/core';
import { inlineKeyboard, type TgCallbackQuery, type TgUpdate, type TgUser } from '@emberly/telegram';
import { randomToken, sha256 } from './auth';
import { botSettings, telegramMode } from './botSettings';
import { esc } from './botCommands';
import { telegramBotUsername, telegramProvider } from './platforms';
import * as repo from './repo';
import { saveImage } from './uploads';

/**
 * Sign in with Telegram, confirmed in the bot:
 *
 *  1. The browser asks for a login. It gets a secret (kept in an httpOnly
 *     cookie) and a t.me link carrying only a public id.
 *  2. Tapping the link sends `/start login_<id>` to the bot. The bot replies
 *     with who will be signed in and Confirm / Cancel buttons. The first
 *     Telegram account to open the link owns it.
 *  3. Confirm approves the login for that Telegram account. Someone new gets
 *     an account made from their Telegram name, @username and photo.
 *  4. The browser, polling with its secret, swaps the approved login for a
 *     session, once.
 *
 * Works with polling or a webhook, and on localhost: Telegram's own Login
 * Widget needs a public domain registered with BotFather.
 */

const LOGIN_MINUTES = 10;
export const LOGIN_COOKIE = 'tally_tg_login';
const START_LOGIN = /^\/start(?:@\w+)?\s+login_([A-Za-z0-9_-]{16,40})\s*$/;
const CB_PREFIX = 'tglogin:';

export type StartLoginResult = { ok: true; url: string; token: string; expiresAt: Date } | { ok: false; error: string };

export async function startTelegramLogin(timeZone: string): Promise<StartLoginResult> {
  if (telegramMode() !== 'live') return { ok: false, error: 'Telegram sign-in needs the Tally bot to be connected. Use your email and password for now.' };
  const bot = await telegramBotUsername();
  if (!bot) return { ok: false, error: 'The Tally bot isn’t reachable right now. Try again in a minute.' };
  const id = randomToken(16);
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + LOGIN_MINUTES * 60_000);
  repo.insertTelegramLogin(id, sha256(token), isValidTimeZone(timeZone) ? timeZone : 'UTC', expiresAt);
  return { ok: true, url: `https://t.me/${bot}?start=login_${id}`, token, expiresAt };
}

export type LoginPoll = { status: 'waiting' | 'opened' | 'expired' | 'cancelled' } | { status: 'signed-in'; userId: string; createdAccount: boolean };

/** What the browser holding `token` should do next. Redeems an approved login exactly once. */
export function pollTelegramLogin(token: string): LoginPoll {
  const hash = sha256(token);
  const used = repo.redeemTelegramLogin(hash);
  if (used) return { status: 'signed-in', ...used };
  const login = repo.findTelegramLogin({ tokenHash: hash });
  if (!login || login.status === 'used') return { status: 'expired' };
  if (login.status === 'cancelled') return { status: 'cancelled' };
  return { status: login.status === 'opened' ? 'opened' : 'waiting' };
}

// ─── Bot side ────────────────────────────────────────────────────────────────

/** True when the update was a sign-in step (handled here, nothing else to do). */
export async function handleTelegramLoginUpdate(update: TgUpdate): Promise<boolean> {
  const m = update.message;
  if (m && m.chat.type === 'private' && m.from && !m.from.is_bot && m.text) {
    const match = START_LOGIN.exec(m.text.trim());
    if (!match) return false;
    await onStart(m.chat.id, m.from, match[1]!);
    return true;
  }
  const cq = update.callback_query;
  if (cq?.data?.startsWith(CB_PREFIX)) {
    await onButton(cq);
    return true;
  }
  return false;
}

const nameOf = (u: TgUser) => [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || u.username || 'Telegram user';

async function send(chatId: number, text: string, buttons?: { text: string; data: string }[][]) {
  const p = telegramProvider();
  if (!p) return;
  await p.client
    .call('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(buttons ? { reply_markup: inlineKeyboard(buttons) } : {}) })
    .catch((e) => console.error('[login] sendMessage failed', e));
}

async function onStart(chatId: number, from: TgUser, id: string) {
  const tgId = String(from.id);
  if (!repo.openTelegramLogin(id, tgId)) {
    await send(chatId, 'This sign-in link has expired or was already used. Go back to Tally and press <b>Continue with Telegram</b> again.');
    return;
  }
  const user = repo.getUserByTelegramId(tgId);
  if (user?.suspendedAt) {
    repo.cancelTelegramLogin(id, tgId);
    await send(chatId, 'This Tally account is suspended, so it can’t be signed in.');
    return;
  }
  const who = user
    ? `Sign in to Tally as <b>${esc(user.name)}</b> (@${esc(user.handle)})?`
    : `Create a Tally account for <b>${esc(nameOf(from))}</b> and sign in?\n\nTally will use your Telegram name${from.username ? ', @username' : ''} and profile photo. You can change them later.`;
  // A sign-in link works for whoever confirms it, so a link someone else
  // started and passed on would hand them this account. Say so plainly.
  const warning = [
    '⚠️ <b>Only confirm if you started this yourself</b>: you pressed “Continue with Telegram” on the Tally website a moment ago, on your own device.',
    '',
    `If someone sent you this link or asked you to open it, press <b>Cancel</b>. Confirming would sign <b>them</b> in to ${user ? 'your Tally account' : 'a Tally account made from your Telegram'}, where they could see and change everything.`,
    '',
    'Tally never asks you to confirm a sign-in for someone else.',
  ].join('\n');
  await send(chatId, `${who}\n\n${warning}`, [
    [
      { text: '✅ Confirm', data: `${CB_PREFIX}ok:${id}` },
      { text: 'Cancel', data: `${CB_PREFIX}no:${id}` },
    ],
  ]);
}

async function onButton(cq: TgCallbackQuery) {
  const p = telegramProvider();
  if (!p) return;
  const [, action, id] = cq.data!.split(':');
  const tgId = String(cq.from.id);
  const finish = async (toast: string, text: string) => {
    await p.client.call('answerCallbackQuery', { callback_query_id: cq.id, text: toast }).catch(() => {});
    if (cq.message) {
      await p.client
        .call('editMessageText', { chat_id: cq.message.chat.id, message_id: cq.message.message_id, text, parse_mode: 'HTML', reply_markup: { inline_keyboard: [] } })
        .catch(() => {});
    }
  };

  const login = id ? repo.findTelegramLogin({ id }) : null;
  if (!login || login.status !== 'opened' || login.telegramUserId !== tgId) {
    await finish('Expired', 'This sign-in request has expired. Start again from the Tally website.');
    return;
  }
  if (action === 'no') {
    repo.cancelTelegramLogin(login.id, tgId);
    await finish('Cancelled', 'Sign-in cancelled. Nobody was signed in.');
    return;
  }

  let user = repo.getUserByTelegramId(tgId);
  let created = false;
  if (user?.suspendedAt) {
    repo.cancelTelegramLogin(login.id, tgId);
    await finish('Suspended', 'This Tally account is suspended, so it can’t be signed in.');
    return;
  }
  if (!user) {
    const name = nameOf(cq.from).slice(0, 60);
    user = repo.createTelegramUser({ telegramUserId: tgId, name, username: cq.from.username || null, handleSeed: cq.from.username || name, settings: repo.defaultSettings(login.timeZone) });
    created = true;
    // The photo is a nice-to-have: never let it block signing in.
    await importProfilePhoto(user.id, tgId).catch((e) => console.error('[login] profile photo', e));
  }
  // Keep the name and @username shown in Settings current.
  if (!created) repo.setTelegramIdentity(user.id, nameOf(cq.from).slice(0, 60), cq.from.username ?? '');
  if (!repo.approveTelegramLogin(login.id, tgId, user.id, created)) {
    await finish('Expired', 'This sign-in request has expired. Start again from the Tally website.');
    return;
  }
  await finish('Signed in', `✅ ${created ? 'Your Tally account is ready and you’re' : 'You’re'} signed in as <b>${esc(user.name)}</b>.\n\nGo back to your browser; it will continue by itself.`);
}

/** Copy the person's current Telegram profile photo into Tally as their avatar. */
async function importProfilePhoto(userId: string, telegramUserId: string) {
  const p = telegramProvider();
  const token = botSettings().botToken;
  if (!p || !token) return;
  const photos = await p.client.call<{ photos: { file_id: string; width: number }[][] }>('getUserProfilePhotos', { user_id: Number(telegramUserId), limit: 1 });
  const sizes = photos.photos[0];
  if (!sizes?.length) return;
  // The largest size up to 640px is plenty for an avatar.
  const pick = [...sizes].sort((a, b) => a.width - b.width).filter((s) => s.width <= 640).at(-1) ?? sizes[0]!;
  const file = await p.client.call<{ file_path?: string }>('getFile', { file_id: pick.file_id });
  if (!file.file_path) return;
  const res = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return;
  const saved = await saveImage('avatars', new File([await res.arrayBuffer()], 'telegram.jpg', { type: 'image/jpeg' }));
  if (saved.ok) repo.setAvatar(userId, saved.url);
}
