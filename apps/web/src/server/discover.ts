import 'server-only';
import type { ChannelCandidate, PersonCandidate } from './repo';

/**
 * Who and what to suggest in the dashboard's right column: a small, readable
 * scoring, not a model. Each signal is squashed with log1p so one huge
 * channel can't drown out everything else, then weighted:
 *
 *   social proof   people you follow starred it / follow them      strongest
 *   follows you    (people only) they already follow you           strong
 *   momentum       reactions, shares and views this week           medium
 *   popularity     stars / followers overall                       light
 *   newness        joined or connected in the last 14 days         a nudge
 *
 * Every suggestion carries the reason that weighed most, shown under its
 * name ("Starred by Ada", "Follows you", "120 reactions this week", "New on
 * Tally"). Ties go to the newer one, so the list doesn't freeze.
 */

const NEW_DAYS = 14;
const ln = Math.log1p;

export interface Scored<T> {
  item: T;
  score: number;
  reason: string;
}

function isNew(iso: string, now: Date): boolean {
  return now.getTime() - Date.parse(iso) < NEW_DAYS * 86_400_000;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

/** Channels to star. Channels with nothing this week and no social proof only make it as new ones. */
export function scoreChannel(c: ChannelCandidate, now = new Date()): Scored<ChannelCandidate> {
  const engagement = c.reactions * 3 + c.forwards * 5 + c.views * 0.05;
  const fresh = isNew(c.channel.connectedAt, now);
  const parts = [
    { w: 3 * Math.min(c.starredByFollowed, 3), reason: c.starredByName ? (c.starredByFollowed > 1 ? `Starred by ${c.starredByName} and ${plural(c.starredByFollowed - 1, 'other')}` : `Starred by ${c.starredByName}`) : null },
    { w: 1.2 * ln(engagement), reason: c.reactions > 0 ? `${plural(c.reactions, 'reaction')} this week` : c.posts > 0 ? `${plural(c.posts, 'post')} this week` : null },
    { w: 0.8 * ln(c.stars), reason: c.stars > 0 ? plural(c.stars, 'star') : null },
    { w: fresh ? 1.5 : 0, reason: fresh ? 'New on Tally' : null },
    { w: 0.4 * ln(c.posts), reason: null },
  ];
  return pick(c, parts, 'On Tally');
}

/** People to follow. */
export function scorePerson(p: PersonCandidate, now = new Date()): Scored<PersonCandidate> {
  const fresh = isNew(p.createdAt, now);
  const parts = [
    { w: 3 * Math.min(p.followedByFollowed, 3), reason: p.followedByName ? (p.followedByFollowed > 1 ? `Followed by ${p.followedByName} and ${plural(p.followedByFollowed - 1, 'other')}` : `Followed by ${p.followedByName}`) : null },
    { w: p.followsYou ? 4 : 0, reason: p.followsYou ? 'Follows you' : null },
    { w: 1 * ln(p.reactions), reason: p.reactions > 0 ? `${plural(p.reactions, 'reaction')} this week` : null },
    { w: 0.9 * ln(p.followers), reason: p.followers > 0 ? plural(p.followers, 'follower') : null },
    { w: fresh ? 1.2 : 0, reason: fresh ? 'New on Tally' : null },
    // Someone with a channel has something to follow.
    { w: p.channels > 0 ? 0.5 : -1, reason: null },
  ];
  return pick(p, parts, 'On Tally');
}

function pick<T>(item: T, parts: { w: number; reason: string | null }[], fallback: string): Scored<T> {
  const score = parts.reduce((n, x) => n + x.w, 0);
  const top = parts.filter((x) => x.reason && x.w > 0).sort((a, b) => b.w - a.w)[0];
  return { item, score, reason: top?.reason ?? fallback };
}

/** The top `limit` by score (newer first on ties), dropping ones with no signal at all. */
export function topSuggestions<T>(scored: Scored<T>[], limit: number, createdAt: (t: T) => string): Scored<T>[] {
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || createdAt(b.item).localeCompare(createdAt(a.item)))
    .slice(0, limit);
}
