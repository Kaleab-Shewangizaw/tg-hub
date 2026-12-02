import 'server-only';
import * as repo from './repo';

/**
 * What people type to say who they are: the email they signed up with, or the
 * @username of the Telegram account linked to their Tally account. Usernames
 * only ever come from Telegram itself (never typed into Tally), and each one
 * belongs to the account that has it now, so a username can't be claimed.
 */

/** "@ada", "ada", "t.me/ada" or "https://t.me/ada" → "ada"; null if it can't be a Telegram username. */
export function parseTelegramUsername(input: string): string | null {
  const u = input
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i, '')
    .replace(/^@/, '')
    .replace(/\/+$/, '');
  return /^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(u) ? u : null;
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

/** The account an email or Telegram @username names, or null. */
export function findAccountByIdentifier(identifier: string): repo.UserRecord | null {
  if (isEmail(identifier)) {
    const creds = repo.getUserCredentials(identifier.trim());
    return creds ? repo.getUser(creds.id) : null;
  }
  const username = parseTelegramUsername(identifier);
  return username ? repo.getUserByTelegramUsername(username) : null;
}
