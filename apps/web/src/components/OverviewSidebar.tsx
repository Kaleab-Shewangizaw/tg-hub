import Link from 'next/link';
import { ChannelAvatar } from './ChannelAvatar';
import { channelPath } from './channelPath';
import { IconBookmark, IconSquareLike } from './icons';

interface SideChannel {
  id: string;
  title: string;
  handle: string | null;
  photoUrl: string | null;
  contributor?: boolean;
}

function ChannelLinks({ channels }: { channels: SideChannel[] }) {
  return (
    <ul className="ov-side-list">
      {channels.map((c) => (
        <li key={c.id}>
          <Link href={channelPath(c)}>
            <ChannelAvatar src={c.photoUrl} title={c.title} size={22} />
            <span className="ov-side-name">{c.title}</span>
            {c.contributor ? <span className="ov-side-tag">Contributor</span> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Dashboard, left column: today's progress, your channels, the ones you starred, then your saved and liked posts. */
export function LeftSidebar({ progress, channels, starred, starCount }: { progress: React.ReactNode; channels: SideChannel[]; starred: SideChannel[]; starCount: number }) {
  return (
    <aside className="ov-side" aria-label="Your progress, channels, stars and saved posts">
      {progress}
      <section>
        <div className="ov-side-head">
          <h2>Your channels</h2>
          <Link href="/dashboard/channels" className="btn btn-sm btn-ghost">
            Manage
          </Link>
        </div>
        {channels.length === 0 ? (
          <p className="small muted">
            None yet. <Link href="/dashboard/channels">Connect a channel</Link>
          </p>
        ) : (
          <ChannelLinks channels={channels} />
        )}
      </section>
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
          <ChannelLinks channels={starred} />
        )}
      </section>
      <section>
        <div className="ov-side-head">
          <h2>Saved</h2>
        </div>
        <ul className="ov-side-list">
          <li>
            <Link href="/dashboard/saved">
              <span className="ov-side-icon" aria-hidden>
                <IconBookmark size={16} />
              </span>
              <span className="ov-side-name">Saved posts</span>
            </Link>
          </li>
          <li>
            <Link href="/dashboard/saved?tab=liked">
              <span className="ov-side-icon" aria-hidden>
                <IconSquareLike size={16} />
              </span>
              <span className="ov-side-name">Liked posts</span>
            </Link>
          </li>
        </ul>
      </section>
    </aside>
  );
}

/** Dashboard, right column: a few creators to follow, the way X suggests them. */
