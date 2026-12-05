import 'server-only';
import type { GoalProgress, GridCell, MedalAward, MessageButton } from '@emberly/core';
import type { TgCallbackQuery, TgUpdate } from '@emberly/telegram';
import { config } from './config';
import { loadDashboard } from './dashboard';
import * as repo from './repo';

/**
 * Everything the bot says, as Telegram HTML with inline buttons, plus the
 * handler for button presses. Link codes ("/start <token>") are handled by
 * the ingestion pipeline; it uses the link messages built here.
 */

export interface BotMessage {
  text: string;
  html: true;
  buttons?: MessageButton[][];
}

/** Shown in Telegram's command menu; set when a bot is connected. */
export const BOT_COMMANDS = [
  { command: 'status', description: 'Your goal, streak and posts this week' },
  { command: 'help', description: 'How Tally works' },
];

export const BOT_DESCRIPTION =
  'Tally tracks your Telegram channel’s posting rhythm: every post on one grid, streaks on your own schedule, a gentle daily reminder and medals when your posts take off.';
export const BOT_SHORT_DESCRIPTION = 'Your channel’s posting rhythm, tracked. Reminders and medals from Tally.';

/** Callback data sent back by our buttons (Telegram allows up to 64 bytes). */
const CB = { refresh: 'status:refresh', status: 'status:new', remindersOff: 'rem:off', remindersOn: 'rem:on' } as const;

const LINK_CODE = /^\/start(?:@\w+)?\s+[A-Za-z0-9_-]{1,64}\s*$/;

// ─── Helpers ─────────────────────────────────────────────────────────────────

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const base = () => config.appUrl.replace(/\/$/, '');
const url = (path = '') => `${base()}${path}`;

/** Telegram refuses link buttons to localhost and private addresses, so those fall back to a plain link in the text. */
function publicAppUrl(): boolean {
  try {
    const { protocol, hostname } = new URL(base());
    if (protocol !== 'https:' && protocol !== 'http:') return false;
    return !/^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$)|\.local$/.test(hostname);
  } catch {
    return false;
  }
}

/** A row with a link button, or nothing when the app isn't publicly reachable. */
const linkRow = (text: string, path: string): MessageButton[][] => (publicAppUrl() ? [[{ text, url: url(path) }]] : []);
/** The plain-text link, only when there's no button to carry it. */
const linkLine = (path: string) => (publicAppUrl() ? '' : `\n\n${esc(url(path))}`);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function msg(lines: (string | false | null | undefined)[], buttons: MessageButton[][] = []): BotMessage {
  return { text: lines.filter((l) => l !== false && l != null).join('\n'), html: true, buttons: buttons.filter((r) => r.length) };
}

/** This week as a row of squares: posted, nothing yet, break, still to come. */
function weekRow(week: GridCell[] | undefined): string {
  if (!week) return '';
  return week.map((c) => (c.count > 0 ? '🟦' : c.state === 'paused' ? '💤' : c.state === 'future' || c.state === 'untracked' ? '▫️' : '⬜')).join('');
}

function progressLine(p: GoalProgress & { headline: string }): string {
  if (p.state === 'rest' || p.state === 'paused') return esc(p.headline);
  const period = p.unit === 'week' ? 'this week' : 'today';
  if (p.remaining <= 0) return `✅ <b>Goal met</b>: ${p.posted} of ${p.target} ${period}`;
  return `<b>${p.posted} of ${p.target}</b> posts ${period} · ${p.remaining} to go`;
}

const reminderToggle = (on: boolean): MessageButton => (on ? { text: '🔕 Turn off reminders', data: CB.remindersOff } : { text: '🔔 Turn on reminders', data: CB.remindersOn });

// ─── Messages ────────────────────────────────────────────────────────────────

