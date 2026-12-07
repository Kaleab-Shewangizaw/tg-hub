import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-feed-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('Trending', () => {
  it('counts this week: today and the six days before, in the viewer’s time zone', async () => {
    const { trendingSince } = await import('@/server/feed');
    expect(trendingSince(new Date('2026-12-05T10:00:00Z'), 'UTC')).toBe('2026-11-29T00:00:00.000Z');
    expect(trendingSince(new Date('2026-12-05T10:00:00Z'), 'Africa/Addis_Ababa')).toBe('2026-11-28T21:00:00.000Z');
  });

  it('ranks this week’s posts with more than 20 reactions (or 3 Tally likes and saves) by engagement over age; suggests channels to star; lists your 5 newest followers', async () => {
    const repo = await import('@/server/repo');
    const { loadFeed, loadTrendingPage, loadPostPage, trendingScore } = await import('@/server/feed');
    let n = 0;
    const make = (name: string, isPublic = true) => {
      const u = repo.createUser({ email: `feed${++n}@example.com`, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      if (!isPublic) repo.updateProfile(u.id, { name, handle: u.handle, bio: null, profilePublic: false, website: null, socials: [] });
      return u;
    };
    const ch = (userId: string, title: string, handle: string | null = null) => repo.upsertChannel({ platform: 'telegram', externalId: `-10077${++n}`, title, handle, status: 'active', statusDetail: null, source: 'live', userId })!;
    const now = new Date();
    const at = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
    const post = (channelId: string, id: string, hoursAgo: number, reactions: number, views = 0) =>
      repo.upsertPost(
        channelId,
        { externalId: id, publishedAt: at(hoursAgo), kind: 'text', textPreview: `post ${id}`, url: null, metrics: { reactions: { value: reactions, observedAt: at(0) }, views: { value: views, observedAt: at(0) } } },
        'live',
      );

    const me = make('Me');
    const stranger = make('Stranger');
    const secret = make('Secret', false);
    const strangers = ch(stranger.id, 'Stranger', 'strangerch');
    const hidden = ch(secret.id, 'Hidden');
    const mine = ch(me.id, 'Mine');

    post(strangers.id, 'fresh', 1, 25); // fresh
    post(strangers.id, 'day', 30, 60); // more reactions, but a day older
    post(mine.id, 'mine', 2, 21, 200); // my own counts too
    post(strangers.id, 'twenty', 1, 20); // exactly 20: not more than 20
    post(hidden.id, 'hidden', 1, 500); // owner is private
    post(strangers.id, 'old', 24 * 8, 999); // before this week

    const m = (o: Partial<{ reactions: number; forwards: number; views: number; likes: number; saves: number }>) => ({ reactions: 0, forwards: 0, views: 0, likes: 0, saves: 0, ...o });
    expect(trendingScore(m({ reactions: 25 }), 1)).toBeGreaterThan(trendingScore(m({ reactions: 60 }), 30));
    // A like on Tally outweighs a reaction on Telegram, and a save a like.
    expect(trendingScore(m({ reactions: 21, likes: 2 }), 5)).toBeGreaterThan(trendingScore(m({ reactions: 27 }), 5));
    expect(trendingScore(m({ saves: 3 }), 5)).toBeGreaterThan(trendingScore(m({ likes: 3 }), 5));

    // Seven followers: only the five newest show; private ones never.
    const fans = Array.from({ length: 7 }, (_, i) => make(`Fan ${i}`));
    for (const f of fans) {
      repo.follow(f.id, me.id);
      await new Promise((r) => setTimeout(r, 3));
    }
    repo.follow(secret.id, me.id);
    repo.follow(me.id, fans[6]!.id);

    const trending = await loadTrendingPage(me, now);
    expect(trending.map((p) => p.preview)).toEqual(['post fresh', 'post mine', 'post day']);
    expect(trending.map((p) => p.yours)).toEqual([false, true, false]);
    expect(trending[0]!.path).toBe('/c/strangerch/p/fresh');
    expect(trending[1]).toMatchObject({ reactions: 21, views: 200 });

    // The right column: the top trending posts, and channels to discover: not yours, not private, not starred yet.
    const feed = loadFeed(me, now);
    expect(feed.trending.map((t) => t.preview)).toEqual(['post fresh', 'post mine', 'post day']);
    expect(feed.trending[0]!.path).toBe('/c/strangerch/p/fresh');
    expect(feed.discover.map((c) => `${c.title}: ${c.reason}`)).toEqual(['Stranger: 105 reactions this week']);
    repo.starChannel(me.id, strangers.id);
    expect(loadFeed(me, now).discover).toEqual([]);
    repo.unstarChannel(me.id, strangers.id);
    expect(feed.followers.map((f) => f.name)).toEqual(['Fan 6', 'Fan 5', 'Fan 4', 'Fan 3', 'Fan 2']);
    expect(feed.followers[0]!.followsBack).toBe(true);
    expect(feed.followers[1]!.followsBack).toBe(false);

    // The Trending page: signed out, public channels only (Me's profile is public too).
    expect((await loadTrendingPage(null, now)).map((p) => p.preview)).toEqual(['post fresh', 'post mine', 'post day']);

    // A post with few reactions trends once 3 people like or save it on Tally, ranked by all of it.
    post(strangers.id, 'quiet', 1, 2);
    const qid = repo.getFeedPost(strangers.id, 'quiet', null)!.id;
    repo.markPost('like', fans[0]!.id, qid, true);
    repo.markPost('like', fans[1]!.id, qid, true);
    expect((await loadTrendingPage(null, now)).map((p) => p.preview)).not.toContain('post quiet');
    repo.markPost('save', fans[2]!.id, qid, true);
    expect((await loadTrendingPage(null, now)).map((p) => p.preview)).toEqual(['post fresh', 'post mine', 'post quiet', 'post day']);
    for (const f of fans.slice(0, 3)) {
      repo.markPost('like', f.id, qid, false);
      repo.markPost('save', f.id, qid, false);
    }

    // A post's own page (ids are Telegram message numbers in real channels).
    post(strangers.id, '77', 3, 4);
    const page = await loadPostPage('strangerch', '77', null);
    expect(page?.post).toMatchObject({ preview: 'post 77', reactions: 4, path: '/c/strangerch/p/77' });
    expect(page?.more.map((m) => m.preview)).toContain('post fresh');
    post(hidden.id, '5', 1, 1);
    expect(await loadPostPage(hidden.id, '5', null)).toBeNull(); // private owner
    expect(await loadPostPage(hidden.id, '5', secret)).not.toBeNull(); // except to the owner
    expect(await loadPostPage('strangerch', '9999', null)).toBeNull();
  });
});
