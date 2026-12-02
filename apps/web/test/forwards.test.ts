import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { activityOverview } from '@emberly/core';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-fwd-'));

describe('forwarded posts', () => {
  it('stores where a post came from and links to the source when it is on Tally', async () => {
    const repo = await import('@/server/repo');
    const { withForwardLinks } = await import('@/server/forwards');
    const u = repo.createUser({ email: 'a@example.com', name: 'Ada', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const mine = repo.upsertChannel({ platform: 'telegram', externalId: '-1001', title: 'Field Notes', handle: 'fieldnotes', status: 'active', statusDetail: null, source: 'live', userId: u.id })!;
    repo.upsertChannel({ platform: 'telegram', externalId: '-1002', title: 'Morning Pages', handle: 'morningpages', status: 'active', statusDetail: null, source: 'live', userId: u.id });

    const base = { publishedAt: '2026-11-30T10:00:00Z', kind: 'text' as const, textPreview: 'x', url: null };
    repo.upsertPost(mine.id, { ...base, externalId: '1' }, 'live');
    repo.upsertPost(mine.id, { ...base, externalId: '2', forwardedFrom: { kind: 'channel', title: 'Morning Pages', username: 'morningpages', externalId: '-1002', messageId: '9' } }, 'live');
    repo.upsertPost(mine.id, { ...base, externalId: '3', forwardedFrom: { kind: 'channel', title: 'Elsewhere', username: 'elsewhere', externalId: '-1003', messageId: '5' } }, 'live');
    // A later update without forward info (e.g. an edit) keeps what we knew.
    repo.upsertPost(mine.id, { ...base, externalId: '2', textPreview: 'edited' }, 'live');

    const posts = withForwardLinks(repo.listPostsForChannel(mine.id));
    expect(posts.map((p) => p.forwardedFrom?.title ?? null)).toEqual([null, 'Morning Pages', 'Elsewhere']);
    expect(posts[1]!.forwardedFrom!.appPath).toBe('/c/morningpages'); // tracked on Tally
    expect(posts[2]!.forwardedFrom!.appPath).toBeUndefined(); // not on Tally: the UI links to t.me

    expect(activityOverview(posts)).toEqual({ total: 3, written: 1, media: 0, polls: 0, live: 0, forwards: 2 });
  });

  it('counts each post once in the activity overview', () => {
    const fwd = { kind: 'channel' as const, title: 'x', username: null, externalId: null, messageId: null };
    expect(
      activityOverview([
        { kind: 'text', forwardedFrom: null },
        { kind: 'photo', forwardedFrom: null },
        { kind: 'video', forwardedFrom: null },
        { kind: 'poll', forwardedFrom: null },
        { kind: 'photo', forwardedFrom: fwd }, // a forwarded photo counts as a forward only
      ]),
    ).toEqual({ total: 5, written: 1, media: 2, polls: 1, live: 0, forwards: 1 });
    // Live streams count with polls.
    expect(activityOverview([{ kind: 'poll', forwardedFrom: null }], 4)).toEqual({ total: 5, written: 0, media: 0, polls: 5, live: 4, forwards: 0 });
  });
});
