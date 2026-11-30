import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ChannelView } from '@/components/ChannelView';
import { channelPath } from '@/components/channelPath';
import { PanelSkeleton } from '@/components/Skeletons';
import { parseYear } from '@/components/YearList';
import { currentUser } from '@/server/auth';
import { channelMeta, loadChannelPage } from '@/server/channelPage';
import { capabilitiesFor } from '@/server/platforms';

export async function generateMetadata({ params }: PageProps<'/c/[ref]'>): Promise<Metadata> {
  const { ref } = await params;
  const c = channelMeta(decodeURIComponent(ref));
  if (!c) return { title: 'Channel' };
  const title = `${c.title} · ${c.ownerName}`;
  const description = `${c.title}${c.handle ? ` (@${c.handle})` : ''}, a Telegram channel by ${c.ownerName}: ${c.posts.toLocaleString('en-US')} posts on record. Activity and stats on Tally.`;
  return {
    title,
    description,
    alternates: { canonical: channelPath(c) },
    openGraph: { type: 'website', title, description, url: channelPath(c), siteName: 'Tally' },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default function ChannelPageRoute({ params, searchParams }: PageProps<'/c/[ref]'>) {
  return (
    <Suspense fallback={<PanelSkeleton rows={3} />}>
      <Channel params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Channel({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ref } = await params;
  const { year } = await searchParams;
  const viewer = await currentUser();
  const c = loadChannelPage(decodeURIComponent(ref), viewer, new Date(), parseYear(year));
  if (!c) notFound();
  return <ChannelView c={c} capabilities={capabilitiesFor('telegram')} signedIn={!!viewer} path={channelPath(c)} />;
}
