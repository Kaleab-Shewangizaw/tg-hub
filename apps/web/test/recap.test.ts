import { buildDashboard, generateDemoData, type Post } from '@emberly/core';
import { describe, expect, it } from 'vitest';
import { buildRecap, hourLabel } from '@/server/recap';

const NOW = '2026-10-29T16:00:00Z';
const { schedule } = generateDemoData(NOW, 'UTC');

let n = 0;
function post(publishedAt: string, reactions: [string, number][] = [], preview: string | null = null): Post {
  const total = reactions.reduce((s, [, c]) => s + c, 0);
  return {
    id: `p${++n}`,
    channelId: 'c1',
    platform: 'telegram',
    externalId: String(n),
    publishedAt,
    kind: 'text',
    textPreview: preview,
    url: null,
    source: 'live',
    metrics: total ? { reactions: { value: total, breakdown: reactions.map(([label, count]) => ({ label, count })), observedAt: publishedAt } } : {},
  } as Post;
}

describe('recap cards', () => {
  const posts = [
    post('2025-12-30T10:00:00Z'), // last year: left out
    post('2026-03-02T20:10:00Z'),
    post('2026-03-03T20:30:00Z', [['🔥', 4]]),
    post('2026-03-04T09:00:00Z'),
    post('2026-03-04T20:45:00Z', [['👍', 9], ['❤', 3]], 'The big one'),
    post('2026-06-10T20:00:00Z', [['❤', 2]]),
  ];
  const d = buildDashboard({ posts, channels: [{ connectedAt: '2025-12-01T00:00:00Z' }], schedule, now: NOW });
  const r = buildRecap(d, 2026);

  it('counts only the year, with its longest run of days and the post people reacted to most', () => {
    expect(r.posts).toBe(5);
    expect(r.activeDays).toBe(4);
    expect(r.longestRun).toBe(3);
    expect(r.reactions).toBe(18);
    expect(r.topPost).toMatchObject({ date: '2026-03-04', reactions: 12, preview: 'The big one' });
    expect(r.topReactions[0]).toEqual({ label: '👍', count: 9 });
    expect(r.busiestMonth).toEqual({ label: 'March', posts: 4 });
    expect(r.peakHour?.hour).toBe(20);
    expect(r.partial).toBe(true);
  });

  it('lays the whole year out in week columns, later days left blank', () => {
    const cells = r.weeks.flat().filter((c) => c.date.startsWith('2026-'));
    expect(cells).toHaveLength(365);
    expect(r.weeks.every((w) => w.length === 7)).toBe(true);
    expect(cells.find((c) => c.date === '2026-03-04')).toMatchObject({ posts: 2, state: 'tracked' });
    expect(cells.find((c) => c.date === '2026-11-15')?.state).toBe('future');
  });

  it('writes hours the way people say them', () => {
    expect([0, 9, 12, 20].map(hourLabel)).toEqual(['12 AM', '9 AM', '12 PM', '8 PM']);
  });
});
