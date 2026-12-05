'use server';

import { randomBytes } from 'node:crypto';
import { refresh } from 'next/cache';
import { requireAdmin } from '@/server/auth';
import { BOT_COMMANDS, BOT_DESCRIPTION, BOT_SHORT_DESCRIPTION } from '@/server/botCommands';
import { botSettings, KEYS, type Delivery } from '@/server/botSettings';
import { config } from '@/server/config';
import { checkMtprotoCredentials, historyLimits, HISTORY_LIMITS_MAX, refreshAllMetricsNow, setHistoryLimits, type HistoryLimits } from '@/server/history';
import { cancelReaderSignIn, readerAccount, signOutReader, startReaderSignIn, submitReaderCode, submitReaderPassword, type ReaderStep } from '@/server/reader';
import { consume } from '@/server/rateLimit';
import { runReminderJob } from '@/server/reminders';
import * as repo from '@/server/repo';
import { ALLOWED_UPDATES } from '@emberly/telegram';

/** Admin → Bot. Every action re-checks admin rights and is written to the audit log. */

export interface BotActionState {
  ok: boolean;
  message: string | null;
  error: string | null;
}


async function tg<T = unknown>(token: string, method: string, body: object = {}): Promise<{ ok: boolean; result?: T; description?: string }> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    return (await res.json()) as { ok: boolean; result?: T; description?: string };
  } catch (e) {
    return { ok: false, description: e instanceof Error ? e.message : 'Could not reach Telegram' };
  }
}

const log = (admin: repo.UserRecord, action: string, detail?: string) =>
  repo.addAdminLog({ adminId: admin.id, adminName: admin.name, action, targetLabel: 'Telegram bot', detail });

export async function saveBotTokenAction(_prev: BotActionState, fd: FormData): Promise<BotActionState> {
  const admin = await requireAdmin();
  if (botSettings().fromEnv.botToken) return { ok: false, message: null, error: 'The token is set by TELEGRAM_BOT_TOKEN on the server. Remove it there to manage the bot here.' };
  const token = String(fd.get('token') ?? '').trim();
  if (!/^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(token)) return { ok: false, message: null, error: 'That doesn’t look like a bot token. It looks like 123456789:AAH… and comes from @BotFather.' };
  const me = await tg<{ username?: string; first_name: string; is_bot: boolean }>(token, 'getMe');
  if (!me.ok || !me.result?.is_bot) return { ok: false, message: null, error: `Telegram rejected the token${me.description ? `: ${me.description}` : '.'}` };
  repo.setAppSetting(KEYS.token, token);
  repo.setAppSetting(KEYS.username, me.result.username ?? null);
  if (!repo.getAppSetting(KEYS.secret)) repo.setAppSetting(KEYS.secret, randomBytes(24).toString('base64url'));
  // The command menu and the text people see before pressing Start.
  await Promise.all([
    tg(token, 'setMyCommands', { commands: BOT_COMMANDS }),
    tg(token, 'setMyDescription', { description: BOT_DESCRIPTION }),
    tg(token, 'setMyShortDescription', { short_description: BOT_SHORT_DESCRIPTION }),
  ]);
  log(admin, 'Connected bot', `@${me.result.username}`);
  refresh();
  return { ok: true, message: `Connected to @${me.result.username}.`, error: null };
}

export async function removeBotAction() {
  const admin = await requireAdmin();
  const s = botSettings();
  if (s.fromEnv.botToken) return;
  if (s.botToken) await tg(s.botToken, 'deleteWebhook');
  repo.setAppSetting(KEYS.token, null);
  repo.setAppSetting(KEYS.username, null);
  log(admin, 'Removed bot', s.botUsername ? `@${s.botUsername}` : undefined);
  refresh();
}

