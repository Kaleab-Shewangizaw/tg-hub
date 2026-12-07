import { describe, expect, it } from 'vitest';
import { rankForYou, spread, type Candidate } from '@/server/forYou';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
let n = 0;
const post = (o: Partial<Candidate> & { hours: number }): Candidate => ({
  id: `p${++n}`,
  channelId: 'a',
  publishedAt: hoursAgo(o.hours),
  reactions: 0,
  forwards: 0,
  likes: 0,
  saves: 0,
  friendLikes: 0,
  yours: false,
  suggested: false,
  seen: false,
  ...o,
});

describe('For you ranking', () => {
  it('leads with unseen posts from the last 3 days, then 7, then 30; seen and older ones come after "caught up"', () => {
    const list = [
      post({ id: 'old', hours: 24 * 60, suggested: true, reactions: 999 }),
      post({ id: 'seen', hours: 1, seen: true, reactions: 500 }),
      post({ id: 'd20', hours: 24 * 20, reactions: 300 }),
      post({ id: 'd5', hours: 24 * 5, reactions: 100 }),
      post({ id: 'h2', hours: 2 }),
    ];
    const ranked = rankForYou(list, 1, NOW);
    expect(ranked.map((r) => r.item.id).slice(0, 3)).toEqual(['h2', 'd5', 'd20']);
    expect(ranked.filter((r) => r.stale).map((r) => r.item.id).sort()).toEqual(['old', 'seen']);
    expect(ranked.findIndex((r) => r.stale)).toBe(3);
  });

  it('mixes in about 3 suggestions for every 10 posts', () => {
    const list = [
      ...Array.from({ length: 14 }, (_, i) => post({ hours: i + 1, channelId: `f${i}` })),
      ...Array.from({ length: 14 }, (_, i) => post({ hours: i + 1, channelId: `s${i}`, suggested: true })),
    ];
    const first10 = rankForYou(list, 7, NOW).slice(0, 10);
    expect(first10.filter((r) => r.item.suggested)).toHaveLength(3);
    expect(first10[3]!.item.suggested).toBe(true);
    // When the posts you follow run out, suggestions fill in.
    expect(rankForYou(list, 7, NOW).slice(20).every((r) => r.item.suggested)).toBe(true);
  });

  it('weighs reactions against what the channel usually gets, so a small channel can lead', () => {
    const big = Array.from({ length: 5 }, (_, i) => post({ hours: 3, channelId: 'big', reactions: 400 + i }));
    // 60 against a usual of about 10 beats 400 against a usual of 400, whatever the visit's shuffle (±15%).
    const small = [post({ id: 'star', hours: 3, channelId: 'small', reactions: 60 }), ...Array.from({ length: 5 }, () => post({ hours: 3, channelId: 'small' }))];
    for (const seed of [1, 2, 3, 4, 5, 6]) expect(rankForYou([...big, ...small], seed, NOW)[0]!.item.id).toBe('star');
  });

  it('lifts posts liked and saved on Tally, and most of all those liked by people you follow', () => {
    const base = { hours: 4, reactions: 10 };
    const list = [
      post({ ...base, id: 'plain', channelId: 'p' }),
      post({ ...base, id: 'liked', channelId: 'l', likes: 3 }),
      post({ ...base, id: 'saved', channelId: 's', saves: 3 }),
      post({ ...base, id: 'friends', channelId: 'f', likes: 2, friendLikes: 2 }),
    ];
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const ids = rankForYou(list, seed, NOW).map((r) => r.item.id);
      expect(ids[0]).toBe('friends');
      expect(ids.at(-1)).toBe('plain');
    }
  });

  it('gives a suggestion people you follow liked nearly the weight of a post you follow', () => {
    const list = [
      post({ id: 'followed', hours: 4, channelId: 'a', reactions: 5 }),
      post({ id: 'friend-pick', hours: 4, channelId: 'b', reactions: 5, suggested: true, likes: 1, friendLikes: 1 }),
      ...Array.from({ length: 6 }, (_, i) => post({ hours: 4, channelId: `s${i}`, reactions: 5, suggested: true })),
    ];
    // The suggestions' place comes 4th; the one a friend liked takes it, ahead of the rest.
    const ids = rankForYou(list, 3, NOW).map((r) => r.item.id);
    expect(ids.indexOf('friend-pick')).toBeLessThan(ids.findIndex((id) => id.startsWith('p')));
  });

  it('shuffles posts of similar weight between visits, the same way within one', () => {
    const list = Array.from({ length: 12 }, (_, i) => post({ hours: 5, channelId: `c${i}` }));
    const order = (seed: number) => rankForYou(list, seed, NOW).map((r) => r.item.id).join();
    expect(order(1)).toBe(order(1));
    expect(new Set([1, 2, 3, 4, 5].map(order)).size).toBeGreaterThan(1);
  });

  it('never puts three posts of one channel in a row while another could go between', () => {
    const list = [...'aaaaab'].map((channelId) => ({ channelId }));
    expect(spread(list).map((x) => x.channelId).join('')).toBe('aabaaa');
  });
});
