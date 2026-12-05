import 'server-only';
import type { TgChatMember } from '@emberly/telegram';
import { telegramMode } from './botSettings';
import { telegramProvider } from './platforms';
import * as repo from './repo';

/**
 * A channel's contributors, like a GitHub repository's: the Tally members who
 * help run it. We ask Telegram for the channel's admins (getChatAdministrators)
 * and match them to Tally accounts through each person's linked Telegram
 * account, so nobody can list themselves on a channel they don't run.
 *
 * The list is refreshed at most every few hours, in the background when the
 * channel's page is viewed. Only Telegram user ids and roles are stored.
 */

const STALE_MS = 6 * 60 * 60_000;
const g = globalThis as unknown as { __tallyAdminRefresh?: Set<string> };
const inFlight = (g.__tallyAdminRefresh ??= new Set());

export async function refreshChannelAdmins(channel: Pick<repo.ChannelRecord, 'id' | 'externalId' | 'platform'>): Promise<boolean> {
  if (channel.platform !== 'telegram' || telegramMode() !== 'live') return false;
  const provider = telegramProvider();
  if (!provider) return false;
  const members = await provider.client.call<TgChatMember[]>('getChatAdministrators', { chat_id: channel.externalId });
  repo.replaceChannelAdmins(
    channel.id,
    members
      .filter((m) => !m.user.is_bot && (m.status === 'creator' || m.status === 'administrator'))
      .map((m) => ({ telegramUserId: String(m.user.id), role: m.status as repo.ChannelAdminRole })),
  );
  return true;
}

/** Start a refresh if the stored list is old. Never throws and never blocks the page. */
export function refreshChannelAdminsIfStale(channel: Pick<repo.ChannelRecord, 'id' | 'externalId' | 'platform' | 'source'> & { trackedBy?: repo.TrackedBy }, now = Date.now()) {
  // Telegram only shows a channel's admins to an admin: without the bot in it, there's no list to read.
  if (channel.source !== 'live' || channel.trackedBy === 'description' || inFlight.has(channel.id)) return;
  const checked = repo.adminsCheckedAt(channel.id);
  if (checked && now - Date.parse(checked) < STALE_MS) return;
  inFlight.add(channel.id);
  repo.markAdminsChecked(channel.id, new Date(now).toISOString()); // Even on failure, don't retry on every view.
  void refreshChannelAdmins(channel)
    .catch((e) => console.error('[contributors] could not read admins', channel.id, e instanceof Error ? e.message : e))
    .finally(() => inFlight.delete(channel.id));
}
