import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

let viewerId: string | null = null;
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/server/auth', async () => {
  const repo = await import('@/server/repo');
  return { currentUser: async () => (viewerId ? repo.getUser(viewerId) : null) };
});

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-pcard-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('profile and recap cards', () => {
  it('are only for the person themselves, take a colour, and come from the cache the second time', async () => {
    const repo = await import('@/server/repo');
    const { GET } = await import('@/app/(public)/u/[handle]/card/[kind]/route');
    const make = (email: string, handle: string) => {
      const u = repo.createUser({ email, name: handle, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      repo.updateProfile(u.id, { name: handle, handle, bio: null, profilePublic: true, website: null, socials: [] });
      return repo.getUser(u.id)!;
    };
    const owner = make('owner@example.com', 'cardowner');
    const other = make('other@example.com', 'someoneelse');
    const ch = repo.upsertChannel({ platform: 'telegram', externalId: '-1009901', title: 'Notes', handle: 'cardnotes', status: 'active', statusDetail: null, source: 'live', userId: owner.id })!;
    repo.upsertPost(ch.id, { externalId: '1', publishedAt: new Date().toISOString(), kind: 'text', textPreview: 'hi', url: null }, 'live');

    const get = (kind: string, q = '') => GET(new Request(`http://x/u/cardowner/card/${kind}${q}`), { params: Promise.resolve({ handle: 'cardowner', kind }) } as never);

    viewerId = null;
    expect((await get('profile')).status).toBe(404);
    viewerId = other.id;
    expect((await get('profile')).status).toBe(404);
    expect((await get('story')).status).toBe(404);

    viewerId = owner.id;
    let t = Date.now();
    const first = await get('profile', '?color=pink');
    const cold = Date.now() - t;
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('image/png');
    t = Date.now();
    const again = await get('profile', '?color=pink&download=1');
    const warm = Date.now() - t;
    expect(again.headers.get('content-disposition')).toContain('tally-cardowner.png');
    expect((await again.arrayBuffer()).byteLength).toBe((await first.arrayBuffer()).byteLength);
    expect(warm).toBeLessThan(cold);
    // A different colour is a different picture.
    const blue = await (await get('profile', '?color=blue')).arrayBuffer();
    expect(blue.byteLength).not.toBe((await (await get('profile', '?color=pink')).arrayBuffer()).byteLength);
    console.log(`profile card: ${cold}ms cold, ${warm}ms cached`);
  }, 60_000);
});
