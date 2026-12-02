import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { simulatedChannel } from '@emberly/telegram';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({ redirect: () => { throw new Error('redirect'); } }));

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-albums-'));
delete process.env.TELEGRAM_BOT_TOKEN;

let repo: typeof import('@/server/repo');
let tg: typeof import('@/server/telegram');

beforeAll(async () => {
  repo = await import('@/server/repo');
  tg = await import('@/server/telegram');
});

let n = 0;
const owner = () => repo.createUser({ email: `album${++n}@example.com`, name: 'Ada', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
const channelFor = (userId: string, externalId: string) =>
  repo.upsertChannel({ platform: 'telegram', externalId, title: 'Field Notes', handle: 'fieldnotes', status: 'active', statusDetail: null, source: 'live', userId })!;
const at = '2026-11-30T10:00:00.000Z';
const item = (id: string, extra: Record<string, unknown> = {}) => ({ externalId: id, publishedAt: at, kind: 'photo' as const, textPreview: null, url: `https://t.me/fieldnotes/${id}`, ...extra });
const metric = (value: number, emoji?: string) => ({ value, observedAt: at, ...(emoji ? { breakdown: [{ label: emoji, count: value }] } : {}) });

describe('albums', () => {
  it('stores the items of a bot-delivered album as one post', async () => {
    const u = owner();
    const chat = simulatedChannel('Field Notes', -1005001);
    const photo = (id: number, extra: object = {}) => ({ update_id: 900 + id, channel_post: { message_id: id, date: 1_764_496_800, chat, sender_chat: chat, photo: [{}], media_group_id: 'g1', ...extra } });
    await tg.handleTelegramUpdate(photo(10), 'live');
    await tg.handleTelegramUpdate(photo(11, { caption: 'Three from the trip' }), 'live');
    await tg.handleTelegramUpdate(photo(12), 'live');
    const channel = repo.findChannel('telegram', String(chat.id))!;
    repo.upsertChannel({ platform: 'telegram', externalId: String(chat.id), title: 'Field Notes', handle: null, status: 'active', statusDetail: null, source: 'live', userId: u.id });

    // Reactions on any item count toward the album.
    await tg.handleTelegramUpdate({ update_id: 950, message_reaction_count: { chat, message_id: 12, date: 1_764_496_900, reactions: [{ type: { type: 'emoji', emoji: '🔥' }, total_count: 2 }] } }, 'live');

    const posts = repo.listPostsForChannel(channel.id);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ externalId: '10', kind: 'photo', mediaCount: 3, textPreview: 'Three from the trip' });
    expect(posts[0]!.metrics.reactions?.value).toBe(2);
    expect(repo.listPostMessageIds(channel.id)).toEqual([10, 11, 12]);
    expect(repo.maxExternalPostId(channel.id)).toBe(12);
  });

  it('adds up reactions and takes the highest views across items, and follows caption edits', () => {
    const u = owner();
    const c = channelFor(u.id, '-1005002');
    repo.upsertPost(c.id, { ...item('1', { groupId: 'g', textPreview: 'old' }), metrics: { views: metric(100), reactions: metric(3, '❤️') } }, 'live');
    repo.upsertPost(c.id, { ...item('2', { groupId: 'g' }), metrics: { views: metric(120), reactions: metric(2, '❤️') } }, 'live');
    repo.upsertPost(c.id, { ...item('1', { groupId: 'g', textPreview: 'new', editedAt: '2026-11-30T11:00:00.000Z' }) }, 'live');
    repo.mergePostMetrics(c.id, '2', { reactions: metric(5, '🔥') });

    const [p] = repo.listPostsForChannel(c.id);
    expect(p).toMatchObject({ textPreview: 'new', mediaCount: 2, editedAt: '2026-11-30T11:00:00.000Z' });
    expect(p!.metrics.views?.value).toBe(120);
    expect(p!.metrics.reactions?.value).toBe(8);
    expect(p!.metrics.reactions?.breakdown).toEqual([{ label: '🔥', count: 5 }, { label: '❤️', count: 3 }]);
  });

  it('folds album items stored as separate posts into one, keeping their metrics', () => {
    const u = owner();
    const c = channelFor(u.id, '-1005003');
    // Stored before Tally knew about albums: three posts.
    repo.upsertPost(c.id, { ...item('5', { textPreview: 'caption' }), metrics: { reactions: metric(1, '👍') } }, 'live');
    repo.upsertPost(c.id, item('6'), 'live');
    repo.upsertPost(c.id, { ...item('7'), metrics: { reactions: metric(4, '👍') } }, 'live');
    repo.upsertPost(c.id, item('8', { kind: 'text', textPreview: 'next post' }), 'live');
    expect(repo.listPostsForChannel(c.id)).toHaveLength(4);

    // The background refresh learns Telegram's album ids.
    const moved = repo.groupStoredMessages(c.id, ['5', '6', '7'].map((externalId) => ({ externalId, groupId: 'real' })));
    expect(moved).toBe(3);
    const posts = repo.listPostsForChannel(c.id);
    expect(posts.map((p) => [p.externalId, p.mediaCount ?? 1, p.textPreview])).toEqual([
      ['5', 3, 'caption'],
      ['8', 1, 'next post'],
    ]);
    expect(posts[0]!.metrics.reactions?.value).toBe(5);

    // Running it again changes nothing; a re-imported item doesn't come back as its own post.
    expect(repo.groupStoredMessages(c.id, [{ externalId: '6', groupId: 'real' }])).toBe(0);
    expect(repo.upsertPost(c.id, item('6'), 'import')).toBe(false);
    expect(repo.listPostsForChannel(c.id)).toHaveLength(2);
  });

  it('lets Telegram’s album id replace one guessed from an export', () => {
    const u = owner();
    const c = channelFor(u.id, '-1005004');
    repo.upsertPost(c.id, item('20', { groupId: 'export:20' }), 'import');
    repo.upsertPost(c.id, item('21', { groupId: 'export:20' }), 'import');
    repo.upsertPost(c.id, item('20', { groupId: 'tg1' }), 'import');
    repo.upsertPost(c.id, item('21', { groupId: 'tg1' }), 'import');
    repo.upsertPost(c.id, item('22', { groupId: 'tg1' }), 'import');
    const posts = repo.listPostsForChannel(c.id);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.mediaCount).toBe(3);
  });

  it('labels mixed photo and video albums as photos, and file albums as files', () => {
    const u = owner();
    const c = channelFor(u.id, '-1005005');
    repo.upsertPost(c.id, item('30', { groupId: 'a' }), 'live');
    repo.upsertPost(c.id, item('31', { groupId: 'a', kind: 'video' }), 'live');
    repo.upsertPost(c.id, item('40', { groupId: 'b', kind: 'document' }), 'live');
    repo.upsertPost(c.id, item('41', { groupId: 'b', kind: 'document' }), 'live');
    expect(repo.listPostsForChannel(c.id).map((p) => [p.kind, p.mediaCount])).toEqual([
      ['photo', 2],
      ['document', 2],
    ]);
  });
});
