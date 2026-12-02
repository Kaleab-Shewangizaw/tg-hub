import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-signin-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('signing in with an email or a Telegram @username', () => {
  it('finds the account by its email or the @username of its linked Telegram account', async () => {
    const repo = await import('@/server/repo');
    const { signIn, signUp } = await import('@/server/accounts');
    const made = await signUp({ name: 'Ada', email: 'ada@example.com', password: 'correct-horse-battery', timeZone: 'UTC' }, '192.0.2.1');
    if (!made.ok) throw new Error(made.error);
    repo.linkTelegramAccount(made.user.id, { id: '42', name: 'Ada', username: 'Ada_L' });

    for (const login of ['ada@example.com', 'ADA@example.com', 'ada_l', '@Ada_L', 't.me/ada_l']) {
      expect(await signIn({ login, password: 'correct-horse-battery' }, '192.0.2.2'), login).toMatchObject({ ok: true, user: { id: made.user.id } });
    }
    expect(await signIn({ login: '@ada_l', password: 'wrong-password' }, '192.0.2.3')).toMatchObject({ ok: false });
    expect(await signIn({ login: 'not a name!', password: 'x' }, '192.0.2.3')).toMatchObject({ ok: false, fieldErrors: { login: expect.any(String) } });
  });

  it('never signs in an account made with Telegram by password, until it sets one', async () => {
    const repo = await import('@/server/repo');
    const { signIn } = await import('@/server/accounts');
    repo.createTelegramUser({ telegramUserId: '77', name: 'Lin', username: 'lin_tg', handleSeed: 'lin', settings: repo.defaultSettings('UTC') });
    for (const password of ['!', '', 'anything-at-all']) {
      expect(await signIn({ login: '@lin_tg', password }, '192.0.2.4')).toMatchObject({ ok: false });
    }
  });

  it('counts failures against the account, whichever name was typed', async () => {
    const repo = await import('@/server/repo');
    const { signIn, signUp } = await import('@/server/accounts');
    const made = await signUp({ name: 'Bo', email: 'bo@example.com', password: 'correct-horse-battery', timeZone: 'UTC' }, '192.0.2.5');
    if (!made.ok) throw new Error(made.error);
    repo.linkTelegramAccount(made.user.id, { id: '88', name: 'Bo', username: 'bo_tg' });
    for (let i = 0; i < 10; i++) await signIn({ login: i % 2 ? 'bo@example.com' : '@bo_tg', password: 'wrong-password' }, `198.51.100.${i}`);
    expect(await signIn({ login: 'bo@example.com', password: 'correct-horse-battery' }, '198.51.100.99')).toMatchObject({ ok: false, rateLimited: true });
  });
});
