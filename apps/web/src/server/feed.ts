import 'server-only';
import { addDays, localDate, zonedTimeToUtc, type MetricValue, type PostKind } from '@emberly/core';
import { postPath } from '@/components/channelPath';
import { channelPhotos } from './channelPhotos';
import { scoreChannel, scorePerson, topSuggestions } from './discover';
import { FOR_YOU_WINDOWS_DAYS, rankForYou } from './forYou';
import { isLiveReadable, readPosts, type LivePost } from './liveFeed';
import * as repo from './repo';
import { TALLY_USER_ID } from './system';

/**
 * Posts as the dashboard, the Trending page and a post's own page show them:
 * stored rows (which posts exist) filled in with their full content, read
 * live from Telegram and never stored (see liveFeed.ts).
 */

export interface FeedPerson {
  name: string;
  handle: string;
  avatarUrl: string | null;
}
export interface FeedChannel {
  id: string;
  title: string;
  handle: string | null;
  photoUrl: string | null;
}

export interface FollowingPost {
  id: string;
  at: string;
  channel: FeedChannel;
  /** The post's own page on Tally. */
  path: string;
  /** The post on Telegram. */
  url: string | null;
  postKind: PostKind;
  mediaCount: number;
  /** The stored preview: shown when the post can't be read live. */
  preview: string | null;
  forwardedFrom: string | null;
  edited: boolean;
  /** Read from Telegram just now (public channels); null when it couldn't be. */
  live: LivePost | null;
  /** Reactions by emoji, most first, and in total. */
  reactionList: { emoji: string; count: number }[];
  reactions: number;
  views: number;
  forwards: number;
  /** Likes given on Tally (not Telegram's reactions). */
  likes: repo.PostCount;
  /** Bookmarks: how many people saved it, and whether you did. */
  saves: repo.PostCount;
  /** Posted in one of your own channels. */
  yours: boolean;
  /** From a channel you don't follow yet: a suggestion. */
  suggested: boolean;
}

const feedChannel = (c: repo.ChannelRecord, photos: Map<string, string | null>): FeedChannel => ({ id: c.id, title: c.title, handle: c.handle, photoUrl: photos.get(c.id) ?? null });

/**
 * Fill stored rows in with their live content: one Telegram request per
 * channel, a few minutes' memory cache. Posts Telegram says were deleted are
 * left out; when Telegram can't be reached the stored preview shows.
 */
async function hydrate(entries: { r: repo.FeedPostRow; suggested?: boolean }[], viewerId: string | null): Promise<FollowingPost[]> {
  const ids = entries.map(({ r }) => r.id);
  const likes = repo.postMarks('like', ids, viewerId);
  const saves = repo.postMarks('save', ids, viewerId);
  const records = [...new Set(entries.map(({ r }) => r.channelId))].map((id) => repo.getChannel(id)).filter((c): c is repo.ChannelRecord => !!c);
  const photos = channelPhotos(records);
  const live = new Map(await Promise.all(records.map(async (c) => [c.id, await readPosts(c, entries.filter(({ r }) => r.channelId === c.id).map(({ r }) => r))] as const)));
  return entries.flatMap(({ r, suggested = false }): FollowingPost[] => {
    const c = records.find((x) => x.id === r.channelId);
    if (!c) return [];
    const byId = live.get(c.id);
    const first = r.messageIds[0];
    const content = first != null && byId?.has(first) ? byId.get(first)! : undefined;
    if (content === null) return []; // deleted on Telegram
    return [
      {
        id: r.id,
        at: r.publishedAt,
        channel: feedChannel(c, photos),
        path: postPath(c, r.externalId),
        url: r.url,
        postKind: r.kind,
        mediaCount: r.mediaCount ?? 1,
        preview: r.textPreview,
        forwardedFrom: r.forwardedFrom?.title ?? null,
        edited: !!r.editedAt,
        live: content ?? null,
        ...reactionsOf(content ?? null, r.metrics.reactions),
        views: Math.max(content?.views ?? 0, r.metrics.views?.value ?? 0),
        forwards: r.metrics.forwards?.value ?? 0,
        likes: likes.get(r.id)!,
        saves: saves.get(r.id)!,
        yours: r.yours,
        suggested,
      },
    ];
  });
}