export function statusMessage(user: repo.UserRecord): BotMessage {
  const channels = repo.listChannels(user.id);
  if (channels.length === 0) {
    return msg(['<b>No channel connected yet</b>', '', 'Open Channels in Tally, enter your channel’s @username and paste the code you get into its description.' + linkLine('/dashboard/channels')], linkRow('Open Channels', '/dashboard/channels'));
  }
  const { dashboard: d } = loadDashboard(user);
  const week = d.grid.weeks.find((w) => w.some((c) => c.isToday));
  const where = channels.length === 1 ? esc(channels[0]!.title) : `${channels.length} channels`;
  const unit = d.streaks.unit === 'week' ? 'week' : 'day';
  const medals = d.medals.filter((m) => m.earned).length;
  return msg(
    [
      `<b>This week</b> · ${where}`,
      weekRow(week),
      progressLine(d.progress),
      '',
      d.streaks.current > 0 ? `🔥 ${d.streaks.current}-${unit} streak · best ${d.streaks.best}` : `No streak running yet · best ${d.streaks.best}`,
      `🏅 ${plural(medals, 'medal')}`,
      linkLine('/dashboard') || null,
    ],
    [[{ text: '🔄 Refresh', data: CB.refresh }, ...(publicAppUrl() ? [{ text: '📊 Dashboard', url: url('/dashboard') }] : [])], [reminderToggle(user.settings.reminders.enabled)]],
  );
}

export function reminderMessage(user: repo.UserRecord, progress: GoalProgress, channelTitle: string | null): BotMessage {
  const where = channelTitle ? ` on <b>${esc(channelTitle)}</b>` : '';
  const { dashboard: d } = loadDashboard(user);
  const week = d.grid.weeks.find((w) => w.some((c) => c.isToday));
  const weekly = progress.unit === 'week';
  const title = weekly ? (progress.remaining === 1 ? '<b>One post to go</b>' : `<b>${progress.remaining} posts to go</b>`) : '<b>Nothing posted today yet</b>';
  const body = weekly
    ? `You’re ${plural(progress.remaining, 'post')} away from this week’s goal${where}, with ${progress.daysLeft === 1 ? 'today left' : `${progress.daysLeft} days left`}.`
    : `One post${where} keeps your rhythm going.`;
  return msg(
    [title, body, '', weekRow(week), '', '<i>Rest day? That’s okay too.</i>', linkLine('/dashboard') || null],
    [[{ text: '📈 My status', data: CB.status }, ...(publicAppUrl() ? [{ text: '📊 Open Tally', url: url('/dashboard') }] : [])], [reminderToggle(true)]],
  );
}

export function medalMessage(m: MedalAward): BotMessage {
  const mark = m.mark.length <= 2 ? `${m.mark} ` : '';
  return msg(['🏅 <b>New medal</b>', `${mark}${esc(m.name)}${m.tier > 1 ? ` ×${m.tier}` : ''}`, m.because ? `\n${esc(m.because)}` : null, linkLine('/dashboard/medals') || null], linkRow('See your medals', '/dashboard/medals'));
}

export function linkedMessage(claimedChannels: number): BotMessage {
  return msg(
    [
      '✅ <b>You’re linked to Tally</b>',
      '',
      claimedChannels > 0
        ? `I found ${claimedChannels === 1 ? 'a channel' : `${claimedChannels} channels`} you added me to, and tracking is on.`
        : 'Next, connect your channel: open Channels in Tally, enter its @username and paste the code into its description.',
      '',
      'Reminders, if you turn them on, will arrive in this chat.',
    ],
    [[{ text: '📈 My status', data: CB.status }], ...linkRow('Open Channels', '/dashboard/channels')],
  );
}

/** Linking is one-time: one Telegram account per Tally account, for good. */
export function linkRefusedMessage(reason: 'already-linked' | 'taken'): BotMessage {
  return msg(
    reason === 'taken'
      ? ['<b>This Telegram account is already linked</b> to another Tally account.', '', 'Each Telegram account can be linked to one Tally account, and links can’t be moved. Sign in to that account instead: “Continue with Telegram” on the sign-in page.']
      : ['<b>That Tally account is already linked</b> to a different Telegram account.', '', 'Each Tally account keeps the Telegram account it was first linked to.'],
    linkRow('Open Tally', '/dashboard'),
  );
}

export function linkExpiredMessage(): BotMessage {
  return msg(['<b>That link has expired</b> or was already used.', '', 'Open Settings in Tally and press “Link Telegram” to get a fresh one.' + linkLine('/dashboard/settings')], linkRow('Open Settings', '/dashboard/settings'));
}

function linkSteps(): string[] {
  return [
    '<b>To get started</b>',
    `1. Sign in to Tally${publicAppUrl() ? '' : ` at ${esc(base())}`}`,
    '2. Go to Channels and enter your channel’s @username',
    '3. Paste the code you get into the channel’s description',
    '4. For reminders here, press “Link Telegram” in Settings',
    '',
    'Then I’ll track your posts, nudge you at most once a day if your goal isn’t met, and tell you when you earn a medal.',
  ];
}

