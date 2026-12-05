import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { buildDashboard, generateDemoData } from '@emberly/core';
import { describe, expect, it } from 'vitest';
import { RichText } from '@/components/FollowingFeed';
import { CenterDashboard, ProgressCard } from '@/components/TodayDashboard';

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

  it('center: one line per channel opening its page, then the feed', () => {
    const channels = [
      { id: 'c1', title: 'Quiet', handle: null, photoUrl: null, posts: 1, lastPostAt: '2026-10-20T10:00:00Z' },
      { id: 'c2', title: 'Busy', handle: 'busy', photoUrl: null, posts: 12, lastPostAt: '2026-10-29T10:00:00Z' },
    ];
    const html = renderToString(createElement(CenterDashboard, { channels, feed: createElement('p', null, 'FEED') }));
    expect(html).not.toContain('Activity overview');
    expect(html).toContain('href="/c/busy"');
    expect(html).toContain('href="/c/c1"');
    expect(html.indexOf('Busy')).toBeLessThan(html.indexOf('Quiet'));
    expect(html.indexOf('Quiet')).toBeLessThan(html.indexOf('FEED'));
    expect(html.replace(/<!-- -->/g, "")).toMatch(/12 posts/);
  });

  it('feed text keeps Telegram formatting and only safe links', () => {
    const text = 'Hello bold link world';
    const html = renderToString(
      createElement(RichText, {
        text,
        entities: [
          { kind: 'bold', offset: 6, length: 9 },
          { kind: 'link', offset: 11, length: 4, url: 'https://example.com/' },
        ],
      }),
    );
    expect(html).toContain('<b>bold </b>');
    expect(html).toMatch(/<a href="https:\/\/example.com\/"[^>]*><b>link<\/b><\/a>/);
    expect(html).toContain('world');
  });
});
