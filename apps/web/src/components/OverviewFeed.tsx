import Link from 'next/link';
import type { Feed } from '@/server/feed';
import { POPULAR_REACTIONS } from '@/server/feed';
import { Avatar } from './Avatar';
import { ChannelAvatar } from './ChannelAvatar';
import { channelPath } from './channelPath';
import { IconHeart } from './icons';
import { ago, kindLabel } from './postFormat';
import { FollowButton } from './SocialButtons';

/**
 * Dashboard → What's new: posts that took off (20 reactions or more) in your
 * channels, channels you starred and creators you follow, and who followed
 * you lately.
 */
export function OverviewFeed({ feed }: { feed: Feed }) {
  return (
    <section className="panel feed" aria-labelledby="feed-h">
      <div className="ov-side-head">
        <h2 id="feed-h">What’s new</h2>
      </div>

      {feed.posts.length === 0 ? (
        <p className="feed-empty small muted">
          Posts with {POPULAR_REACTIONS} or more reactions in your channels, channels you star and <Link href="/explore">creators you follow</Link> show up here.
        </p>
      ) : (
        <ol className="feed-list">
          {feed.posts.map((p) => (
            <li key={`${p.channel.id}:${p.at}`} className="feed-post">
              <div className="feed-post-head">
                <ChannelAvatar src={p.channel.photoUrl} title={p.channel.title} size={22} />
                <Link href={channelPath(p.channel)} className="feed-strong">
                  {p.channel.title}
                </Link>
                {p.yours ? <span className="feed-yours">Your channel</span> : null}
                <time className="faint small" dateTime={p.at} suppressHydrationWarning>
                  · {ago(p.at)}
                </time>
              </div>
              <p className="feed-post-text">{p.preview ?? kindLabel(p.postKind, p.mediaCount)}</p>
              <div className="feed-post-foot small">
                <span className="feed-hot">
                  <IconHeart size={13} /> {p.reactions.toLocaleString('en-US')} reactions
                </span>
                {p.url ? (
                  <a href={p.url} target="_blank" rel="noopener noreferrer" className="faint">
                    Open in Telegram
                  </a>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}

      {feed.followers.length > 0 ? (
        <div className="feed-followers">
          <h3 className="feed-sub">New followers</h3>
          <ul>
            {feed.followers.map((f) => (
              <li key={f.handle}>
                <Avatar name={f.name} seed={f.handle} src={f.avatarUrl} size={28} />
                <span className="feed-follower-text">
                  <Link href={`/u/${f.handle}`} className="feed-strong">
                    {f.name}
                  </Link>{' '}
                  <span className="faint small" suppressHydrationWarning>
                    followed you · {ago(f.at)}
                  </span>
                </span>
                {f.followsBack ? null : <FollowButton handle={f.handle} following={false} signedIn size="sm" />}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
