import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-tglogin-'));

// A live bot whose API calls are recorded instead of sent.
const calls: { method: string; params: Record<string, unknown> }[] = [];
vi.mock('@/server/platforms', () => ({
  telegramBotUsername: async () => 'tally_test_bot',
  telegramProvider: () => ({
    client: {
      call: async (method: string, params: Record<string, unknown> = {}) => {
        calls.push({ method, params });
        return {};
      },
    },
  }),
}));
vi.mock('@/server/botSettings', async (orig) => ({
  ...(await orig<typeof import('@/server/botSettings')>()),
  telegramMode: () => 'live',
  botSettings: () => ({ botToken: null }),
}));

const from = (id: number, first: string, username?: string) => ({ id, is_bot: false, first_name: first, ...(username ? { username } : {}) });
const startMsg = (id: number, text: string, user = from(id, 'Ada', 'ada_writes')) => ({ update_id: Math.random(), message: { message_id: 1, date: 0, chat: { id, type: 'private' as const }, from: user, text } });
const press = (id: number, data: string, user = from(id, 'Ada', 'ada_writes')) => ({ update_id: Math.random(), callback_query: { id: 'cq', from: user, data, message: { message_id: 2, date: 0, chat: { id, type: 'private' as const } } } });

describe('sign in with Telegram', () => {
  it('creates an account from the Telegram profile, then signs the browser in once', async () => {
    const { startTelegramLogin, pollTelegramLogin, handleTelegramLoginUpdate } = await import('@/server/telegramLogin');
    const repo = await import('@/server/repo');

    const r = await startTelegramLogin('Africa/Addis_Ababa');
    if (!r.ok) throw new Error(r.error);
    const id = r.url.match(/start=login_(.+)$/)![1]!;
    expect(r.url).toContain('https://t.me/tally_test_bot?start=login_');
    expect(pollTelegramLogin(r.token)).toEqual({ status: 'waiting' });

    // Tapping the link: the bot asks to confirm, the browser sees it was opened.
    expect(await handleTelegramLoginUpdate(startMsg(42, `/start login_${id}`) as never)).toBe(true);
    expect(calls.at(-1)!.method).toBe('sendMessage');
    expect(String(calls.at(-1)!.params.text)).toContain('Create a Tally account for <b>Ada</b>');
    expect(pollTelegramLogin(r.token)).toEqual({ status: 'opened' });

    // Someone else pressing Confirm on a forwarded message gets nowhere.
    await handleTelegramLoginUpdate(press(77, `tglogin:ok:${id}`, from(77, 'Mallory')) as never);
    expect(repo.getUserByTelegramId('77')).toBeNull();
    expect(pollTelegramLogin(r.token)).toEqual({ status: 'opened' });

    await handleTelegramLoginUpdate(press(42, `tglogin:ok:${id}`) as never);
    const user = repo.getUserByTelegramId('42')!;
    expect(user.name).toBe('Ada');
    expect(user.handle).toBe('ada-writes');
    expect(user.settings.timeZone).toBe('Africa/Addis_Ababa');

    expect(pollTelegramLogin(r.token)).toEqual({ status: 'signed-in', userId: user.id, createdAccount: true });
    // Redeemed exactly once.
    expect(pollTelegramLogin(r.token)).toEqual({ status: 'expired' });
    expect(pollTelegramLogin('not-a-token')).toEqual({ status: 'expired' });
  });

  it('signs an existing linked account in, and honours Cancel', async () => {
    const { startTelegramLogin, pollTelegramLogin, handleTelegramLoginUpdate } = await import('@/server/telegramLogin');
    const repo = await import('@/server/repo');
    const u = repo.createUser({ email: 'grace@example.com', name: 'Grace', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    repo.linkTelegramAccount(u.id, { id: '55', name: 'Grace', username: null });

    const a = await startTelegramLogin('UTC');
    if (!a.ok) throw new Error(a.error);
    const aId = a.url.split('login_')[1]!;
    await handleTelegramLoginUpdate(startMsg(55, `/start login_${aId}`, from(55, 'Grace')) as never);
    expect(String(calls.at(-1)!.params.text)).toContain('Sign in to Tally as <b>Grace</b>');
    await handleTelegramLoginUpdate(press(55, `tglogin:ok:${aId}`, from(55, 'Grace')) as never);
    expect(pollTelegramLogin(a.token)).toEqual({ status: 'signed-in', userId: u.id, createdAccount: false });

    const b = await startTelegramLogin('UTC');
    if (!b.ok) throw new Error(b.error);
    const bId = b.url.split('login_')[1]!;
    await handleTelegramLoginUpdate(startMsg(55, `/start login_${bId}`, from(55, 'Grace')) as never);
    await handleTelegramLoginUpdate(press(55, `tglogin:no:${bId}`, from(55, 'Grace')) as never);
    expect(pollTelegramLogin(b.token)).toEqual({ status: 'cancelled' });

    // Suspended accounts can't be signed in.
    repo.setUserSuspended(u.id, true);
    const c = await startTelegramLogin('UTC');
    if (!c.ok) throw new Error(c.error);
    await handleTelegramLoginUpdate(startMsg(55, `/start login_${c.url.split('login_')[1]!}`, from(55, 'Grace')) as never);
    expect(String(calls.at(-1)!.params.text)).toContain('suspended');
    expect(pollTelegramLogin(c.token)).toEqual({ status: 'cancelled' });
  });

  it('leaves other /start payloads (account linking) alone', async () => {
    const { handleTelegramLoginUpdate } = await import('@/server/telegramLogin');
    expect(await handleTelegramLoginUpdate(startMsg(9, '/start abcdefABCDEF123456') as never)).toBe(false);
    expect(await handleTelegramLoginUpdate(startMsg(9, '/status') as never)).toBe(false);
  });
});
