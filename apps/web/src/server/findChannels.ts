import 'server-only';
import { telegramMode } from './botSettings';
import { channelPhotos } from './channelPhotos';
import { telegramProvider } from './platforms';
import * as repo from './repo';

/**
 * Channels someone can add to their Tally account without typing anything:
 * channels the bot is already in that nobody has claimed (for example, one
 * they removed from Tally without removing the bot), where Telegram says
 * their linked account is the owner or an admin. Telegram is asked at most
 * every few minutes per channel and person.
 */

export interface FoundChannel {
  id: string;
  title: string;
  handle: string | null;
  photoUrl: string | null;
  memberCount: number | null;
}

const CHECK_TTL_MS = 5 * 60_000;
const gc = globalThis as unknown as { __tallyManagerChecks?: Map<string, { at: number; manages: boolean }> };

async function manages(chatId: string, telegramUserId: string): Promise<boolean> {
  const cache = (gc.__tallyManagerChecks ??= new Map());
  const key = `${chatId}:${telegramUserId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CHECK_TTL_MS) return hit.manages;
  const provider = telegramProvider();
  if (!provider) return false;
  let ok = false;
  try {
    const m = await provider.client.call<{ status: string }>('getChatMember', { chat_id: Number(chatId), user_id: Number(telegramUserId) });
    ok = m.status === 'creator' || m.status === 'administrator';
  } catch {
    ok = false;
  }
  cache.set(key, { at: Date.now(), manages: ok });
  return ok;
}

export async function findChannelsToAdd(user: repo.UserRecord): Promise<FoundChannel[]> {
  if (!user.telegramUserId || telegramMode() !== 'live') return [];
  const tgId = user.telegramUserId;
  const candidates = repo.listUnclaimedLiveChannels(50);
  const checked = await Promise.all(candidates.map(async (c) => ((c.addedByExternalUser === tgId || (await manages(c.externalId, tgId))) ? c : null)));
  const found = checked.filter((c): c is repo.ChannelRecord => !!c);
  const photos = channelPhotos(found);
  return found.map((c) => ({ id: c.id, title: c.title, handle: c.handle, photoUrl: photos.get(c.id) ?? null, memberCount: c.memberCount }));
}
