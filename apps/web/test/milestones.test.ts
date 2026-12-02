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
    expect(html).toContain('ms-figure is-connected');
    expect(html).toContain('data-milestone');
    expect(html).not.toContain('day-post"');
  });
});
