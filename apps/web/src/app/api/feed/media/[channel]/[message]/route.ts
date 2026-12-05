import { currentUser } from '@/server/auth';
import { isLiveReadable, readImage } from '@/server/liveFeed';
import { clientIp } from '@/server/rateLimit';
import * as repo from '@/server/repo';

/**
 * GET /api/feed/media/<channel id>/<message id>[?small]: a picture (or a 320px thumbnail) from a post in the
 * dashboard feed, read from Telegram on request and never stored (see
 * server/liveFeed.ts). Only for posts Tally tracks in channels that are
 * public on Telegram (anyone can see them on t.me) and whose page opens on
 * Tally; post pages and Trending are public, so signed-out visitors may load
 * them too, with a lower per-IP limit. Also the new picture from a "channel
 * photo changed" message Tally recorded, for that day's card on the grid.
 */

const WINDOW_MS = 60_000;
const PER_MINUTE = { user: 240, anonymous: 120 };
const g = globalThis as unknown as { __tallyFeedMediaHits?: Map<string, { n: number; start: number }> };
const hits = (g.__tallyFeedMediaHits ??= new Map());

function allowed(who: string, max: number, now = Date.now()): boolean {
  const h = hits.get(who);
  if (!h || now - h.start >= WINDOW_MS) {
    if (hits.size > 5_000) hits.clear();
    hits.set(who, { n: 1, start: now });
    return true;
  }
  h.n += 1;
  return h.n <= max;
}

function mimeOf(b: Buffer): string | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

export async function GET(req: Request, ctx: { params: Promise<{ channel: string; message: string }> }) {
  const user = await currentUser();
  const { channel: channelId, message } = await ctx.params;
  if (!/^\d{1,10}$/.test(message)) return new Response('Not found', { status: 404 });
  const channel = repo.getChannel(channelId);
  if (!channel || !isLiveReadable(channel) || (channel.userId !== user?.id && !repo.channelOwnerVisible(channel.id) && !(user && repo.isChannelAdmin(channel.id, user.id)))) return new Response('Not found', { status: 404 });
  const from = repo.channelHasMessage(channel.id, message) ? 'post' : repo.channelHasPhotoChange(channel.id, message) ? 'photo-change' : null;
  if (!from) return new Response('Not found', { status: 404 });
  if (!allowed(user ? `u:${user.id}` : `ip:${clientIp(req.headers)}`, user ? PER_MINUTE.user : PER_MINUTE.anonymous)) return new Response('Too many requests', { status: 429, headers: { 'Retry-After': '60' } });

  const body = await readImage(channel, Number(message), new URL(req.url).searchParams.has('small'), from);
  const mime = body ? mimeOf(body) : null;
  if (!body || !mime) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'private, max-age=60' } });
  return new Response(new Uint8Array(body), {
    headers: {
      'Content-Type': mime,
      // The browser may keep it a while; Tally itself keeps it only in memory.
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
    },
  });
}
