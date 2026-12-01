import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-contrib-'));

describe('channel contributors', () => {
  it('lists Tally members who are Telegram admins of the channel, and lets them edit', async () => {
    const repo = await import('@/server/repo');
    const { canEditChannel, loadChannelPage } = await import('@/server/channelPage');
    const make = (email: string, name: string, tg: string | null) => {
      const u = repo.createUser({ email, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      if (tg) repo.linkTelegramAccount(u.id, { id: tg, name: name, username: null });
      return repo.getUser(u.id)!;
    };
    const owner = make('owner@example.com', 'Owner', '100');
    const editor = make('editor@example.com', 'Editor', '200');
    const shy = make('shy@example.com', 'Shy', '300');
    repo.updateProfile(shy.id, { name: 'Shy', handle: shy.handle, bio: null, profilePublic: false, website: null, socials: [] });
    const stranger = make('stranger@example.com', 'Stranger', '400');

    const channel = repo.upsertChannel({ platform: 'telegram', externalId: '-1001', title: 'Field Notes', handle: 'fieldnotes', status: 'active', statusDetail: null, source: 'simulated', userId: owner.id })!;
    // Owner, two linked admins (one with a private profile), and one admin who isn't on Tally.
    repo.replaceChannelAdmins(channel.id, [
      { telegramUserId: '100', role: 'creator' },
      { telegramUserId: '200', role: 'administrator' },
      { telegramUserId: '300', role: 'administrator' },
      { telegramUserId: '999', role: 'administrator' },
    ]);

    const page = loadChannelPage('fieldnotes', null)!;
    expect(page.owner.id).toBe(owner.id);
    // Tally's own account is listed last, as the bot that tracks the channel.
    expect(page.contributors.map((c) => c.name)).toEqual(['Editor', 'Tally']);
    expect(page.otherAdmins).toBe(2); // the private profile and the non-member, without names

    expect(canEditChannel(channel, owner)).toBe(true);
    expect(canEditChannel(channel, editor)).toBe(true);
    expect(canEditChannel(channel, stranger)).toBe(false);
    expect(canEditChannel(channel, { ...editor, suspendedAt: '2026-01-01T00:00:00Z' })).toBe(false);

    // Removed as an admin on Telegram: no longer a contributor or editor.
    repo.replaceChannelAdmins(channel.id, [{ telegramUserId: '100', role: 'creator' }]);
    expect(loadChannelPage('fieldnotes', null)!.contributors.map((c) => c.name)).toEqual(['Tally']);
    expect(canEditChannel(channel, editor)).toBe(false);
  });
});
