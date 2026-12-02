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

describe('Explore creators', () => {
  it('lists contributors next to owners, with their channels’ activity, but never the Tally account', async () => {
    const repo = await import('@/server/repo');
    const { loadExplore } = await import('@/server/profile');
    const make = (email: string, name: string) => repo.createUser({ email, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const owner = make('owner-x@example.com', 'Owner X');
    const helper = make('helper-x@example.com', 'Helper X');
    const loner = make('loner-x@example.com', 'Loner X');
    repo.linkTelegramAccount(helper.id, { id: '7001', name: 'Helper', username: null });
    repo.linkTelegramAccount(loner.id, { id: '7002', name: 'Loner', username: null });
    const c = repo.upsertChannel({ platform: 'telegram', externalId: '-1007001', title: 'Shared', handle: null, status: 'active', statusDetail: null, source: 'live', userId: owner.id })!;
    repo.replaceChannelAdmins(c.id, [{ telegramUserId: '7001', role: 'administrator' }]);
    repo.upsertPost(c.id, { externalId: '1', publishedAt: new Date().toISOString(), kind: 'text', textPreview: 'hi', url: null }, 'live');

    const cards = loadExplore(null);
    const byName = new Map(cards.map((x) => [x.name, x]));
    expect(byName.get('Owner X')).toMatchObject({ contributorOf: null });
    expect(byName.get('Helper X')).toMatchObject({ contributorOf: 1 });
    expect(byName.get('Helper X')!.grid.totals.posts).toBe(1);
    expect(byName.has('Loner X')).toBe(false);
    expect(cards.some((x) => x.id === 'tally')).toBe(false);
  });
});

describe('Explore channels', () => {
  it('lists channels on public profiles, most starred first, with their owner and activity', async () => {
    const repo = await import('@/server/repo');
    const { loadExploreChannels } = await import('@/server/profile');
    const make = (email: string, name: string, isPublic = true) => {
      const u = repo.createUser({ email, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      if (!isPublic) repo.updateProfile(u.id, { name, handle: u.handle, bio: null, profilePublic: false, website: null, socials: [] });
      return u;
    };
    const a = make('chan-a@example.com', 'Chan A');
    const b = make('chan-b@example.com', 'Chan B');
    const hidden = make('chan-h@example.com', 'Chan Hidden', false);
    const fan = make('chan-fan@example.com', 'Fan');
    const ch = (userId: string, title: string, ext: string) => repo.upsertChannel({ platform: 'telegram', externalId: ext, title, handle: null, status: 'active', statusDetail: null, source: 'live', userId })!;
    const quiet = ch(a.id, 'Quiet One', '-1008001');
    const loved = ch(b.id, 'Loved One', '-1008002');
    ch(hidden.id, 'Hidden One', '-1008003');
    repo.starChannel(fan.id, loved.id);
    repo.upsertPost(quiet.id, { externalId: '1', publishedAt: new Date().toISOString(), kind: 'text', textPreview: 'hi', url: null }, 'live');

    const list = loadExploreChannels(fan);
    const titles = list.map((c) => c.title);
    expect(titles.indexOf('Loved One')).toBeLessThan(titles.indexOf('Quiet One'));
    expect(titles).not.toContain('Hidden One');
    expect(list.find((c) => c.title === 'Loved One')).toMatchObject({ stars: 1, starredByViewer: true, owner: { name: 'Chan B' } });
    expect(list.find((c) => c.title === 'Quiet One')!.grid.totals.posts).toBe(1);
  });
});

describe('Starred channels', () => {
  it('lists what you starred, newest first, leaving out channels you can no longer open', async () => {
    const repo = await import('@/server/repo');
    const { loadStarredChannels } = await import('@/server/profile');
    const make = (email: string, name: string) => repo.createUser({ email, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const me = make('stars-me@example.com', 'Starrer');
    const other = make('stars-other@example.com', 'Other');
    const goesPrivate = make('stars-private@example.com', 'Private Later');
    const ch = (userId: string, title: string, ext: string) => repo.upsertChannel({ platform: 'telegram', externalId: ext, title, handle: null, status: 'active', statusDetail: null, source: 'live', userId })!;
    const mine = ch(me.id, 'My Own', '-1009001');
    const theirs = ch(other.id, 'Theirs', '-1009002');
    const hidden = ch(goesPrivate.id, 'Will Hide', '-1009003');
    ch(other.id, 'Not Starred', '-1009004');
    repo.starChannel(me.id, mine.id);
    await new Promise((r) => setTimeout(r, 5));
    repo.starChannel(me.id, hidden.id);
    await new Promise((r) => setTimeout(r, 5));
    repo.starChannel(me.id, theirs.id);
    repo.updateProfile(goesPrivate.id, { name: 'Private Later', handle: goesPrivate.handle, bio: null, profilePublic: false, website: null, socials: [] });

    const list = loadStarredChannels(me);
    expect(list.map((c) => c.title)).toEqual(['Theirs', 'My Own']);
    expect(list.every((c) => c.starredByViewer)).toBe(true);
  });
});
