import 'server-only';
// Import from the package root only: Next.js loads `telegram` as an external
// package, and Node can't resolve its subpaths (no "exports" map).
import { Api, helpers, Logger, password, sessions, TelegramClient } from 'telegram';
import type { LogLevel } from 'telegram/extensions/Logger';
import { botSettings } from './botSettings';
import * as repo from './repo';

/**
 * The reader account: an ordinary Telegram account that Tally reads channels
 * with, next to the bot. Telegram leaves reaction counts out of the messages
 * it gives bots (and refuses bots the methods that would return them), so
 * only a user account can read the reactions on posts from before the bot
 * joined, or refresh them later. Views, forwards and history work either way.
 *
 * An admin signs it in once from Admin → Bot: phone number, the code Telegram
 * sends, and the 2-step password if the account has one. The session is kept
 * in the database. It gives full access to that account, so use one made just
 * for this, never a personal account.
 *
 * Public channels are read without joining. For a private channel, the
 * reader account must be a member; otherwise that channel is read by the bot,
 * as before.
 */

const SESSION_KEY = 'runtime.readerSession';
const PENDING_KEY = 'runtime.readerPending';
const ERROR_KEY = 'runtime.readerError';
const PENDING_MINUTES = 10;

export interface ReaderAccount {
  name: string;
  username: string | null;
  /** The last digits only. */
  phoneHint: string;
  signedInAt: string;
}

interface Saved extends ReaderAccount {
  session: string;
  userId: string;
}

interface Pending {
  phone: string;
  phoneCodeHash: string;
  session: string;
  stage: 'code' | 'password';
  via: 'app' | 'sms';
  hint: string | null;
  expiresAt: string;
}