/**
 * A post's reactions. Telegram leaves them out when the bot reads messages
 * over MTProto, so they usually come from what Tally stored (the Bot API's
 * reaction updates, with a per-emoji breakdown); a live list wins when
 * Telegram does send one.
 */
function reactionsOf(live: LivePost | null, stored: MetricValue | undefined): { reactionList: { emoji: string; count: number }[]; reactions: number } {
  if (live && live.reactions.length > 0) return { reactionList: live.reactions, reactions: live.reactions.reduce((n, r) => n + r.count, 0) };
  const list = (stored?.breakdown ?? [])
    .filter((r) => r.count > 0)
    .map((r) => ({ emoji: reactionEmoji(r.label), count: r.count }))
    .sort((a, b) => b.count - a.count);
  return { reactionList: list, reactions: stored?.value ?? list.reduce((n, r) => n + r.count, 0) };
}

/** A stored reaction label as one emoji: paid stars as ⭐, custom emoji (stored by name) as ✨. */
function reactionEmoji(label: string): string {
  return label === 'paid' || label.startsWith('⭐') ? '⭐' : /^[a-z ]+$/i.test(label) ? '✨' : label;
}

// ─── Trending ────────────────────────────────────────────────────────────────

/** A post trends with more than this many reactions, or this many likes and saves on Tally… */
export const TRENDING_MIN_REACTIONS = 20;
export const TRENDING_MIN_TALLY = 3;
/** …posted this week: today and the six days before, in the viewer's time zone. */
export const TRENDING_DAYS = 7;
/** The Trending tab and page show up to this many. */
export const TRENDING_PAGE = 50;

/**
 * How much attention a post is getting, HN-style: engagement over age, so a
 * fresh post can beat an older one with more reactions. On Telegram a
 * reaction counts 3, a forward 5 (sharing is a strong signal), a view
 * 1/20th. On Tally, where every like and save is someone signed in with
 * Telegram who sought the post out, a like counts 10 and a save 12.
 */
export function trendingScore(m: { reactions: number; forwards: number; views: number; likes: number; saves: number }, ageHours: number): number {
  const engagement = m.reactions * 3 + m.forwards * 5 + m.views * 0.05 + m.likes * 10 + m.saves * 12;
  return engagement > 0 ? engagement / Math.pow(Math.max(0, ageHours) + 2, 1.3) : 0;
}

/** The first instant of the trending window: midnight six days before today, in this time zone. */
export function trendingSince(now: Date, timeZone: string): string {
  return zonedTimeToUtc(addDays(localDate(now, timeZone), -(TRENDING_DAYS - 1)), 0, timeZone).toISOString();
}

/** This week's posts with more than 20 reactions or 3 likes and saves on Tally, highest score first. */
function rankTrending(viewer: repo.UserRecord | null, now: Date, limit: number): repo.FeedPostRow[] {
  const since = trendingSince(now, viewer?.settings.timeZone ?? 'UTC');
  return repo
    .trendingCandidates(viewer?.id ?? null, since, TRENDING_MIN_REACTIONS, TRENDING_MIN_TALLY)
    .map((r) => {
      const m = { reactions: r.metrics.reactions?.value ?? 0, forwards: r.metrics.forwards?.value ?? 0, views: r.metrics.views?.value ?? 0, likes: r.likeCount, saves: r.saveCount };
      return { r, score: trendingScore(m, (now.getTime() - Date.parse(r.publishedAt)) / 3_600_000) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ r }) => r);
}

/** The Trending tab and page: up to 50 trending posts, in full. Signed out, public channels only (by UTC days). */
export async function loadTrendingPage(viewer: repo.UserRecord | null, now = new Date()): Promise<FollowingPost[]> {
  return hydrate(rankTrending(viewer, now, TRENDING_PAGE).map((r) => ({ r })), viewer?.id ?? null);
}

// ─── The dashboard's right column ───────────────────────────────────────────

/** Each box on the right shows at most this many. */
export const RAIL_COUNT = 5;