export async function setDeliveryAction(_prev: BotActionState, fd: FormData): Promise<BotActionState> {
  const admin = await requireAdmin();
  const s = botSettings();
  const delivery: Delivery = fd.get('delivery') === 'webhook' ? 'webhook' : 'polling';
  if (!s.botToken) return { ok: false, message: null, error: 'Connect a bot first.' };

  if (delivery === 'webhook') {
    const base = config.appUrl.replace(/\/$/, '');
    if (!base.startsWith('https://')) return { ok: false, message: null, error: `Webhooks need a public https:// address. APP_URL is ${base}. Use polling, or set APP_URL to your public URL.` };
    let secret = s.webhookSecret;
    if (!secret) {
      secret = randomBytes(24).toString('base64url');
      repo.setAppSetting(KEYS.secret, secret);
    }
    const r = await tg(s.botToken, 'setWebhook', { url: `${base}/api/telegram/webhook`, secret_token: secret, allowed_updates: ALLOWED_UPDATES });
    if (!r.ok) return { ok: false, message: null, error: `Telegram refused the webhook: ${r.description}` };
  } else {
    const r = await tg(s.botToken, 'deleteWebhook');
    if (!r.ok) return { ok: false, message: null, error: `Couldn’t remove the webhook: ${r.description}` };
  }
  repo.setAppSetting(KEYS.delivery, delivery);
  log(admin, 'Changed bot delivery', delivery);
  refresh();
  return { ok: true, message: delivery === 'webhook' ? 'Webhook registered. Telegram will now call this server.' : 'Polling. This server now reads updates from Telegram.', error: null };
}

export async function sendTestAction(): Promise<BotActionState> {
  const admin = await requireAdmin();
  const s = botSettings();
  if (!s.botToken) return { ok: false, message: null, error: 'Connect a bot first.' };
  if (!admin.telegramUserId) return { ok: false, message: null, error: 'Link your own Telegram account first (Channels → Link Telegram), then try again.' };
  const r = await tg(s.botToken, 'sendMessage', { chat_id: Number(admin.telegramUserId), text: '👋 Test from Tally. Bot messages are working.' });
  return r.ok ? { ok: true, message: 'Sent. Check Telegram.', error: null } : { ok: false, message: null, error: `Telegram said: ${r.description}` };
}

export async function runRemindersAction(): Promise<BotActionState> {
  const admin = await requireAdmin();
  const summary = await runReminderJob(new Date());
  repo.setAppSetting(KEYS.lastReminderRun, JSON.stringify({ at: new Date().toISOString(), sent: summary.sent, checked: summary.checked, failed: summary.failed }));
  log(admin, 'Ran reminders', `${summary.sent} sent of ${summary.checked} checked`);
  refresh();
  return { ok: true, message: `Checked ${summary.checked} ${summary.checked === 1 ? 'person' : 'people'}, sent ${summary.sent}${summary.failed ? `, ${summary.failed} failed` : ''}.`, error: null };
}

/** Live status from Telegram for the admin page. */
export async function webhookInfo(): Promise<{ url: string; pending: number; lastError: string | null } | null> {
  await requireAdmin();
  const s = botSettings();
  if (!s.botToken) return null;
  const r = await tg<{ url: string; pending_update_count: number; last_error_message?: string }>(s.botToken, 'getWebhookInfo');
  return r.ok && r.result ? { url: r.result.url, pending: r.result.pending_update_count, lastError: r.result.last_error_message ?? null } : null;
}

/** MTProto app credentials, used only to fetch channel history from before the bot joined. */
export async function saveApiCredentialsAction(_prev: BotActionState, fd: FormData): Promise<BotActionState> {
  const admin = await requireAdmin();
  const s = botSettings();
  if (s.fromEnv.api) return { ok: false, message: null, error: 'Set by TELEGRAM_API_ID and TELEGRAM_API_HASH on the server. Change them there.' };
  if (!s.botToken) return { ok: false, message: null, error: 'Connect a bot first.' };
  const apiId = String(fd.get('apiId') ?? '').trim();
  const apiHash = String(fd.get('apiHash') ?? '').trim();
  if (!/^\d{3,12}$/.test(apiId)) return { ok: false, message: null, error: 'The api_id is a number, like 1234567.' };
  if (!/^[0-9a-f]{32}$/i.test(apiHash)) return { ok: false, message: null, error: 'The api_hash is 32 letters and digits (0–9, a–f).' };
  const check = await checkMtprotoCredentials(apiId, apiHash);
  if (!check.ok) return { ok: false, message: null, error: check.error };
  repo.setAppSetting(KEYS.apiId, apiId);
  repo.setAppSetting(KEYS.apiHash, apiHash);
  log(admin, 'Saved MTProto credentials', `api_id ${apiId}`);
  refresh();
  return { ok: true, message: 'Saved. The bot can now fetch channel history.', error: null };
}

