import 'server-only';
import type { MessageButton } from '@emberly/core';
import { ANNOUNCEMENT_FOOTER, announcementHtml } from '@/components/announceFormat';
import { telegramMode } from './botSettings';
import { telegramProvider } from './platforms';
import * as repo from './repo';

/**
 * Announcements admins send through the bot (Admin → Announcements). They go
 * out in the background, about 25 a second (under Telegram's limit for a
 * bot), to people with a linked Telegram account who haven't turned them off.
 * Progress is saved as it goes, so a send cut short by a restart picks up
 * where it stopped. People who blocked the bot are counted, not retried.
 * Without a bot (development), each message lands in the dev outbox instead.
 */

const BATCH = 50;
const GAP_MS = 40;
const RETRIES = 3;
const g = globalThis as unknown as { __tallyAnnouncing?: Set<string> };
const running = (g.__tallyAnnouncing ??= new Set());
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Telegram refuses link buttons to localhost and private addresses. */
function publicUrl(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return !/^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)|\.local$/.test(hostname);
  } catch {
    return false;
  }
}

/** The message as Telegram gets it: the text, the button (or its link in the text where a button can't go), the footer. */
export function announcementMessage(a: { text: string; buttonText: string | null; buttonUrl: string | null }): { text: string; html: true; buttons: MessageButton[][] } {
  const button = a.buttonText && a.buttonUrl ? { text: a.buttonText, url: a.buttonUrl } : null;
  const asButton = button && publicUrl(button.url);
  const lines = [announcementHtml(a.text)];
  if (button && !asButton) lines.push(`<a href="${button.url.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">${button.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</a>`);
  lines.push(ANNOUNCEMENT_FOOTER);
  return { text: lines.join('\n\n'), html: true, buttons: asButton ? [[button]] : [] };
}

/** Blocked the bot, deleted their account or never started it: retrying won't help. */
const unreachable = (error: string | undefined) => !!error && /blocked|deactivated|chat not found|not enough rights|forbidden/i.test(error);

type Outcome = 'sent' | 'failed' | 'blocked';

/** One message to one person, with retries when Telegram asks to slow down. */
export async function deliver(recipient: { id: string; telegramUserId: string }, message: ReturnType<typeof announcementMessage>): Promise<Outcome> {
  if (telegramMode() !== 'live') {
    repo.addDevOutbox(recipient.id, message.text.replace(/<[^>]+>/g, ''));
    return 'sent';
  }
  const provider = telegramProvider();
  if (!provider?.sendReminder) return 'failed';
  for (let attempt = 0; attempt < RETRIES; attempt++) {
    const r = await provider.sendReminder({ recipientExternalUserId: recipient.telegramUserId, ...message });
    if (r.ok) return 'sent';
    if (unreachable(r.error)) return 'blocked';
    if (!r.retryable) return 'failed';
    const wait = Number(/retry after (\d+)/i.exec(r.error ?? '')?.[1] ?? 0);
    await sleep(Math.min(Math.max(wait, 1), 30) * 1000);
  }
  return 'failed';
}

/** Send (or carry on sending) one announcement. Safe to call twice: a second call while it runs does nothing. */
export async function runAnnouncement(id: string, gapMs = GAP_MS): Promise<void> {
  if (running.has(id)) return;
  running.add(id);
  try {
    let a = repo.getAnnouncement(id);
    if (!a || a.status !== 'sending') return;
    const message = announcementMessage(a);
    for (;;) {
      const batch = repo.audienceAfter(a.audience, a.targetUserId, a.cursor, BATCH);
      if (batch.length === 0) break;
      const counts = { sent: 0, failed: 0, blocked: 0 };
      for (const person of batch) {
        counts[await deliver(person, message)] += 1;
        if (gapMs) await sleep(gapMs);
      }
      repo.advanceAnnouncement(id, { ...counts, cursor: batch.at(-1)!.id });
      a = repo.getAnnouncement(id)!;
    }
    repo.finishAnnouncement(id, 'done');
  } catch (e) {
    console.error('[announcements] sending stopped', id, e);
    repo.finishAnnouncement(id, 'failed');
  } finally {
    running.delete(id);
  }
}

/** After a restart: carry on with announcements that were still going out. */
export function resumeAnnouncements() {
  for (const a of repo.sendingAnnouncements()) void runAnnouncement(a.id);
}
