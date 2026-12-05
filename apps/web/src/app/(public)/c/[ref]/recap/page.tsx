import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { channelPath } from '@/components/channelPath';
import { RecapGallery } from '@/components/RecapCards';
import { PanelSkeleton } from '@/components/Skeletons';
import { parseYear, YearList } from '@/components/YearList';
import { IconChevron } from '@/components/icons';
import { currentUser } from '@/server/auth';
import { availableCards, CARD_KINDS } from '@/server/cards';
import { channelMeta, loadChannelPage } from '@/server/channelPage';
import { buildRecap } from '@/server/recap';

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

/** A channel's year as downloadable cards, all at once. */
async function Recap({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ref } = await params;
  const { year: yearParam } = await searchParams;
  const viewer = await currentUser();
  const c = loadChannelPage(decodeURIComponent(ref), viewer, new Date(), parseYear(yearParam));
  if (!c) notFound();
  const d = c.dashboard;
  const year = d.grid.year ?? Number(d.today.slice(0, 4));
  const recap = buildRecap(d, year);
  const kinds = availableCards(c, recap);
  const path = channelPath(c);

  return (
    <div className="recap-page">
      <Link href={path} className="back-btn">
        <IconChevron size={18} className="back-btn-icon" /> {c.title}
      </Link>
      <header className="recap-hero rise">
        <p className="recap-banner-eyebrow">{recap.partial ? `${year} so far` : `${year} is a wrap`}</p>
        <h1>{c.canEdit ? `Your ${year} recap` : `${c.title}’s ${year} recap`}</h1>
        <p>
          {recap.posts > 0
            ? `${recap.posts.toLocaleString('en-US')} posts on ${recap.activeDays.toLocaleString('en-US')} days, in ${kinds.length} cards. Open one to see it full size, or download it and post it.`
            : `Nothing posted in ${year} yet. Cards appear with the first post.`}
        </p>
      </header>
      <div className="recap-years">
        <YearList years={d.years} active={d.grid.year} href={`${path}/recap`} />
      </div>
      {kinds.length ? <RecapGallery base={path} year={year} cards={kinds.map((k) => ({ kind: k, ...CARD_KINDS[k] }))} /> : null}
    </div>
  );
}
