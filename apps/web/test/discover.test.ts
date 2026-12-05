import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-discover-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('Discover: channels and people to suggest', () => {
  it('suggests channels to star and people to follow, with why, 5 at most', async () => {
    const repo = await import('@/server/repo');
    const { loadFeed } = await import('@/server/feed');
    let n = 0;
    const make = (name: string) => repo.createUser({ email: `d${++n}@example.com`, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const ch = (userId: string, title: string) => repo.upsertChannel({ platform: 'telegram', externalId: `-10099${++n}`, title, handle: null, status: 'active', statusDetail: null, source: 'live', userId })!;
    const now = new Date();
    const at = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();

    const me = make('Me');
    const ada = make('Ada');
    const fan = make('Fan');
    const friendOfAda = make('Zed');
    const loud = make('Loud');
    const mine = ch(me.id, 'Mine');
    const adas = ch(ada.id, 'Ada Channel');
    const zeds = ch(friendOfAda.id, 'Zed Channel');
    const louds = ch(loud.id, 'Loud Channel');
    repo.follow(me.id, ada.id);
    repo.follow(ada.id, friendOfAda.id);
    repo.follow(fan.id, me.id);
    repo.starChannel(ada.id, zeds.id);
    repo.upsertPost(louds.id, { externalId: '1', publishedAt: at(2), kind: 'text', textPreview: 'hi', url: null, metrics: { reactions: { value: 80, observedAt: at(0) } } }, 'live');
    // Lots of quiet channels: at most 5 are suggested.
    for (let i = 0; i < 8; i++) ch(make(`Quiet ${i}`).id, `Quiet ${i}`);

    const feed = loadFeed(me, now);
    const channels = new Map(feed.discover.map((c) => [c.title, c.reason]));
    expect(feed.discover.length).toBeLessThanOrEqual(5);
    expect(channels.get('Zed Channel')).toBe('Starred by Ada');
    expect(channels.get('Loud Channel')).toBe('80 reactions this week');
    expect(channels.has('Mine')).toBe(false); // yours
    expect(channels.has('Ada Channel')).toBe(false); // you follow Ada already
    expect(feed.discover.slice(0, 2).map((c) => c.title).sort()).toEqual(['Loud Channel', 'Zed Channel']);

    const people = new Map(feed.people.map((p) => [p.name, p.reason]));
    expect(feed.people.length).toBeLessThanOrEqual(5);
    expect(people.get('Fan')).toBe('Follows you');
    expect(people.get('Zed')).toBe('Followed by Ada');
    expect(people.has('Ada')).toBe(false); // already followed
    expect(people.has('Me')).toBe(false);
    expect(people.has('Tally')).toBe(false);

    // Starring a channel takes it off the list.
    repo.starChannel(me.id, louds.id);
    expect(loadFeed(me, now).discover.map((c) => c.title)).not.toContain('Loud Channel');
    void adas;
    void mine;
  });
});
