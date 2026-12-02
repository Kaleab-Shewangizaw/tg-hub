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

describe('setting a password in Settings', () => {
  it('lets an account made with Telegram set one, then sign in with its @username', async () => {
    const repo = await import('@/server/repo');
    const { setPassword, signIn } = await import('@/server/accounts');
    const { createSessionToken } = await import('@/server/auth');
    const user = repo.createTelegramUser({ telegramUserId: '300', name: 'Kal', username: 'kal_tg', handleSeed: 'kal', settings: repo.defaultSettings('UTC') });
    createSessionToken(user.id, 'mobile');
    expect(await setPassword(user, { current: '', password: 'short' })).toMatchObject({ ok: false, field: 'password' });
    expect(await setPassword(user, { current: '', password: 'a-long-new-password' })).toEqual({ ok: true });
    expect(repo.listUserSessions(user.id)).toHaveLength(0);
    expect(await signIn({ login: '@kal_tg', password: 'a-long-new-password' }, '203.0.113.50')).toMatchObject({ ok: true, user: { id: user.id } });
  });

  it('needs the current password to change one, and counts wrong guesses', async () => {
    const repo = await import('@/server/repo');
    const { setPassword, signIn, signUp } = await import('@/server/accounts');
    const made = await signUp({ name: 'Mo', email: 'mo@example.com', password: 'correct-horse-battery', timeZone: 'UTC' }, '203.0.113.60');
    if (!made.ok) throw new Error(made.error);
    expect(await setPassword(made.user, { current: '', password: 'another-long-one' })).toMatchObject({ ok: false, field: 'current' });
    expect(await setPassword(made.user, { current: 'correct-horse-battery', password: 'another-long-one' })).toEqual({ ok: true });
    expect(await signIn({ login: 'mo@example.com', password: 'another-long-one' }, '203.0.113.61')).toMatchObject({ ok: true });
    for (let i = 0; i < 9; i++) await setPassword(made.user, { current: 'guess', password: 'whatever-long-one' });
    expect(await setPassword(made.user, { current: 'another-long-one', password: 'whatever-long-one' })).toMatchObject({ ok: false, field: 'current' });
    expect(repo.getPasswordHash(made.user.id)).not.toBeNull();
  });
});

describe('deleting your own account', () => {
  it('needs the handle and password, then removes the account with its channels and sessions', async () => {
    const repo = await import('@/server/repo');
    const { deleteOwnAccount, signUp, signIn } = await import('@/server/accounts');
    const made = await signUp({ name: 'Del', email: 'del@example.com', password: 'correct-horse-battery', timeZone: 'UTC' }, '203.0.113.80');
    if (!made.ok) throw new Error(made.error);
    const u = repo.getUser(made.user.id)!;
    const c = repo.upsertChannel({ platform: 'telegram', externalId: '-1009901', title: 'Doomed', handle: null, status: 'active', statusDetail: null, source: 'live', userId: u.id })!;
    expect(await deleteOwnAccount(u, { confirm: 'someone-else', password: 'correct-horse-battery' })).toMatchObject({ ok: false, field: 'confirm' });
    expect(await deleteOwnAccount(u, { confirm: u.handle, password: 'nope' })).toMatchObject({ ok: false, field: 'password' });
    expect(repo.getUser(u.id)).not.toBeNull();
    expect(await deleteOwnAccount(u, { confirm: `@${u.handle.toUpperCase()}`, password: 'correct-horse-battery' })).toEqual({ ok: true });
    expect(repo.getUser(u.id)).toBeNull();
    expect(repo.getChannel(c.id)).toBeNull();
    expect(await signIn({ login: 'del@example.com', password: 'correct-horse-battery' }, '203.0.113.81')).toMatchObject({ ok: false });
  });

  it('lets a Telegram account go with just its handle, but never the last admin', async () => {
    const repo = await import('@/server/repo');
    const { deleteOwnAccount } = await import('@/server/accounts');
    const tg = repo.createTelegramUser({ telegramUserId: '9901', name: 'Tg Del', username: null, handleSeed: 'tgdel', settings: repo.defaultSettings('UTC') });
    for (const a of repo.adminListUsers({ filter: 'admins', limit: 100 }).rows) repo.setUserRole(a.id, 'user');
    repo.setUserRole(tg.id, 'admin');
    expect(await deleteOwnAccount(repo.getUser(tg.id)!, { confirm: tg.handle, password: '' })).toMatchObject({ ok: false });
    repo.setUserRole(tg.id, 'user');
    expect(await deleteOwnAccount(repo.getUser(tg.id)!, { confirm: tg.handle, password: '' })).toEqual({ ok: true });
  });
});
