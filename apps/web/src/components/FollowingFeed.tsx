import Link from 'next/link';
import type { FollowingPost, ForYouBatch } from '@/server/feed';
import type { LiveMedia, LivePost, TextEntity } from '@/server/liveFeed';
import { ChannelAvatar } from './ChannelAvatar';
import { channelPath } from './channelPath';
import { ExpandableText } from './ExpandableText';
import { FeedGallery } from './FeedGallery';
import { LikeButton, SaveButton } from './LikeButton';
import { PostCardLink } from './PostCardLink';
import { IconEye, IconForward, IconTelegram } from './icons';
import { ago, kindLabel } from './postFormat';
import { ReactionEmoji } from './ReactionEmoji';

export type FeedTab = 'foryou' | 'following' | 'trending';
export const FEED_TABS: { id: FeedTab; label: string }[] = [
  { id: 'foryou', label: 'For you' },
  { id: 'following', label: 'Following' },
  { id: 'trending', label: 'Trending' },
];

/** The dashboard URL for a feed tab (and page), keeping `?view=` when there is one. */
export function feedHref(basePath: string, tab: FeedTab, before?: string | null): string {
  const url = new URL(basePath, 'http://x');
  if (tab === 'foryou') url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab);
  if (before) url.searchParams.set('before', before);
  else url.searchParams.delete('before');
  return `${url.pathname}${url.search}`;
}

/** The tabs above the feed, like X's: For you, Following, Trending. */
export function FeedTabsNav({ tab, basePath }: { tab: FeedTab; basePath: string }) {
  return (
    <nav className="ftabs" aria-label="Feed">
      {FEED_TABS.map((t) => (
        <Link key={t.id} href={feedHref(basePath, t.id)} className="ftab" aria-current={t.id === tab ? 'page' : undefined} scroll={false}>
          <span>{t.label}</span>
        </Link>
      ))}
    </nav>
  );
}

const EMPTY: Record<FeedTab, React.ReactNode> = {
  foryou: (
    <>
      Nothing here yet. Star channels or follow creators on <Link href="/explore">Explore</Link> and their posts show up here.
    </>
  ),
  following: (
    <>
      No posts from channels you follow yet. Star channels or follow creators on <Link href="/explore">Explore</Link> and everything they post shows up here.
    </>
  ),
  trending: <>Nothing is trending this week yet. Posts from the last 7 days with more than 20 reactions, or 3 likes and saves on Tally, show up here.</>,
};

/**
 * Dashboard → middle column, one tab of the feed, one card per post, shown in
 * full: text with its formatting, photos, video covers and link previews,
 * read live from Telegram (nothing of it is stored). For you: your channels,
 * the ones you follow and a few suggestions. Following: everything from the
 * ones you follow, however old. Trending: this week's posts with more than 20 reactions or 3 likes and saves on Tally, ranked.
 */
export function FollowingFeed({ tab, posts, older, basePath }: { tab: FeedTab; posts: FollowingPost[]; older: string | null; basePath: string }) {
  return (
    <>
      {posts.length === 0 ? (
        <p className="ffeed-empty panel muted">{EMPTY[tab]}</p>
      ) : (
        <ol className="ffeed">
          {posts.map((p, i) => (
            <FeedPost key={p.id} post={p} rank={tab === 'trending' ? i + 1 : undefined} />
          ))}
        </ol>
      )}
      {older ? (
        <Link href={feedHref(basePath, tab, older)} className="btn btn-ghost ffeed-more" scroll={false}>
          Older posts
        </Link>
      ) : null}
    </>
  );
}

/**
 * A batch of the For you feed as list items, with "you're all caught up"
 * before the first post past it (once per visit: `dividerShown` says whether
 * an earlier batch put it on the page already). Each card carries its id, so
 * the page can tell which ones were scrolled past.
 */
export function forYouItems(batch: ForYouBatch, dividerShown: boolean): { node: React.ReactNode; dividerShown: boolean } {
  let shown = dividerShown;
  const items = batch.posts.flatMap(({ post, stale }) => {
    const out: React.ReactNode[] = [];
    if (stale && !shown) {
      shown = true;
      out.push(
        <li key="caught-up" className="ffeed-caught">
          <strong>You’re all caught up</strong>
          <span className="small muted">You’ve seen the new posts. Here are popular ones from around Tally and some you’ve seen before.</span>
        </li>,
      );
    }
    out.push(<FeedPost key={post.id} post={post} trackId={post.id} />);
    return out;
  });
  return { node: <>{items}</>, dividerShown: shown };
}

