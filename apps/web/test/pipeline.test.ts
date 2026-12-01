import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { simulateBotAdded, simulateChannelPost, simulateReactionCount, simulateStartCommand, simulatedChannel } from '@emberly/telegram';

// next/headers isn't available outside a request; these tests never touch cookies.
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({ redirect: () => { throw new Error('redirect'); } }));

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'emberly-test-'));
delete process.env.TELEGRAM_BOT_TOKEN;

let repo: typeof import('@/server/repo');
let tg: typeof import('@/server/telegram');
let reminders: typeof import('@/server/reminders');
let dashboard: typeof import('@/server/dashboard');

beforeAll(async () => {
  repo = await import('@/server/repo');
  tg = await import('@/server/telegram');
  reminders = await import('@/server/reminders');
  dashboard = await import('@/server/dashboard');
});

describe('Telegram pipeline (simulated updates through the real ingestion path)', () => {
  it('links an account, claims a channel, records posts and reactions, and reminds once', async () => {
    const user = repo.createUser({ email: 'a@example.com', name: 'Ada', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;

    // Bot added before the creator linked: channel is stored unowned.
    const chat = simulatedChannel('Field Notes', -1001111);
    await tg.handleTelegramUpdate(simulateBotAdded(chat, 4242), 'simulated');
    expect(repo.listChannels(user.id)).toHaveLength(0);

    // Linking with the deep-link token claims it.
    const { token } = await tg.startTelegramLink(user.id);
    const linkResult = await tg.handleTelegramUpdate(simulateStartCommand(4242, token, 'Ada'), 'simulated');
    expect(linkResult?.replies[0]?.message.text).toMatch(/linked/i);
    expect(repo.listChannels(user.id).map((c) => c.status)).toEqual(['active']);

    // Tokens are single-use.
    const reuse = await tg.handleTelegramUpdate(simulateStartCommand(4242, token), 'simulated');
    expect(reuse?.replies[0]?.message.text).toMatch(/expired|already used/);

    // Reactions that arrive before the post are parked, then applied.
    await tg.handleTelegramUpdate(simulateReactionCount(chat, 1, { '🔥': 3 }), 'simulated');
    await tg.handleTelegramUpdate(simulateChannelPost(chat, 1, 'hello'), 'simulated');
    await tg.handleTelegramUpdate(simulateChannelPost(chat, 2, 'again'), 'simulated');
    await tg.handleTelegramUpdate(simulateReactionCount(chat, 2, { '👍': 2, '❤️': 1 }), 'simulated');

    const posts = repo.listPostsForUser(user.id);
    expect(posts).toHaveLength(2);
    expect(posts.map((p) => p.metrics.reactions?.value)).toEqual([3, 3]);
    expect(posts.every((p) => p.source === 'simulated')).toBe(true);

    const d = dashboard.loadDashboard(repo.getUser(user.id)!);
    expect(d.dashboard.totals).toMatchObject({ posts: 2, reactions: 6 });
    expect(d.dashboard.medals.find((m) => m.id === 'crowd-pleaser')).toMatchObject({ earned: false, value: 3 });
  });

  it('sends a due reminder exactly once, even when the job runs repeatedly', async () => {
    const user = repo.createUser({ email: 'b@example.com', name: 'Bo', passwordHash: 'x', settings: { ...repo.defaultSettings('UTC'), cadence: { kind: 'daily', postsPerDay: 1 }, reminders: { enabled: true, time: '18:00', days: [0, 1, 2, 3, 4, 5, 6], quietHours: null } } })!;
    await tg.handleTelegramUpdate(simulateBotAdded(simulatedChannel('Quiet Channel', -1002222), 77), 'simulated');
    repo.linkTelegramAccount(user.id, { id: '77', name: 'Bo', username: null });
    repo.claimChannelsAddedBy('telegram', '77', user.id);

    const now = new Date();
    now.setUTCHours(18, 30, 0, 0);
    const first = await reminders.runReminderJob(now, user.id);
    const second = await reminders.runReminderJob(now, user.id);
    expect(first.sent).toBe(1);
    expect(second.sent).toBe(0);
    expect(second.skipped.already_sent).toBe(1);
    const outbox = repo.listDevOutbox(user.id);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.text).toMatch(/gentle nudge/i);
  });
});

describe('medal messages', () => {
  it('records existing medals silently, then claims each new tier exactly once', async () => {
    const user = repo.createUser({ email: 'm@example.com', name: 'Mo', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    await tg.handleTelegramUpdate(simulateBotAdded(simulatedChannel('Mo Channel', -1009191), 91), 'simulated');
    repo.linkTelegramAccount(user.id, { id: '91', name: 'Mo', username: null });
    repo.claimChannelsAddedBy('telegram', '91', user.id);
    const ch = simulatedChannel('Mo Channel', -1009191);

    // A post with 120 reactions already exists: first look is silent but recorded.
    await tg.handleTelegramUpdate(simulateChannelPost(ch, 1, 'old hit'), 'simulated');
    await tg.handleTelegramUpdate(simulateReactionCount(ch, 1, { '🔥': 120 }), 'simulated');
    expect(repo.hasMedalNotices(user.id)).toBe(true);
    expect(repo.claimMedalNotice(user.id, 'crowd-pleaser', 1)).toBe(false);

    // Reaching 200 claims tier 2 (development mode never sends, but the claim is made once).
    await tg.handleTelegramUpdate(simulateChannelPost(ch, 2, 'bigger hit'), 'simulated');
    await tg.handleTelegramUpdate(simulateReactionCount(ch, 2, { '❤️': 210 }), 'simulated');
    expect(repo.claimMedalNotice(user.id, 'crowd-pleaser', 2)).toBe(false);
    const bot = await import('@/server/botCommands');
    expect(bot.medalMessage({ ...(await import('@emberly/core')).evaluateMedals({ posts: repo.listPostsForUser(user.id), timeZone: 'UTC' })[0]! }).text).toContain('Crowd Pleaser ×2');
  });
});

describe('bot replies', () => {
  const dm = (fromId: number, text: string) => ({
    update_id: Math.floor(Math.random() * 1e9),
    message: { message_id: 1, date: 0, chat: { id: fromId, type: 'private' as const }, from: { id: fromId, is_bot: false, first_name: 'Sam' }, text },
  });

  it('answers /start, /status and other messages, and leaves link codes to the pipeline', async () => {
    const { botReply } = await import('@/server/botCommands');
    expect(botReply(dm(987654, '/start'))?.text).toContain('Link Telegram');
    expect(botReply(dm(987654, '/status'))?.text).toContain('isn’t linked');
    expect(botReply(dm(987654, 'hello'))?.text).toContain('/status');
    expect(botReply(dm(987654, '/start abcDEF123'))).toBeNull();

    const user = repo.createUser({ email: 's@example.com', name: 'Sam Lee', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    repo.linkTelegramAccount(user.id, { id: '987654', name: 'Sam', username: null });
    expect(botReply(dm(987654, '/start'))?.text).toContain('Welcome back, Sam');
    expect(botReply(dm(987654, '/status'))?.text).toContain('No channel connected yet');
    expect(botReply(dm(987654, '/status'))?.chatId).toBe(987654);
  });
});

describe('Bot messages and buttons', () => {
  const dm = (fromId: number, text: string) => ({
    update_id: Math.floor(Math.random() * 1e9),
    message: { message_id: 1, date: 0, chat: { id: fromId, type: 'private' as const }, from: { id: fromId, is_bot: false, first_name: 'Grace <3' }, text },
  });

  it('answers /status with this week as squares and buttons, and escapes names', async () => {
    const bot = await import('@/server/botCommands');
    const user = repo.createUser({ email: 'g@example.com', name: 'Grace', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;

    const unlinked = bot.botReply(dm(5151, '/status'))!;
    expect(unlinked.text).toContain('Grace &lt;3');
    expect(unlinked.html).toBe(true);

    const { token } = await tg.startTelegramLink(user.id);
    await tg.handleTelegramUpdate(simulateStartCommand(5151, token, 'Grace'), 'simulated');
    await tg.handleTelegramUpdate(simulateBotAdded(simulatedChannel('Night <Notes>', -1005151), 5151), 'simulated');

    const status = bot.botReply(dm(5151, '/status'))!;
    expect(status.text).toContain('Night &lt;Notes&gt;');
    expect(status.text).toMatch(/[🟦⬜▫️💤]{1,}/u);
    const data = status.buttons!.flat().map((b) => ('data' in b ? b.data : b.url));
    expect(data).toContain('status:refresh');
    // localhost can't be a Telegram link button, so there is no URL button.
    expect(status.buttons!.flat().some((b) => 'url' in b)).toBe(false);
  });

  it('turns reminders off and on from a button and flips that button', async () => {
    const bot = await import('@/server/botCommands');
    const user = repo.getUserByTelegramId('5151')!;
    expect(user.settings.reminders.enabled).toBe(true);
    const message = { message_id: 9, date: 0, chat: { id: 5151, type: 'private' as const }, reply_markup: { inline_keyboard: [[{ text: '🔕 Turn off reminders', callback_data: 'rem:off' }]] } };
    const from = { id: 5151, is_bot: false, first_name: 'Grace' };

    const off = bot.handleBotCallback({ id: 'q1', from, message, data: 'rem:off' });
    expect(repo.getUser(user.id)!.settings.reminders.enabled).toBe(false);
    expect(off.toast).toMatch(/off/i);
    expect(off.editButtons).toEqual([[{ text: '🔔 Turn on reminders', data: 'rem:on' }]]);

    bot.handleBotCallback({ id: 'q2', from, message, data: 'rem:on' });
    expect(repo.getUser(user.id)!.settings.reminders.enabled).toBe(true);

    const stranger = bot.handleBotCallback({ id: 'q3', from: { ...from, id: 1 }, message, data: 'rem:off' });
    expect(stranger.toast).toMatch(/link/i);
  });
});
