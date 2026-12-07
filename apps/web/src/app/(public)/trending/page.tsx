import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { FeedPost } from '@/components/FollowingFeed';
import { PanelSkeleton } from '@/components/Skeletons';
import { currentUser } from '@/server/auth';
import { loadTrendingPage, TRENDING_MIN_REACTIONS, TRENDING_MIN_TALLY, TRENDING_PAGE } from '@/server/feed';

export const metadata: Metadata = {
  title: 'Trending Telegram posts',
  description: 'The Telegram posts getting the most attention on Tally right now, ranked by likes, saves, reactions, forwards and views.',
  alternates: { canonical: '/trending' },
};

export default function TrendingPage() {
  return (
    <div className="trending-page">
      <div className="page-head">
        <div>
          <h1>Trending</h1>
          <p className="page-head-desc">
            This week’s posts with more than {TRENDING_MIN_REACTIONS} reactions, or {TRENDING_MIN_TALLY} likes and saves on Tally, ranked by how much attention they’re getting.
          </p>
        </div>
      </div>
      <Suspense fallback={<PanelSkeleton rows={3} />}>
        <Trending />
      </Suspense>
    </div>
  );
}

async function Trending() {
  const viewer = await currentUser();
  const posts = await loadTrendingPage(viewer);
  if (posts.length === 0) {
    return (
      <p className="panel muted ffeed-empty">
        Nothing is trending right now. Posts from the last 7 days with more than {TRENDING_MIN_REACTIONS} reactions, or {TRENDING_MIN_TALLY} likes and saves on Tally, show up here. <Link href="/explore">Explore channels</Link>
      </p>
    );
  }
  return (
    <>
      <ol className="ffeed">
        {posts.map((p, i) => (
          <FeedPost key={p.id} post={p} rank={i + 1} />
        ))}
      </ol>
      {posts.length >= TRENDING_PAGE ? <p className="faint small trending-cap">The top {TRENDING_PAGE} posts.</p> : null}
    </>
  );
}
