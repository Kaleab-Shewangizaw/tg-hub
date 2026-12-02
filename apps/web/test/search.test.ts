import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-search-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('Explore search', () => {
  it('finds public people and their channels, best match first, and nothing private', async () => {
    const repo = await import('@/server/repo');
    let n = 0;
    const person = (name: string, handle: string, opts: { public?: boolean } = {}) => {
      const u = repo.createUser({ email: `s${++n}@example.com`, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      repo.updateProfile(u.id, { name, handle, bio: null, profilePublic: opts.public ?? true, website: null, socials: [] });
      return repo.getUser(u.id)!;
    };
    const channel = (userId: string, title: string, handle: string | null) =>
      repo.upsertChannel({ platform: 'telegram', externalId: `-100${++n}`, title, handle, status: 'active', statusDetail: null, source: 'live', userId })!;

    const exact = person('Someone Else', 'garden');
    const prefix = person('Gardening Daily', 'gd_daily');
    const word = person('The Garden Club', 'club');
    const hidden = person('Garden Secret', 'gardensecret', { public: false });
    channel(exact.id, 'Kitchen Garden Notes', 'kgnotes');
    channel(prefix.id, 'Garden', null);
    channel(hidden.id, 'Garden Private', 'gprivate');

    expect(repo.searchPeople('garden').map((p) => p.handle)).toEqual(['garden', 'gd_daily', 'club']);
    expect(repo.searchPeople('@GARDEN')[0]!.handle).toBe('garden');
    const chans = repo.searchChannels('garden');
    expect(chans.map((c) => c.channel.title)).toEqual(['Garden', 'Kitchen Garden Notes']);
    expect(chans[1]).toMatchObject({ owner: { handle: 'garden' }, posts: 0, stars: 0 });
    // Wildcards are literal; blank finds nothing; never matches emails.
    expect(repo.searchPeople('%')).toEqual([]);
    expect(repo.searchPeople('   ')).toEqual([]);
    expect(repo.searchPeople('example.com')).toEqual([]);
  });
});
