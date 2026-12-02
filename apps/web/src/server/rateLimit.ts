import 'server-only';
import * as repo from './repo';

/**
 * Attempt limits for sign-in and sign-up (and other costly actions), kept in
 * SQLite so they hold across restarts. Fixed windows: simple, and good enough
 * to stop brute force and floods on a single server.
 */

export interface Limit {
  /** Bucket name plus who it applies to, e.g. `signin-ip:1.2.3.4`. */
  key: string;
  max: number;
  windowMs: number;
}

export type LimitResult = { ok: true } | { ok: false; retryAfterSec: number; message: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function wait(resetAt: number): { retryAfterSec: number; message: string } {
  const sec = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
  const mins = Math.ceil(sec / 60);
  return { retryAfterSec: sec, message: `Too many attempts. Try again in ${mins <= 1 ? 'a minute' : `${mins} minutes`}.` };
}

/** Count a hit against every limit; refuse if any of them is over. */
export function consume(limits: Limit[]): LimitResult {
  let blocked: number | null = null;
  for (const l of limits) {
    const { count, resetAt } = repo.hitRateLimit(l.key, l.windowMs);
    if (count > l.max) blocked = Math.max(blocked ?? 0, resetAt);
  }
  return blocked == null ? { ok: true } : { ok: false, ...wait(blocked) };
}

/** Refuse if any limit is already full, without counting this attempt. */
export function check(limits: Limit[]): LimitResult {
  for (const l of limits) {
    if (repo.peekRateLimit(l.key, l.windowMs) >= l.max) return { ok: false, ...wait(Math.floor(Date.now() / l.windowMs) * l.windowMs + l.windowMs) };
  }
  return { ok: true };
}

export const LIMITS = {
  /** Every sign-in attempt from one address. */
  signInIp: (ip: string): Limit[] => [
    { key: `signin-ip:${ip}`, max: 10, windowMs: MINUTE },
    { key: `signin-ip-h:${ip}`, max: 100, windowMs: HOUR },
  ],
  /**
   * Failed sign-ins for one account, from anywhere (stops spreading a brute
   * force across addresses). `who` is the account id, so its email and
   * @username share one counter; or what was typed, for unknown names.
   */
  signInAccount: (who: string): Limit[] => [{ key: `signin-account:${who.trim().toLowerCase()}`, max: 10, windowMs: 15 * MINUTE }],
  signUpIp: (ip: string): Limit[] => [
    { key: `signup-ip:${ip}`, max: 5, windowMs: 10 * MINUTE },
    { key: `signup-ip-h:${ip}`, max: 20, windowMs: HOUR },
  ],
  /** Starting "Continue with Telegram" (each start is a row and a link). */
  telegramLoginIp: (ip: string): Limit[] => [
    { key: `tglogin-ip:${ip}`, max: 10, windowMs: 10 * MINUTE },
    { key: `tglogin-ip-h:${ip}`, max: 40, windowMs: HOUR },
  ],
  /** Password reset codes asked for: per address, and per account so nobody can flood someone's Telegram. */
  resetRequestIp: (ip: string): Limit[] => [{ key: `reset-ip:${ip}`, max: 5, windowMs: 15 * MINUTE }],
  /** Per account (whatever it was asked by: email, @username or the bot), so nobody can flood someone's Telegram. */
  resetRequestAccount: (userId: string): Limit[] => [{ key: `reset-account:${userId}`, max: 3, windowMs: HOUR }],
  /** Codes typed in, from one address. */
  resetVerifyIp: (ip: string): Limit[] => [{ key: `reset-verify-ip:${ip}`, max: 20, windowMs: 15 * MINUTE }],
};

/**
 * The client's address. Behind one reverse proxy (Caddy, the platform's load
 * balancer) the proxy appends the real address last to X-Forwarded-For, so we
 * take the last entry; earlier entries can be forged by the client.
 */
export function clientIp(headers: Headers): string {
  const xff = headers.get('x-forwarded-for');
  const last = xff?.split(',').map((s) => s.trim()).filter(Boolean).at(-1);
  return last || headers.get('x-real-ip') || 'unknown';
}
