import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-feed-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe("Overview: What's new", () => {
  it('shows what people you follow and channels you star did, grouped and private-safe', async () => {
    const repo = await import('@/server/repo');
    const { loadFeed } = await import('@/server/feed');
    let n = 0;
    const make = (name: string, isPublic = true) => {
      const u = repo.createUser({ email: `feed${++n}@example.com`, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      if (!isPublic) repo.updateProfile(u.id, { name, handle: u.handle, bio: null, profilePublic: false, website: null, socials: [] });
      return u;
    };
    const ch = (userId: string, title: string) => repo.upsertChannel({ platform: 'telegram', externalId: `-10077${++n}`, title, handle: null, status: 'active', statusDetail: null, source: 'live', userId })!;
    const post = (channelId: string, id: string, at: Date, text: string) => repo.upsertPost(channelId, { externalId: id, publishedAt: at.toISOString(), kind: 'text', textPreview: text, url: null }, 'live');

    const me = make('Me');
    const ada = make('Ada');
    const bo = make('Bo');
    const secret = make('Secret', false);
    const mine = ch(me.id, 'Mine');
    const adas = ch(ada.id, 'Ada Channel');
    const bos = ch(bo.id, 'Bo Channel');
    const hidden = ch(secret.id, 'Hidden Channel');

    repo.follow(me.id, ada.id);
    repo.starChannel(me.id, bos.id);
    repo.starChannel(me.id, hidden.id); // owner is private: never in the feed
    repo.follow(ada.id, bo.id); // someone I follow followed someone
    repo.starChannel(ada.id, bos.id); // someone I follow starred a channel
    repo.follow(bo.id, me.id); // someone followed me
    repo.starChannel(bo.id, mine.id); // someone starred my channel
    repo.follow(secret.id, me.id); // private people stay out

    const now = new Date();
    const h = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
    post(adas.id, '1', h(1), 'morning');
    post(adas.id, '2', h(2), 'earlier');
    post(bos.id, '1', h(3), 'bo post');
    post(hidden.id, '1', h(1), 'hidden post');
    post(mine.id, '1', h(1), 'my own post'); // my own posts are on the dashboard, not the feed
    post(adas.id, '3', h(24 * 40), 'too old');

    const feed = loadFeed(me, now);
    const describe = feed.map((i) =>
      i.kind === 'posts' ? `posts:${i.channel.title}:${i.count}` : i.kind === 'star' ? `star:${i.actor.name}:${i.channel.title}:${i.yours}` : i.kind === 'follow' ? `follow:${i.actor.name}:${i.target?.name ?? 'you'}` : `channel:${i.actor.name}:${i.channel.title}`,
    );
    expect(describe).toEqual(expect.arrayContaining(['posts:Ada Channel:2', 'posts:Bo Channel:1', 'follow:Ada:Bo', 'star:Ada:Bo Channel:false', 'follow:Bo:you', 'star:Bo:Mine:true', 'channel:Ada:Ada Channel']));
    expect(describe.join(' ')).not.toMatch(/Secret|Hidden|Mine:1|posts:Mine/);
    expect(feed.find((i) => i.kind === 'posts' && i.channel.title === 'Ada Channel')).toMatchObject({ preview: 'morning' });
    // Newest first.
    expect([...feed].sort((a, b) => b.at.localeCompare(a.at))).toEqual(feed);
  });
});

describe('Creators to follow', () => {
  it('suggests public creators you don’t follow yet, never yourself', async () => {
    const repo = await import('@/server/repo');
    const { whoToFollow } = await import('@/server/feed');
    const make = (email: string, name: string) => repo.createUser({ email, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const me = make('wtf-me@example.com', 'Viewer');
    const followed = make('wtf-a@example.com', 'Already');
    const fresh = make('wtf-b@example.com', 'Fresh');
    for (const u of [me, followed, fresh]) repo.upsertChannel({ platform: 'telegram', externalId: `-1006${u.id.slice(0, 6)}`, title: u.name, handle: null, status: 'active', statusDetail: null, source: 'live', userId: u.id });
    repo.follow(me.id, followed.id);
    const names = whoToFollow(me, 10).map((p) => p.name);
    expect(names).toContain('Fresh');
    expect(names).not.toContain('Already');
    expect(names).not.toContain('Viewer');
  });
});
