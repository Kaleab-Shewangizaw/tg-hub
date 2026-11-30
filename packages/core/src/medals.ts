import { formatShortDate, localDate } from './dates';
import type { StreakSummary } from './periods';
import type { ISODate, Post } from './types';

/**
 * Medals, in the spirit of GitHub achievements: a medal appears once it is
 * earned, and higher tiers change its metal and add a ×2, ×3, ×4 mark.
 *
 * They are derived purely from recorded data (reactions, views and forwards
 * reported by the platform, stars given on Tally), so the same data always
 * yields the same medals. Every award carries a date and a plain-language reason.
 *
 * The defaults below can be overridden per medal (name, tiers, on/off, image)
 * from the admin panel; pass those overrides as `MedalSettings`.
 */

export type ReactionMedalId = 'fire' | 'heart' | 'thumbs-up' | 'laugh' | 'clap' | 'party' | 'star-struck' | 'paid-star';
export type MedalId = 'crowd-pleaser' | 'spotlight' | 'word-of-mouth' | 'big-audience' | 'passed-along' | 'starstruck' | ReactionMedalId;

/** The engagement a medal counts. */
export type MedalMetric = 'reactions' | 'views' | 'forwards';

/**
 * How a medal is measured:
 * - `best-post`: the single post with the highest `metric`
 * - `total`: `metric` summed across every post
 * - `reaction`: one reaction type (`labels`) summed across every post
 * - `stars`: stars given to the creator's channels
 */
export type MedalKind = 'best-post' | 'total' | 'reaction' | 'stars';

export const MAX_TIERS = 4;

export interface MedalDefinition {
  id: MedalId;
  kind: MedalKind;
  metric?: MedalMetric;
  /** Reaction labels counted by a `reaction` medal. */
  labels?: string[];
  name: string;
  /** One-sentence rule shown on the medal, written from the tiers. */
  rule: string;
  /** Ascending thresholds for ×1, ×2, ×3, ×4 (one to four of them). */
  tiers: number[];
  /** What appears on the face of the coin when there's no image. */
  mark: string;
  /** Custom coin face (an image URL), set in the admin panel. */
  image: string | null;
  enabled: boolean;
}

/** Admin overrides for one medal. Anything left out keeps its default. */
export interface MedalOverride {
  name?: string;
  tiers?: number[];
  enabled?: boolean;
  image?: string | null;
}
export type MedalSettings = Partial<Record<MedalId, MedalOverride>>;

/** Single post: one post reaching this many reactions. */
export const CROWD_PLEASER_TIERS = [100, 200, 500, 1000];
/** Total of one reaction type across every post. */
export const REACTION_TOTAL_TIERS = [100, 500, 1000, 5000];
/** Stars given to your channels by other members. */
export const STARSTRUCK_TIERS = [10, 50, 100, 500];

type Default = Omit<MedalDefinition, 'rule' | 'image' | 'enabled'>;

const REACTION_MEDALS: (Default & { id: ReactionMedalId })[] = [
  { id: 'fire', name: 'On Fire', mark: '🔥', labels: ['🔥'] },
  { id: 'heart', name: 'Beloved', mark: '❤️', labels: ['❤', '❤️', '😍', '🥰', '❤‍🔥'] },
  { id: 'thumbs-up', name: 'Thumbs Up', mark: '👍', labels: ['👍'] },
  { id: 'laugh', name: 'Comedian', mark: '😂', labels: ['😂', '🤣'] },
  { id: 'clap', name: 'Applause', mark: '👏', labels: ['👏'] },
  { id: 'party', name: 'Party Starter', mark: '🎉', labels: ['🎉'] },
  { id: 'star-struck', name: 'Starry-Eyed', mark: '🤩', labels: ['🤩'] },
  { id: 'paid-star', name: 'Star Power', mark: '⭐', labels: ['⭐ Paid', '⭐'] },
].map((r) => ({ ...r, id: r.id as ReactionMedalId, kind: 'reaction' as const, tiers: REACTION_TOTAL_TIERS }));

