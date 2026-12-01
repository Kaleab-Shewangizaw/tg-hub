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
    repo.setTelegramAccount(u.id, '42', 'Ada');
    createSessionToken(u.id, 'web');

    expect(await requestPasswordReset('ada@example.com', '1.1.1.1')).toEqual({ ok: true });
    expect(sent.at(-1)!.to).toBe('42');
    const code = lastCode();

    // Too short a password, then a wrong code: nothing changes.
    expect(await resetPassword({ email: 'ada@example.com', code, password: 'short' }, '1.1.1.1')).toMatchObject({ ok: false, field: 'password' });
    const wrong = code === '000000' ? '111111' : '000000';
    expect(await resetPassword({ email: 'ada@example.com', code: wrong, password: 'a brand new password' }, '1.1.1.1')).toMatchObject({ ok: false, field: 'code' });

    expect(await resetPassword({ email: 'ada@example.com', code, password: 'a brand new password' }, '1.1.1.1')).toEqual({ ok: true, userId: u.id });
    const creds = repo.getUserCredentials('ada@example.com')!;
    expect(await verifyPassword('a brand new password', creds.passwordHash)).toBe(true);
    expect(repo.listUserSessions(u.id)).toEqual([]); // signed out everywhere

    // The code is used up.
    expect(await resetPassword({ email: 'ada@example.com', code, password: 'another password 1' }, '1.1.1.1')).toMatchObject({ ok: false });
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
    repo.setTelegramAccount(u.id, '77', 'Lin');
    await requestPasswordReset('lin@example.com', '3.3.3.3');
    const code = lastCode();
    const wrong = code === '999999' ? '888888' : '999999';
    for (let i = 0; i < 5; i++) await resetPassword({ email: 'lin@example.com', code: wrong, password: 'a brand new password' }, `4.4.4.${i}`);
    expect(await resetPassword({ email: 'lin@example.com', code, password: 'a brand new password' }, '5.5.5.5')).toMatchObject({ ok: false, field: 'code' });
  });
});
