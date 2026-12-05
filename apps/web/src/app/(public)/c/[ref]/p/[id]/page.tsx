import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { postPath } from '@/components/channelPath';
import { PostView } from '@/components/PostView';
import { PanelSkeleton } from '@/components/Skeletons';
import { currentUser } from '@/server/auth';
import { loadPostPage } from '@/server/feed';
import * as repo from '@/server/repo';

export async function generateMetadata({ params }: PageProps<'/c/[ref]/p/[id]'>): Promise<Metadata> {
  const { ref, id } = await params;
  const channel = repo.findChannelByRef(decodeURIComponent(ref));
  const owner = channel?.userId ? repo.getUser(channel.userId) : null;
  const post = channel && !channel.hidden && owner?.profilePublic && !owner.suspendedAt && /^\d{1,10}$/.test(id) ? repo.getFeedPost(channel.id, id, null) : null;
  if (!channel || !post) return { title: 'Post' };
  const text = (post.textPreview ?? '').replace(/\s+/g, ' ').trim();
  const title = text ? `${channel.title}: “${text.length > 60 ? `${text.slice(0, 59)}…` : text}”` : `A post in ${channel.title}`;
  const description = text ? text.slice(0, 200) : `A post in ${channel.title}${channel.handle ? ` (@${channel.handle})` : ''} on Telegram.`;
  const url = postPath(channel, post.externalId);
  return { title, description, alternates: { canonical: url }, openGraph: { type: 'article', title, description, url, siteName: 'Tally' }, twitter: { card: 'summary', title, description } };
}

export default function PostPageRoute({ params }: PageProps<'/c/[ref]/p/[id]'>) {
  return (
    <Suspense fallback={<PanelSkeleton rows={2} />}>
      <Post params={params} />
    </Suspense>
  );
}

async function Post({ params }: { params: Promise<{ ref: string; id: string }> }) {
  const { ref, id } = await params;
  const viewer = await currentUser();
  const page = await loadPostPage(decodeURIComponent(ref), id, viewer);
  if (!page) notFound();
  return <PostView page={page} />;
}
