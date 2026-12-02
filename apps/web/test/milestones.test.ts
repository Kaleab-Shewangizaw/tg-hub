import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { buildDashboard, generateDemoData } from '@emberly/core';
import { describe, expect, it } from 'vitest';
import { ActivityGrid } from '@/components/ActivityGrid';
import { buildMilestones } from '@/server/milestones';

describe('grid milestones', () => {
  it('puts joined, connected and created on their local days', () => {
    const m = buildMilestones({
      timeZone: 'Africa/Addis_Ababa', // UTC+3
      joinedAt: '2026-11-30T22:30:00Z', // Dec 1 locally
      channels: [{ id: 'c1', connectedAt: '2026-12-01T08:00:00Z', telegramCreatedAt: '2022-08-14T10:00:00Z' }],
    });
    expect(m['2026-12-01']).toEqual([
      { kind: 'joined', channelId: null },
      { kind: 'connected', channelId: 'c1' },
    ]);
    expect(m['2022-08-14']).toEqual([{ kind: 'created', channelId: 'c1' }]);
  });

  it('shows a day as posts per channel plus its milestones, not a list of posts', () => {
    const now = '2026-10-29T16:00:00Z';
    const demo = generateDemoData(now, 'UTC');
    const model = buildDashboard({ posts: demo.posts, channels: [demo.channel], schedule: demo.schedule, now });
    const channelId = demo.posts[0]!.channelId;
    const html = renderToString(
      createElement(ActivityGrid, {
        grid: model.grid,
        dayPosts: { [model.today]: [{ ...demo.posts[0]!, channelId } as never, { ...demo.posts[1]!, channelId } as never] },
        weekGoals: null,
        today: model.today,
        channels: [{ id: channelId, title: 'Field Notes', handle: 'fieldnotes', photoUrl: null }],
        milestones: { [model.today]: [{ kind: 'connected', channelId }] },
      }),
    ).replace(/<!-- -->/g, '');
    expect(html).toContain('2 posts');
    expect(html).toContain('href="/c/fieldnotes"');
    expect(html).toContain('Connected');
    expect(html).toContain('ms-art is-connected');
    expect(html).toContain('data-milestone');
    expect(html).not.toContain('day-post"');
  });
});

describe('live streams', () => {
  it('pairs a start with its end, fills in a start it never saw, and records each message once', async () => {
    const { mkdtempSync } = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-live-'));
    const repo = await import('@/server/repo');
    const u = repo.createUser({ email: 'live@example.com', name: 'Live', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const c = repo.upsertChannel({ platform: 'telegram', externalId: '-1003131', title: 'Live Ch', handle: null, status: 'active', statusDetail: null, source: 'live', userId: u.id })!;
    repo.recordLiveStream(c.id, { messageId: '10', at: '2026-11-01T18:00:00.000Z', phase: 'started', durationSec: null });
    repo.recordLiveStream(c.id, { messageId: '11', at: '2026-11-01T18:45:00.000Z', phase: 'ended', durationSec: 2700 });
    repo.recordLiveStream(c.id, { messageId: '11', at: '2026-11-01T18:45:00.000Z', phase: 'ended', durationSec: 2700 });
    repo.recordLiveStream(c.id, { messageId: '30', at: '2026-11-05T21:00:00.000Z', phase: 'ended', durationSec: 3600 });
    expect(repo.listLiveStreams([c.id])).toEqual([
      { channelId: c.id, startedAt: '2026-11-01T18:00:00.000Z', endedAt: '2026-11-01T18:45:00.000Z', durationSec: 2700 },
      { channelId: c.id, startedAt: '2026-11-05T20:00:00.000Z', endedAt: '2026-11-05T21:00:00.000Z', durationSec: 3600 },
    ]);
    const m = buildMilestones({ timeZone: 'UTC', channels: [], liveStreams: repo.listLiveStreams([c.id]) });
    expect(m['2026-11-01']).toEqual([{ kind: 'live', channelId: c.id, durationSec: 2700 }]);
  });

  it('shows a live day with its length and the on-air scene', () => {
    const now = '2026-10-29T16:00:00Z';
    const demo = generateDemoData(now, 'UTC');
    const model = buildDashboard({ posts: demo.posts, channels: [demo.channel], schedule: demo.schedule, now });
    const html = renderToString(
      createElement(ActivityGrid, {
        grid: model.grid,
        dayPosts: {},
        weekGoals: null,
        today: model.today,
        channels: [{ id: 'c', title: 'Field Notes', handle: null, photoUrl: null }],
        milestones: { [model.today]: [{ kind: 'live', channelId: 'c', durationSec: 2700 }] },
      }),
    ).replace(/<!-- -->/g, '');
    expect(html).toContain('Went live on ');
    expect(html).toContain('for 45 min');
    expect(html).toContain('ms-art is-live');
  });
});
