import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { buildDashboard, generateDemoData } from '@emberly/core';
import { describe, expect, it } from 'vitest';
import { TodayDashboard } from '@/components/TodayDashboard';

const capabilities = { metrics: ['reactions', 'views', 'forwards'], historyImport: true } as never;

describe('TodayDashboard', () => {
  it('renders today, this week, the year and recent posts beside the feed', () => {
    const now = '2026-10-29T16:00:00Z';
    const demo = generateDemoData(now, 'UTC');
    const model = buildDashboard({ posts: demo.posts, channels: [demo.channel], schedule: demo.schedule, now });
    const html = renderToString(
      createElement(TodayDashboard, { model, capabilities, basePath: '/dashboard', telegramUrl: 'https://t.me/demo', channelTitle: 'Demo', feed: createElement('section', { id: 'feed' }, 'feed') }),
    );
    expect(html).toContain('today-card');
    expect(html).toContain('This week');
    expect((html.match(/class="week-day[ "]/g) ?? []).length).toBe(7);
    expect(html).toContain('Activity');
    expect(html).toContain('id="feed"');
    expect(html).toContain(`aria-label="${model.progress.posted} of ${model.progress.target} posts"`);
    expect(html).toContain('href="https://t.me/demo"');
  });
});
