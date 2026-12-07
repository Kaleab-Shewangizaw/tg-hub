/**
 * The For you feed's order: ranked rather than newest first, so it changes
 * from visit to visit, and endless.
 *
 *  1. Posts you haven't seen, in widening windows: the last 3 days, then 7,
 *     then 30. In each, about 7 in 10 come from your channels and the ones
 *     you follow or starred, 3 in 10 are suggestions from other public
 *     channels; when one side runs dry the other fills in.
 *  2. Then "you're all caught up": popular older posts from channels you
 *     don't follow, and what you've already seen, ranked together.
 *
 * Within each, a post's score is freshness × engagement × a small per-visit
 * jitter, so posts of similar weight swap places between visits. Engagement
 * is Telegram's reactions and forwards against that channel's usual (so
 * small channels can compete), and Tally's own: likes, saves (the strongest:
 * someone wanted to come back to it), and above all likes from people you
 * follow. Suggestions your follows liked aren't held back like other
 * suggestions. Posts you liked or saved count as seen. No more than two
 * posts in a row come from the same channel.
 */

export interface Candidate {
  id: string;
  channelId: string;
  publishedAt: string;
  reactions: number;
  forwards: number;
  /** Likes and saves on Tally. */
  likes: number;
  saves: number;
  /** Likes from people the viewer follows. */
  friendLikes: number;
  /** In one of the viewer's own channels. */
  yours: boolean;
  /** From a channel the viewer doesn't follow or star. */
  suggested: boolean;
  /** Seen in the last two weeks, or liked or saved. */
  seen: boolean;
}

export interface Ranked<T extends Candidate> {
  item: T;
  /** Past "you're all caught up": seen before, or older than the windows. */
  stale: boolean;
}

/** The windows unseen posts are drawn from, widest last. */
export const FOR_YOU_WINDOWS_DAYS = [3, 7, 30] as const;
/** Of every ten posts in the windows, about this many are suggestions. */
export const DISCOVERY_SHARE = 0.3;
const HOUR = 3_600_000;

/** A number in [0, 1) from the visit's seed and the post, the same every time for both. */
function noise(seed: number, id: string): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

export function rankForYou<T extends Candidate>(candidates: T[], seed: number, now = Date.now()): Ranked<T>[] {
  // Each channel's usual numbers, from what's in the pool.
  const usual = new Map<string, { r: number; f: number; n: number }>();
  for (const c of candidates) {
    const u = usual.get(c.channelId) ?? { r: 0, f: 0, n: 0 };
    u.r += c.reactions;
    u.f += c.forwards;
    u.n += 1;
    usual.set(c.channelId, u);
  }
  const score = (c: T) => {
    const u = usual.get(c.channelId)!;
    const ageH = Math.max(0, (now - Date.parse(c.publishedAt)) / HOUR);
    const fresh = 1 / Math.pow(1 + ageH / 12, 0.9);
    const telegram = Math.log1p(c.reactions / (1 + u.r / u.n)) + 0.5 * Math.log1p(c.forwards / (1 + u.f / u.n)) + 0.1 * Math.log1p(c.reactions);
    // Tally's own, by everyone: one like weighs about as much as a post doing as well as its channel usually does.
    const tally = 0.8 * Math.log1p(c.likes) + Math.log1p(c.saves);
    const engagement = 1 + telegram + tally + 0.9 * Math.log1p(c.friendLikes);
    const who = c.suggested ? (c.friendLikes > 0 ? 0.95 : 0.7) : c.yours ? 0.8 : 1;
    const jitter = 0.85 + 0.3 * noise(seed, c.id);
    return fresh * engagement * who * jitter * (c.seen ? 0.3 : 1);
  };
  const scores = new Map(candidates.map((c) => [c.id, score(c)]));
  const byScore = (a: T, b: T) => scores.get(b.id)! - scores.get(a.id)!;

  const out: Ranked<T>[] = [];
  const placed = new Set<string>();
  for (const days of FOR_YOU_WINDOWS_DAYS) {
    const since = now - days * 24 * HOUR;
    // Anything newer was placed by a narrower window already.
    const inWindow = candidates.filter((c) => !c.seen && !placed.has(c.id) && Date.parse(c.publishedAt) >= since);
    const yours = inWindow.filter((c) => !c.suggested).sort(byScore);
    const others = inWindow.filter((c) => c.suggested).sort(byScore);
    const tier: T[] = [];
    // Suggestions take a place whenever that keeps them at or under their share: 4th, 7th, 10th…
    let suggestions = 0;
    while (yours.length || others.length) {
      const suggest = others.length > 0 && (yours.length === 0 || (suggestions + 1) / (tier.length + 1) <= DISCOVERY_SHARE);
      if (suggest) suggestions += 1;
      tier.push(suggest ? others.shift()! : yours.shift()!);
    }
    for (const c of spread(tier)) {
      placed.add(c.id);
      out.push({ item: c, stale: false });
    }
  }
  const rest = candidates.filter((c) => !placed.has(c.id)).sort(byScore);
  for (const c of spread(rest)) out.push({ item: c, stale: true });
  return out;
}

/** The same order, except that no channel gets more than two posts in a row while another could go between. */
export function spread<T extends { channelId: string }>(list: T[]): T[] {
  const rest = [...list];
  const out: T[] = [];
  while (rest.length) {
    const a = out.at(-1)?.channelId;
    const b = out.at(-2)?.channelId;
    const i = a !== undefined && a === b ? rest.findIndex((c) => c.channelId !== a) : 0;
    out.push(rest.splice(i === -1 ? 0 : i, 1)[0]!);
  }
  return out;
}
