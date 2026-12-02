import Link from 'next/link';
import type { ActivityGrid } from '@emberly/core';
import { Avatar } from './Avatar';
import { ChannelAvatar } from './ChannelAvatar';
import { channelPath } from './channelPath';
import { GridPreview } from './GridPreview';
import { FollowButton } from './SocialButtons';

interface SideChannel {
  id: string;
  title: string;
  handle: string | null;
  photoUrl: string | null;
}

/** Dashboard, left column: the channels you starred. */
export function StarredSidebar({ starred, starCount }: { starred: SideChannel[]; starCount: number }) {
  return (
    <aside className="ov-side" aria-label="Starred channels">
      <section>
        <div className="ov-side-head">
          <h2>Starred</h2>
          {starCount > 0 ? (
            <Link href="/dashboard/stars" className="btn btn-sm btn-ghost">
              All {starCount}
            </Link>
          ) : null}
        </div>
        {starred.length === 0 ? (
          <p className="small muted">
            Star channels on <Link href="/explore?tab=channels">Explore</Link> to keep them here.
          </p>
        ) : (
          <ul className="ov-side-list">
            {starred.map((c) => (
              <li key={c.id}>
                <Link href={channelPath(c)}>
                  <ChannelAvatar src={c.photoUrl} title={c.title} size={22} />
                  <span className="ov-side-name">{c.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}

export interface RailChannel extends SideChannel {
  grid: ActivityGrid;
  posts: number;
  lastPostAt: string | null;
  contributor: boolean;
}

/** Dashboard, right column: your channels, each with its posting activity. */
export function YourChannels({ channels, profileHref }: { channels: RailChannel[]; profileHref: string }) {
  return (
    <section className="panel ov-channels" aria-labelledby="yc-h">
      <div className="ov-side-head">
        <h2 id="yc-h">Your channels</h2>
        <Link href="/dashboard/channels" className="btn btn-sm btn-ghost">
          Manage
        </Link>
      </div>
      {channels.length === 0 ? (
        <p className="small muted">
          None yet. <Link href="/dashboard/channels">Connect a channel</Link> and its activity shows up here.
        </p>
      ) : (
        <ul className="ov-channel-list">
          {channels.map((c) => (
            <li key={c.id}>
              <div className="ov-channel-head">
                <ChannelAvatar src={c.photoUrl} title={c.title} size={24} />
                <Link href={channelPath(c)} className="ov-side-name feed-strong">
                  {c.title}
                </Link>
                {c.contributor ? <span className="ov-side-tag">Contributor</span> : null}
              </div>
              <div className="ov-channel-grid">
                <GridPreview grid={c.grid} weeks={20} />
              </div>
              <p className="faint small">
                {c.grid.totals.posts.toLocaleString('en-US')} {c.grid.totals.posts === 1 ? 'post' : 'posts'} in {c.grid.year ?? 'the last year'}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Link href={profileHref} className="ov-more small">
        Full activity on your profile →
      </Link>
    </section>
  );
}

/** Dashboard, right column: a few creators to follow, the way X suggests them. */
export function WhoToFollow({ people }: { people: { name: string; handle: string; avatarUrl: string | null; bio: string | null }[] }) {
  if (people.length === 0) return null;
  return (
    <section className="panel ov-suggest" aria-labelledby="suggest-h">
      <div className="ov-side-head">
        <h2 id="suggest-h">Who to follow</h2>
      </div>
      <ul className="ov-suggest-list">
        {people.map((p) => (
          <li key={p.handle}>
            <Avatar name={p.name} seed={p.handle} src={p.avatarUrl} size={40} />
            <Link href={`/u/${p.handle}`} className="ov-suggest-name">
              <strong>{p.name}</strong>
              <span className="faint small">@{p.handle}</span>
              {p.bio ? <span className="small muted ov-suggest-bio">{p.bio}</span> : null}
            </Link>
            <FollowButton handle={p.handle} following={false} signedIn size="sm" />
          </li>
        ))}
      </ul>
      <Link href="/explore" className="ov-more small">
        Show more
      </Link>
    </section>
  );
}
