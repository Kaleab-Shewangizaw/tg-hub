import 'server-only';
import { isValidTimeZone, signInSchema, signUpSchema } from '@emberly/core';
import { burnPasswordCheck, hashPassword, verifyPassword } from './auth';
import { findAccountByIdentifier, isEmail, parseTelegramUsername } from './identifier';
import { check, consume, LIMITS } from './rateLimit';
import * as repo from './repo';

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
