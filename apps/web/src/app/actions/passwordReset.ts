'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { startWebSession } from '@/server/auth';
import { requestPasswordReset, resetPassword } from '@/server/passwordReset';
import { clientIp } from '@/server/rateLimit';

export type ResetFormState = {
  step: 'email' | 'code';
  email: string;
  error: string | null;
  field?: 'code' | 'password';
  notice?: string;
};

const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');

export async function passwordResetAction(prev: ResetFormState, fd: FormData): Promise<ResetFormState> {
  const ip = clientIp(await headers());
  const intent = str(fd, 'intent');

  if (intent === 'request' || intent === 'resend') {
    const email = intent === 'resend' ? prev.email : str(fd, 'email').trim();
    const r = await requestPasswordReset(email, ip);
    if (!r.ok) return { step: prev.step, email, error: r.error };
    return { step: 'code', email, error: null, notice: intent === 'resend' ? 'If the account is linked, a new code is on its way.' : undefined };
  }

  const r = await resetPassword({ email: prev.email, code: str(fd, 'code'), password: str(fd, 'password') }, ip);
  if (!r.ok) return { ...prev, error: r.error, field: r.field, notice: undefined };
  await startWebSession(r.userId);
  redirect('/app');
}
