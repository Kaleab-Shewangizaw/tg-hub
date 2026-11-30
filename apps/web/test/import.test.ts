import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-import-'));

const post = (body: BodyInit, headers: Record<string, string>) =>
  new Request('http://localhost:3000/api/import/telegram', { method: 'POST', body, headers: { host: 'localhost:3000', ...headers }, duplex: 'half' } as RequestInit);

describe('Telegram export import route', () => {
  it('refuses other sites, anonymous uploads and oversized files', async () => {
    const { POST, MAX_EXPORT_BYTES } = await import('@/app/api/import/telegram/route');
    const { signUp } = await import('@/server/accounts');
    const { createSessionToken } = await import('@/server/auth');

    expect((await POST(post('{}', { origin: 'https://evil.example' }))).status).toBe(403);
    expect((await POST(post('{}', { origin: 'http://localhost:3000' }))).status).toBe(401);

    const made = await signUp({ name: 'Ada', email: 'ada@example.com', password: 'correct-horse-battery', timeZone: 'UTC' }, '192.0.2.1');
    if (!made.ok) throw new Error('sign-up failed');
    const { token } = createSessionToken(made.user.id, 'web');
    const auth = { origin: 'http://localhost:3000', cookie: `emberly_session=${token}` };

    // Declared too large: refused before reading.
    expect((await POST(post('{}', { ...auth, 'content-length': String(MAX_EXPORT_BYTES + 1) }))).status).toBe(413);
    // No length header (streamed): cut off once past the cap.
    const big = new ReadableStream({
      start(c) {
        for (let i = 0; i < 21; i++) c.enqueue(new Uint8Array(1024 * 1024));
        c.close();
      },
    });
    expect((await POST(post(big, auth))).status).toBe(413);
    const bad = await POST(post('not json', auth));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: expect.stringContaining('valid JSON') });
  });
});
