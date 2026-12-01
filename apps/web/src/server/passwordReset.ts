import 'server-only';
import { randomInt } from 'node:crypto';
import { hashPassword, sha256 } from './auth';
import { telegramMode } from './botSettings';
import { telegramProvider } from './platforms';
import { check, consume, LIMITS } from './rateLimit';
import * as repo from './repo';

/**
 * Forgot password, with the code sent by the Tally bot (Tally doesn't send
 * email). Only accounts linked to Telegram can reset this way. Answers never
 * reveal whether an email has an account.
 */

const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const MIN_PASSWORD = 10;

const codeHash = (userId: string, code: string) => sha256(`${userId}:${code}`);

export type ResetRequest = { ok: true } | { ok: false; error: string };

export async function requestPasswordReset(email: string, ip: string): Promise<ResetRequest> {
  if (telegramMode() !== 'live') return { ok: false, error: 'Password reset codes are sent by the Tally bot, which isn’t connected right now.' };
  const byIp = consume(LIMITS.resetRequestIp(ip));
  if (!byIp.ok) return { ok: false, error: byIp.message };
  const clean = email.trim();
  if (!clean.includes('@')) return { ok: false, error: 'Enter the email you signed up with.' };
  // Per account, so nobody can flood someone's Telegram with codes. Same answer either way.
  if (!consume(LIMITS.resetRequestEmail(clean)).ok) return { ok: true };

  const creds = repo.getUserCredentials(clean);
  const user = creds && !creds.suspended ? repo.getUser(creds.id) : null;
  const provider = telegramProvider();
  if (!user?.telegramUserId || !provider) return { ok: true };

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  repo.setResetCode(user.id, codeHash(user.id, code), new Date(Date.now() + CODE_MINUTES * 60_000));
  await provider.sendReminder!({
    recipientExternalUserId: user.telegramUserId,
    html: true,
    text: [
      `🔑 Your Tally password reset code is <code>${code}</code>`,
      '',
      `It works once and expires in ${CODE_MINUTES} minutes.`,
      'If you didn’t ask for this, ignore it. Your password hasn’t changed.',
    ].join('\n'),
  });
  return { ok: true };
}

export type ResetResult = { ok: true; userId: string } | { ok: false; error: string; field?: 'code' | 'password' };

export async function resetPassword(input: { email: string; code: string; password: string }, ip: string): Promise<ResetResult> {
  const limited = check(LIMITS.resetVerifyIp(ip));
  if (!limited.ok) return { ok: false, error: limited.message };
  if (input.password.length < MIN_PASSWORD) return { ok: false, error: `Use at least ${MIN_PASSWORD} characters.`, field: 'password' };
  if (input.password.length > 200) return { ok: false, error: 'That password is too long.', field: 'password' };
  const code = input.code.replace(/\D/g, '');
  const wrong: ResetResult = { ok: false, error: 'That code isn’t right, or it has expired. Check the latest message from the Tally bot.', field: 'code' };
  consume(LIMITS.resetVerifyIp(ip));
  if (code.length !== 6) return wrong;

  const creds = repo.getUserCredentials(input.email.trim());
  if (!creds || creds.suspended) return wrong;
  const outcome = repo.takeResetCode(creds.id, codeHash(creds.id, code), MAX_ATTEMPTS);
  if (outcome !== 'ok') return outcome === 'none' ? { ...wrong, error: 'That code has expired or was tried too many times. Ask for a new one.' } : wrong;

  repo.setPasswordHash(creds.id, await hashPassword(input.password));
  // Anyone who knew the old password is signed out everywhere.
  repo.revokeUserSessions(creds.id);
  return { ok: true, userId: creds.id };
}
