import 'server-only';
import { KEYS } from './botSettings';
import * as repo from './repo';

/**
 * Daily housekeeping: expired sessions, used link tokens, old rate-limit
 * counters, processed update ids and so on (see repo.purgeExpired). Called
 * often, from the background worker and the cron endpoint; it does the work
 * at most once a day.
 */
const EVERY_MS = 24 * 60 * 60_000;

export function runCleanupIfDue(now = new Date()): Record<string, number> | null {
  const last = repo.getAppSetting(KEYS.lastCleanup);
  if (last && now.getTime() - Date.parse(last) < EVERY_MS) return null;
  repo.setAppSetting(KEYS.lastCleanup, now.toISOString());
  const removed = repo.purgeExpired(now);
  const total = Object.values(removed).reduce((a, b) => a + b, 0);
  if (total) console.log('[tally] cleanup removed', removed);
  return removed;
}
