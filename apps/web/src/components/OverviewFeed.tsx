import Link from 'next/link';
import type { FeedItem } from '@/server/feed';
import { Avatar } from './Avatar';
import { ChannelAvatar } from './ChannelAvatar';
import { channelPath } from './channelPath';
import { ago, kindLabel } from './postFormat';

/** Overview → What's new: what people you follow and channels you star have been up to. */
export function OverviewFeed({ items }: { items: FeedItem[] }) {
  return (
    <section className="panel feed" aria-labelledby="feed-h">
      <div className="panel-head">
        <h2 id="feed-h" className="panel-title">
          What’s new
        </h2>
        <p className="panel-sub">From people you follow and channels you star, the last 30 days.</p>
      </div>
      {items.length === 0 ? (
        <p className="feed-empty muted">
          Nothing new yet. <Link href="/explore">Follow creators and star channels</Link> to fill this feed.
        </p>
      ) : (
        <ol className="feed-list">
          {items.map((item, i) => (
            <li key={`${item.kind}:${item.at}:${i}`} className="feed-item">
              <Item item={item} />
              <time className="feed-time faint small" dateTime={item.at} suppressHydrationWarning>
                {ago(item.at)}
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const Who = ({ p }: { p: { name: string; handle: string } }) => (
  <Link href={`/u/${p.handle}`} className="feed-strong">
    {p.name}
  </Link>
);
const Chan = ({ c }: { c: { id: string; title: string; handle: string | null } }) => (
  <Link href={channelPath(c)} className="feed-strong">
    {c.title}
  </Link>
);

function Item({ item }: { item: FeedItem }) {
  switch (item.kind) {
    case 'posts':
      return (
        <>
          <ChannelAvatar src={item.channel.photoUrl} title={item.channel.title} size={32} />
          <div className="feed-body">
            <p>
              <Chan c={item.channel} /> {item.count === 1 ? 'posted' : `posted ${item.count} times`}
            </p>
            <p className="feed-preview small muted">{item.preview ?? kindLabel(item.postKind, item.mediaCount)}</p>
          </div>
        </>
      );
    case 'star':
      return (
        <>
          <Avatar name={item.actor.name} seed={item.actor.handle} src={item.actor.avatarUrl} size={32} />
          <div className="feed-body">
            <p>
              <Who p={item.actor} /> starred {item.yours ? 'your channel ' : ''}
              <Chan c={item.channel} />
            </p>
          </div>
        </>
      );
    case 'follow':
      return (
        <>
          <Avatar name={item.actor.name} seed={item.actor.handle} src={item.actor.avatarUrl} size={32} />
          <div className="feed-body">
            <p>
              <Who p={item.actor} /> followed {item.target ? <Who p={item.target} /> : <span className="feed-strong">you</span>}
            </p>
          </div>
        </>
      );
    case 'channel':
      return (
        <>
          <Avatar name={item.actor.name} seed={item.actor.handle} src={item.actor.avatarUrl} size={32} />
          <div className="feed-body">
            <p>
              <Who p={item.actor} /> connected a new channel, <Chan c={item.channel} />
            </p>
          </div>
        </>
      );
  }
}
