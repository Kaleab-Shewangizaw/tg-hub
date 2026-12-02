import 'server-only';
import { isValidTimeZone, signInSchema, signUpSchema } from '@emberly/core';
import { burnPasswordCheck, hashPassword, verifyPassword } from './auth';
import { findAccountByIdentifier, isEmail, parseTelegramUsername } from './identifier';
import { check, consume, LIMITS } from './rateLimit';
import * as repo from './repo';
import { deleteImage } from './uploads';

export type FieldErrors = Partial<Record<string, string>>;
export type AccountResult = { ok: true; user: repo.UserRecord } | { ok: false; error: string; fieldErrors?: FieldErrors; rateLimited?: true };

function flatten(issues: { path: PropertyKey[]; message: string }[]): FieldErrors {
  const out: FieldErrors = {};
  for (const i of issues) out[String(i.path[0] ?? 'form')] ??= i.message;
  return out;
}

export async function signUp(input: { name: unknown; email: unknown; password: unknown; timeZone: unknown }, ip: string): Promise<AccountResult> {
  const limited = consume(LIMITS.signUpIp(ip));
  if (!limited.ok) return { ok: false, error: limited.message, rateLimited: true };
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Please check the highlighted fields.', fieldErrors: flatten(parsed.error.issues) };
  const tz = typeof input.timeZone === 'string' && isValidTimeZone(input.timeZone) ? input.timeZone : 'UTC';
  const user = repo.createUser({
    email: parsed.data.email,
    name: parsed.data.name,
    passwordHash: await hashPassword(parsed.data.password),
    settings: repo.defaultSettings(tz),
  });
  if (!user) return { ok: false, error: 'An account with this email already exists. Try signing in.', fieldErrors: { email: 'Already registered' } };
  return { ok: true, user };
}

/** Sign in with a password and either the account's email or its Telegram @username. */
export async function signIn(input: { login: unknown; password: unknown }, ip: string): Promise<AccountResult> {
  // Checked before any password hashing, so a flood costs us almost nothing.
  const byIp = consume(LIMITS.signInIp(ip));
  if (!byIp.ok) return { ok: false, error: byIp.message, rateLimited: true };
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Please check the highlighted fields.', fieldErrors: flatten(parsed.error.issues) };
  const { login, password } = parsed.data;
  if (!isEmail(login) && !parseTelegramUsername(login)) return { ok: false, error: 'Please check the highlighted fields.', fieldErrors: { login: 'Enter an email or a Telegram @username' } };
  const user = findAccountByIdentifier(login);
  const who = user ? user.id : (parseTelegramUsername(login) ?? login);
  const byAccount = check(LIMITS.signInAccount(who));
  if (!byAccount.ok) return { ok: false, error: byAccount.message, rateLimited: true };
  const fail = (): AccountResult => {
    consume(LIMITS.signInAccount(who));
    return { ok: false, error: 'Those details don’t match an account. Signed up with Telegram? Use Continue with Telegram below.' };
  };
  const hash = user ? repo.getPasswordHash(user.id) : null;
  if (!user || !hash) {
    await burnPasswordCheck(password);
    return fail();
  }
  if (!(await verifyPassword(password, hash))) return fail();
  // Only revealed after the password checks out.
  if (user.suspendedAt) return { ok: false, error: 'This account is suspended. Contact support if you think this is a mistake.' };
  return { ok: true, user };
}

export type SetPasswordResult = { ok: true } | { ok: false; error: string; field?: 'current' | 'password' };

/**
 * Settings → Password. Accounts made with Telegram have no password; setting
 * one lets them sign in with their @username too. Changing one needs the
 * current password, counted like sign-in attempts, so a borrowed session
 * can't guess it. Either way every other session is signed out.
 */
export async function setPassword(user: repo.UserRecord, input: { current: string; password: string }): Promise<SetPasswordResult> {
  const hash = repo.getPasswordHash(user.id);
  if (hash) {
    const limited = check(LIMITS.signInAccount(user.id));
    if (!limited.ok) return { ok: false, error: limited.message, field: 'current' };
    if (!input.current || !(await verifyPassword(input.current, hash))) {
      consume(LIMITS.signInAccount(user.id));
      return { ok: false, error: 'That isn’t your current password.', field: 'current' };
    }
  }
  const parsed = signUpSchema.shape.password.safeParse(input.password);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Choose another password.', field: 'password' };
  repo.setPasswordHash(user.id, await hashPassword(parsed.data));
  repo.revokeUserSessions(user.id);
  return { ok: true };
}

export type DeleteAccountResult = { ok: true } | { ok: false; error: string; field?: 'confirm' | 'password' };

/**
 * Settings → Delete account. Asks for the handle (and the password, when the
 * account has one; wrong ones count like sign-in attempts). Removes the
 * account with its channels, posts, follows, stars and sessions. The last
 * admin can't leave the server without one.
 */
export async function deleteOwnAccount(user: repo.UserRecord, input: { confirm: string; password: string }): Promise<DeleteAccountResult> {
  if (input.confirm.trim().replace(/^@/, '').toLowerCase() !== user.handle.toLowerCase()) return { ok: false, error: `Type ${user.handle} to confirm.`, field: 'confirm' };
  const hash = repo.getPasswordHash(user.id);
  if (hash) {
    const limited = check(LIMITS.signInAccount(user.id));
    if (!limited.ok) return { ok: false, error: limited.message, field: 'password' };
    if (!input.password || !(await verifyPassword(input.password, hash))) {
      consume(LIMITS.signInAccount(user.id));
      return { ok: false, error: 'That isn’t your password.', field: 'password' };
    }
  }
  if (user.role === 'admin' && repo.countAdmins() <= 1) return { ok: false, error: 'You’re the only admin. Make someone else an admin first, so the server isn’t left without one.' };
  deleteImage(user.avatarUrl);
  repo.deleteUser(user.id);
  return { ok: true };
}
