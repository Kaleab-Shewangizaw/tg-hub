import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { RecapPageView } from '@/components/RecapPageView';
import { PanelSkeleton } from '@/components/Skeletons';
import { parseYear } from '@/components/YearList';
import { currentUser } from '@/server/auth';
import { profileSubject } from '@/server/cards';
import { loadPublicProfile } from '@/server/profile';
import * as repo from '@/server/repo';

export async function generateMetadata({ params }: PageProps<'/u/[handle]/recap'>): Promise<Metadata> {
  const { handle } = await params;
  const u = repo.getUserByHandle(decodeURIComponent(handle));
  if (!u?.profilePublic || u.suspendedAt) return { title: 'Recap' };
  return { title: `${u.name} · Recap`, description: `${u.name}’s year on Telegram as cards.`, robots: { index: false } };
}

export default function ProfileRecapRoute({ params, searchParams }: PageProps<'/u/[handle]/recap'>) {
  return (
    <Suspense fallback={<PanelSkeleton rows={3} />}>
      <Recap params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** A person's year across all their channels, as cards. */
async function Recap({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { handle } = await params;
  const { year } = await searchParams;
  const viewer = await currentUser();
  const p = loadPublicProfile(decodeURIComponent(handle), viewer, new Date(), parseYear(year));
  if (!p || p.isBot) notFound();
  return <RecapPageView subject={profileSubject(p)} mine={p.isOwner} />;
}
