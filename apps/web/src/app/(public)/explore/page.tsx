import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { Avatar } from '@/components/Avatar';
import { ChannelAvatar } from '@/components/ChannelAvatar';
import { ChannelCard } from '@/components/ChannelCard';
import { channelPath } from '@/components/channelPath';
import { ExploreSearch } from '@/components/ExploreSearch';
import { GridPreview } from '@/components/GridPreview';
import { IconFlame, IconStar, IconUsers } from '@/components/icons';
import { PanelSkeleton } from '@/components/Skeletons';
import { FollowButton } from '@/components/SocialButtons';
import { currentUser } from '@/server/auth';
import { loadExplore, loadExploreChannels, searchExplore } from '@/server/profile';

export const metadata: Metadata = {
  title: 'Explore Telegram creators and channels',
  description: 'Find Telegram creators to follow and channels to star: who is posting most, growing fastest and getting the most reactions this week.',
  alternates: { canonical: '/explore' },
};

export default function ExplorePage({ searchParams }: PageProps<'/explore'>) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Explore</h1>
          <p className="page-head-desc">Find Telegram creators to follow, and channels to star.</p>
        </div>
      </div>
      <Suspense fallback={<PanelSkeleton rows={2} />}>
        <Explore searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Explore({ searchParams }: { searchParams: PageProps<'/explore'>['searchParams'] }) {
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 60) : '';
  const tab = sp.tab === 'channels' ? 'channels' : 'creators';
  return (
    <div className="stack">
      <ExploreSearch />
      {q.trim() ? (
        <Results q={q.trim()} />
      ) : (
        <>
          <nav className="tabs" aria-label="Explore">
            <Link href="/explore" aria-current={tab === 'creators' ? 'page' : undefined} scroll={false}>
              Creators
            </Link>
            <Link href="/explore?tab=channels" aria-current={tab === 'channels' ? 'page' : undefined} scroll={false}>
              Channels
            </Link>
          </nav>
          {tab === 'channels' ? <Channels /> : <Creators />}
        </>
      )}
    </div>
  );
}

async function Channels() {
  const viewer = await currentUser();
  const channels = loadExploreChannels(viewer);
  if (channels.length === 0) {
    return (
      <div className="onboard">
        <h1>No public channels yet</h1>
        <p className="muted">Once creators connect a channel, it’ll show up here.</p>
      </div>
    );
  }
  return (
    <ul className="cc-list">
      {channels.map((c, i) => (
        <ChannelCard
          key={c.id}
          c={c}
          index={i}
          signedIn={!!viewer}
          byline={
            <>
              by <Link href={`/u/${c.owner.handle}`}>{c.owner.name}</Link>
            </>
          }
        />
      ))}
    </ul>
  );
}

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

async function Results({ q }: { q: string }) {
  const viewer = await currentUser();
  const { people, channels } = searchExplore(q, viewer);
  if (people.length === 0 && channels.length === 0) {
    return (
      <p className="xresults-empty muted" role="status">
        Nothing matches “{q}”. Try a name, a handle or a channel title.
      </p>
    );
  }
  return (
    <div className="xresults">
      {people.length > 0 ? (
        <section aria-labelledby="xr-people">
          <h2 id="xr-people" className="xresults-title">
            People <span className="faint">{people.length}</span>
          </h2>
          <ul className="xlist">
            {people.map((p) => (
              <li key={p.id} className="xrow">
                <Avatar name={p.name} seed={p.handle} src={p.avatarUrl} size={40} />
                <div className="xrow-main">
                  <Link href={`/u/${p.handle}`} className="xrow-link">
                    {p.name}
                  </Link>
                  <span className="faint small">
                    @{p.handle} · {count(p.followers, 'follower')}
                  </span>
                  {p.bio ? <span className="xrow-bio small muted">{p.bio}</span> : null}
                </div>
                {p.isViewer ? <span className="chip">You</span> : <FollowButton handle={p.handle} following={p.viewerFollows} signedIn={!!viewer} size="sm" />}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {channels.length > 0 ? (
        <section aria-labelledby="xr-channels">
          <h2 id="xr-channels" className="xresults-title">
            Channels <span className="faint">{channels.length}</span>
          </h2>
          <ul className="xlist">
            {channels.map((c) => (
              <li key={c.id} className="xrow">
                <ChannelAvatar src={c.photoUrl} title={c.title} size={40} />
                <div className="xrow-main">
                  <Link href={channelPath(c)} className="xrow-link">
                    {c.title}
                  </Link>
                  <span className="faint small">
                    {c.handle ? `@${c.handle}` : 'Private channel'} · by <Link href={`/u/${c.owner.handle}`}>{c.owner.name}</Link>
                  </span>
                </div>
                <span className="xrow-stats small muted">
                  {c.memberCount != null ? (
                    <span title="Subscribers">
                      <IconUsers size={14} /> {c.memberCount.toLocaleString('en-US')}
                    </span>
                  ) : null}
                  <span title="Stars">
                    <IconStar size={14} /> {c.stars.toLocaleString('en-US')}
                  </span>
                  <span>{count(c.posts, 'post')}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

async function Creators() {
  const viewer = await currentUser();
  const cards = loadExplore(viewer);
  if (cards.length === 0) {
    return (
      <div className="onboard">
        <h1>No public creators yet</h1>
        <p className="muted">Once creators connect a channel, they’ll show up here.</p>
      </div>
    );
  }
  return (
    <ul className="explore">
      {cards.map((c) => (
        <li key={c.id} className="xcard">
          <div className="xcard-top">
            <Avatar name={c.name} seed={c.handle} src={c.avatarUrl} size={44} />
            <div className="xcard-names">
              <Link href={`/u/${c.handle}`} className="xcard-link">
                {c.name}
              </Link>
              <span className="faint small">
                @{c.handle}
                {c.contributorOf ? <span className="chip chip-accent xcard-tag">Contributor</span> : null}
              </span>
            </div>
            {c.isViewer ? <span className="chip">You</span> : <FollowButton handle={c.handle} following={c.viewerFollows} signedIn={!!viewer} size="sm" />}
          </div>
          {c.bio ? <p className="xcard-bio">{c.bio}</p> : null}
          <div className="xcard-grid">
            <GridPreview grid={c.grid} weeks={22} />
          </div>
          <p className="xcard-foot">
            {c.streak.current > 0 ? (
              <span className="xcard-streak">
                <IconFlame size={13} /> {c.streak.current} {c.streak.unit}
                {c.streak.current === 1 ? '' : 's'}
              </span>
            ) : null}
            <span>
              {c.followers} {c.followers === 1 ? 'follower' : 'followers'}
            </span>
            {c.contributorOf ? <span>Helps run {c.contributorOf === 1 ? 'a channel' : `${c.contributorOf} channels`}</span> : <span>{c.posts} posts</span>}
          </p>
        </li>
      ))}
    </ul>
  );
}