export interface TrendingPost {
  id: string;
  at: string;
  channel: FeedChannel;
  path: string;
  preview: string | null;
  postKind: PostKind;
  mediaCount: number;
  /** A small picture from the post, read live from Telegram; null for text or private channels. */
  thumbUrl: string | null;
  reactions: number;
  /** The most used reactions, most first (up to 3). */
  topEmoji: string[];
  views: number;
}
export interface DiscoverChannel extends FeedChannel {
  reason: string;
  stars: number;
}
export interface DiscoverPerson extends FeedPerson {
  reason: string;
}
export interface Feed {
  /** This week's top trending posts. */
  trending: TrendingPost[];
  /** Channels to star. */
  discover: DiscoverChannel[];
  /** People to follow. */
  people: DiscoverPerson[];
  followers: (FeedPerson & { at: string; followsBack: boolean })[];
}

/** The right column: Trending, Discover channels, People to follow, New followers; 5 each at most. */
export function loadFeed(viewer: repo.UserRecord, now = new Date()): Feed {
  const since = trendingSince(now, viewer.settings.timeZone);

  const trendRows = rankTrending(viewer, now, RAIL_COUNT);
  const channels = topSuggestions(
    repo.discoverChannelCandidates(viewer.id, since).map((c) => scoreChannel(c, now)),
    RAIL_COUNT,
    (c) => c.channel.connectedAt,
  );
  const trendChannels = [...new Set(trendRows.map((r) => r.channelId))].map((id) => repo.getChannel(id)).filter((c): c is repo.ChannelRecord => !!c);
  const photos = channelPhotos([...trendChannels, ...channels.map((x) => x.item.channel)]);

  const trending = trendRows.flatMap((r): TrendingPost[] => {
    const c = trendChannels.find((x) => x.id === r.channelId);
    if (!c) return [];
    const pictured = r.kind === 'photo' || r.kind === 'video' || r.kind === 'sticker';
    return [
      {
        id: r.id,
        at: r.publishedAt,
        channel: feedChannel(c, photos),
        path: postPath(c, r.externalId),
        preview: r.textPreview,
        postKind: r.kind,
        mediaCount: r.mediaCount ?? 1,
        thumbUrl: pictured && r.messageIds[0] && isLiveReadable(c) ? `/api/feed/media/${c.id}/${r.messageIds[0]}?small=1` : null,
        reactions: r.metrics.reactions?.value ?? 0,
        topEmoji: reactionsOf(null, r.metrics.reactions).reactionList.slice(0, 3).map((x) => x.emoji),
        views: r.metrics.views?.value ?? 0,
      },
    ];
  });

  const { counts } = repo.channelStars(channels.map((x) => x.item.channel.id), null);
  const discover = channels.map((x) => ({ ...feedChannel(x.item.channel, photos), reason: x.reason, stars: counts.get(x.item.channel.id) ?? 0 }));

  const people = topSuggestions(
    repo.discoverPeopleCandidates(viewer.id, since, [TALLY_USER_ID]).map((p) => scorePerson(p, now)),
    RAIL_COUNT,
    (p) => p.createdAt,
  ).map((x) => ({ name: x.item.name, handle: x.item.handle, avatarUrl: x.item.avatarUrl, reason: x.reason }));

  const recent = repo.recentFollowers(viewer.id, RAIL_COUNT);
  const followingBack = repo.followedAmong(viewer.id, recent.map((f) => f.user.id));
  const followers = recent.map((f) => ({ name: f.user.name, handle: f.user.handle, avatarUrl: f.user.avatarUrl, at: f.at, followsBack: followingBack.has(f.user.id) }));
  return { trending, discover, people, followers };
}

// ─── The dashboard's middle column ──────────────────────────────────────────

export const FOLLOWING_PAGE = 20;
/** Posts per batch of the For you feed. */
export const FOR_YOU_PAGE = 20;
const FOR_YOU_POOL = { yours: 600, suggested: 300, older: 100, friendLiked: 100 };

