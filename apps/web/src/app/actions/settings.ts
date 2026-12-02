'use server';

import { refresh } from 'next/cache';
import { settingsSchema } from '@emberly/core';
import { setPassword } from '@/server/accounts';
import { requireUser, startWebSession } from '@/server/auth';
import { saveSettings, setNotifyMedals } from '@/server/repo';

export type SaveSettingsResult = { ok: true } | { ok: false; error: string };

export async function saveSettingsAction(input: unknown): Promise<SaveSettingsResult> {
  const user = await requireUser();
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, error: first ? first.message : 'Please check your settings.' };
  }
  saveSettings(user.id, parsed.data);
  refresh();
  return { ok: true };
}

/** Settings → Telegram messages: turn medal messages on or off. */
export async function setNotifyMedalsAction(on: boolean) {
  const user = await requireUser();
  setNotifyMedals(user.id, on);
  refresh();
}

export type PasswordFormState = { ok: boolean; error: string | null; field?: 'current' | 'password' };

/** Settings → Password: set one (accounts made with Telegram) or change it. Signs out everywhere else. */
export async function setPasswordAction(_prev: PasswordFormState, fd: FormData): Promise<PasswordFormState> {
  const user = await requireUser();
  const r = await setPassword(user, { current: String(fd.get('current') ?? ''), password: String(fd.get('password') ?? '') });
  if (!r.ok) return { ok: false, error: r.error, field: r.field };
  // Every session was signed out, this one included; start a fresh one.
  await startWebSession(user.id);
  refresh();
  return { ok: true, error: null };
}
