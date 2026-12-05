'use server';

import { refresh } from 'next/cache';
import { ANNOUNCEMENT_MAX, BUTTON_TEXT_MAX, validButtonUrl } from '@/components/announceFormat';
import { announcementMessage, deliver, runAnnouncement } from '@/server/announcements';
import { requireAdmin } from '@/server/auth';
import { telegramMode } from '@/server/botSettings';
import * as repo from '@/server/repo';

export interface AnnounceState {
  ok: boolean;
  message: string | null;
  error: string | null;
}

const field = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();

/** The form's message and button, checked; or what's wrong with them. */
function readMessage(fd: FormData): { text: string; buttonText: string | null; buttonUrl: string | null } | string {
  const text = field(fd, 'text');
  const buttonText = field(fd, 'buttonText') || null;
  const buttonUrl = field(fd, 'buttonUrl') || null;
  if (!text) return 'Write a message first.';
  if (text.length > ANNOUNCEMENT_MAX) return `Keep it under ${ANNOUNCEMENT_MAX.toLocaleString('en-US')} characters.`;
  if (!buttonText !== !buttonUrl) return 'A button needs both its text and its link.';
  if (buttonText && buttonText.length > BUTTON_TEXT_MAX) return `Keep the button text under ${BUTTON_TEXT_MAX} characters.`;
  if (buttonUrl && !validButtonUrl(buttonUrl)) return 'The button link must start with https://.';
  return { text, buttonText, buttonUrl };
}

/** Send the announcement to the admin's own Telegram only, whatever their settings say. */
export async function testAnnouncementAction(_prev: AnnounceState, fd: FormData): Promise<AnnounceState> {
  const admin = await requireAdmin();
  const m = readMessage(fd);
  if (typeof m === 'string') return { ok: false, message: null, error: m };
  if (telegramMode() === 'live' && !admin.telegramUserId) return { ok: false, message: null, error: 'Link your own Telegram account first (Settings → Telegram), then try again.' };
  const outcome = await deliver({ id: admin.id, telegramUserId: admin.telegramUserId ?? '' }, announcementMessage(m));
  if (outcome === 'sent') return { ok: true, message: telegramMode() === 'live' ? 'Sent to you. Check Telegram.' : 'No bot connected: added to your dev outbox (Settings).', error: null };
  return { ok: false, message: null, error: outcome === 'blocked' ? 'Telegram says you blocked the bot or never started it. Open it and press Start.' : 'Telegram refused the message. Try again in a moment.' };
}

/** Send the announcement to everyone in the chosen audience, in the background. */
export async function sendAnnouncementAction(_prev: AnnounceState, fd: FormData): Promise<AnnounceState> {
  const admin = await requireAdmin();
  const m = readMessage(fd);
  if (typeof m === 'string') return { ok: false, message: null, error: m };
  const audience: repo.AnnouncementAudience = field(fd, 'audience') === 'owners' ? 'owners' : field(fd, 'audience') === 'one' ? 'one' : 'all';
  let target: repo.UserRecord | null = null;
  if (audience === 'one') {
    target = repo.getUserByHandle(field(fd, 'handle').replace(/^@/, ''));
    if (!target) return { ok: false, message: null, error: 'No one on Tally has that @handle.' };
    if (!target.telegramUserId) return { ok: false, message: null, error: `@${target.handle} hasn’t linked a Telegram account.` };
    if (!target.notifyAnnouncements) return { ok: false, message: null, error: `@${target.handle} turned announcements off.` };
    if (target.suspendedAt) return { ok: false, message: null, error: `@${target.handle} is suspended.` };
  }
  const total = repo.countAudience(audience, target?.id ?? null);
  if (total === 0) return { ok: false, message: null, error: 'No one to send it to yet: nobody in this group has linked Telegram with announcements on.' };
  const a = repo.createAnnouncement({ adminId: admin.id, adminName: admin.name, ...m, audience, targetUserId: target?.id ?? null, total });
  repo.addAdminLog({
    adminId: admin.id,
    adminName: admin.name,
    action: 'Sent an announcement',
    targetId: target?.id ?? null,
    targetLabel: target ? `${target.name} (@${target.handle})` : null,
    detail: `${audience === 'all' ? 'Everyone' : audience === 'owners' ? 'Channel owners' : 'One person'} · ${total} ${total === 1 ? 'person' : 'people'} · “${m.text.slice(0, 80)}${m.text.length > 80 ? '…' : ''}”`,
  });
  void runAnnouncement(a.id);
  refresh();
  return { ok: true, message: `Sending to ${total.toLocaleString('en-US')} ${total === 1 ? 'person' : 'people'}. Progress shows below.`, error: null };
}