export type ReaderStep =
  | { step: 'phone'; error: string | null }
  | { step: 'code'; via: 'app' | 'sms'; error: string | null }
  | { step: 'password'; hint: string | null; error: string | null }
  | { step: 'done'; account: ReaderAccount };

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(repo.getAppSetting(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

export function readerAccount(): ReaderAccount | null {
  const s = readJson<Saved>(SESSION_KEY);
  return s ? { name: s.name, username: s.username, phoneHint: s.phoneHint, signedInAt: s.signedInAt } : null;
}

/** Why the reader account stopped working (signed out elsewhere, deleted), if it did. */
export function readerError(): string | null {
  return repo.getAppSetting(ERROR_KEY);
}

/** Where an unfinished sign-in stands, so the admin page can pick it up after a reload. */
export function readerPendingStep(): ReaderStep | null {
  const p = pending();
  if (!p) return null;
  return p.stage === 'code' ? { step: 'code', via: p.via, error: null } : { step: 'password', hint: p.hint, error: null };
}

function pending(): Pending | null {
  const p = readJson<Pending>(PENDING_KEY);
  if (!p) return null;
  if (Date.parse(p.expiresAt) < Date.now()) {
    repo.setAppSetting(PENDING_KEY, null);
    return null;
  }
  return p;
}

function credentials(): { apiId: number; apiHash: string } | null {
  const s = botSettings();
  return s.apiId && s.apiHash ? { apiId: Number(s.apiId), apiHash: s.apiHash } : null;
}

function newClient(session: string, creds: { apiId: number; apiHash: string }): TelegramClient {
  return new TelegramClient(new sessions.StringSession(session), creds.apiId, creds.apiHash, {
    connectionRetries: 3,
    floodSleepThreshold: 120,
    baseLogger: new Logger('error' as LogLevel),
  });
}

const saveSession = (client: TelegramClient) => client.session.save() as unknown as string;
const errorCode = (e: unknown) => (e as { errorMessage?: string })?.errorMessage ?? (e instanceof Error ? e.message : String(e));

/** The session is gone for good: Telegram ended it, or the account was deleted. */
export function isReaderRevoked(e: unknown): boolean {
  return /AUTH_KEY_UNREGISTERED|AUTH_KEY_INVALID|SESSION_REVOKED|SESSION_EXPIRED|USER_DEACTIVATED/.test(errorCode(e));
}

/** Drop a session Telegram no longer accepts, and say why on the admin page. */
export function dropRevokedReader(e: unknown) {
  const account = readerAccount();
  repo.setAppSetting(SESSION_KEY, null);
  repo.setAppSetting(ERROR_KEY, `${account ? `${account.name} was` : 'The reader account was'} signed out by Telegram (${errorCode(e)}). Sign in again to keep reading reactions.`);
}

/** A connected client for the reader account, or null when none is signed in. */
export async function connectReader(): Promise<TelegramClient | null> {
  const saved = readJson<Saved>(SESSION_KEY);
  const creds = credentials();
  if (!saved || !creds) return null;
  const client = newClient(saved.session, creds);
  await client.connect();
  return client;
}

const access = ((globalThis as unknown as { __tallyReaderAccess?: Map<string, string> }).__tallyReaderAccess ??= new Map());

/**
 * The channel as the reader account sees it. Access hashes are per account,
 * so the bot's can't be reused: a public channel is looked up by its
 * @username, a private one among the reader's own chats.
 */
export async function resolveChannelAsReader(client: TelegramClient, bareId: string, handle: string | null): Promise<Api.InputChannel> {
  const known = access.get(bareId);
  if (known) return new Api.InputChannel({ channelId: helpers.returnBigInt(bareId), accessHash: helpers.returnBigInt(known) });
  let hash: string | null = null;
  if (handle) {
    try {
      const r = await client.invoke(new Api.contacts.ResolveUsername({ username: handle }));
      const chat = r.chats.find((c): c is Api.Channel => c instanceof Api.Channel && c.id.toString() === bareId);
      if (chat?.accessHash) hash = chat.accessHash.toString();
    } catch (e) {
      if (isReaderRevoked(e)) throw e;
    }
  }
  if (!hash) {
    for await (const d of client.iterDialogs({})) {
      const e = d.entity;
      if (e instanceof Api.Channel && e.id.toString() === bareId && e.accessHash) {
        hash = e.accessHash.toString();
        break;
      }
    }
  }
  if (!hash) throw new Error('READER_NOT_MEMBER');
  access.set(bareId, hash);
  return new Api.InputChannel({ channelId: helpers.returnBigInt(bareId), accessHash: helpers.returnBigInt(hash) });
}

// ─── Signing in ──────────────────────────────────────────────────────────────

function signInError(e: unknown): string {
  const code = errorCode(e);
  if (/PHONE_NUMBER_INVALID/.test(code)) return 'Telegram doesn’t recognise that phone number. Include the country code, like +251 91 234 5678.';
  if (/PHONE_NUMBER_BANNED/.test(code)) return 'Telegram has banned this phone number.';
  if (/PHONE_NUMBER_FLOOD|FLOOD_WAIT|PHONE_PASSWORD_FLOOD/.test(code)) return 'Telegram asked us to wait before trying again. Try again later.';
  if (/PHONE_CODE_INVALID/.test(code)) return 'That code isn’t right. Check it and try again.';
  if (/PHONE_CODE_EXPIRED/.test(code)) return 'That code has expired. Start again to get a new one.';
  if (/PASSWORD_HASH_INVALID/.test(code)) return 'That password isn’t right.';
  if (/API_ID_INVALID/.test(code)) return 'Telegram rejected the api_id / api_hash. Check them under Channel history.';
  return `Telegram said: ${code.slice(0, 120)}`;
}

/** Step 1: Telegram sends a login code to the account (in the Telegram app, or by SMS). */
export async function startReaderSignIn(phoneInput: string): Promise<ReaderStep> {
  const creds = credentials();
  if (!creds) return { step: 'phone', error: 'Save the api_id and api_hash under Channel history first.' };
  const phone = phoneInput.replace(/[^\d+]/g, '');
  if (!/^\+?\d{7,15}$/.test(phone)) return { step: 'phone', error: 'Enter the full phone number with its country code, like +251 91 234 5678.' };
  const client = newClient('', creds);
  try {
    await client.connect();
    const r = await client.sendCode(creds, phone);
    const via = r.isCodeViaApp ? 'app' : 'sms';
    const p: Pending = { phone, phoneCodeHash: r.phoneCodeHash, session: saveSession(client), stage: 'code', via, hint: null, expiresAt: new Date(Date.now() + PENDING_MINUTES * 60_000).toISOString() };
    repo.setAppSetting(PENDING_KEY, JSON.stringify(p));
    return { step: 'code', via, error: null };
  } catch (e) {
    return { step: 'phone', error: signInError(e) };
  } finally {
    await client.disconnect().catch(() => {});
  }
}

/** Step 2: the code. Accounts with a 2-step password go on to step 3. */
export async function submitReaderCode(codeInput: string): Promise<ReaderStep> {
  const p = pending();
  const creds = credentials();
  if (!p || p.stage !== 'code' || !creds) return { step: 'phone', error: 'That sign-in timed out. Start again.' };
  const code = codeInput.replace(/\D/g, '');
  if (!code) return { step: 'code', via: p.via, error: 'Enter the code Telegram sent.' };
  const client = newClient(p.session, creds);
  try {
    await client.connect();
    const r = await client.invoke(new Api.auth.SignIn({ phoneNumber: p.phone, phoneCodeHash: p.phoneCodeHash, phoneCode: code }));
    if (r instanceof Api.auth.AuthorizationSignUpRequired) {
      repo.setAppSetting(PENDING_KEY, null);
      return { step: 'phone', error: 'This number has no Telegram account yet. Create one in the Telegram app first, then sign in here.' };
    }
    return finish(client, r.user, p.phone);
  } catch (e) {
    const c = errorCode(e);
    if (c === 'SESSION_PASSWORD_NEEDED') {
      const info = await client.invoke(new Api.account.GetPassword()).catch(() => null);
      const hint = info?.hint ?? null;
      repo.setAppSetting(PENDING_KEY, JSON.stringify({ ...p, stage: 'password', hint, session: saveSession(client) } satisfies Pending));
      return { step: 'password', hint, error: null };
    }
    if (/PHONE_CODE_EXPIRED/.test(c)) {
      repo.setAppSetting(PENDING_KEY, null);
      return { step: 'phone', error: signInError(e) };
    }
    return { step: 'code', via: p.via, error: signInError(e) };
  } finally {
    await client.disconnect().catch(() => {});
  }
}

/** Step 3: the account's 2-step verification password. */
export async function submitReaderPassword(pw: string): Promise<ReaderStep> {
  const p = pending();
  const creds = credentials();
  if (!p || p.stage !== 'password' || !creds) return { step: 'phone', error: 'That sign-in timed out. Start again.' };
  if (!pw) return { step: 'password', hint: p.hint, error: 'Enter the password.' };
  const client = newClient(p.session, creds);
  try {
    await client.connect();
    const info = await client.invoke(new Api.account.GetPassword());
    const r = await client.invoke(new Api.auth.CheckPassword({ password: await password.computeCheck(info, pw) }));
    if (r instanceof Api.auth.AuthorizationSignUpRequired) return { step: 'phone', error: 'This number has no Telegram account yet.' };
    return finish(client, r.user, p.phone);
  } catch (e) {
    return { step: 'password', hint: p.hint, error: signInError(e) };
  } finally {
    await client.disconnect().catch(() => {});
  }
}

function finish(client: TelegramClient, user: Api.TypeUser, phone: string): ReaderStep {
  repo.setAppSetting(PENDING_KEY, null);
  if (!(user instanceof Api.User) || user.bot) return { step: 'phone', error: 'That isn’t a regular Telegram account.' };
  const account: ReaderAccount = {
    name: [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.username || 'Telegram account',
    username: user.username ?? null,
    phoneHint: phone.slice(-4),
    signedInAt: new Date().toISOString(),
  };
  repo.setAppSetting(SESSION_KEY, JSON.stringify({ ...account, session: saveSession(client), userId: user.id.toString() } satisfies Saved));
  repo.setAppSetting(ERROR_KEY, null);
  access.clear();
  return { step: 'done', account };
}

export function cancelReaderSignIn() {
  repo.setAppSetting(PENDING_KEY, null);
}

/** End the session on Telegram's side too, so it shows up nowhere afterwards. */
export async function signOutReader() {
  const client = await connectReader().catch(() => null);
  if (client) {
    await client.invoke(new Api.auth.LogOut()).catch(() => {});
    await client.disconnect().catch(() => {});
  }
  repo.setAppSetting(SESSION_KEY, null);
  repo.setAppSetting(ERROR_KEY, null);
  access.clear();
}
