import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-likes-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('Likes', () => {
  it('counts one like per person and takes it back; only on posts the liker can see', async () => {
    const repo = await import('@/server/repo');
    const { likePostAs, loadPostPage } = await import('@/server/feed');
    let n = 0;
    // Liking needs a linked Telegram account; everyone here has one except `drifter`.
    const make = (name: string, linked = true) => {
      const u = repo.createUser({ email: `likes${++n}@example.com`, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      if (linked) repo.linkTelegramAccount(u.id, { id: String(9000 + n), name, username: null });
      return repo.getUser(u.id)!;
    };
    const owner = make('Owner');
    const fan = make('Fan');
    const friend = make('Friend');
    const drifter = make('Drifter', false);
    const channel = repo.upsertChannel({ platform: 'telegram', externalId: '-1009900', title: 'Likes', handle: null, status: 'active', statusDetail: null, source: 'live', userId: owner.id })!;
    repo.upsertPost(channel.id, { externalId: '7', publishedAt: new Date().toISOString(), kind: 'text', textPreview: 'hello', url: null, metrics: {} }, 'live');
    const postId = repo.getFeedPost(channel.id, '7', null)!.id;

    expect(likePostAs(fan, postId, true)).toEqual({ count: 1, mine: true });
    expect(likePostAs(fan, postId, true)).toEqual({ count: 1, mine: true }); // no double counting
    expect(likePostAs(friend, postId, true)).toEqual({ count: 2, mine: true });
    expect(likePostAs(fan, postId, false)).toEqual({ count: 1, mine: false }); // taken back
    expect(likePostAs(fan, 'no-such-post', true)).toBeNull();

    // No Telegram linked: asked to link it first, and nothing is counted.
    expect(likePostAs(drifter, postId, true)).toBe('needs-telegram');
    expect(repo.postLikes([postId], drifter.id).get(postId)).toEqual({ count: 1, mine: false });

    // Signed out: the count, no like of their own.
    expect(repo.postLikes([postId], null).get(postId)).toEqual({ count: 1, mine: null });
    const page = await loadPostPage(channel.id, '7', friend);
    expect(page?.post.likes).toEqual({ count: 1, mine: true });

    // A hidden channel: only its owner can like.
    repo.setChannelHidden(channel.id, true);
    expect(likePostAs(fan, postId, true)).toBeNull();
    expect(likePostAs(owner, postId, true)).toEqual({ count: 2, mine: true });
    repo.setChannelHidden(channel.id, false);

    // A private profile: the same.
    repo.updateProfile(owner.id, { name: 'Owner', handle: owner.handle, bio: null, profilePublic: false, website: null, socials: [] });
    expect(likePostAs(fan, postId, true)).toBeNull();
    expect(repo.postLikes([postId], fan.id).get(postId)).toEqual({ count: 2, mine: false });
  });

  it('upgrades a database from the earlier likes-and-dislikes table: likes kept, dislikes dropped', async () => {
    const repo = await import('@/server/repo');
    const { getDb } = await import('@/server/db');
    const db = getDb();
    const owner = repo.createUser({ email: 'upgrade-owner@example.com', name: 'Owner', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const a = repo.createUser({ email: 'upgrade-a@example.com', name: 'A', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const b = repo.createUser({ email: 'upgrade-b@example.com', name: 'B', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const channel = repo.upsertChannel({ platform: 'telegram', externalId: '-1009911', title: 'Old', handle: null, status: 'active', statusDetail: null, source: 'live', userId: owner.id })!;
    repo.upsertPost(channel.id, { externalId: '1', publishedAt: new Date().toISOString(), kind: 'text', textPreview: 'old', url: null, metrics: {} }, 'live');
    const postId = repo.getFeedPost(channel.id, '1', null)!.id;

    // How a development database looked after the earlier migration 21.
    const at = new Date().toISOString();
    db.exec('DROP TABLE post_likes');
    db.exec('CREATE TABLE post_votes (user_id TEXT NOT NULL, post_id TEXT NOT NULL, value INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (user_id, post_id))');
    db.prepare('INSERT INTO post_votes VALUES (?, ?, 1, ?), (?, ?, -1, ?)').run(a.id, postId, at, b.id, postId, at);
    db.exec('PRAGMA user_version = 21');

    // A fresh load of the module runs the migrations again on the same connection.
    vi.resetModules();
    const { getDb: reload } = await import('@/server/db');
    const after = reload();
    expect((after.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(22);
    expect(after.prepare("SELECT 1 FROM sqlite_master WHERE name = 'post_votes'").get()).toBeUndefined();
    expect(after.prepare('SELECT user_id FROM post_likes').all()).toEqual([{ user_id: a.id }]);
  });
});
