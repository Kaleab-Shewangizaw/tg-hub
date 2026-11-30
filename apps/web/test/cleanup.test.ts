import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-cleanup-'));

describe('daily cleanup', () => {
  it('removes expired sessions and counters, keeps live ones, and runs at most once a day', async () => {
    const { getDb } = await import('@/server/db');
    const { runCleanupIfDue } = await import('@/server/cleanup');
    const repo = await import('@/server/repo');
    const user = repo.createUser({ email: 'a@example.com', name: 'A', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const now = new Date('2026-12-01T00:00:00Z');
    repo.insertSession('old', user.id, 'web', new Date('2026-11-01T00:00:00Z'));
    repo.insertSession('live', user.id, 'web', new Date('2026-12-30T00:00:00Z'));
    repo.hitRateLimit('signin-ip:1.2.3.4', 60_000, Date.parse('2026-11-30T00:00:00Z'));
    getDb().prepare('INSERT INTO processed_updates VALUES (?, ?, ?)').run('telegram', '1', '2026-11-01T00:00:00Z');
    getDb().prepare('INSERT INTO processed_updates VALUES (?, ?, ?)').run('telegram', '2', '2026-11-30T12:00:00Z');

    expect(runCleanupIfDue(now)).toMatchObject({ sessions: 1, rateLimits: 1, processedUpdates: 1 });
    const left = getDb().prepare('SELECT token_hash FROM sessions').all() as { token_hash: string }[];
    expect(left.map((r) => r.token_hash)).toEqual(['live']);
    expect(runCleanupIfDue(new Date('2026-12-01T06:00:00Z'))).toBeNull();
    expect(runCleanupIfDue(new Date('2026-12-02T01:00:00Z'))).not.toBeNull();
  });
});
