import 'server-only';
import { isValidTimeZone, signInSchema, signUpSchema } from '@emberly/core';
import { burnPasswordCheck, hashPassword, verifyPassword } from './auth';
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

export async function signIn(input: { email: unknown; password: unknown }, ip: string): Promise<AccountResult> {
  // Checked before any password hashing, so a flood costs us almost nothing.
  const byIp = consume(LIMITS.signInIp(ip));
  if (!byIp.ok) return { ok: false, error: byIp.message, rateLimited: true };
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Please check the highlighted fields.', fieldErrors: flatten(parsed.error.issues) };
  const byEmail = check(LIMITS.signInEmail(parsed.data.email));
  if (!byEmail.ok) return { ok: false, error: byEmail.message, rateLimited: true };
  const fail = (): AccountResult => {
    consume(LIMITS.signInEmail(parsed.data.email));
    return { ok: false, error: 'That email and password don’t match an account.' };
  };
  const creds = repo.getUserCredentials(parsed.data.email);
  if (!creds) {
    await burnPasswordCheck(parsed.data.password);
    return fail();
  }
  if (!(await verifyPassword(parsed.data.password, creds.passwordHash))) return fail();
  // Only revealed after the password checks out.
  if (creds.suspended) return { ok: false, error: 'This account is suspended. Contact support if you think this is a mistake.' };
  return { ok: true, user: repo.getUser(creds.id)! };
}
