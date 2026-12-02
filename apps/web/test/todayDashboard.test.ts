import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { buildDashboard, generateDemoData } from '@emberly/core';
import { describe, expect, it } from 'vitest';
import { CenterDashboard, OverviewCard, ProgressCard } from '@/components/TodayDashboard';

const now = '2026-10-29T16:00:00Z';
const demo = generateDemoData(now, 'UTC');
const model = buildDashboard({ posts: demo.posts, channels: [demo.channel], schedule: demo.schedule, now });

describe('dashboard pieces', () => {
  it('left: the goal ring, streak and this week as seven squares', () => {
    const html = renderToString(createElement(ProgressCard, { model, telegramUrl: 'https://t.me/demo', channelTitle: 'Demo' }));
    expect(html).toContain(`aria-label="${model.progress.posted} of ${model.progress.target} posts"`);
    expect(html).toContain('streak');
    expect((html.match(/class="week-day[ "]/g) ?? []).length).toBe(7);
    expect(html).toContain('href="https://t.me/demo"');
  });

  it('center: the year of activity, then one line per channel opening its page', () => {
    const channels = [
      { id: 'c1', title: 'Quiet', handle: null, photoUrl: null, posts: 1, lastPostAt: '2026-10-20T10:00:00Z' },
      { id: 'c2', title: 'Busy', handle: 'busy', photoUrl: null, posts: 12, lastPostAt: '2026-10-29T10:00:00Z' },
    ];
    const html = renderToString(createElement(CenterDashboard, { model, basePath: '/dashboard', channels }));
    expect(html).toContain('Activity');
    expect(html).not.toContain('Activity overview');
    expect(html).toContain('href="/c/busy"');
    expect(html).toContain('href="/c/c1"');
    expect(html.indexOf('Busy')).toBeLessThan(html.indexOf('Quiet'));
    expect(html.replace(/<!-- -->/g, "")).toMatch(/12 posts/);
  });

  it('right: the activity overview chart on its own', () => {
    const html = renderToString(createElement(OverviewCard, { model }));
    expect(html).toContain('Activity overview');
  });
});