/** Defaults, in display order. */
const DEFAULTS: Default[] = [
  { id: 'crowd-pleaser', kind: 'best-post', metric: 'reactions', name: 'Crowd Pleaser', mark: '100', tiers: CROWD_PLEASER_TIERS },
  { id: 'spotlight', kind: 'best-post', metric: 'views', name: 'Spotlight', mark: '👀', tiers: [1_000, 5_000, 10_000, 50_000] },
  { id: 'word-of-mouth', kind: 'best-post', metric: 'forwards', name: 'Word of Mouth', mark: '📣', tiers: [10, 50, 100, 500] },
  { id: 'big-audience', kind: 'total', metric: 'views', name: 'Big Audience', mark: '🌍', tiers: [10_000, 100_000, 1_000_000, 10_000_000] },
  { id: 'passed-along', kind: 'total', metric: 'forwards', name: 'Passed Along', mark: '🔁', tiers: [100, 1_000, 5_000, 10_000] },
  { id: 'starstruck', kind: 'stars', name: 'Starstruck', mark: '★', tiers: STARSTRUCK_TIERS },
  ...REACTION_MEDALS,
];

export const MEDAL_IDS: MedalId[] = DEFAULTS.map((d) => d.id);

const fmt = (n: number) => n.toLocaleString('en-US');
const normalize = (label: string) => label.replace(/️/g, '');

const UNIT: Record<MedalMetric, [one: string, many: string]> = {
  reactions: ['reaction', 'reactions'],
  views: ['view', 'views'],
  forwards: ['forward', 'forwards'],
};

/** "×2 at 200, ×3 at 500, ×4 at 1,000." */
function tierTail(tiers: number[]): string {
  const rest = tiers.slice(1).map((t, i) => `×${i + 2} at ${fmt(t)}`);
  return rest.length ? ` ${rest.join(', ')}.` : '';
}

function ruleFor(d: Default, tiers: number[]): string {
  const first = fmt(tiers[0]!);
  switch (d.kind) {
    case 'best-post':
      return `One post reached ${first} ${UNIT[d.metric!][1]}.${tierTail(tiers)}`;
    case 'total':
      return `Your posts add up to ${first} ${UNIT[d.metric!][1]}.${tierTail(tiers)}`;
    case 'reaction':
      return `${d.mark} reactions add up to ${first} across your posts.${tierTail(tiers)}`;
    case 'stars':
      return `Your channels were starred ${first} times on Tally.${tierTail(tiers)}`;
  }
}

/** Valid tiers: 1–4 positive whole numbers, strictly increasing. */
export function validTiers(tiers: unknown): tiers is number[] {
  return (
    Array.isArray(tiers) &&
    tiers.length >= 1 &&
    tiers.length <= MAX_TIERS &&
    tiers.every((t, i) => Number.isInteger(t) && t > 0 && t <= 1e12 && (i === 0 || t > (tiers[i - 1] as number)))
  );
}

/** Every medal, with admin overrides applied. Invalid overrides fall back to the default. */
export function resolveMedals(settings: MedalSettings = {}): MedalDefinition[] {
  return DEFAULTS.map((d) => {
    const o = settings[d.id] ?? {};
    const tiers = validTiers(o.tiers) ? o.tiers : d.tiers;
    const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 40) : d.name;
    return { ...d, name, tiers, rule: ruleFor(d, tiers), image: o.image ?? null, enabled: o.enabled !== false };
  });
}

/** The default definition of a medal, ignoring overrides (for "reset" in the admin panel). */
export function defaultMedal(id: MedalId): MedalDefinition | null {
  return resolveMedals().find((m) => m.id === id) ?? null;
}

export interface MedalAward {
  id: MedalId;
  name: string;
  rule: string;
  /** What appears on the coin face (an emoji, a number or a star). */
  mark: string;
  /** Custom coin face image, when an admin set one. */
  image: string | null;
  /** 1-based tier reached (×1…×4); 0 when not yet earned. */
  tier: number;
  tierCount: number;
  earned: boolean;
  earnedOn: ISODate | null;
  /** The number the medal counts (best post's reactions, total views, stars…). */
  value: number;
  /** Why it was awarded, in plain language, citing the data. */
  because: string | null;
  /** Progress toward the next tier, when there is one. */
  next: { current: number; target: number; label: string } | null;
  evidence: { postIds?: string[]; dates?: ISODate[] };
}

/** Single-post medals by metric, for showing a post's progress (post dialog). */
export interface PostMedalRule {
  id: MedalId;
  name: string;
  metric: MedalMetric;
  tiers: number[];
}

export function postMedalRules(settings: MedalSettings = {}): PostMedalRule[] {
  return resolveMedals(settings)
    .filter((m) => m.enabled && m.kind === 'best-post')
    .map((m) => ({ id: m.id, name: m.name, metric: m.metric!, tiers: m.tiers }));
}

function tierOf(value: number, tiers: number[]): number {
  return tiers.filter((t) => value >= t).length;
}

