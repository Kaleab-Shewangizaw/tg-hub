'use server';

import { refresh } from 'next/cache';
import type { ChannelVerification } from '@emberly/core';
import { requireUser } from '@/server/auth';
import { HISTORY_DAILY_PER_USER, startHistoryFetch, type StartResult } from '@/server/history';
import { runReminderJob } from '@/server/reminders';
import * as repo from '@/server/repo';
import * as tg from '@/server/telegram';

export async function startLinkAction(): Promise<tg.LinkStart> {
  const user = await requireUser();
  return tg.startTelegramLink(user.id);
}

export async function unlinkTelegramAction() {
  const user = await requireUser();
  repo.setTelegramAccount(user.id, null, null);
  refresh();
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

const HISTORY_REFUSED: Partial<Record<StartResult, string>> = {
  cooldown: 'This channel was fetched recently. Try again later.',
  'daily-limit': `You’ve fetched history ${HISTORY_DAILY_PER_USER} times today. Try again tomorrow.`,
  busy: 'Other channels are being fetched right now. Try again in a few minutes.',
  unavailable: 'History fetching isn’t set up on this server.',
};

/** Fetch (or re-fetch) a channel's posts from before the bot joined. */
export async function fetchHistoryAction(_prev: { error: string | null }, fd: FormData): Promise<{ error: string | null }> {
  const user = await requireUser();
  const channel = repo.getChannel(String(fd.get('channelId')));
  if (!channel || channel.userId !== user.id || channel.status !== 'active') return { error: 'This channel isn’t active.' };
  const result = startHistoryFetch(channel.id, user.id);
  refresh();
  return { error: HISTORY_REFUSED[result] ?? null };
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
