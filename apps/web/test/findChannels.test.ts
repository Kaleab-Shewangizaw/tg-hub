import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-find-'));

// Telegram: people 100 and 101 manage the channels; 200 manages nothing.
const sent: { to: string; text: string }[] = [];
vi.mock('@/server/platforms', () => ({
  telegramBotUsername: async () => 'tally_test_bot',
  telegramProvider: () => ({
    verifyChannel: async ({ channelRef, ownerExternalUserId }: { channelRef: string; ownerExternalUserId: string }) => {
      const ok = ownerExternalUserId === '100' || ownerExternalUserId === '101';
      return {
        ok,
        status: ok ? 'active' : 'pending',
        channel: { externalId: channelRef, title: 'Hidden Gem', handle: null, memberCount: 40 },
        checks: [{ label: 'Your linked Telegram account manages this channel', passed: ok, help: 'Only the channel’s owner or administrators can connect it.' }],
      };
    },
    sendReminder: async (m: { recipientExternalUserId: string; text: string }) => {
      sent.push({ to: m.recipientExternalUserId, text: m.text });
      return { ok: true, retryable: false };
    },
    client: {
      call: async (method: string, p: { user_id?: number }) => (method === 'getChatMember' ? { status: p.user_id === 100 ? 'creator' : 'left' } : {}),
    },
  }),
}));
vi.mock('@/server/botSettings', async (orig) => ({ ...(await orig<typeof import('@/server/botSettings')>()), telegramMode: () => 'live' }));
vi.mock('@/server/history', () => ({ historyStatus: () => ({ state: 'done' }), startHistoryFetch: () => {} }));
vi.mock('@/server/channelPhotos', () => ({ channelPhotos: () => new Map(), refreshChannelPhoto: vi.fn(async () => null) }));

describe('adding a channel you removed, or a private one', () => {
  it('lists unclaimed channels the bot is in that you manage, and adds one', async () => {
    const repo = await import('@/server/repo');
    const { findChannelsToAdd } = await import('@/server/findChannels');
    const { verifyTelegramChannel } = await import('@/server/telegram');
    const make = (email: string, tg: string) => {
      const u = repo.createUser({ email, name: email, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      repo.linkTelegramAccount(u.id, { id: tg, name: email, username: null });
      return repo.getUser(u.id)!;
    };
    const me = make('me@example.com', '100');
    const other = make('other@example.com', '200');
    // The bot is still in the channel after it was removed from Tally: a post re-created it, unclaimed.
    repo.upsertChannel({ platform: 'telegram', externalId: '-1002', title: 'Hidden Gem', handle: null, status: 'active', statusDetail: null, source: 'live' });

    expect((await findChannelsToAdd(me)).map((c) => c.title)).toEqual(['Hidden Gem']);
    expect(await findChannelsToAdd(other)).toEqual([]);

    const r = await verifyTelegramChannel(me, '-1002');
    expect(r.ok).toBe(true);
    expect(repo.findChannel('telegram', '-1002')!.userId).toBe(me.id);
    expect(await findChannelsToAdd(me)).toEqual([]);
  });

  it('connects a channel when you forward one of its posts to the bot', async () => {
    const repo = await import('@/server/repo');
    const { handleTelegramUpdate } = await import('@/server/telegram');
    const u = repo.createUser({ email: 'fwd@example.com', name: 'Fwd', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    repo.linkTelegramAccount(u.id, { id: '101', name: 'Fwd', username: null });
    const forward = (updateId: number, fromId: number) => ({
      update_id: updateId,
      message: {
        message_id: 1,
        date: 1,
        chat: { id: fromId, type: 'private' as const },
        from: { id: fromId, is_bot: false, first_name: 'X' },
        forward_origin: { type: 'channel' as const, date: 1, message_id: 5, chat: { id: -1003, type: 'channel' as const, title: 'Secret Club' } },
      },
    });
    await handleTelegramUpdate(forward(7001, 101) as never, 'live');
    expect(repo.findChannel('telegram', '-1003')!.userId).toBe(u.id);
    expect(sent.at(-1)).toMatchObject({ to: '101' });
    expect(sent.at(-1)!.text).toContain('is connected to your Tally account');

    // Someone who doesn't manage it (and isn't linked) gets told what to do; nothing changes.
    await handleTelegramUpdate(forward(7002, 999) as never, 'live');
    expect(sent.at(-1)!.text).toContain('link this Telegram account to Tally first');
    expect(repo.findChannel('telegram', '-1003')!.userId).toBe(u.id);
  });
});

describe('channel photo changes', () => {
  it('fetches the new photo as soon as Telegram says it changed', async () => {
    const photos = await import('@/server/channelPhotos');
    const repo = await import('@/server/repo');
    const { handleTelegramUpdate } = await import('@/server/telegram');
    repo.upsertChannel({ platform: 'telegram', externalId: '-1009', title: 'Photo Ch', handle: null, status: 'active', statusDetail: null, source: 'live' });
    const before = vi.mocked(photos.refreshChannelPhoto).mock.calls.length;
    await handleTelegramUpdate({ update_id: 8001, channel_post: { message_id: 3, date: 1, chat: { id: -1009, type: 'channel', title: 'Photo Ch' }, new_chat_photo: [{}] } } as never, 'live');
    const calls = vi.mocked(photos.refreshChannelPhoto).mock.calls.slice(before);
    expect(calls.map(([c]) => c.externalId)).toContain('-1009');
  });
});
