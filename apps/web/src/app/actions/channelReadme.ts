'use server';

import { refresh } from 'next/cache';
import { requireUser } from '@/server/auth';
import { canEditChannel } from '@/server/channelPage';
import { consume } from '@/server/rateLimit';
import * as repo from '@/server/repo';

const README_MAX = 20_000;

export interface ReadmeState {
  ok: boolean;
  error: string | null;
}

/** Save (or with empty text, remove) a channel's README. Only people who run the channel may. */
export async function saveReadmeAction(_prev: ReadmeState, fd: FormData): Promise<ReadmeState> {
  const user = await requireUser();
  const channel = repo.getChannel(String(fd.get('channelId') ?? ''));
  if (!channel || !canEditChannel(channel, user)) return { ok: false, error: 'You can’t edit this channel’s README.' };
  const text = String(fd.get('readme') ?? '').replace(/\r\n/g, '\n').trim();
  if (text.length > README_MAX) return { ok: false, error: `Keep the README under ${README_MAX.toLocaleString('en-US')} characters.` };
  if (!consume([{ key: `readme-user:${user.id}`, max: 30, windowMs: 60 * 60_000 }]).ok) return { ok: false, error: 'Too many edits in the last hour. Try again later.' };
  repo.setChannelReadme(channel.id, text, user.id);
  refresh();
  return { ok: true, error: null };
}
