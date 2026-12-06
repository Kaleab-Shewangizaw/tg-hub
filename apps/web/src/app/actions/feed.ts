'use server';

import { forYouItems } from '@/components/FollowingFeed';
import { currentUser, requireUser } from '@/server/auth';
import { loadForYou, markPostAs } from '@/server/feed';
import type { PostCount, PostMark } from '@/server/repo';

/**
 * The next batch of the For you feed, rendered: `seed` is the visit's,
 * `exclude` every post it has shown so far, `dividerShown` whether "you're all
 * caught up" is already on the page. Signed out, the home page's feed.
 */
export async function moreForYou(seed: number, exclude: string[], dividerShown: boolean) {
  const user = await currentUser();
  if (!Number.isInteger(seed) || !Array.isArray(exclude) || exclude.length > 2_000 || !exclude.every((id) => typeof id === 'string' && id.length <= 64)) {
    return { node: null, ids: [], done: true, dividerShown };
  }
  const batch = await loadForYou(user, { seed, exclude: new Set(exclude) });
  const { node, dividerShown: shown } = forYouItems(batch, dividerShown);
  return { node, ids: batch.ids, done: batch.done, dividerShown: shown };
}

/**
 * Like or save a post, or take it back. Returns the post's count afterwards,
 * or null when it can't be. No refresh: the button shows the answer, and the
 * rest of the feed stays as it is.
 */
export async function markPostAction(kind: PostMark, postId: string, on: boolean): Promise<PostCount | null | 'needs-telegram'> {
  const user = await requireUser();
  if ((kind !== 'like' && kind !== 'save') || typeof postId !== 'string' || postId.length > 64 || typeof on !== 'boolean') return null;
  return markPostAs(user, kind, postId, on);
}
