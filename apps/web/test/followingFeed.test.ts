import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// Feed cards open their post with the app router, which isn't mounted in a test render.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), redirect: () => { throw new Error('redirect'); } }));

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-ffeed-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('Dashboard: the feed', () => {
  it('For you: ranked batches with no repeats, suggestions mixed in, seen posts after "caught up", private channels never', async () => {
    const repo = await import('@/server/repo');
    const { loadForYou, FOR_YOU_PAGE } = await import('@/server/feed');
    const { forYouItems } = await import('@/components/FollowingFeed');
    const { renderToString } = await import('react-dom/server');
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
    post(zeds.id, 'c', 30, 100);
    post(adas.id, 'old', 24 * 40, 0); // past the 30-day windows, from someone you follow: not in For you
    post(zeds.id, 'old', 24 * 40, 999); // a popular older suggestion: after "caught up"

    const exclude = new Set<string>();
    const first = await loadForYou(me, { seed: 1, exclude });
    expect(first.posts).toHaveLength(FOR_YOU_PAGE);
    expect(first.done).toBe(false);
    expect(first.posts.some(({ post }) => post.channel.title === 'Hidden')).toBe(false);
    expect(first.posts.some(({ post }) => post.suggested)).toBe(true);
    expect(first.posts.every(({ stale }) => !stale)).toBe(true);
    expect(first.posts.every(({ post }) => post.live === null)).toBe(true); // no bot here: stored previews
    // Telegram leaves reactions out over MTProto: the stored counts show.
    expect(first.posts.find(({ post }) => post.preview === 'post b')?.post).toMatchObject({ reactions: 50, reactionList: [] });

    first.ids.forEach((id) => exclude.add(id));
    const second = await loadForYou(me, { seed: 1, exclude });
    expect(second.done).toBe(true);
    const all = [...first.posts, ...second.posts];
    expect(new Set(all.map(({ post }) => post.id)).size).toBe(all.length); // no repeats
    // Ada's 40-day-old post is past the windows and isn't a suggestion (you follow her): only Zed's shows.
    expect(all.filter(({ post }) => post.preview === 'post old').map(({ post }) => post.channel.title)).toEqual(['Zed']);
    expect(all.find(({ post }) => post.channel.title === 'Zed' && post.preview === 'post old')!.stale).toBe(true);

    // Seen posts move behind "you're all caught up" on the next visit.
    const seenOne = first.posts[0]!.post;
    expect(repo.markPostsSeen(me.id, [seenOne.id, 'no-such-post'])).toBe(1);
    const next = await loadForYou(me, { seed: 2, exclude: new Set() });
    expect(next.posts[0]!.post.id).not.toBe(seenOne.id);
    const later = await loadForYou(me, { seed: 2, exclude: new Set(next.ids) });
    expect(later.posts.find(({ post }) => post.id === seenOne.id)?.stale).toBe(true);
    const html = renderToString(forYouItems(later, false).node as React.ReactElement);
    expect(html).toContain('You’re all caught up');
    expect(html).toContain(`data-feed-id="${seenOne.id}"`);
    expect(forYouItems(later, true).dividerShown).toBe(true);
    expect(renderToString(forYouItems(later, true).node as React.ReactElement)).not.toContain('all caught up');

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
