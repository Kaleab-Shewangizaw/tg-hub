import { timingSafeEqual } from 'node:crypto';
import { config } from '@/server/config';
import { runCleanupIfDue } from '@/server/cleanup';
import { runReminderJob } from '@/server/reminders';

/**
 * Run the reminder job. Call every 15 minutes from any scheduler (Vercel
 * Cron, GitHub Actions, systemd timer, `pnpm reminders:run`) with
 * `Authorization: Bearer $CRON_SECRET`. Safe to retry or overlap.
 */
function authorized(request: Request): boolean {
  const expected = config.cronSecret;
  const got = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!expected || !got) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(request: Request) {
  if (!config.cronSecret) return Response.json({ error: 'CRON_SECRET is not set.' }, { status: 503 });
  if (!authorized(request)) return Response.json({ error: 'Forbidden' }, { status: 403 });
  const summary = await runReminderJob(new Date());
  // With TALLY_BACKGROUND=off this endpoint is the only scheduler, so it also does the daily cleanup.
  const cleanup = runCleanupIfDue();
  return Response.json({ ...summary, ...(cleanup ? { cleanup } : {}) });
}

export const GET = handle;
export const POST = handle;
