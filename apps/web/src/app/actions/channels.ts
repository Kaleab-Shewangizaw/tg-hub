'use server';

import { refresh } from 'next/cache';
import type { ChannelVerification } from '@emberly/core';
import { requireUser } from '@/server/auth';
import { checkDescriptionClaim, startDescriptionClaim, type DescriptionResult } from '@/server/descriptionClaim';
import { historyLimits, startHistoryFetch, type StartResult } from '@/server/history';
import { runReminderJob } from '@/server/reminders';
import * as repo from '@/server/repo';
import * as tg from '@/server/telegram';

export async function startLinkAction(): Promise<tg.LinkStart> {
  const user = await requireUser();
  return tg.startTelegramLink(user.id);
}

export type VerifyState = { result: ChannelVerification | null; error: string | null };

export async function verifyChannelAction(_prev: VerifyState, fd: FormData): Promise<VerifyState> {
  const user = await requireUser();
  const ref = String(fd.get('channel') ?? '').trim();
  if (!ref) return { result: null, error: 'Enter your channel’s @username or its numeric id.' };
  try {
    const result = await tg.verifyTelegramChannel(user, ref);
    refresh();
    return { result, error: null };
  } catch {
    return { result: null, error: 'We couldn’t reach Telegram just now. Please try again in a minute.' };
  }
}

export type DescriptionState = DescriptionResult | null;

/** Connect a public channel with a code in its description: "code" gets the code, "check" reads the description. */
export async function descriptionClaimAction(_prev: DescriptionState, fd: FormData): Promise<DescriptionState> {
  const user = await requireUser();
  const ref = String(fd.get('channel') ?? '').trim();
  if (!ref) return { ok: false, error: 'Enter your channel’s @username or its t.me link.' };
  try {
    if (fd.get('intent') !== 'check') return await startDescriptionClaim(user, ref);
    const result = await checkDescriptionClaim(user, ref);
    if (result.ok) refresh();
    return result;
  } catch {
    return { ok: false, error: 'We couldn’t reach Telegram just now. Please try again in a minute.' };
  }
}

// A function: the daily limit is set by admins and can change while the server runs.
const historyRefused = (): Partial<Record<StartResult, string>> => ({
  cooldown: 'This channel was fetched recently. Try again later.',
  'daily-limit': `You’ve fetched history ${historyLimits().dailyPerUser} times today. Try again tomorrow.`,
  busy: 'Other channels are being fetched right now. Try again in a few minutes.',
  unavailable: 'History fetching isn’t set up on this server.',
});

/** Fetch (or re-fetch) a channel's posts from before the bot joined. */
export async function fetchHistoryAction(_prev: { error: string | null }, fd: FormData): Promise<{ error: string | null }> {
  const user = await requireUser();
  const channel = repo.getChannel(String(fd.get('channelId')));
  if (!channel || channel.userId !== user.id || channel.status !== 'active') return { error: 'This channel isn’t active.' };
  const result = startHistoryFetch(channel.id, user.id);
  refresh();
  return { error: historyRefused()[result] ?? null };
}

export async function removeChannelAction(fd: FormData) {
  const user = await requireUser();
  const channel = repo.getChannel(String(fd.get('channelId')));
  if (channel && channel.userId === user.id) repo.deleteChannel(channel.id);
  refresh();
}

// ─── Development simulator ───────────────────────────────────────────────────

export async function simulateLinkAction() {
  await tg.simulateLink(await requireUser());
  refresh();
}

export async function simulateAddChannelAction(fd: FormData) {
  await tg.simulateAddChannel(await requireUser(), String(fd.get('title') ?? ''));
  refresh();
}

export async function simulatePostAction(fd: FormData) {
  await tg.simulatePost(await requireUser(), String(fd.get('channelId')), String(fd.get('text') ?? ''));
  refresh();
}

export async function simulateReactionsAction(fd: FormData) {
  await tg.simulateReactions(await requireUser(), String(fd.get('channelId')));
  refresh();
}

export async function runRemindersNowAction() {
  const user = await requireUser();
  await runReminderJob(new Date(), user.id);
  refresh();
}

export type AddChannelState = { ok: boolean; message: string | null; error: string | null };

/** Channels → "Found on Telegram": add one to this account. Telegram is asked again before it's added. */
export async function addFoundChannelAction(_prev: AddChannelState, fd: FormData): Promise<AddChannelState> {
  const user = await requireUser();
  const channel = repo.getChannel(String(fd.get('channelId') ?? ''));
  if (!channel || channel.platform !== 'telegram') return { ok: false, message: null, error: 'That channel isn’t available any more.' };
  if (channel.userId === user.id) return { ok: true, message: 'Already in your account.', error: null };
  try {
    const result = await tg.verifyTelegramChannel(user, channel.externalId);
    refresh();
    if (result.ok) return { ok: true, message: `Added ${channel.title}.`, error: null };
    const missing = result.checks.find((c) => !c.passed);
    return { ok: false, message: null, error: missing?.help ?? missing?.label ?? 'Telegram didn’t confirm you manage this channel.' };
  } catch {
    return { ok: false, message: null, error: 'We couldn’t reach Telegram just now. Please try again in a minute.' };
  }
}

/** Show a channel to everyone, or keep it to the people who run it. Owners only. */
export async function setChannelHiddenAction(channelId: string, hidden: boolean): Promise<{ ok: boolean }> {
  const user = await requireUser();
  const channel = repo.getChannel(channelId);
  if (!channel || channel.userId !== user.id) return { ok: false };
  repo.setChannelHidden(channel.id, hidden);
  refresh();
  return { ok: true };
}
