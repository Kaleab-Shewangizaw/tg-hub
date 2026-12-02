import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-adminch-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('admin: removing and giving back a channel', () => {
  it('suggests the owner who added the bot, and gives the channel back', async () => {
    const repo = await import('@/server/repo');
    const owner = repo.createUser({ email: 'pod@example.com', name: 'Pod Owner', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    repo.linkTelegramAccount(owner.id, { id: '1081', name: 'Pod Owner', username: null });
    const c = repo.upsertChannel({ platform: 'telegram', externalId: '-1004242', title: 'Pod', handle: 'podcc', status: 'active', statusDetail: null, source: 'live', userId: owner.id, addedByExternalUser: '1081' } as never)!;
    repo.releaseChannel(c.id);
    repo.addAdminLog({ adminId: owner.id, adminName: 'Pod Owner', action: 'Released channel', targetId: c.id, targetLabel: 'Pod (@podcc)', detail: `From @${owner.handle}` });

    const row = repo.adminListChannels({ status: 'unclaimed' }).find((r) => r.id === c.id)!;
    expect(row.userId).toBeNull();
    expect(row.suggestedOwnerHandle).toBe(owner.handle);

    expect(repo.assignChannel(c.id, owner.id)).toBe(true);
    expect(repo.getChannel(c.id)!.userId).toBe(owner.id);
    // A channel that has an owner is never taken over this way.
    const other = repo.createUser({ email: 'other@example.com', name: 'Other', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    expect(repo.assignChannel(c.id, other.id)).toBe(false);
    expect(repo.getChannel(c.id)!.userId).toBe(owner.id);
  });
});
