import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-account-'));
delete process.env.TELEGRAM_BOT_TOKEN;

let repo: typeof import('@/server/repo');
let channelPage: typeof import('@/server/channelPage');
let profileEdit: typeof import('@/server/profileEdit');
let system: typeof import('@/server/system');

beforeAll(async () => {
  repo = await import('@/server/repo');
  channelPage = await import('@/server/channelPage');
  profileEdit = await import('@/server/profileEdit');
  system = await import('@/server/system');
});

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

describe('the Tally account', () => {
  it('exists from the start, reserves @tally, and can never sign in', () => {
    const tally = repo.getUser(system.TALLY_USER_ID)!;
    expect(tally).toMatchObject({ name: 'Tally', handle: 'tally', profilePublic: true, telegramUserId: null });
    expect(tally.settings.reminders.enabled).toBe(false);
    expect(repo.getUserCredentials(tally.email)).toBeNull();
    // Nobody else may take the handle; the Tally account may keep it.
    const someone = repo.createUser({ email: 'x@example.com', name: 'X', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    expect(profileEdit.saveProfile(someone.id, form({ name: 'X', handle: 'tally' })).fieldErrors?.handle).toMatch(/reserved/);
    expect(profileEdit.saveProfile(system.TALLY_USER_ID, form({ name: 'Tally', handle: 'tally', bio: 'Keeps count.', profilePublic: 'on' })).ok).toBe(true);
    expect(repo.getUser(system.TALLY_USER_ID)!.bio).toBe('Keeps count.');
  });

  it('is a contributor on every claimed channel, and does not count the owner as another admin', () => {
    const owner = repo.createUser({ email: 'o@example.com', name: 'Owner', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const ch = repo.upsertChannel({ platform: 'telegram', externalId: '-100555', title: 'Field Notes', handle: 'fieldnotes', status: 'active', statusDetail: null, source: 'live', userId: owner.id, addedByExternalUser: '42' });
    repo.upsertChannel({ platform: 'telegram', externalId: '-100556', title: 'Unclaimed', handle: null, status: 'active', statusDetail: null, source: 'live' });
    // The owner (Telegram 42, not linked to their Tally account) and one stranger run the channel.
    repo.replaceChannelAdmins(ch.id, [
      { telegramUserId: '42', role: 'creator' },
      { telegramUserId: '77', role: 'administrator' },
    ]);
    repo.markAdminsChecked(ch.id); // Keep the page from asking Telegram.

    expect(repo.listContributedChannels(system.TALLY_USER_ID).map((c) => c.channel.title)).toEqual(['Field Notes']);
    const page = channelPage.loadChannelPage('fieldnotes', null)!;
    expect(page.contributors).toEqual([expect.objectContaining({ id: system.TALLY_USER_ID, role: 'bot' })]);
    expect(page.otherAdmins).toBe(1);
  });
});
