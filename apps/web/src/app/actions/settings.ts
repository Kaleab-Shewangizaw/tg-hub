'use server';

import { refresh } from 'next/cache';
import { settingsSchema } from '@emberly/core';
import { redirect } from 'next/navigation';
import { deleteOwnAccount, setPassword } from '@/server/accounts';
import { endWebSession, requireUser, startWebSession } from '@/server/auth';
import { saveSettings, setNotifyAnnouncements, setNotifyMedals } from '@/server/repo';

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

/** Settings → Telegram messages: turn announcements from the Tally team on or off. */
export async function setNotifyAnnouncementsAction(on: boolean) {
  const user = await requireUser();
  setNotifyAnnouncements(user.id, on);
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

export type DeleteAccountState = { error: string | null; field?: 'confirm' | 'password' };

/** Settings → Delete account. Signs out and goes home once the account is gone. */
export async function deleteAccountAction(_prev: DeleteAccountState, fd: FormData): Promise<DeleteAccountState> {
  const user = await requireUser();
  const r = await deleteOwnAccount(user, { confirm: String(fd.get('confirm') ?? ''), password: String(fd.get('password') ?? '') });
  if (!r.ok) return { error: r.error, field: r.field };
  await endWebSession();
  redirect('/');
}