export interface ForYouBatch {
  /** The batch in order; `stale` marks posts past "you're all caught up". */
  posts: { post: FollowingPost; stale: boolean }[];
  /** Every post this batch took, shown or not (one deleted on Telegram drops out): leave them out of the next. */
  ids: string[];
  /** Nothing more to show. */
  done: boolean;
}

/**
 * The For you feed, one batch at a time, ranked (see server/forYou.ts): your
 * channels, the ones you follow or starred and suggestions from other public
 * channels over the last 30 days (and posts people you follow liked), then
 * popular older posts and what you've already seen. `seed` stays the same for one visit, so batches follow on from
 * each other; `exclude` is every post the visit has shown so far.
 *
 * Signed out (the home page), it's every public channel's posts, ranked the
 * same way, with nothing marked as a suggestion.
 */
export async function loadForYou(viewer: repo.UserRecord | null, opts: { seed: number; exclude: ReadonlySet<string> }, now = new Date()): Promise<ForYouBatch> {
  const days = FOR_YOU_WINDOWS_DAYS.at(-1)!;
  const since = new Date(now.getTime() - days * 86_400_000).toISOString();
  const seen = viewer ? repo.seenPostIds(viewer.id, now) : new Set<string>();
  // No viewer: nobody's channels are "yours" or followed, so every public post is a candidate.
  const me = viewer?.id ?? '';
  const recent = viewer ? FOR_YOU_POOL.suggested : FOR_YOU_POOL.yours;
  const rows = [
    ...(viewer ? repo.followingPosts(viewer.id, null, since, FOR_YOU_POOL.yours).map((r) => ({ r, suggested: false })) : []),
    ...repo.suggestedPosts(me, { before: null, after: since, limit: recent, by: 'reactions' }).map((r) => ({ r, suggested: !!viewer })),
    ...repo.suggestedPosts(me, { before: since, after: null, limit: FOR_YOU_POOL.older, by: 'reactions' }).map((r) => ({ r, suggested: !!viewer })),
    // Liked by people you follow, however few reactions they have elsewhere.
    ...(viewer ? repo.friendLikedPosts(viewer.id, since, FOR_YOU_POOL.friendLiked).map((r) => ({ r, suggested: true })) : []),
  ];
  const taken = new Set<string>();
  const unique = rows.filter(({ r }) => !taken.has(r.id) && !!taken.add(r.id));
  const candidates = unique.map(({ r, suggested }) => ({
    id: r.id,
    channelId: r.channelId,
    publishedAt: r.publishedAt,
    reactions: r.reactions,
    forwards: r.metrics.forwards?.value ?? 0,
    likes: r.likeCount,
    saves: r.saveCount,
    friendLikes: r.friendLikes,
    yours: r.yours,
    suggested,
    seen: seen.has(r.id) || r.markedByMe,
    row: r,
  }));
  const left = rankForYou(candidates, opts.seed, now.getTime()).filter((x) => !opts.exclude.has(x.item.id));
  const batch = left.slice(0, FOR_YOU_PAGE);
  const stale = new Map(batch.map((x) => [x.item.id, x.stale]));
  const posts = await hydrate(batch.map((x) => ({ r: x.item.row, suggested: x.item.suggested })), viewer?.id ?? null);
  return { posts: posts.map((post) => ({ post, stale: stale.get(post.id) ?? false })), ids: batch.map((x) => x.item.id), done: left.length <= FOR_YOU_PAGE };
}

/** The Following tab: every post from the channels you starred and those of creators you follow, newest first, 20 at a time. */
export async function loadFollowingOnly(viewer: repo.UserRecord, before: string | null): Promise<{ posts: FollowingPost[]; older: string | null }> {
  const rows = repo.followedOnlyPosts(viewer.id, before, FOLLOWING_PAGE + 1);
  const page = rows.slice(0, FOLLOWING_PAGE);
  return { posts: await hydrate(page.map((r) => ({ r })), viewer.id), older: rows.length > FOLLOWING_PAGE ? page.at(-1)!.publishedAt : null };
}

// ─── A post's own page ───────────────────────────────────────────────────────

export interface PostPage {
  post: FollowingPost;
  /** A few more posts from the same channel, newest first. */
  more: FollowingPost[];
  /** The time zone to show times in: the viewer's, else the channel owner's. */
  timeZone: string;
}

