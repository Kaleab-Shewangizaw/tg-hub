import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-reset-'));

// A live bot whose messages are recorded instead of sent.
const sent: { to: string; text: string }[] = [];
vi.mock('@/server/platforms', () => ({
  telegramProvider: () => ({
    sendReminder: async (m: { recipientExternalUserId: string; text: string }) => {
      sent.push({ to: m.recipientExternalUserId, text: m.text });
      return { ok: true, retryable: false };
    },
  }),
}));
vi.mock('@/server/botSettings', async (orig) => ({ ...(await orig<typeof import('@/server/botSettings')>()), telegramMode: () => 'live' }));

const lastCode = () => sent.at(-1)!.text.match(/<code>(\d{6})<\/code>/)![1]!;

describe('password reset through the Telegram bot', () => {
  it('sends a code to the linked Telegram account and sets the new password once', async () => {
    const repo = await import('@/server/repo');
    const { hashPassword, verifyPassword, createSessionToken } = await import('@/server/auth');
    const { requestPasswordReset, resetPassword } = await import('@/server/passwordReset');

    const u = repo.createUser({ email: 'ada@example.com', name: 'Ada', passwordHash: await hashPassword('old password 123'), settings: repo.defaultSettings('UTC') })!;
    repo.linkTelegramAccount(u.id, { id: '42', name: 'Ada', username: null });
    createSessionToken(u.id, 'web');

    expect(await requestPasswordReset('ada@example.com', '1.1.1.1')).toEqual({ ok: true });
    expect(sent.at(-1)!.to).toBe('42');
    const code = lastCode();

    // Too short a password, then a wrong code: nothing changes.
    expect(await resetPassword({ identifier: 'ada@example.com', code, password: 'short' }, '1.1.1.1')).toMatchObject({ ok: false, field: 'password' });
    const wrong = code === '000000' ? '111111' : '000000';
    expect(await resetPassword({ identifier: 'ada@example.com', code: wrong, password: 'a brand new password' }, '1.1.1.1')).toMatchObject({ ok: false, field: 'code' });

    expect(await resetPassword({ identifier: 'ada@example.com', code, password: 'a brand new password' }, '1.1.1.1')).toEqual({ ok: true, userId: u.id });
    const creds = repo.getUserCredentials('ada@example.com')!;
    expect(await verifyPassword('a brand new password', creds.passwordHash)).toBe(true);
    expect(repo.listUserSessions(u.id)).toEqual([]); // signed out everywhere

    // The code is used up.
    expect(await resetPassword({ identifier: 'ada@example.com', code, password: 'another password 1' }, '1.1.1.1')).toMatchObject({ ok: false });
  });

  it('gives the same answer for unknown or unlinked emails, and sends nothing', async () => {
    const repo = await import('@/server/repo');
    const { requestPasswordReset } = await import('@/server/passwordReset');
    repo.createUser({ email: 'grace@example.com', name: 'Grace', passwordHash: 'x', settings: repo.defaultSettings('UTC') });
    const before = sent.length;
    expect(await requestPasswordReset('nobody@example.com', '2.2.2.2')).toEqual({ ok: true });
    expect(await requestPasswordReset('grace@example.com', '2.2.2.2')).toEqual({ ok: true });
    expect(sent.length).toBe(before);
  });

  it('burns the code after five wrong guesses', async () => {
    const repo = await import('@/server/repo');
    const { requestPasswordReset, resetPassword } = await import('@/server/passwordReset');
    const u = repo.createUser({ email: 'lin@example.com', name: 'Lin', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    repo.linkTelegramAccount(u.id, { id: '77', name: 'Lin', username: null });
    await requestPasswordReset('lin@example.com', '3.3.3.3');
    const code = lastCode();
    const wrong = code === '999999' ? '888888' : '999999';
    for (let i = 0; i < 5; i++) await resetPassword({ identifier: 'lin@example.com', code: wrong, password: 'a brand new password' }, `4.4.4.${i}`);
    expect(await resetPassword({ identifier: 'lin@example.com', code, password: 'a brand new password' }, '5.5.5.5')).toMatchObject({ ok: false, field: 'code' });
  });

  it('finds the account by Telegram @username, and lets the person who presses Start in the bot get a code', async () => {
    const repo = await import('@/server/repo');
    const { hashPassword } = await import('@/server/auth');
    const { requestPasswordReset, resetPassword, handlePasswordResetUpdate, parseTelegramUsername } = await import('@/server/passwordReset');
    expect(['@Kaleab_S', 'kaleab_s', 't.me/kaleab_s', 'https://t.me/kaleab_s/'].map(parseTelegramUsername)).toEqual(['Kaleab_S', 'kaleab_s', 'kaleab_s', 'kaleab_s']);
    expect(parseTelegramUsername('a b')).toBeNull();

    // Linked before usernames were stored: the reset page can't find them by @username yet…
    const u = repo.createUser({ email: 'kal@example.com', name: 'Kal', passwordHash: await hashPassword('old password 123'), settings: repo.defaultSettings('UTC') })!;
    repo.linkTelegramAccount(u.id, { id: '900', name: 'Kal', username: null });
    const before = sent.length;
    expect(await requestPasswordReset('@kaleab_s', '6.6.6.6')).toEqual({ ok: true });
    expect(sent.length).toBe(before);

    // …until they open the bot link and press Start: that sends a code and remembers @kaleab_s.
    const start = (id: number, text: string, username?: string) =>
      handlePasswordResetUpdate({ update_id: 1, message: { message_id: 1, date: 0, chat: { id, type: 'private' }, from: { id, is_bot: false, first_name: 'Kal', ...(username ? { username } : {}) }, text } });
    expect(await start(900, '/start login_abc', 'Kaleab_S')).toBe(false); // not ours
    expect(await start(900, '/start reset', 'Kaleab_S')).toBe(true);
    expect(sent.at(-1)!.to).toBe('900');
    expect(sent.at(-1)!.text).toContain(`@${u.handle}`);
    expect(repo.getUser(u.id)!.telegramUsername).toBe('Kaleab_S');

    expect(await resetPassword({ identifier: '@kaleab_s', code: lastCode(), password: 'a brand new password' }, '6.6.6.6')).toEqual({ ok: true, userId: u.id });

    // Asking by @username now works directly.
    await requestPasswordReset('kaleab_s', '6.6.6.7');
    expect(sent.at(-1)!.to).toBe('900');

    // Someone whose Telegram isn't linked gets told so, and no code.
    const n = sent.length;
    expect(await start(901, '/start reset', 'stranger')).toBe(true);
    expect(sent.length).toBe(n + 1);
    expect(sent.at(-1)!.text).toMatch(/isn’t linked/);
  });
});
