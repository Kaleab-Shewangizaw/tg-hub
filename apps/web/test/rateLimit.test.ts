import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-limits-'));

describe('rate limits', () => {
  it('blocks sign-in floods per address before checking passwords', async () => {
    const { signIn } = await import('@/server/accounts');
    const results = [];
    for (let i = 0; i < 11; i++) results.push(await signIn({ email: `nobody${i}@example.com`, password: 'wrong-password' }, '203.0.113.7'));
    expect(results.slice(0, 10).every((r) => !r.ok && !r.rateLimited)).toBe(true);
    expect(results[10]).toMatchObject({ ok: false, rateLimited: true });
    // Another address is unaffected.
    expect(await signIn({ email: 'nobody@example.com', password: 'wrong-password' }, '198.51.100.1')).not.toHaveProperty('rateLimited');
  });

  it('locks one account after repeated failures from different addresses', async () => {
    const { signUp, signIn } = await import('@/server/accounts');
    const made = await signUp({ name: 'Ada', email: 'ada@example.com', password: 'correct-horse-battery', timeZone: 'UTC' }, '192.0.2.1');
    expect(made.ok).toBe(true);
    for (let i = 0; i < 10; i++) await signIn({ email: 'ada@example.com', password: 'wrong-password' }, `192.0.2.${10 + i}`);
    expect(await signIn({ email: 'ADA@example.com', password: 'correct-horse-battery' }, '192.0.2.99')).toMatchObject({ ok: false, rateLimited: true });
  });

  it('takes the proxy-appended address, not one the client forged', async () => {
    const { clientIp } = await import('@/server/rateLimit');
    expect(clientIp(new Headers({ 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }))).toBe('203.0.113.9');
    expect(clientIp(new Headers())).toBe('unknown');
  });
});
