import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ChannelCard } from '@/components/ChannelCard';
import { PanelSkeleton } from '@/components/Skeletons';
import { requireUser } from '@/server/auth';
import { loadStarredChannels } from '@/server/profile';

export const metadata: Metadata = { title: 'Starred channels' };

export default function StarsPage() {
  return (
    <Suspense fallback={<PanelSkeleton rows={2} />}>
      <Stars />
    </Suspense>
  );
}

async function Stars() {
  const user = await requireUser();
  const channels = loadStarredChannels(user);
  return (
    <>
      <div className="page-head rise">
        <div>
          <h1>Starred channels</h1>
          <p className="page-head-desc">
            {channels.length === 0 ? 'Channels you star show up here. Only you can see this list.' : `${channels.length} ${channels.length === 1 ? 'channel' : 'channels'} · only you can see this list`}
          </p>
        </div>
      </div>
      {channels.length === 0 ? (
        <div className="onboard">
          <h1>No stars yet</h1>
          <p className="muted">Star a channel to keep it close. You’ll find them all here.</p>
          <div className="onboard-ctas">
            <Link href="/explore?tab=channels" className="btn btn-accent">
              Explore channels
            </Link>
          </div>
        </div>
      ) : (
        <ul className="cc-list">
          {channels.map((c, i) => (
            <ChannelCard
              key={c.id}
              c={c}
              index={i}
              signedIn
              byline={
                <>
                  by <Link href={`/u/${c.owner.handle}`}>{c.owner.name}</Link>
                </>
              }
            />
          ))}
        </ul>
      )}
    </>
  );
}
