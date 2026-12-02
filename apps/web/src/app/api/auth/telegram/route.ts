import { cookies } from 'next/headers';
import { startWebSession } from '@/server/auth';
import { LOGIN_COOKIE, pollTelegramLogin } from '@/server/telegramLogin';

/**
 * Polled by the sign-in page while the person confirms in Telegram. Only the
 * browser holding the login's secret cookie can redeem it, and only once.
 */
export async function GET() {
  const jar = await cookies();
  const token = jar.get(LOGIN_COOKIE)?.value;
  if (!token) return Response.json({ status: 'expired' }, { headers: { 'cache-control': 'no-store' } });
  const r = pollTelegramLogin(token);
  if (r.status === 'signed-in') {
    await startWebSession(r.userId);
    jar.delete(LOGIN_COOKIE);
    return Response.json({ status: 'signed-in', next: r.createdAccount ? '/dashboard/channels' : '/dashboard' }, { headers: { 'cache-control': 'no-store' } });
  }
  if (r.status === 'expired' || r.status === 'cancelled') jar.delete(LOGIN_COOKIE);
  return Response.json({ status: r.status }, { headers: { 'cache-control': 'no-store' } });
}
