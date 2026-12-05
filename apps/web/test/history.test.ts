import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseTelegramExport } from '@emberly/telegram';
import { Api, helpers } from 'telegram';

const { returnBigInt } = helpers;

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-history-'));

const peer = new Api.PeerChannel({ channelId: returnBigInt(777) });
const msg = (id: number, extra: Partial<ConstructorParameters<typeof Api.Message>[0]> = {}) =>
  new Api.Message({ id, peerId: peer, date: 1_700_000_000 + id * 3600, message: `post ${id}`, post: true, ...extra });

describe('history over MTProto', () => {
  it('maps messages onto the export format, then parses them like an import', async () => {
    const { toExport } = await import('@/server/history');
    const photo = msg(1, { media: new Api.MessageMediaPhoto({}) });
    const poll = msg(2, {
      message: '',
      media: new Api.MessageMediaPoll({
        poll: new Api.Poll({ id: returnBigInt(1), question: new Api.TextWithEntities({ text: 'Tea or coffee?', entities: [] }), answers: [] }),
        results: new Api.PollResults({}),
      }),
    });
    const reacted = msg(3, {
      editDate: 1_700_100_000,
      views: 1520,
      forwards: 37,
      reactions: new Api.MessageReactions({
        results: [new Api.ReactionCount({ reaction: new Api.ReactionEmoji({ emoticon: '🔥' }), count: 12 }), new Api.ReactionCount({ reaction: new Api.ReactionPaid(), count: 2 })],
      }),
    });

    const parsed = parseTelegramExport({ name: 'Field Notes', type: 'private_channel', id: 777, messages: [photo, poll, reacted].map((m) => toExport(m)) });
    expect(parsed.channel.externalId).toBe('-100777');
    expect(parsed.posts.map((p) => p.kind)).toEqual(['photo', 'poll', 'text']);
    expect(parsed.posts[1]!.textPreview).toBe('Tea or coffee?');
    expect(parsed.posts[2]!.editedAt).not.toBeNull();
    expect(parsed.posts[2]!.metrics?.reactions?.value).toBe(14);
    expect(parsed.posts[2]!.metrics?.views?.value).toBe(1520);
    expect(parsed.posts[2]!.metrics?.forwards?.value).toBe(37);
    expect(parsed.posts[0]!.metrics?.views).toBeUndefined();
  });

  it('walks ids in batches and stops once past the newest known post and out of messages', async () => {
    const { scanMessages } = await import('@/server/history');
    // Posts 1–180 and 420–430 exist; 181–419 were deleted. The bot has already seen 430.
    const exists = (id: number) => (id >= 1 && id <= 180) || (id >= 420 && id <= 430);
    const calls: number[] = [];
    const getBatch = async (from: number, count: number) => {
      calls.push(from);
      return Array.from({ length: count }, (_, i) => (exists(from + i) ? msg(from + i) : new Api.MessageEmpty({ id: from + i })));
    };

    const { messages, scannedTo } = await scanMessages(getBatch, 430, undefined, 0);
    expect(messages).toHaveLength(191);
    // The deleted stretch before 430 doesn't stop the scan; three empty batches after it do.
    expect(calls).toEqual([1, 101, 201, 301, 401, 501, 601, 701]);
    expect(scannedTo).toBe(800);
  });

  it('keeps going through service messages', async () => {
    const { scanMessages } = await import('@/server/history');
    const getBatch = async (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => (from + i === 1 ? new Api.MessageService({ id: 1, peerId: peer, date: 1, action: new Api.MessageActionChannelCreate({ title: 'x' }) }) : from + i === 150 ? msg(150) : new Api.MessageEmpty({ id: from + i })));
    const { messages } = await scanMessages(getBatch, 0, undefined, 0);
    expect(messages.map((m) => m.id)).toEqual([150]);
  });

  it('reads when a channel was created from its first service message', async () => {
    const { channelCreatedAt, scanMessages } = await import('@/server/history');
    const created = new Api.MessageService({ id: 1, peerId: peer, date: 1_600_000_000, action: new Api.MessageActionChannelCreate({ title: 'Field Notes' }) });
    expect(channelCreatedAt([created, msg(2)])).toBe(new Date(1_600_000_000_000).toISOString());
    expect(channelCreatedAt([msg(2)])).toBeNull();
    const scan = await scanMessages(async (from) => (from === 1 ? [created, msg(2)] : []), 2, () => {}, 0);
    expect(scan.createdAt).toBe(new Date(1_600_000_000_000).toISOString());
    expect(scan.messages.map((m) => m.id)).toEqual([2]);
  });

  it('finds live streams among history messages', async () => {
    const { liveStreamMessages } = await import('@/server/history');
    const call = new Api.InputGroupCall({ id: returnBigInt(1), accessHash: returnBigInt(2) });
    const start = new Api.MessageService({ id: 40, peerId: peer, date: 1_700_000_000, action: new Api.MessageActionGroupCall({ call }) });
    const end = new Api.MessageService({ id: 41, peerId: peer, date: 1_700_003_600, action: new Api.MessageActionGroupCall({ call, duration: 3600 }) });
    expect(liveStreamMessages([start, msg(42), end])).toEqual([
      { messageId: '40', at: new Date(1_700_000_000_000).toISOString(), phase: 'started', durationSec: null },
      { messageId: '41', at: new Date(1_700_003_600_000).toISOString(), phase: 'ended', durationSec: 3600 },
    ]);
  });

  it('finds new and removed channel photos and new names among history messages', async () => {
    const { channelChangeMessages, scanMessages } = await import('@/server/history');
    const photo = new Api.MessageService({ id: 50, peerId: peer, date: 1_700_000_000, action: new Api.MessageActionChatEditPhoto({ photo: new Api.PhotoEmpty({ id: returnBigInt(1) }) }) });
    const title = new Api.MessageService({ id: 51, peerId: peer, date: 1_700_000_060, action: new Api.MessageActionChatEditTitle({ title: 'Field Notes' }) });
    const removed = new Api.MessageService({ id: 52, peerId: peer, date: 1_700_000_120, action: new Api.MessageActionChatDeletePhoto() });
    const expected = [
      { messageId: '50', at: new Date(1_700_000_000_000).toISOString(), kind: 'photo', title: null },
      { messageId: '51', at: new Date(1_700_000_060_000).toISOString(), kind: 'renamed', title: 'Field Notes' },
      { messageId: '52', at: new Date(1_700_000_120_000).toISOString(), kind: 'photo_removed', title: null },
    ];
    expect(channelChangeMessages([photo, msg(49), title, removed])).toEqual(expected);
    const scan = await scanMessages(async (from) => (from === 1 ? [photo, title, removed] : []), 0, () => {}, 0);
    expect(scan.changes).toEqual(expected);
  });

  it('uses the limits an admin set, and 0 turns a wait off', async () => {
    const { historyNextAllowedAt, historyLimits, setHistoryLimits, DEFAULT_HISTORY_LIMITS } = await import('@/server/history');
    const now = Date.parse('2026-12-01T12:00:00Z');
    const done = { state: 'done' as const, found: 1, added: 1, scannedTo: 100, at: new Date(now - 10 * 60_000).toISOString() };
    setHistoryLimits({ cooldownMinutes: 15, retryMinutes: 0, dailyPerUser: 0 });
    expect(historyLimits()).toEqual({ cooldownMinutes: 15, retryMinutes: 0, dailyPerUser: 0 });
    expect(historyNextAllowedAt(done, now)).toBe('2026-12-01T12:05:00.000Z');
    expect(historyNextAllowedAt({ ...done, state: 'error' }, now)).toBeNull();
    setHistoryLimits({ cooldownMinutes: 0, retryMinutes: 0, dailyPerUser: 0 });
    expect(historyNextAllowedAt(done, now)).toBeNull();
    setHistoryLimits(null);
    expect(historyLimits()).toEqual(DEFAULT_HISTORY_LIMITS);
  });

  it('lets a channel be fetched again an hour after a fetch, or 5 minutes after a failure', async () => {
    const { historyNextAllowedAt } = await import('@/server/history');
    const now = Date.parse('2026-12-01T12:00:00Z');
    const at = (mins: number) => new Date(now - mins * 60_000).toISOString();
    expect(historyNextAllowedAt(null, now)).toBeNull();
    expect(historyNextAllowedAt({ state: 'done', found: 1, added: 1, scannedTo: 100, at: at(30) }, now)).toBe('2026-12-01T12:30:00.000Z');
    expect(historyNextAllowedAt({ state: 'done', found: 1, added: 1, scannedTo: 100, at: at(61) }, now)).toBeNull();
    expect(historyNextAllowedAt({ state: 'error', found: 0, added: 0, scannedTo: 0, at: at(2) }, now)).toBe('2026-12-01T12:03:00.000Z');
  });

  it('refreshes views, forwards and reactions for known posts in batches of 100', async () => {
    const { collectMetrics } = await import('@/server/history');
    const ids = Array.from({ length: 230 }, (_, i) => i + 1);
    const batches: number[][] = [];
    const getBatch = async (batch: number[]) => {
      batches.push(batch);
      // 7 was deleted; 8 has no counters at all.
      return batch.map((id) => (id === 7 ? new Api.MessageEmpty({ id }) : id === 8 ? msg(8) : msg(id, { views: id * 10, forwards: id })));
    };
    const metrics = await collectMetrics(ids, getBatch, 0);
    expect(batches.map((b) => [b[0], b.length])).toEqual([
      [1, 100],
      [101, 100],
      [201, 30],
    ]);
    expect(metrics.get('230')).toMatchObject({ views: { value: 2300 }, forwards: { value: 230 } });
    expect(metrics.has('7')).toBe(false);
    expect(metrics.has('8')).toBe(false);
    expect(metrics.size).toBe(228);
  });

  it('merges refreshed counters into a stored post without losing other metrics', async () => {
    const repo = await import('@/server/repo');
    const { metricsFromMessages } = await import('@/server/history');
    const ch = repo.upsertChannel({ platform: 'telegram', externalId: '-100777', title: 'Field Notes', handle: null, status: 'active', statusDetail: null, source: 'live' });
    repo.upsertPost(ch.id, { externalId: '5', publishedAt: '2026-11-01T10:00:00Z', editedAt: null, kind: 'text', textPreview: 'hi', url: null, metrics: { reactions: { value: 3, breakdown: [], observedAt: 'x' } } }, 'live');
    expect(repo.listPostMessageIds(ch.id)).toEqual([5]);
    expect(repo.listPostMessageIds(ch.id, '2026-11-02T00:00:00Z')).toEqual([]);
    const m = metricsFromMessages([msg(5, { views: 900, forwards: 4 })]).get('5')!;
    repo.mergePostMetrics(ch.id, '5', m);
    const row = (await import('@/server/db')).getDb().prepare('SELECT metrics_json FROM posts WHERE channel_id = ?').get(ch.id) as { metrics_json: string };
    expect(JSON.parse(row.metrics_json)).toMatchObject({ reactions: { value: 3 }, views: { value: 900 }, forwards: { value: 4 } });
  });
});
