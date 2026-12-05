import { currentUser } from '@/server/auth';
import * as repo from '@/server/repo';
import { sameOrigin } from '@/server/requests';

/**
 * POST /api/feed/seen {"ids": [post id, …]}: posts the signed-in person
 * scrolled past in the For you feed, so the next visit leads with new ones.
 * Only ids are kept, for two weeks (see repo.markPostsSeen). Sent with
 * navigator.sendBeacon too, when the tab is hidden.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response(null, { status: 403 });
  const user = await currentUser();
  if (!user) return new Response(null, { status: 401 });
  let ids: unknown;
  try {
    ids = (JSON.parse(await request.text()) as { ids?: unknown }).ids;
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!Array.isArray(ids) || ids.length > 200 || !ids.every((id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id))) return new Response(null, { status: 400 });
  repo.markPostsSeen(user.id, ids as string[]);
  return new Response(null, { status: 204 });
}