/**
 * One post on its own page, like a tweet's. Same visibility as the channel's
 * page: hidden when the owner's profile is private or suspended, except to
 * the owner. `ref` is the channel's @handle or id; `messageId` the Telegram
 * message id (an album item's id opens the album).
 */
export async function loadPostPage(ref: string, messageId: string, viewer: repo.UserRecord | null): Promise<PostPage | null> {
  if (!/^\d{1,10}$/.test(messageId)) return null;
  const channel = repo.findChannelByRef(ref);
  const owner = channel && channelOwnerFor(channel, viewer?.id ?? null);
  if (!channel || !owner) return null;
  const row = repo.getFeedPost(channel.id, messageId, viewer?.id ?? null);
  if (!row) return null;
  const [post, ...more] = await hydrate(
    [row, ...repo.channelRecentFeedPosts(channel.id, row.id, viewer?.id ?? null, 4)].map((r) => ({ r })),
    viewer?.id ?? null,
  );
  // Deleted on Telegram since: the page goes with it.
  if (!post || post.id !== row.id) return null;
  return { post, more, timeZone: viewer?.settings.timeZone ?? owner.settings.timeZone };
}

/**
 * The channel's owner when this viewer may see its posts, else null: hidden
 * when the owner's profile is private or suspended (except to the owner), and
 * a hidden channel shows only to its owner and admins.
 */
function channelOwnerFor(channel: repo.ChannelRecord, viewerId: string | null): repo.UserRecord | null {
  if (!channel.userId) return null;
  const owner = repo.getUser(channel.userId);
  if (!owner) return null;
  if ((!owner.profilePublic || owner.suspendedAt) && viewerId !== owner.id) return null;
  if (channel.hidden && viewerId !== owner.id && !(viewerId && repo.isChannelAdmin(channel.id, viewerId))) return null;
  return owner;
}

// ─── Likes ───────────────────────────────────────────────────────────────────

/**
 * Whether this account may like, star and follow: only once a Telegram
 * account is linked. Email addresses aren't verified, so anyone could make
 * many accounts with them; a Telegram account links to one Tally account
 * only, so each person counts once. Taking a like, star or follow back is
 * always allowed.
 */
export function canEngage(user: repo.UserRecord): boolean {
  return !!user.telegramUserId;
}

/**
 * Like or save a post, or take it back, for anyone signed in who can see it.
 * Returns the post's count afterwards, null when there's no such post or it
 * isn't theirs to see, or 'needs-telegram' when the account has no Telegram
 * linked yet (see `canEngage`): saves are counted too, so they need it as well.
 */
export function markPostAs(viewer: repo.UserRecord, kind: repo.PostMark, postId: string, on: boolean): repo.PostCount | null | 'needs-telegram' {
  const channelId = repo.postChannelId(postId);
  const channel = channelId ? repo.getChannel(channelId) : null;
  if (!channel || !channelOwnerFor(channel, viewer.id)) return null;
  if (on && !canEngage(viewer)) return 'needs-telegram';
  repo.markPost(kind, viewer.id, postId, on);
  return repo.postMarks(kind, [postId], viewer.id).get(postId)!;
}

export function likePostAs(viewer: repo.UserRecord, postId: string, liked: boolean): repo.PostCount | null | 'needs-telegram' {
  return markPostAs(viewer, 'like', postId, liked);
}

// ─── Saved and liked ─────────────────────────────────────────────────────────

/** The Saved page shows this many posts at a time. */
export const MARKED_PAGE = 20;

/**
 * The posts you saved (or liked), the most recent first, so you can find
 * them again however far the feed has moved on. `older` pages further back.
 */
export async function loadMarkedPosts(viewer: repo.UserRecord, kind: repo.PostMark, before: string | null): Promise<{ posts: FollowingPost[]; older: string | null }> {
  const rows = repo.markedPosts(kind, viewer.id, before, MARKED_PAGE);
  const posts = await hydrate(rows.map((r) => ({ r })), viewer.id);
  return { posts, older: rows.length === MARKED_PAGE ? rows[rows.length - 1].cursor : null };
}