/** One post as a card: opens the post's own page when clicked. `rank` numbers it on the Trending page; `trackId` marks it for "seen" in For you. */
export function FeedPost({ post: p, rank, trackId }: { post: FollowingPost; rank?: number; trackId?: string }) {
  const live = p.live;
  const { reactions, views } = p;
  return (
    <PostCardLink href={p.path} className="fpost is-linked" feedId={trackId}>
      <header className="fpost-head">
        {rank ? <span className={`fpost-rank r${Math.min(rank, 4)}`}>{rank}</span> : null}
        <Link href={channelPath(p.channel)} className="fpost-avatar" tabIndex={-1} aria-hidden>
          <ChannelAvatar src={p.channel.photoUrl} title={p.channel.title} size={40} />
        </Link>
        <div className="fpost-who">
          <span className="fpost-name-row">
            <Link href={channelPath(p.channel)} className="fpost-name">
              {p.channel.title}
            </Link>
            {p.yours ? <span className="fpost-tag is-yours">Your channel</span> : null}
            {p.suggested ? (
              <span className="fpost-tag" title="From a channel you don’t follow yet. Open it to star it.">
                Suggested
              </span>
            ) : null}
          </span>
          <span className="fpost-meta">
            {p.channel.handle ? <span className="fpost-handle">@{p.channel.handle}</span> : null}
            <Link href={p.path} className="fpost-time">
              <time dateTime={p.at} title={new Date(p.at).toUTCString()} suppressHydrationWarning>
                {ago(p.at)}
              </time>
            </Link>
          </span>
        </div>
        {p.url ? (
          <a href={p.url} target="_blank" rel="noopener noreferrer" className="fpost-open" aria-label="Open in Telegram" title="Open in Telegram">
            <IconTelegram size={17} />
          </a>
        ) : null}
      </header>

      {p.forwardedFrom ? (
        <p className="fpost-fwd">
          <IconForward size={13} /> Forwarded from <b>{p.forwardedFrom}</b>
        </p>
      ) : null}

      {live ? (
        <LiveBody post={live} channelId={p.channel.id} url={p.url} />
      ) : (
        <p className="fpost-text">{p.preview ?? <span className="muted">{kindLabel(p.postKind, p.mediaCount)}</span>}</p>
      )}

      <footer className="fpost-foot">
        <LikeButton postId={p.id} likes={p.likes} />
        {p.reactionList.length > 0 ? (
          <span className="fpost-reactions" title={`${reactions.toLocaleString('en-US')} reactions`}>
            {p.reactionList.slice(0, 5).map((r) => (
              <span key={r.emoji} className="fpost-chip">
                <ReactionEmoji label={r.emoji} size={17} /> {compact(r.count)}
              </span>
            ))}
          </span>
        ) : (
          <span className="fpost-chip is-plain" title={`${reactions.toLocaleString('en-US')} reactions`}>
            {/* No reactions yet: a grey heart with its 0. */}
            <ReactionEmoji label="❤" size={17} className={reactions === 0 ? 'is-none' : undefined} /> {compact(reactions)}
          </span>
        )}
        <span className="fpost-views" title={`${views.toLocaleString('en-US')} views`}>
          <IconEye size={15} /> {compact(views)}
        </span>
        <SaveButton postId={p.id} saves={p.saves} />
      </footer>
    </PostCardLink>
  );
}

