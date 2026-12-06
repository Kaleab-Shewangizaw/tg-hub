import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-engage-'));
delete process.env.TELEGRAM_BOT_TOKEN;

// The actions run as whoever `requireUser` says; `refresh` needs a request, so it's a no-op here.
let viewerId = '';
vi.mock('next/cache', () => ({ refresh: () => {} }));
vi.mock('@/server/auth', async (orig) => ({ ...(await orig<typeof import('@/server/auth')>()), requireUser: async () => (await import('@/server/repo')).getUser(viewerId)! }));

describe('Stars and follows need a linked Telegram account', () => {
  it('asks an email-only account to link Telegram before starring or following; taking them back always works', async () => {
    const repo = await import('@/server/repo');
    const { followAction, starAction } = await import('@/app/actions/social');
    let n = 0;
    const make = (name: string) => repo.createUser({ email: `engage${++n}@example.com`, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const creator = make('Creator');
    const visitor = make('Visitor');
    const channel = repo.upsertChannel({ platform: 'telegram', externalId: '-1008800', title: 'Engage', handle: null, status: 'active', statusDetail: null, source: 'live', userId: creator.id })!;
    const form = (fields: Record<string, string>) => {
      const fd = new FormData();
      for (const [k, v] of Object.entries(fields)) fd.set(k, v);
      return fd;
    };
    const stars = () => repo.channelStars([channel.id], visitor.id);

    viewerId = visitor.id;
    expect(await starAction(form({ channelId: channel.id, intent: 'star' }))).toBe('needs-telegram');
    expect(await followAction(form({ handle: creator.handle, intent: 'follow' }))).toBe('needs-telegram');
    expect(stars().mine.has(channel.id)).toBe(false);
    expect(repo.followedAmong(visitor.id, [creator.id]).size).toBe(0);

    repo.linkTelegramAccount(visitor.id, { id: '777001', name: 'Visitor', username: null });
    expect(await starAction(form({ channelId: channel.id, intent: 'star' }))).toBeUndefined();
    expect(await followAction(form({ handle: creator.handle, intent: 'follow' }))).toBeUndefined();
    expect(stars().mine.has(channel.id)).toBe(true);
    expect(repo.followedAmong(visitor.id, [creator.id]).size).toBe(1);

    // An older star from before linking was required can still be taken back without Telegram.
    const other = make('Other');
    repo.starChannel(other.id, channel.id);
    viewerId = other.id;
    expect(await starAction(form({ channelId: channel.id, intent: 'unstar' }))).toBeUndefined();
    expect(repo.channelStars([channel.id], other.id).mine.has(channel.id)).toBe(false);
  });
});
