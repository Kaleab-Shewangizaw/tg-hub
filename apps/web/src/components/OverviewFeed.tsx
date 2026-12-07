import Link from 'next/link';
import type { Feed, TrendingPost } from '@/server/feed';
import { Avatar } from './Avatar';
import { ChannelAvatar } from './ChannelAvatar';
import { channelPath } from './channelPath';
import { compact } from './FollowingFeed';
import { IconEye } from './icons';
import { ago, kindLabel } from './postFormat';
import { ReactionEmoji } from './ReactionEmoji';
import { FollowButton, StarButton } from './SocialButtons';

/**
 * Dashboard → right column, top to bottom, at most 5 in each box: Trending
 * (this week's posts with more than 20 reactions or 3 likes and saves on Tally, each opening its page),
 * Discover channels (to star) and People to follow (each with why it's
 * suggested, see server/discover.ts), and New followers.
 */
export function OverviewFeed({ feed }: { feed: Feed }) {
  return (
    <>
      {feed.trending.length > 0 ? (
        <section className="panel rail-box" aria-labelledby="trend-h">
          <div className="ov-side-head">
            <h2 id="trend-h">Trending</h2>
            <Link href="/dashboard?tab=trending" className="rail-all small">
              See all
            </Link>
          </div>
          <ol className="trend-list">
            {feed.trending.map((t, i) => (
              <li key={t.id}>
                <TrendingItem item={t} rank={i + 1} />
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {feed.discover.length > 0 ? (
        <section className="panel ov-suggest rail-box discover" aria-labelledby="discover-h">
          <div className="ov-side-head">
            <h2 id="discover-h">Discover channels</h2>
            <Link href="/explore?tab=channels" className="rail-all small">
              More
            </Link>
          </div>
          <ul className="ov-suggest-list">
            {feed.discover.map((c) => (
              <li key={c.id}>
                <ChannelAvatar src={c.photoUrl} title={c.title} size={40} />
                <Link href={channelPath(c)} className="ov-suggest-name">
                  <strong>{c.title}</strong>
                  {c.handle ? <span className="faint small">@{c.handle}</span> : null}
                  <span className="small muted rail-reason">{c.reason}</span>
                </Link>
                <StarButton channelId={c.id} starred={false} count={c.stars} signedIn />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {feed.people.length > 0 ? (
        <section className="panel ov-suggest rail-box" aria-labelledby="people-h">
          <div className="ov-side-head">
            <h2 id="people-h">People to follow</h2>
            <Link href="/explore" className="rail-all small">
              More
            </Link>
          </div>
          <ul className="ov-suggest-list">
            {feed.people.map((p) => (
              <li key={p.handle}>
                <Avatar name={p.name} seed={p.handle} src={p.avatarUrl} size={40} />
                <Link href={`/u/${p.handle}`} className="ov-suggest-name">
                  <strong>{p.name}</strong>
                  <span className="faint small">@{p.handle}</span>
                  <span className="small muted rail-reason">{p.reason}</span>
                </Link>
                <FollowButton handle={p.handle} following={false} signedIn size="sm" />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {feed.followers.length > 0 ? (
        <section className="panel feed-followers rail-box" aria-labelledby="followers-h">
          <div className="ov-side-head">
            <h2 id="followers-h">New followers</h2>
          </div>
          <ul>
            {feed.followers.map((f) => (
              <li key={f.handle}>
                <Avatar name={f.name} seed={f.handle} src={f.avatarUrl} size={32} />
                <span className="feed-follower-text">
                  <Link href={`/u/${f.handle}`} className="feed-strong">
                    {f.name}
                  </Link>
                  <span className="faint small" suppressHydrationWarning>
                    followed you · {ago(f.at)}
                  </span>
                </span>
                {f.followsBack ? null : <FollowButton handle={f.handle} following={false} signedIn size="sm" />}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/** One trending post: rank, channel, a line of text, its numbers and a thumbnail; opens the post's page. */
function TrendingItem({ item: t, rank }: { item: TrendingPost; rank: number }) {
  return (
    <Link href={t.path} className="trend-item">
      <span className={`trend-rank r${rank}`}>{rank}</span>
      <span className="trend-main">
        <span className="trend-ch">
          <ChannelAvatar src={t.channel.photoUrl} title={t.channel.title} size={18} />
          <span className="trend-ch-name">{t.channel.title}</span>
          <time className="trend-time" dateTime={t.at} suppressHydrationWarning>
            {ago(t.at)}
          </time>
        </span>
        <span className={`trend-text ${t.preview ? '' : 'is-kind'}`}>{t.preview ?? kindLabel(t.postKind, t.mediaCount)}</span>
        <span className="trend-stats">
          <span title={`${t.reactions.toLocaleString('en-US')} reactions`}>
            <span className="emoji-stack">
              {(t.topEmoji.length ? t.topEmoji : ['❤']).map((e) => (
                <ReactionEmoji key={e} label={e} size={15} />
              ))}
            </span>
            {compact(t.reactions)}
          </span>
          <span title={`${t.views.toLocaleString('en-US')} views`}>
            <IconEye size={12} /> {compact(t.views)}
          </span>
        </span>
      </span>
      {t.thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- a 320px thumbnail read live from Telegram through our route; not stored
        <img className="trend-thumb" src={t.thumbUrl} alt="" width={52} height={52} loading="lazy" decoding="async" />
      ) : null}
    </Link>
  );
}
