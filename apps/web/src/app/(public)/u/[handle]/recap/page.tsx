import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { RecapPageView } from '@/components/RecapPageView';
import { PanelSkeleton } from '@/components/Skeletons';
import { parseYear } from '@/components/YearList';
import { currentUser } from '@/server/auth';
import { profileSubject, recapYear } from '@/server/cards';
import { warmRecapAfter } from '@/server/cardSubjects';
import { loadPublicProfile } from '@/server/profile';

export const metadata: Metadata = { title: 'Your recap', robots: { index: false } };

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
  // The recap is the person's own: nobody else sees it.
  if (!p || p.isBot || !p.isOwner) notFound();
  if (viewer) warmRecapAfter(p.handle, viewer, recapYear(p.dashboard));
  return <RecapPageView subject={profileSubject(p)} mine />;
}