/** "100", "1K", "50K", "1M": the milestone shown on Crowd Pleaser's face. */
function milestone(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${+(n / 1000).toFixed(1)}K`;
  return String(n);
}

export function evaluateMedals(input: {
  posts: Post[];
  timeZone: string;
  /** When each star on the creator's channels was given (ISO-8601). */
  stars?: string[];
  /** Admin overrides for names, tiers, images and which medals are on. */
  settings?: MedalSettings;
  /** Accepted for compatibility; streaks no longer award medals. */
  streaks?: StreakSummary;
}): MedalAward[] {
  const { timeZone } = input;
  const posts = [...input.posts].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  const dayOf = (p: Post) => localDate(p.publishedAt, timeZone);

  const award = (def: MedalDefinition, value: number, extra: Pick<MedalAward, 'earnedOn' | 'because' | 'evidence'>, unit: string): MedalAward => {
    const tier = tierOf(value, def.tiers);
    const nextTarget = def.tiers[tier];
    // Crowd Pleaser shows the milestone it reached: 100, 200, 500, 1K.
    const reached = def.tiers[tier - 1];
    const mark = def.id === 'crowd-pleaser' ? milestone(reached ?? def.tiers[0]!) : def.mark;
    return {
      id: def.id,
      name: def.name,
      rule: def.rule,
      mark,
      image: def.image,
      tier,
      tierCount: def.tiers.length,
      earned: tier > 0,
      value,
      ...(tier > 0 ? extra : { earnedOn: null, because: null, evidence: {} }),
      next: nextTarget ? { current: value, target: nextTarget, label: `${fmt(nextTarget)} ${unit}${tier > 0 ? ` for ×${tier + 1}` : ''}` } : null,
    };
  };

  const awards: MedalAward[] = [];
  for (const def of resolveMedals(input.settings)) {
    if (!def.enabled) continue;

    if (def.kind === 'best-post') {
      const metric = def.metric!;
      let best: Post | null = null;
      for (const p of posts) {
        const v = p.metrics[metric]?.value;
        if (v !== undefined && (!best || v > best.metrics[metric]!.value)) best = p;
      }
      const value = best?.metrics[metric]?.value ?? 0;
      const [one, many] = UNIT[metric];
      awards.push(
        award(
          def,
          value,
          {
            earnedOn: best ? dayOf(best) : null,
            because: best ? `Your ${formatShortDate(dayOf(best))} post drew ${fmt(value)} ${value === 1 ? one : many}.` : null,
            evidence: best ? { postIds: [best.id] } : {},
          },
          `${many} on one post`,
        ),
      );
      continue;
    }

    if (def.kind === 'stars') {
      const stars = [...(input.stars ?? [])].sort();
      const tier = tierOf(stars.length, def.tiers);
      const reachedAt = tier > 0 ? stars[def.tiers[tier - 1]! - 1]! : null;
      awards.push(
        award(
          def,
          stars.length,
          {
            earnedOn: reachedAt ? localDate(reachedAt, timeZone) : null,
            because: reachedAt ? `Your channels have ${fmt(stars.length)} stars from other Tally members.` : null,
            evidence: reachedAt ? { dates: [localDate(reachedAt, timeZone)] } : {},
          },
          'stars',
        ),
      );
      continue;
    }

    // Totals across posts: one metric, or one reaction type.
    const labels = def.kind === 'reaction' ? new Set(def.labels!.map(normalize)) : null;
    const countOf = (p: Post): number =>
      labels
        ? (p.metrics.reactions?.breakdown ?? []).filter((b) => labels.has(normalize(b.label))).reduce((sum, b) => sum + b.count, 0)
        : (p.metrics[def.metric!]?.value ?? 0);
    let total = 0;
    let crossing: Post | null = null;
    let lastTier = 0;
    for (const p of posts) {
      const n = countOf(p);
      if (!n) continue;
      total += n;
      const t = tierOf(total, def.tiers);
      if (t > lastTier) {
        crossing = p;
        lastTier = t;
      }
    }
    const unit = labels ? `${def.mark} reactions` : UNIT[def.metric!][1];
    awards.push(
      award(
        def,
        total,
        {
          earnedOn: crossing ? dayOf(crossing) : null,
          because: crossing ? (labels ? `${fmt(total)} ${def.mark} reactions across your posts.` : `Your posts have ${fmt(total)} ${unit} in all.`) : null,
          evidence: crossing ? { postIds: [crossing.id] } : {},
        },
        unit,
      ),
    );
  }

  return awards;
}
