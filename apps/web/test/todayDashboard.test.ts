import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { buildDashboard, generateDemoData } from '@emberly/core';
import { describe, expect, it } from 'vitest';
import { CenterDashboard, ProgressCard } from '@/components/TodayDashboard';

const capabilities = { metrics: ['reactions', 'views', 'forwards'], historyImport: true } as never;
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

  it('center: the year of activity and recent posts', () => {
    const html = renderToString(createElement(CenterDashboard, { model, capabilities, basePath: '/dashboard' }));
    expect(html).toContain('Activity');
    expect(html).toContain('Recent posts');
  });
});
