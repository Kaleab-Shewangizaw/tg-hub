import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-og-'));
// Outside a request, `connection()` throws; the image routes only use it to opt out of prerendering.
vi.mock('next/server', async (orig) => ({ ...(await orig<object>()), connection: async () => {} }));

const png = async (res: Response) => {
  const buf = Buffer.from(await res.arrayBuffer());
  return { type: res.headers.get('content-type'), signature: buf.subarray(1, 4).toString('latin1'), size: buf.length };
};

describe('link preview images', () => {
  it('draws a profile card, and a plain card for profiles that are missing or private', async () => {
    const repo = await import('@/server/repo');
    const { default: image } = await import('@/app/(public)/u/[handle]/opengraph-image');
    const user = repo.createUser({ email: 'og@example.com', name: 'Field Notes', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    repo.updateProfile(user.id, { name: 'Field Notes', handle: 'fieldnotes', bio: 'Recordings from the city.', profilePublic: true, website: null, socials: [] });

    const card = await png(await image({ params: Promise.resolve({ handle: 'fieldnotes' }) }));
    expect(card).toMatchObject({ type: 'image/png', signature: 'PNG' });
    const plain = await png(await image({ params: Promise.resolve({ handle: 'nobody-here' }) }));
    expect(plain.signature).toBe('PNG');
    expect(card.size).toBeGreaterThan(plain.size);
  }, 30_000);

  it('draws a channel card', async () => {
    const repo = await import('@/server/repo');
    const { default: image } = await import('@/app/(public)/c/[ref]/opengraph-image');
    const owner = repo.getUserByHandle('fieldnotes')!;
    repo.upsertChannel({ platform: 'telegram', externalId: '-100123', title: 'Field Notes', handle: 'field_notes', status: 'active', statusDetail: null, source: 'live', userId: owner.id, memberCount: 1200 });
    const card = await png(await image({ params: Promise.resolve({ ref: 'Field_Notes' }) }));
    expect(card).toMatchObject({ type: 'image/png', signature: 'PNG' });
  }, 30_000);
});
