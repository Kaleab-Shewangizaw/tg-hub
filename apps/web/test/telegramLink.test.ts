import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-tglink-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('linking Telegram is one-time', () => {
  it('never moves a Telegram account between Tally accounts, or swaps one for another', async () => {
    const repo = await import('@/server/repo');
    const make = (email: string) => repo.createUser({ email, name: email, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const first = make('first@example.com');
    const second = make('second@example.com');

    expect(repo.linkTelegramAccount(first.id, { id: '42', name: 'Ada', username: 'ada' })).toBe('linked');
    // The same Telegram account can't be taken over by another Tally account…
    expect(repo.linkTelegramAccount(second.id, { id: '42', name: 'Ada', username: 'ada' })).toBe('taken');
    expect(repo.getUser(first.id)).toMatchObject({ telegramUserId: '42', telegramName: 'Ada', telegramUsername: 'ada' });
    expect(repo.getUser(second.id)!.telegramUserId).toBeNull();
    // …and a linked account can't switch to a different Telegram account.
    expect(repo.linkTelegramAccount(first.id, { id: '43', name: 'Bo', username: null })).toBe('already-linked');
    // Linking the same one again only refreshes the name and @username.
    expect(repo.linkTelegramAccount(first.id, { id: '42', name: 'Ada L.', username: 'ada_l' })).toBe('linked');
    expect(repo.getUser(first.id)).toMatchObject({ telegramUserId: '42', telegramName: 'Ada L.', telegramUsername: 'ada_l' });
    // Signing in with that Telegram account finds the existing account instead of making a new one.
    expect(repo.getUserByTelegramId('42')!.id).toBe(first.id);
  });

  it('moves an @username to whoever has it now, so an old owner never keeps it', async () => {
    const repo = await import('@/server/repo');
    const make = (email: string) => repo.createUser({ email, name: email, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const old = make('old-owner@example.com');
    repo.linkTelegramAccount(old.id, { id: '600', name: 'Old', username: 'fieldnotes' });
    // They changed it on Telegram and someone else took it, then linked that account.
    const fresh = make('new-owner@example.com');
    repo.linkTelegramAccount(fresh.id, { id: '601', name: 'New', username: 'FieldNotes' });
    expect(repo.getUser(old.id)!.telegramUsername).toBeFalsy();
    expect(repo.getUserByTelegramUsername('fieldnotes')!.id).toBe(fresh.id);
    // The same when it shows up on a refresh, or on a new Telegram sign-up.
    repo.setTelegramIdentity(old.id, 'Old', 'fieldnotes');
    expect(repo.getUserByTelegramUsername('fieldnotes')!.id).toBe(old.id);
    expect(repo.getUser(fresh.id)!.telegramUsername).toBeFalsy();
    const signedUp = repo.createTelegramUser({ telegramUserId: '602', name: 'Third', username: 'fieldnotes', handleSeed: 'third', settings: repo.defaultSettings('UTC') });
    expect(repo.getUserByTelegramUsername('fieldnotes')!.id).toBe(signedUp.id);
    expect(repo.getUser(old.id)!.telegramUsername).toBeFalsy();
  });

  it('refuses the bot link for a Telegram account that is already taken, and says why', async () => {
    const repo = await import('@/server/repo');
    const { randomToken, sha256 } = await import('@/server/auth');
    const { applyInboundEvents } = await import('@/server/ingest');
    const owner = repo.createUser({ email: 'owner@example.com', name: 'Owner', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const other = repo.createUser({ email: 'other@example.com', name: 'Other', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    repo.linkTelegramAccount(owner.id, { id: '500', name: 'Owner', username: null });

    const token = randomToken(24);
    repo.insertLinkToken(sha256(token), other.id, 'telegram', new Date(Date.now() + 60_000));
    const result = applyInboundEvents('telegram', [{ type: 'account_link_requested', externalUserId: '500', displayName: 'Owner', username: null, linkToken: token }], 'live');
    expect(result.linkedUserIds).toEqual([]);
    expect(result.replies[0]!.message.text).toMatch(/already linked/);
    expect(repo.getUser(other.id)!.telegramUserId).toBeNull();
    expect(repo.getUser(owner.id)!.telegramUserId).toBe('500');
  });
});
