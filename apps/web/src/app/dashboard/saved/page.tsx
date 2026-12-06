import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { FeedPost } from '@/components/FollowingFeed';
import { PanelSkeleton } from '@/components/Skeletons';
import { requireUser } from '@/server/auth';
import { loadMarkedPosts } from '@/server/feed';

export const metadata: Metadata = { title: 'Saved posts' };

type Tab = 'saved' | 'liked';

const href = (tab: Tab, before?: string | null) => {
  const sp = new URLSearchParams();
  if (tab === 'liked') sp.set('tab', 'liked');
  if (before) sp.set('before', before);
  const q = sp.toString();
  return `/dashboard/saved${q ? `?${q}` : ''}`;
};

/**
 * The posts you saved, and the ones you liked, newest first: the feed keeps
 * moving, so this is where to find them again. Only you see these lists.
 */
export default function SavedPage({ searchParams }: PageProps<'/dashboard/saved'>) {
  return (
    <div className="trending-page">
      <div className="page-head">
        <div>
          <h1>Saved</h1>
          <p className="page-head-desc">Posts you saved and posts you liked, newest first. Only you can see these lists.</p>
        </div>
      </div>
      <Suspense fallback={<PanelSkeleton rows={3} />}>
        <Saved searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Saved({ searchParams }: { searchParams: PageProps<'/dashboard/saved'>['searchParams'] }) {
  const sp = await searchParams;
  const tab: Tab = sp.tab === 'liked' ? 'liked' : 'saved';
  const before = typeof sp.before === 'string' && sp.before.length <= 100 ? sp.before : null;
  return (
    <>
      <nav className="tabs" aria-label="Saved">
        <Link href={href('saved')} aria-current={tab === 'saved' ? 'page' : undefined} scroll={false}>
          Saved
        </Link>
        <Link href={href('liked')} aria-current={tab === 'liked' ? 'page' : undefined} scroll={false}>
          Liked
        </Link>
      </nav>
      <Suspense key={`${tab}-${before}`} fallback={<PanelSkeleton rows={3} />}>
        <Posts tab={tab} before={before} />
      </Suspense>
    </>
  );
}

async function Posts({ tab, before }: { tab: Tab; before: string | null }) {
  const user = await requireUser();
  const { posts, older } = await loadMarkedPosts(user, tab === 'liked' ? 'like' : 'save', before);
  if (posts.length === 0 && !before) {
    return (
      <p className="panel muted ffeed-empty">
        {tab === 'saved' ? 'Nothing saved yet. Tap the bookmark on any post to keep it here.' : 'No likes yet. Posts you like show up here.'}{' '}
        <Link href="/dashboard">Back to the feed</Link>
      </p>
    );
  }
  return (
    <>
      {posts.length > 0 ? (
        <ol className="ffeed">
          {posts.map((p) => (
            <FeedPost key={p.id} post={p} />
          ))}
        </ol>
      ) : null}
      {older ? (
        <Link href={href(tab, older)} className="btn btn-ghost ffeed-more">
          Older
        </Link>
      ) : null}
    </>
  );
}
