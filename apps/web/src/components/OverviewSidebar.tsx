import Link from 'next/link';
import { ChannelAvatar } from './ChannelAvatar';
import { channelPath } from './channelPath';

interface SideChannel {
  id: string;
  title: string;
  handle: string | null;
  photoUrl: string | null;
  contributor?: boolean;
}

/** Overview's left column, like GitHub's: your channels, then the ones you starred. */
export function OverviewSidebar({ channels, starred, starCount }: { channels: SideChannel[]; starred: SideChannel[]; starCount: number }) {
  return (
    <aside className="ov-side" aria-label="Your channels and stars">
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
