import Link from 'next/link';
import type { PostPage } from '@/server/feed';
import { BackButton } from './BackButton';
import { ChannelAvatar } from './ChannelAvatar';
import { channelPath } from './channelPath';
import { compact, FeedPost, LiveBody } from './FollowingFeed';
import { IconForward, IconTelegram } from './icons';
import { LikeButton, SaveButton } from './LikeButton';
import { kindLabel } from './postFormat';
import { ReactionEmoji } from './ReactionEmoji';

/**
 * A post on its own page, like a tweet's: the channel, the whole text, its
 * pictures (opening full size), when it went out, its numbers and reactions
 * by emoji, then a few more posts from the channel.
 */
export function PostView({ page }: { page: PostPage }) {
  const { post: p, more, timeZone } = page;
  const at = new Date(p.at);
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(at);
  const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone }).format(at);
  const channel = channelPath(p.channel);
  return (
    <div className="ppage">
      <BackButton fallback={channel} label="Post" />

      <article className="ppost" aria-labelledby="ppost-name">
        <header className="ppost-head">
          <Link href={channel} className="fpost-avatar" tabIndex={-1} aria-hidden>
            <ChannelAvatar src={p.channel.photoUrl} title={p.channel.title} size={48} />
          </Link>
          <div className="fpost-who">
            <span className="fpost-name-row">
              <Link href={channel} className="fpost-name ppost-name" id="ppost-name">
                {p.channel.title}
              </Link>
              {p.yours ? <span className="fpost-tag is-yours">Your channel</span> : null}
            </span>
            {p.channel.handle ? <span className="fpost-meta">@{p.channel.handle}</span> : null}
          </div>
          {p.url ? (
            <a href={p.url} target="_blank" rel="noopener noreferrer" className="fpost-open" aria-label="Open in Telegram" title="Open in Telegram">
              <IconTelegram size={18} />
            </a>
          ) : null}
        </header>

        {p.forwardedFrom ? (
          <p className="fpost-fwd">
            <IconForward size={13} /> Forwarded from <b>{p.forwardedFrom}</b>
          </p>
        ) : null}

        {p.live ? (
          <LiveBody post={p.live} channelId={p.channel.id} url={p.url} full />
        ) : (
          <p className="fpost-text is-full">{p.preview ?? <span className="muted">{kindLabel(p.postKind, p.mediaCount)}</span>}</p>
        )}

        <p className="ppost-when">
          <time dateTime={p.at}>
            {time} · {date}
          </time>
          {p.edited ? <span> · edited</span> : null}
        </p>

        <div className="ppost-like">
          <LikeButton postId={p.id} likes={p.likes} />
          <SaveButton postId={p.id} saves={p.saves} />
        </div>

        <dl className="ppost-stats">
          <div>
            <dt>Reactions</dt>
            <dd>{compact(p.reactions)}</dd>
          </div>
          <div>
            <dt>Views</dt>
            <dd>{compact(p.views)}</dd>
          </div>
          <div>
            <dt>Forwards</dt>
            <dd>{compact(p.forwards)}</dd>
          </div>
        </dl>

        {p.reactionList.length > 0 ? (
          <ul className="ppost-reactions" aria-label="Reactions by emoji">
            {p.reactionList.map((r) => (
              <li key={r.emoji} className="fpost-chip">
                <ReactionEmoji label={r.emoji} size={18} /> {r.count.toLocaleString('en-US')}
              </li>
            ))}
          </ul>
        ) : null}
      </article>

      {more.length > 0 ? (
        <section className="ppage-more" aria-labelledby="ppage-more-h">
          <div className="ffeed-top">
            <h2 className="panel-title" id="ppage-more-h">
              More from {p.channel.title}
            </h2>
            <Link href={channel} className="small">
              Channel page
            </Link>
          </div>
          <ol className="ffeed">
            {more.map((m) => (
              <FeedPost key={m.id} post={m} />
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
