import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProfileView } from '@/components/ProfileView';
import { parseYear } from '@/components/YearList';
import { currentUser } from '@/server/auth';
import { recapYear } from '@/server/cards';
import { warmRecapAfter } from '@/server/cardSubjects';
import { config } from '@/server/config';
import { loadPublicProfile, type PublicProfile } from '@/server/profile';
import * as repo from '@/server/repo';

export async function generateMetadata({ params }: PageProps<'/u/[handle]'>): Promise<Metadata> {
  const { handle } = await params;
  const u = repo.getUserByHandle(handle);
  if (!u?.profilePublic || u.suspendedAt) return { title: 'Profile' };
  const title = `${u.name} (@${u.handle})`;
  const description = u.bio ?? `${u.name}'s posting activity, streaks and medals on Tally.`;
  // The preview image comes from opengraph-image.tsx next to this page.
  return {
    title,
    description,
    alternates: { canonical: `/u/${u.handle}` },
    openGraph: { type: 'profile', title, description, url: `/u/${u.handle}`, username: u.handle, siteName: 'Tally' },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default function ProfilePage({ params, searchParams }: PageProps<'/u/[handle]'>) {
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <Profile params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Profile({ params, searchParams }: { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { handle } = await params;
  const { year } = await searchParams;
  const viewer = await currentUser();
  const profile = loadPublicProfile(decodeURIComponent(handle), viewer, new Date(), parseYear(year));
  if (!profile) notFound();
  // The recap is the owner's: get its cards drawn while they look at the page.
  if (profile.isOwner && !profile.isBot && viewer) warmRecapAfter(profile.handle, viewer, recapYear(profile.dashboard));
  return (
    <>
      {profile.isPublic ? <ProfileStructuredData p={profile} /> : null}
      <ProfileView p={profile} signedIn={!!viewer} />
    </>
  );
}

/** Tells search engines this page is about one person (schema.org ProfilePage), with their links. */
function ProfileStructuredData({ p }: { p: PublicProfile }) {
  const base = config.appUrl.replace(/\/$/, '');
  const url = `${base}/u/${encodeURIComponent(p.handle)}`;
  const data = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url,
    dateCreated: p.joinedAt,
    mainEntity: {
      '@type': 'Person',
      name: p.name,
      alternateName: `@${p.handle}`,
      identifier: p.handle,
      url,
      ...(p.bio ? { description: p.bio } : {}),
      ...(p.avatarUrl ? { image: p.avatarUrl.startsWith('/') ? `${base}${p.avatarUrl}` : p.avatarUrl } : {}),
      ...(p.website || p.socials.length ? { sameAs: [p.website, ...p.socials].filter(Boolean) } : {}),
    },
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

function ProfileSkeleton() {
  return (
    <div className="profile" aria-busy="true" aria-label="Loading">
      <div className="profile-side">
        <span className="skeleton profile-avatar" style={{ width: 112, height: 112, borderRadius: '50%' }} />
        <span className="skeleton" style={{ height: 24, width: 160, borderRadius: 6 }} />
        <span className="skeleton" style={{ height: 36, borderRadius: 8 }} />
      </div>
      <div className="profile-main">
        <span className="skeleton" style={{ height: 84 }} />
        <span className="skeleton" style={{ height: 140 }} />
        <span className="skeleton" style={{ height: 260 }} />
      </div>
    </div>
  );
}
