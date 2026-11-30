import { ExportFormatError } from '@emberly/telegram';
import { userFromRequest } from '@/server/auth';
import { checkMedals } from '@/server/notify';
import { consume } from '@/server/rateLimit';
import { sameOrigin } from '@/server/requests';
import * as tg from '@/server/telegram';

/**
 * Telegram Desktop export upload (result.json, sent as the raw request body).
 *
 * This is a route rather than a server action so that only this endpoint
 * accepts large bodies (exports can be several MB); server actions stay at a
 * small limit. The body is read with a hard cap, so an oversized or endless
 * upload is cut off instead of being buffered.
 */

export const MAX_EXPORT_BYTES = 20 * 1024 * 1024;

const json = (body: { message?: string; error?: string }, status = 200) => Response.json(body, { status });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'Cross-site request refused.' }, 403);
  const user = userFromRequest(request);
  if (!user) return json({ error: 'Sign in to import.' }, 401);
  if (!consume([{ key: `import-user:${user.id}`, max: 20, windowMs: 60 * 60_000 }]).ok) {
    return json({ error: 'Too many imports in the last hour. Try again later.' }, 429);
  }

  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_EXPORT_BYTES) return json({ error: 'That file is larger than 20 MB. Export without media (JSON only).' }, 413);
  const text = await readCapped(request, MAX_EXPORT_BYTES);
  if (text === null) return json({ error: 'That file is larger than 20 MB. Export without media (JSON only).' }, 413);
  if (!text.trim()) return json({ error: 'Choose the result.json file from your Telegram export.' }, 400);

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return json({ error: 'That file isn’t valid JSON. In Telegram Desktop, choose “Machine-readable JSON” as the format.' }, 400);
  }
  try {
    const r = tg.importTelegramExport(user, parsed);
    // Medals already earned in imported history are recorded without messaging.
    await checkMedals(user.id, { silent: true }).catch(() => {});
    return json({ message: `Imported ${r.added} post${r.added === 1 ? '' : 's'} into ${r.channelTitle}${r.updated ? ` (${r.updated} already recorded)` : ''}.` });
  } catch (e) {
    return json({ error: e instanceof ExportFormatError || e instanceof Error ? e.message : 'Import failed.' }, 400);
  }
}

/** The body as text, or null once it passes `max` bytes. */
async function readCapped(request: Request, max: number): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
