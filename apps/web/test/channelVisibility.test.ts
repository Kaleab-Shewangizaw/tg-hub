import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-hidden-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('channels kept to their owner', () => {
  it('drop out of everything other people see, and stay for the owner and its admins', async () => {
    const repo = await import('@/server/repo');
    const { loadChannelPage, channelMeta } = await import('@/server/channelPage');
    const { loadPublicProfile, loadExploreChannels } = await import('@/server/profile');
    const make = (email: string, name: string, handle: string) => {
      const u = repo.createUser({ email, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      repo.updateProfile(u.id, { name, handle, bio: null, profilePublic: true, website: null, socials: [] });
      return repo.getUser(u.id)!;
    };
    const owner = make('own@example.com', 'Owner', 'owner_h');
    const stranger = make('str@example.com', 'Stranger', 'stranger_h');
    const helper = make('help@example.com', 'Helper', 'helper_h');
    repo.linkTelegramAccount(helper.id, { id: '8801', name: 'Helper', username: null });
    const channel = (title: string, handle: string, n: string) =>
      repo.upsertChannel({ platform: 'telegram', externalId: `-100${n}`, title, handle, status: 'active', statusDetail: null, source: 'live', userId: owner.id })!;
    const open = channel('Open Notes', 'opennotes', '8801');
    const secret = channel('Secret Notes', 'secretnotes', '8802');
    repo.replaceChannelAdmins(secret.id, [{ telegramUserId: '8801', role: 'administrator' }]);
    const at = new Date().toISOString();
    repo.upsertPost(open.id, { externalId: '1', publishedAt: at, kind: 'text', textPreview: 'open', url: null }, 'live');
    repo.upsertPost(secret.id, { externalId: '1', publishedAt: at, kind: 'text', textPreview: 'secret', url: null }, 'live');

    repo.setChannelHidden(secret.id, true);
    expect(repo.getChannel(secret.id)!.hidden).toBe(true);

    // Its page: the owner and its admins only.
    expect(loadChannelPage('secretnotes', stranger)).toBeNull();
    expect(loadChannelPage('secretnotes', null)).toBeNull();
    expect(channelMeta('secretnotes')).toBeNull();
    expect(loadChannelPage('secretnotes', owner)?.hidden).toBe(true);
    expect(loadChannelPage('secretnotes', helper)).not.toBeNull();

    // The profile, its numbers and the recap behind them leave it out for others.
    const seen = loadPublicProfile('owner_h', stranger)!;
    expect(seen.channels.map((c) => c.title)).toEqual(['Open Notes']);
    expect(seen.dashboard.totals.posts).toBe(1);
    const own = loadPublicProfile('owner_h', owner)!;
    expect(own.channels.map((c) => c.title).sort()).toEqual(['Open Notes', 'Secret Notes']);
    expect(own.dashboard.totals.posts).toBe(2);

    // Search, Explore, the sitemap and post media.
    expect(repo.searchChannels('notes').map((r) => r.channel.title)).toEqual(['Open Notes']);
    expect(loadExploreChannels(null).map((c) => c.title)).toEqual(['Open Notes']);
    expect(repo.listSitemapEntries().channels.map((c) => c.handle)).toEqual(['opennotes']);
    expect(repo.channelOwnerVisible(secret.id)).toBe(false);

    // And it all comes back when it's shown again.
    repo.setChannelHidden(secret.id, false);
    expect(loadChannelPage('secretnotes', stranger)).not.toBeNull();
    expect(repo.searchChannels('notes')).toHaveLength(2);
  });
});
