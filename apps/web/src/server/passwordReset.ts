import 'server-only';
import { randomInt } from 'node:crypto';
import type { TgUpdate } from '@emberly/telegram';
import { hashPassword, sha256 } from './auth';
import { telegramMode } from './botSettings';
import { esc } from './botCommands';
import { telegramBotUsername, telegramProvider } from './platforms';
import { check, consume, LIMITS } from './rateLimit';
import * as repo from './repo';

/**
 * Forgot password, with the code sent by the Tally bot (Tally doesn't send
 * email). Only accounts linked to Telegram can reset this way.
 *
 *  1. The person enters their Telegram @username (or their email). If that
 *     account is linked, the bot sends a 6-digit code straight away.
 *  2. If no message arrives (they cleared the chat, or Tally didn't know their
 *     @username yet), they open t.me/<bot>?start=reset and press Start: the
 *     bot sends a code to whichever linked Telegram account pressed it.
 *  3. They type the code and a new password, and they're signed in.
 *
 * Answers never reveal whether an account exists or is linked.
 */

const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const MIN_PASSWORD = 10;
const START_RESET = /^\/start(?:@\w+)?\s+reset\s*$/;

const codeHash = (userId: string, code: string) => sha256(`${userId}:${code}`);

/** "@ada", "ada", "t.me/ada" or "https://t.me/ada" → "ada"; null if it can't be a Telegram username. */
export function parseTelegramUsername(input: string): string | null {
  const u = input
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i, '')
    .replace(/^@/, '')
    .replace(/\/+$/, '');
  return /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(u) ? u : null;
}

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

/** The account a reset is for: by email, or by the @username of its linked Telegram account. */
function findAccount(identifier: string): repo.UserRecord | null {
  if (isEmail(identifier)) {
    const creds = repo.getUserCredentials(identifier.trim());
    return creds ? repo.getUser(creds.id) : null;
  }
  const username = parseTelegramUsername(identifier);
  return username ? repo.getUserByTelegramUsername(username) : null;
}

/** The link that makes the bot send a code to whoever presses Start. */
export async function resetBotLink(): Promise<string | null> {
  const bot = telegramMode() === 'live' ? await telegramBotUsername() : null;
  return bot ? `https://t.me/${bot}?start=reset` : null;
}

async function sendCode(user: repo.UserRecord) {
  const provider = telegramProvider();
  if (!user.telegramUserId || !provider) return;
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  repo.setResetCode(user.id, codeHash(user.id, code), new Date(Date.now() + CODE_MINUTES * 60_000));
  await provider.sendReminder!({
    recipientExternalUserId: user.telegramUserId,
    html: true,
    text: [
      `🔑 Your Tally password reset code is <code>${code}</code>`,
      `For the account <b>@${esc(user.handle)}</b>.`,
      '',
      `It works once and expires in ${CODE_MINUTES} minutes.`,
      'If you didn’t ask for this, ignore it. Your password hasn’t changed.',
    ].join('\n'),
  });
}

export type ResetRequest = { ok: true } | { ok: false; error: string };

export async function requestPasswordReset(identifier: string, ip: string): Promise<ResetRequest> {
  if (telegramMode() !== 'live') return { ok: false, error: 'Password reset codes are sent by the Tally bot, which isn’t connected right now.' };
  const byIp = consume(LIMITS.resetRequestIp(ip));
  if (!byIp.ok) return { ok: false, error: byIp.message };
  if (!isEmail(identifier) && !parseTelegramUsername(identifier)) return { ok: false, error: 'Enter your Telegram @username (or the email you signed up with).' };

  const user = findAccount(identifier);
  // Same answer whatever happens below, so nobody learns which accounts exist.
  if (!user || user.suspendedAt || !user.telegramUserId) return { ok: true };
  if (!consume(LIMITS.resetRequestAccount(user.id)).ok) return { ok: true };
  await sendCode(user);
  return { ok: true };
}

export type ResetResult = { ok: true; userId: string } | { ok: false; error: string; field?: 'code' | 'password' };

export async function resetPassword(input: { identifier: string; code: string; password: string }, ip: string): Promise<ResetResult> {
  const limited = check(LIMITS.resetVerifyIp(ip));
  if (!limited.ok) return { ok: false, error: limited.message };
  if (input.password.length < MIN_PASSWORD) return { ok: false, error: `Use at least ${MIN_PASSWORD} characters.`, field: 'password' };
  if (input.password.length > 200) return { ok: false, error: 'That password is too long.', field: 'password' };
  const code = input.code.replace(/\D/g, '');
  const wrong: ResetResult = { ok: false, error: 'That code isn’t right, or it has expired. Check the latest message from the Tally bot.', field: 'code' };
  consume(LIMITS.resetVerifyIp(ip));
  if (code.length !== 6) return wrong;

  // Looked up again: pressing Start in the bot may have just taught us their @username.
  const user = findAccount(input.identifier);
  if (!user || user.suspendedAt) return wrong;
  const outcome = repo.takeResetCode(user.id, codeHash(user.id, code), MAX_ATTEMPTS);
  if (outcome !== 'ok') return outcome === 'none' ? { ...wrong, error: 'That code has expired or was tried too many times. Ask for a new one.' } : wrong;

  repo.setPasswordHash(user.id, await hashPassword(input.password));
  // Anyone who knew the old password is signed out everywhere.
  repo.revokeUserSessions(user.id);
  return { ok: true, userId: user.id };
}

// ─── Bot side: /start reset ──────────────────────────────────────────────────

/** True when the update was `/start reset` (handled here, nothing else to do). */
export async function handlePasswordResetUpdate(update: TgUpdate): Promise<boolean> {
  const m = update.message;
  if (!m || m.chat.type !== 'private' || !m.from || m.from.is_bot || !m.text || !START_RESET.test(m.text.trim())) return false;
  const provider = telegramProvider();
  if (!provider) return true;
  const reply = (lines: string[]) => provider.sendReminder!({ recipientExternalUserId: String(m.from!.id), html: true, text: lines.join('\n') }).catch(() => {});

  const user = repo.getUserByTelegramId(String(m.from.id));
  if (!user || user.suspendedAt) {
    await reply([
      '<b>This Telegram account isn’t linked to a Tally account</b>, so there’s no password to reset here.',
      '',
      'If you signed up with Telegram, just use “Continue with Telegram” on the sign-in page.',
    ]);
    return true;
  }
  // Remember their current @username, so the reset page can find them by it.
  const name = [m.from.first_name, m.from.last_name].filter(Boolean).join(' ').trim() || user.telegramName || 'Telegram user';
  repo.setTelegramIdentity(user.id, name.slice(0, 60), m.from.username ?? '');
  if (!consume(LIMITS.resetRequestAccount(user.id)).ok) {
    await reply(['You’ve asked for several codes in a short time. Use the latest one, or try again in an hour.']);
    return true;
  }
  await sendCode(user);
  return true;
}
