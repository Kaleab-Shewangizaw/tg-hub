import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-join-'));

// Telegram says: the bot and the person are admins; the admin list is below.
let admins: { user: { id: number; is_bot: boolean; first_name: string }; status: string }[] = [];
let isAdminOnTelegram = true;
vi.mock('@/server/platforms', () => ({
  telegramBotUsername: async () => 'tally_test_bot',
  telegramProvider: () => ({
    verifyChannel: async () => ({
      ok: isAdminOnTelegram,
      status: isAdminOnTelegram ? 'active' : 'pending',
      channel: { externalId: '-1001', title: 'Field Notes', handle: 'fieldnotes', memberCount: 1200 },
      checks: [{ label: 'Your linked Telegram account manages this channel', passed: isAdminOnTelegram }],
    }),
    client: { call: async (method: string) => (method === 'getChatAdministrators' ? admins : {}) },
  }),
}));
vi.mock('@/server/botSettings', async (orig) => ({ ...(await orig<typeof import('@/server/botSettings')>()), telegramMode: () => 'live' }));
vi.mock('@/server/history', () => ({ historyStatus: () => ({ state: 'done' }), startHistoryFetch: () => {} }));

describe('connecting a channel someone else already connected', () => {
  it('makes a Telegram admin a contributor instead of refusing, and keeps the owner', async () => {
    const repo = await import('@/server/repo');
    const { verifyTelegramChannel } = await import('@/server/telegram');
    const { canEditChannel } = await import('@/server/channelPage');
    const make = (email: string, name: string, tg: string) => {
      const u = repo.createUser({ email, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      repo.linkTelegramAccount(u.id, { id: tg, name: name, username: null });
      return repo.getUser(u.id)!;
    };
    const owner = make('owner@example.com', 'Owner', '100');
    const helper = make('helper@example.com', 'Helper', '200');
    const outsider = make('out@example.com', 'Outsider', '300');

    const first = await verifyTelegramChannel(owner, '@fieldnotes');
    expect(first.ok).toBe(true);
    const channel = repo.findChannel('telegram', '-1001')!;
    expect(channel.userId).toBe(owner.id);
    repo.upsertPost(channel.id, { externalId: '1', publishedAt: '2026-11-30T10:00:00Z', kind: 'text', textPreview: 'hi', url: null, metrics: { reactions: { value: 7, breakdown: [], observedAt: '2026-11-30T11:00:00Z' } } } as never, 'live');

    admins = [
      { user: { id: 100, is_bot: false, first_name: 'Owner' }, status: 'creator' },
      { user: { id: 200, is_bot: false, first_name: 'Helper' }, status: 'administrator' },
      { user: { id: 9, is_bot: true, first_name: 'Bot' }, status: 'administrator' },
    ];
    const second = await verifyTelegramChannel(helper, '@fieldnotes');
    expect(second.ok).toBe(true);
    expect(second.checks.at(-1)!.label).toContain('You’re a contributor. Owner (@owner) owns it');
    expect(repo.findChannel('telegram', '-1001')!.userId).toBe(owner.id); // ownership unchanged
    expect(canEditChannel(channel, helper)).toBe(true);

    const helping = repo.listContributedChannels(helper.id);
    expect(helping).toHaveLength(1);
    expect(helping[0]).toMatchObject({ role: 'administrator', owner: { name: 'Owner', handle: 'owner' }, posts: 1, reactions: 7 });
    expect(repo.listContributedChannels(owner.id)).toEqual([]); // the owner's own channel isn't "helping"

    // Not an admin on Telegram: refused, because Telegram says they don't manage it.
    isAdminOnTelegram = false;
    const third = await verifyTelegramChannel(outsider, '@fieldnotes');
    expect(third.ok).toBe(false);
    expect(third.checks.some((c) => c.label.includes('manages this channel') && !c.passed)).toBe(true);
    expect(repo.listContributedChannels(outsider.id)).toEqual([]);
  });
});