/** A post's content read live from Telegram: text, pictures, files and link preview. `full` shows all the text (the post's own page). */
export function LiveBody({ post, channelId, url, full = false }: { post: LivePost; channelId: string; url: string | null; full?: boolean }) {
  const pictures = post.media.filter((m) => m.image);
  const others = post.media.filter((m) => !m.image);
  const src = (messageId: number) => `/api/feed/media/${channelId}/${messageId}`;
  return (
    <>
      {post.text ? (
        full ? (
          <div className="fpost-text is-full">
            <RichText text={post.text} entities={post.entities} />
          </div>
        ) : (
          <ExpandableText>
            <RichText text={post.text} entities={post.entities} />
          </ExpandableText>
        )
      ) : null}

      {pictures.length > 0 ? (
        <FeedGallery
          url={url}
          items={pictures.map((m) => ({ src: src(m.messageId), width: m.image!.width, height: m.image!.height, kind: m.kind, durationSec: m.durationSec, alt: mediaAlt(m) }))}
        />
      ) : null}

      {others.length > 0 ? (
        <ul className="fpost-files">
          {others.map((m) => (
            <li key={m.messageId}>
              <span className="fpost-file-kind">{MEDIA_LABEL[m.kind]}</span>
              <span className="fpost-file-name">{m.label ?? ''}</span>
              {m.durationSec ? <span className="faint">{duration(m.durationSec)}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {post.link ? (
        <a href={post.link.url} target="_blank" rel="noopener noreferrer nofollow" className="fpost-link">
          {post.link.imageMessageId ? (
            // eslint-disable-next-line @next/next/no-img-element -- read live from Telegram through our route
            <img src={src(post.link.imageMessageId)} alt="" loading="lazy" decoding="async" />
          ) : null}
          <span className="fpost-link-text">
            {post.link.siteName ? <span className="fpost-link-site">{post.link.siteName}</span> : null}
            {post.link.title ? <b>{post.link.title}</b> : null}
            {post.link.description ? <span className="fpost-link-desc">{post.link.description}</span> : null}
          </span>
        </a>
      ) : null}
    </>
  );
}

const MEDIA_LABEL: Record<LiveMedia['kind'], string> = {
  photo: 'Photo',
  video: 'Video',
  gif: 'GIF',
  round: 'Video message',
  sticker: 'Sticker',
  audio: 'Audio',
  voice: 'Voice message',
  file: 'File',
  poll: 'Poll',
};

function mediaAlt(m: LiveMedia): string {
  return m.kind === 'photo' ? 'Photo' : `${MEDIA_LABEL[m.kind]} cover`;
}

function duration(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function compact(n: number): string {
  return n >= 1000 ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n) : String(n);
}

/**
 * Telegram text with its formatting. The text is cut wherever an entity
 * starts or ends, and each piece is wrapped in every entity that covers it,
 * so overlapping bold/italic/link come out right. Only http(s) and mailto
 * links get here (server/liveFeed.ts drops the rest).
 */
export function RichText({ text, entities }: { text: string; entities: TextEntity[] }) {
  const cuts = new Set([0, text.length]);
  for (const e of entities) {
    cuts.add(Math.max(0, Math.min(text.length, e.offset)));
    cuts.add(Math.max(0, Math.min(text.length, e.offset + e.length)));
  }
  const points = [...cuts].sort((a, b) => a - b);
  const pieces: React.ReactNode[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i]!;
    const to = points[i + 1]!;
    let node: React.ReactNode = text.slice(from, to);
    const covering = entities.filter((e) => e.offset <= from && e.offset + e.length >= to);
    // Links outermost, so a bold word inside a link stays one link.
    covering.sort((a, b) => (a.kind === 'link' ? 1 : 0) - (b.kind === 'link' ? 1 : 0));
    for (const e of covering) node = wrap(e, node, `${i}-${e.kind}`);
    pieces.push(<span key={i}>{node}</span>);
  }
  return <>{pieces}</>;
}

function wrap(e: TextEntity, child: React.ReactNode, key: string): React.ReactNode {
  switch (e.kind) {
    case 'bold':
      return <b key={key}>{child}</b>;
    case 'italic':
      return <i key={key}>{child}</i>;
    case 'underline':
      return <u key={key}>{child}</u>;
    case 'strike':
      return <s key={key}>{child}</s>;
    case 'code':
    case 'pre':
      return <code key={key}>{child}</code>;
    case 'spoiler':
      return (
        <span key={key} className="tg-spoiler" tabIndex={0} title="Spoiler: focus to reveal">
          {child}
        </span>
      );
    case 'quote':
      return (
        <span key={key} className="tg-quote">
          {child}
        </span>
      );
    case 'link':
      return (
        <a key={key} href={e.url} target="_blank" rel="noopener noreferrer nofollow">
          {child}
        </a>
      );
  }
}
