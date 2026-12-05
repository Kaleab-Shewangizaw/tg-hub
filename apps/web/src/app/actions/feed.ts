'use server';

import { forYouItems } from '@/components/FollowingFeed';
import { requireUser } from '@/server/auth';
import { loadForYou } from '@/server/feed';

/**
 * The next batch of the For you feed, rendered: `seed` is the visit's,
 * `exclude` every post it has shown so far, `dividerShown` whether "you're all
 * caught up" is already on the page.
 */
export async function moreForYou(seed: number, exclude: string[], dividerShown: boolean) {
  const user = await requireUser();
  if (!Number.isInteger(seed) || !Array.isArray(exclude) || exclude.length > 2_000 || !exclude.every((id) => typeof id === 'string' && id.length <= 64)) {
    return { node: null, ids: [], done: true, dividerShown };
  }
  const batch = await loadForYou(user, { seed, exclude: new Set(exclude) });
  const { node, dividerShown: shown } = forYouItems(batch, dividerShown);
  return { node, ids: batch.ids, done: batch.done, dividerShown: shown };
}
