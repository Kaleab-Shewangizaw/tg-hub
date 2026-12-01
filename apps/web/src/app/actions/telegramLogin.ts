'use server';

import { cookies, headers } from 'next/headers';
import { clientIp, consume, LIMITS } from '@/server/rateLimit';
import { LOGIN_COOKIE, startTelegramLogin } from '@/server/telegramLogin';

export type TelegramLoginStart = { ok: true; url: string; expiresAt: string } | { ok: false; error: string };

/** Begin "Continue with Telegram": the browser keeps the secret, the person gets a t.me link. */
export async function startTelegramLoginAction(timeZone: string): Promise<TelegramLoginStart> {
  const limited = consume(LIMITS.telegramLoginIp(clientIp(await headers())));
  if (!limited.ok) return { ok: false, error: limited.message };
  const r = await startTelegramLogin(String(timeZone ?? ''));
  if (!r.ok) return r;
  (await cookies()).set(LOGIN_COOKIE, r.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: r.expiresAt,
  });
  return { ok: true, url: r.url, expiresAt: r.expiresAt.toISOString() };
}
