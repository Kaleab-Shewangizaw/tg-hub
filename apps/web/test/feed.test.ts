import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-feed-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe("Dashboard: What's new", () => {
  it('shows posts with 20+ reactions from your channels, people you follow and channels you star, and your 5 newest followers', async () => {
    const repo = await import('@/server/repo');
    const { loadFeed } = await import('@/server/feed');
    let n = 0;
    const make = (name: string, isPublic = true) => {
      const u = repo.createUser({ email: `feed${++n}@example.com`, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      if (!isPublic) repo.updateProfile(u.id, { name, handle: u.handle, bio: null, profilePublic: false, website: null, socials: [] });
      return u;
    };
    const ch = (userId: string, title: string) => repo.upsertChannel({ platform: 'telegram', externalId: `-10077${++n}`, title, handle: null, status: 'active', statusDetail: null, source: 'live', userId })!;
    const now = new Date();
    const at = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
    const post = (channelId: string, id: string, hoursAgo: number, reactions: number) =>
      repo.upsertPost(channelId, { externalId: id, publishedAt: at(hoursAgo), kind: 'text', textPreview: `post ${id}`, url: `https://t.me/x/${id}`, metrics: { reactions: { value: reactions, observedAt: at(0) } } }, 'live');

    const me = make('Me');
    const ada = make('Ada');
    const bo = make('Bo');
    const stranger = make('Stranger');
    const secret = make('Secret', false);
    const adas = ch(ada.id, 'Ada Channel');
    const bos = ch(bo.id, 'Bo Channel');
    const strangers = ch(stranger.id, 'Stranger Channel');
    const hidden = ch(secret.id, 'Hidden');
    const mine = ch(me.id, 'Mine');
    repo.follow(me.id, ada.id);
    repo.starChannel(me.id, bos.id);
    repo.starChannel(me.id, hidden.id);

    post(adas.id, '1', 1, 45); // followed creator, popular
    post(adas.id, '2', 2, 20); // exactly 20 counts
    post(bos.id, '1', 3, 21); // starred channel, popular
    post(strangers.id, '1', 1, 500); // nobody I follow or starred
    post(hidden.id, '1', 1, 500); // owner is private
    post(mine.id, '1', 1.5, 500); // my own channel shows too
    post(adas.id, '3', 24 * 40, 999); // too old

    // Seven followers: only the five newest show; private ones never.
    const fans = Array.from({ length: 7 }, (_, i) => make(`Fan ${i}`));
    for (const f of fans) {
      repo.follow(f.id, me.id);
      await new Promise((r) => setTimeout(r, 3));
    }
    repo.follow(secret.id, me.id);
    repo.follow(me.id, fans[6]!.id);

    const feed = loadFeed(me, now);
    expect(feed.posts.map((p) => `${p.channel.title}:${p.reactions}`)).toEqual(['Ada Channel:45', 'Mine:500', 'Ada Channel:20', 'Bo Channel:21']);
    expect(feed.posts.map((p) => p.yours)).toEqual([false, true, false, false]);
    expect(feed.followers.map((f) => f.name)).toEqual(['Fan 6', 'Fan 5', 'Fan 4', 'Fan 3', 'Fan 2']);
    expect(feed.followers[0]!.followsBack).toBe(true);
    expect(feed.followers[1]!.followsBack).toBe(false);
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
