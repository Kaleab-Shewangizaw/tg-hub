'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { signIn, signUp, type FieldErrors } from '@/server/accounts';
import { endWebSession, startWebSession } from '@/server/auth';
import { clientIp } from '@/server/rateLimit';

export type AuthFormState = { error: string | null; fieldErrors?: FieldErrors; values?: Record<string, string> };

const field = (fd: FormData, key: string) => String(fd.get(key) ?? '');

export async function signUpAction(_prev: AuthFormState, fd: FormData): Promise<AuthFormState> {
  const result = await signUp({ name: field(fd, 'name'), email: field(fd, 'email'), password: field(fd, 'password'), timeZone: field(fd, 'timeZone') }, clientIp(await headers()));
  if (!result.ok) return { error: result.error, fieldErrors: result.fieldErrors, values: { name: field(fd, 'name'), email: field(fd, 'email') } };
  await startWebSession(result.user.id);
  redirect('/dashboard/channels');
}

export async function signInAction(_prev: AuthFormState, fd: FormData): Promise<AuthFormState> {
  const result = await signIn({ login: field(fd, 'login'), password: field(fd, 'password') }, clientIp(await headers()));
  if (!result.ok) return { error: result.error, fieldErrors: result.fieldErrors, values: { login: field(fd, 'login') } };
  await startWebSession(result.user.id);
  redirect('/dashboard');
}

export async function signOutAction() {
  await endWebSession();
  redirect('/');
}
