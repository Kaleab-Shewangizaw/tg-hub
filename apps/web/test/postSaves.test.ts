import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-saves-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('Saved and liked posts', () => {
  it('counts saves like likes, and lists each person’s saved and liked posts, newest first, while they can still see them', async () => {
    const repo = await import('@/server/repo');
    const { markPostAs, loadMarkedPosts, loadPostPage, MARKED_PAGE } = await import('@/server/feed');
    let n = 0;
    const make = (name: string, linked = true) => {
      const u = repo.createUser({ email: `saves${++n}@example.com`, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      if (linked) repo.linkTelegramAccount(u.id, { id: String(7000 + n), name, username: null });
      return repo.getUser(u.id)!;
    };
    const owner = make('Owner');
    const reader = make('Reader');
    const drifter = make('Drifter', false);
    const channel = repo.upsertChannel({ platform: 'telegram', externalId: '-1007700', title: 'Saves', handle: null, status: 'active', statusDetail: null, source: 'live', userId: owner.id })!;
    const ids: string[] = [];
    for (let i = 1; i <= MARKED_PAGE + 2; i++) {
      repo.upsertPost(channel.id, { externalId: String(i), publishedAt: new Date(Date.UTC(2026, 10, i)).toISOString(), kind: 'text', textPreview: `post ${i}`, url: null, metrics: {} }, 'live');
      ids.push(repo.getFeedPost(channel.id, String(i), null)!.id);
    }

    // Saving is counted, once per person, and needs Telegram like a like does.
    expect(markPostAs(reader, 'save', ids[0], true)).toEqual({ count: 1, mine: true });
    expect(markPostAs(reader, 'save', ids[0], true)).toEqual({ count: 1, mine: true });
    expect(markPostAs(owner, 'save', ids[0], true)).toEqual({ count: 2, mine: true });
    expect(markPostAs(drifter, 'save', ids[0], true)).toBe('needs-telegram');
    expect(markPostAs(reader, 'save', 'no-such-post', true)).toBeNull();
    // Saving and liking are separate.
    expect(repo.postMarks('like', [ids[0]], reader.id).get(ids[0])).toEqual({ count: 0, mine: false });
    const page = await loadPostPage(channel.id, '1', null);
    expect(page?.post.saves).toEqual({ count: 2, mine: null });

    // The Saved list: most recently saved first, whatever the post's own date, in pages.
    for (const id of ids.slice(1)) markPostAs(reader, 'save', id, true);
    await new Promise((r) => setTimeout(r, 5));
    markPostAs(reader, 'save', ids[0], false);
    markPostAs(reader, 'save', ids[0], true); // saved again: now the newest
    const first = await loadMarkedPosts(reader, 'save', null);
    expect(first.posts).toHaveLength(MARKED_PAGE);
    expect(first.posts[0].id).toBe(ids[0]);
    expect(first.posts[0].saves.mine).toBe(true);
    expect(first.older).not.toBeNull();
    const rest = await loadMarkedPosts(reader, 'save', first.older);
    expect(new Set([...first.posts, ...rest.posts].map((p) => p.id))).toEqual(new Set(ids));
    expect(rest.older).toBeNull();

    // The Liked list is its own.
    markPostAs(reader, 'like', ids[3], true);
    expect((await loadMarkedPosts(reader, 'like', null)).posts.map((p) => p.id)).toEqual([ids[3]]);

    // Once the channel is hidden, its posts leave the lists, except the owner's own.
    repo.setChannelHidden(channel.id, true);
    expect((await loadMarkedPosts(reader, 'save', null)).posts).toEqual([]);
    expect((await loadMarkedPosts(owner, 'save', null)).posts.map((p) => p.id)).toEqual([ids[0]]);
  });
});
