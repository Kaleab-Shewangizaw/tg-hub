import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-ffeed-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('Dashboard: the feed', () => {
  it('shows the last 3 days of your channels and the ones you follow, newest first, with a few suggestions mixed in', async () => {
    const repo = await import('@/server/repo');
    const { loadFollowingFeed } = await import('@/server/feed');
    let n = 0;
    const make = (name: string, isPublic = true) => {
      const u = repo.createUser({ email: `ff${++n}@example.com`, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      if (!isPublic) repo.updateProfile(u.id, { name, handle: u.handle, bio: null, profilePublic: false, website: null, socials: [] });
      return u;
    };
    const ch = (userId: string, title: string) => repo.upsertChannel({ platform: 'telegram', externalId: `-10088${++n}`, title, handle: null, status: 'active', statusDetail: null, source: 'live', userId })!;
    const now = Date.now();
    const at = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
    const post = (channelId: string, id: string, hoursAgo: number, reactions = 0) =>
      repo.upsertPost(channelId, { externalId: id, publishedAt: at(hoursAgo), kind: 'text', textPreview: `post ${id}`, url: null, metrics: reactions ? { reactions: { value: reactions, observedAt: at(0) } } : {} }, 'live');

    const me = make('Me');
    const ada = make('Ada');
    const bo = make('Bo');
    const zed = make('Zed');
    const secret = make('Secret', false);
    const adas = ch(ada.id, 'Ada');
    const bos = ch(bo.id, 'Bo');
    const zeds = ch(zed.id, 'Zed');
    const hidden = ch(secret.id, 'Hidden');
    const mine = ch(me.id, 'Mine');
    repo.follow(me.id, ada.id);
    repo.starChannel(me.id, bos.id);
    for (let i = 1; i <= 25; i++) post(adas.id, String(i), i);
    post(bos.id, '1', 1.5);
    post(mine.id, '1', 0.5);
    post(hidden.id, '1', 1, 900); // private owner: never suggested
    post(zeds.id, 'a', 2.5, 5);
    post(zeds.id, 'b', 5, 50);
    post(zeds.id, 'c', 30, 100); // older than the first page's span
    post(adas.id, 'old', 80, 0); // more than 3 days ago: not in the feed
    post(zeds.id, 'old', 80, 999);

    const load = (before: string | null) => loadFollowingFeed(me, before);
    const first = await load(null);
    expect(first.posts).toHaveLength(22);
    expect(first.posts.slice(0, 6).map((p) => `${p.channel.title}:${p.preview}`)).toEqual(['Mine:post 1', 'Ada:post 1', 'Bo:post 1', 'Ada:post 2', 'Zed:post a', 'Ada:post 3']);
    expect(first.posts[0]!.yours).toBe(true);
    expect(first.posts.filter((p) => p.suggested).map((p) => p.preview)).toEqual(['post a', 'post b']);
    expect(first.posts.some((p) => p.channel.title === 'Hidden')).toBe(false);
    expect(first.posts.every((p) => p.live === null)).toBe(true); // no bot here: stored previews
    expect(first.older).toBe(at(18));
    // Telegram leaves reactions out over MTProto: the stored counts show.
    expect(first.posts.find((p) => p.preview === 'post b')).toMatchObject({ reactions: 50, reactionList: [] });
    repo.mergePostMetrics(mine.id, '1', { reactions: { value: 26, breakdown: [{ label: '❤', count: 7 }, { label: '👍', count: 19 }], observedAt: at(0) } });
    const again = await load(null);
    expect(again.posts[0]).toMatchObject({ reactions: 26, reactionList: [{ emoji: '👍', count: 19 }, { emoji: '❤', count: 7 }] });

    // The posts you follow run out: the rest of the page is suggestions, newest first.
    const second = await load(first.older);
    expect(second.posts.map((p) => `${p.channel.title}:${p.preview}`)).toEqual(['Ada:post 19', 'Ada:post 20', 'Ada:post 21', 'Ada:post 22', 'Ada:post 23', 'Ada:post 24', 'Ada:post 25', 'Zed:post c']);
    expect(second.older).toBeNull();

    // The Following tab: only channels you follow or starred; not yours, no suggestions, no time limit.
    const { loadFollowingOnly } = await import('@/server/feed');
    const only = await loadFollowingOnly(me, null);
    expect(new Set(only.posts.map((p) => p.channel.title))).toEqual(new Set(['Ada', 'Bo']));
    expect(only.posts).toHaveLength(20);
    expect(only.posts.every((p) => !p.yours && !p.suggested)).toBe(true);
    // However old: the paging reaches Ada's post from 80 hours ago, past the 3-day window.
    const rest = await loadFollowingOnly(me, only.older);
    expect(rest.posts.map((p) => p.preview)).toContain('post old');
    expect(rest.older).toBeNull();
  });
});