function helpMessage(user: repo.UserRecord | null): BotMessage {
  return msg(
    [
      '<b>What I do</b>',
      '• Record each post and its reactions in channels you’ve connected',
      '• Send at most one reminder a day, only if your goal isn’t met',
      '• Tell you when you earn a medal',
      '',
      '/status · your goal, streak and posts this week',
      user ? linkLine('/dashboard/settings') || null : linkLine('/dashboard/channels') || null,
    ],
    user ? [[{ text: '📈 My status', data: CB.status }, ...(publicAppUrl() ? [{ text: '⚙️ Settings', url: url('/dashboard/settings') }] : [])], [reminderToggle(user.settings.reminders.enabled)]] : linkRow('Open Tally', '/dashboard/channels'),
  );
}

// ─── Direct messages ─────────────────────────────────────────────────────────

/** The reply for a private message to the bot, or null if it isn't ours to answer. */
export function botReply(update: TgUpdate): ({ chatId: number } & BotMessage) | null {
  const m = update.message;
  if (!m || m.chat.type !== 'private' || !m.from || m.from.is_bot || !m.text) return null;
  const text = m.text.trim();
  if (LINK_CODE.test(text)) return null; // account linking: handled by ingestion
  const command = text.startsWith('/') ? text.split(/[\s@]/)[0]!.toLowerCase() : null;
  const user = repo.getUserByTelegramId(String(m.from.id));
  const reply = (body: BotMessage) => ({ chatId: m.chat.id, ...body });
  const first = esc(m.from.first_name);

  if (command === '/status') {
    if (!user) return reply(msg([`Hi ${first}, this Telegram account isn’t linked to Tally yet.`, '', ...linkSteps()], linkRow('Open Tally', '/dashboard/channels')));
    return reply(statusMessage(user));
  }
  if (command === '/start') {
    if (user) {
      const s = statusMessage(user);
      return reply({ ...s, text: `Welcome back, ${esc(user.name.split(' ')[0] ?? user.name)} 👋\n\n${s.text}` });
    }
    return reply(msg([`Hi ${first} 👋 I’m the Tally bot.`, '', ...linkSteps()], linkRow('Open Tally', '/dashboard/channels')));
  }
  return reply(helpMessage(user));
}

// ─── Button presses ──────────────────────────────────────────────────────────

export interface CallbackOutcome {
  /** Short toast shown to the person who pressed. */
  toast: string | null;
  /** Replace the pressed message's text and buttons. */
  edit?: BotMessage;
  /** Replace only the pressed message's buttons. */
  editButtons?: MessageButton[][];
  /** Send a new message in the same chat. */
  send?: BotMessage;
}

/** Rebuild the pressed message's keyboard with the reminder toggle flipped. */
function flipToggle(markup: NonNullable<TgCallbackQuery['message']>['reply_markup'], on: boolean): MessageButton[][] | undefined {
  const rows = markup?.inline_keyboard;
  if (!rows) return undefined;
  return rows.map((row) =>
    row.map((b): MessageButton => {
      if (b.callback_data === CB.remindersOff || b.callback_data === CB.remindersOn) return reminderToggle(on);
      return b.url ? { text: b.text, url: b.url } : { text: b.text, data: b.callback_data ?? '' };
    }),
  );
}

export function handleBotCallback(cq: TgCallbackQuery): CallbackOutcome {
  const user = repo.getUserByTelegramId(String(cq.from.id));
  if (!user) return { toast: 'Link this Telegram account in Tally first.' };

  switch (cq.data) {
    case CB.refresh:
      return { toast: 'Up to date', edit: statusMessage(user) };
    case CB.status:
      return { toast: null, send: statusMessage(user) };
    case CB.remindersOff:
    case CB.remindersOn: {
      const on = cq.data === CB.remindersOn;
      repo.saveSettings(user.id, { ...user.settings, reminders: { ...user.settings.reminders, enabled: on } });
      const markup = cq.message?.reply_markup;
      return {
        toast: on ? `Reminders on. At most one a day, around ${user.settings.reminders.time}.` : 'Reminders off. Turn them back on anytime.',
        editButtons: flipToggle(markup, on),
      };
    }
    default:
      return { toast: null };
  }
}
