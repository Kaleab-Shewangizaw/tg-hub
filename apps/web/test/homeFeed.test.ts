import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-home-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('The home page feed (signed out)', () => {
  it('shows public channels’ posts, ranked, none marked as suggestions; leaves out private and hidden ones', async () => {
    const repo = await import('@/server/repo');
    const { loadForYou } = await import('@/server/feed');
    let n = 0;
    const make = (name: string, isPublic = true) => {
      const u = repo.createUser({ email: `home${++n}@example.com`, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      if (!isPublic) repo.updateProfile(u.id, { name, handle: u.handle, bio: null, profilePublic: false, website: null, socials: [] });
      return u;
    };
    const ch = (userId: string, title: string) => repo.upsertChannel({ platform: 'telegram', externalId: `-10066${++n}`, title, handle: null, status: 'active', statusDetail: null, source: 'live', userId })!;
    const now = new Date();
    const post = (channelId: string, id: string, hoursAgo: number, reactions: number) =>
      repo.upsertPost(
        channelId,
        { externalId: id, publishedAt: new Date(now.getTime() - hoursAgo * 3_600_000).toISOString(), kind: 'text', textPreview: `post ${id}`, url: null, metrics: { reactions: { value: reactions, observedAt: now.toISOString() } } },
        'live',
      );

    const open = ch(make('Open').id, 'Open');
    const quiet = ch(make('Secret', false).id, 'Secret');
    const tucked = ch(make('Tucked').id, 'Tucked');
    repo.setChannelHidden(tucked.id, true);
    post(open.id, '1', 2, 30);
    post(open.id, '2', 30, 3);
    post(open.id, '3', 24 * 60, 50); // older than the windows: after "you're all caught up"
    post(quiet.id, '1', 1, 99);
    post(tucked.id, '1', 1, 99);

    const batch = await loadForYou(null, { seed: 1, exclude: new Set() }, now);
    const titles = batch.posts.map((p) => p.post.channel.title);
    expect(new Set(titles)).toEqual(new Set(['Open']));
    expect(batch.posts.map((p) => p.post.preview)).toEqual(['post 1', 'post 2', 'post 3']);
    expect(batch.posts.map((p) => p.stale)).toEqual([false, false, true]);
    expect(batch.posts.every((p) => !p.post.suggested && !p.post.yours && p.post.likes.mine === null)).toBe(true);
    expect(batch.done).toBe(true);
  });
});
