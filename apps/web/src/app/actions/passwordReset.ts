'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { startWebSession } from '@/server/auth';
import { requestPasswordReset, resetBotLink, resetPassword } from '@/server/passwordReset';
import { clientIp } from '@/server/rateLimit';

export type ResetFormState = {
  step: 'account' | 'code';
  /** Telegram @username or email, as typed. */
  identifier: string;
  /** t.me link that makes the bot send a code when they press Start. */
  botLink: string | null;
  error: string | null;
  field?: 'code' | 'password';
  notice?: string;
};

const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');

export async function passwordResetAction(prev: ResetFormState, fd: FormData): Promise<ResetFormState> {
  const ip = clientIp(await headers());
  const intent = str(fd, 'intent');

  if (intent === 'request' || intent === 'resend') {
    const identifier = intent === 'resend' ? prev.identifier : str(fd, 'identifier').trim();
    const r = await requestPasswordReset(identifier, ip);
    if (!r.ok) return { ...prev, identifier, error: r.error, field: undefined, notice: undefined };
    return { step: 'code', identifier, botLink: await resetBotLink(), error: null, notice: intent === 'resend' ? 'If the account is linked, a new code is on its way.' : undefined };
  }
  if (intent === 'back') return { step: 'account', identifier: prev.identifier, botLink: null, error: null };

  const r = await resetPassword({ identifier: prev.identifier, code: str(fd, 'code'), password: str(fd, 'password') }, ip);
  if (!r.ok) return { ...prev, error: r.error, field: r.field, notice: undefined };
  await startWebSession(r.userId);
  redirect('/dashboard');
}