export async function clearApiCredentialsAction() {
  const admin = await requireAdmin();
  if (botSettings().fromEnv.api) return;
  repo.setAppSetting(KEYS.apiId, null);
  repo.setAppSetting(KEYS.apiHash, null);
  repo.setAppSetting(KEYS.mtprotoSession, null);
  log(admin, 'Removed MTProto credentials');
  refresh();
}

/** How often people may re-fetch a channel's history. 0 turns a limit off; `intent=reset` restores the defaults. */
export async function saveHistoryLimitsAction(_prev: BotActionState, fd: FormData): Promise<BotActionState> {
  const admin = await requireAdmin();
  const before = historyLimits();
  if (fd.get('intent') === 'reset') {
    setHistoryLimits(null);
    log(admin, 'Reset history fetch limits');
    refresh();
    return { ok: true, message: 'Back to the defaults.', error: null };
  }
  const read = (k: keyof HistoryLimits, label: string): number | string => {
    const raw = String(fd.get(k) ?? '').trim();
    const n = raw === '' ? 0 : Number(raw);
    if (!Number.isInteger(n) || n < 0) return `${label} must be a whole number, 0 or more.`;
    if (n > HISTORY_LIMITS_MAX[k]) return `${label} can be at most ${HISTORY_LIMITS_MAX[k].toLocaleString('en-US')}.`;
    return n;
  };
  const values = { cooldownMinutes: read('cooldownMinutes', 'Wait after a fetch'), retryMinutes: read('retryMinutes', 'Wait after a failure'), dailyPerUser: read('dailyPerUser', 'Fetches per person per day') };
  const error = Object.values(values).find((v): v is string => typeof v === 'string');
  if (error) return { ok: false, message: null, error };
  const next = values as HistoryLimits;
  setHistoryLimits(next);
  const describe = (l: HistoryLimits) => `wait ${l.cooldownMinutes || 'off'}${l.cooldownMinutes ? ' min' : ''}, retry ${l.retryMinutes || 'off'}${l.retryMinutes ? ' min' : ''}, ${l.dailyPerUser || 'unlimited'}${l.dailyPerUser ? '/day' : ''}`;
  log(admin, 'Changed history fetch limits', `${describe(before)} → ${describe(next)}`);
  refresh();
  return { ok: true, message: 'Saved. Applies to the next fetch.', error: null };
}

/**
 * The reader account's sign-in, one step per submit: `intent` is phone, code,
 * password or cancel. Telegram limits attempts itself; this adds a cap per
 * admin so a stuck form can't hammer it.
 */
export async function readerSignInAction(prev: ReaderStep, fd: FormData): Promise<ReaderStep> {
  const admin = await requireAdmin();
  const intent = String(fd.get('intent') ?? '');
  if (intent === 'cancel') {
    cancelReaderSignIn();
    return { step: 'phone', error: null };
  }
  if (!consume([{ key: `reader-signin:${admin.id}`, max: 20, windowMs: 60 * 60_000 }]).ok) {
    const error = 'Too many tries. Wait an hour and try again.';
    return prev.step === 'done' ? { step: 'phone', error } : { ...prev, error };
  }
  const next =
    intent === 'code'
      ? await submitReaderCode(String(fd.get('code') ?? ''))
      : intent === 'password'
        ? await submitReaderPassword(String(fd.get('password') ?? ''))
        : await startReaderSignIn(String(fd.get('phone') ?? ''));
  if (next.step === 'done') {
    log(admin, 'Signed in reader account', `${next.account.name}${next.account.username ? ` (@${next.account.username})` : ''}`);
    // Fill in reactions on every post now, not at tomorrow's daily refresh.
    refreshAllMetricsNow();
    refresh();
  }
  return next;
}

export async function signOutReaderAction() {
  const admin = await requireAdmin();
  const account = readerAccount();
  await signOutReader();
  log(admin, 'Signed out reader account', account?.name);
  refresh();
}
