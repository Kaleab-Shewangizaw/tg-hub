import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { RecapPageView } from '@/components/RecapPageView';
import { PanelSkeleton } from '@/components/Skeletons';
import { parseYear } from '@/components/YearList';
import { currentUser } from '@/server/auth';
import { channelSubject } from '@/server/cards';
import { channelMeta, loadChannelPage } from '@/server/channelPage';

export async function generateMetadata({ params }: PageProps<'/c/[ref]/recap'>): Promise<Metadata> {
  const { ref } = await params;
  const c = channelMeta(decodeURIComponent(ref));
  if (!c) return { title: 'Recap' };
  return { title: `${c.title} · Recap`, description: `${c.title}’s year on Telegram as cards: posts, streaks, reactions, medals and the top post.`, robots: { index: false } };
}

export default function RecapRoute({ params, searchParams }: PageProps<'/c/[ref]/recap'>) {
  return (
    <Suspense fallback={<PanelSkeleton rows={3} />}>
      <Recap params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Recap({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ref } = await params;
  const { year } = await searchParams;
  const viewer = await currentUser();
  const c = loadChannelPage(decodeURIComponent(ref), viewer, new Date(), parseYear(year));
  if (!c) notFound();
  return <RecapPageView subject={channelSubject(c)} mine={c.canEdit} />;
}
