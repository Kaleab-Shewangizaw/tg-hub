import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Avatar } from '@/components/Avatar';
import { ChannelCard } from '@/components/ChannelCard';
import { HiddenChip } from '@/components/ChannelVisibility';
import { monthYear } from '@/components/ProfileView';
import { PanelSkeleton } from '@/components/Skeletons';
import { currentUser } from '@/server/auth';
import { loadCreatorChannels } from '@/server/profile';
import * as repo from '@/server/repo';

export async function generateMetadata({ params }: PageProps<'/u/[handle]/channels'>): Promise<Metadata> {
  const { handle } = await params;
  const u = repo.getUserByHandle(decodeURIComponent(handle));
  if (!u?.profilePublic || u.suspendedAt) return { title: 'Channels' };
  return { title: `${u.name}’s channels`, description: `The Telegram channels ${u.name} tracks on Tally.` };
}

export default function CreatorChannelsPage({ params }: PageProps<'/u/[handle]/channels'>) {
  return (
    <Suspense fallback={<PanelSkeleton rows={2} />}>
      <Channels params={params} />
    </Suspense>
  );
}

async function Channels({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const viewer = await currentUser();
  const data = loadCreatorChannels(decodeURIComponent(handle), viewer);
  if (!data) notFound();
  const { profile: p, channels } = data;

  return (
    <div className="creator-channels">
      <Link href={`/u/${p.handle}`} className="follows-who">
        <Avatar name={p.name} seed={p.handle} src={p.avatarUrl} size={40} />
        <span>
          <strong>{p.name}</strong>
          <span className="faint small">@{p.handle}</span>
        </span>
      </Link>

      <div className="page-head">
        <div>
          <h1>Channels</h1>
          <p className="page-head-desc">
            {channels.length === 0
              ? `${p.name} hasn’t connected a channel yet.`
              : `${channels.length} ${channels.length === 1 ? 'channel' : 'channels'}${p.creatorSince ? ` · creator since ${monthYear(p.creatorSince)}` : ''}`}
          </p>
        </div>
      </div>

      <ul className="cc-list">
        {channels.map((c, i) => (
          <ChannelCard
            key={c.id}
            c={c}
            index={i}
            signedIn={!!viewer}
            tag={c.contributor ? <span className="chip chip-accent pchannel-tag">Contributor</span> : c.hidden ? <HiddenChip /> : null}
            byline={
              c.contributor ? (
                <>
                  connected by <Link href={`/u/${c.contributor.ownerHandle}`}>{c.contributor.ownerName}</Link>
                </>
              ) : null
            }
          />
        ))}
      </ul>
    </div>
  );
}
