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
 * The defaults below can be overridden per medal from the admin panel (name,
 * tiers, on/off, the reactions a reaction medal counts, and the coin face for
 * each tier as an emoji or an image); pass those overrides as `MedalSettings`.
 */

export type ReactionMedalId = 'fire' | 'heart' | 'thumbs-up' | 'laugh' | 'clap' | 'party' | 'star-struck' | 'writing' | 'paid-star';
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

/** A coin face: a short emoji/text mark, or an uploaded image. */
export interface MedalFace {
  mark: string;
  image: string | null;
}

/** An admin-set face for one tier. Leave out (or null) to use the tier below's face. */
export interface FaceOverride {
  emoji?: string;
  image?: string;
}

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
  /** The ×1 face (same as faces[0]), kept for simple callers. */
  mark: string;
  image: string | null;
  /** The face for each tier, ×1 first: one per tier. */
  faces: MedalFace[];
  enabled: boolean;
}

/** Admin overrides for one medal. Anything left out keeps its default. */
export interface MedalOverride {
  name?: string;
  tiers?: number[];
  enabled?: boolean;
  /** Reaction medals: the reaction labels to count. */
  labels?: string[];
  /** Faces per tier (×1…×4). A missing tier reuses the one below it. */
  faces?: (FaceOverride | null)[];
  /** Older single-image setting; read as the ×1 face. */
  image?: string | null;
}
export type MedalSettings = Partial<Record<MedalId, MedalOverride>>;

/** Single post: one post reaching this many reactions. */
export const CROWD_PLEASER_TIERS = [100, 200, 500, 1000];
/** Total of one reaction type across every post. */
export const REACTION_TOTAL_TIERS = [100, 500, 1000, 5000];
/** Stars given to your channels by other members. */
export const STARSTRUCK_TIERS = [10, 50, 100, 500];

type Default = Omit<MedalDefinition, 'rule' | 'image' | 'enabled' | 'faces'>;

const REACTION_MEDALS: (Default & { id: ReactionMedalId })[] = [
  { id: 'fire', name: 'On Fire', mark: '🔥', labels: ['🔥'] },
  { id: 'heart', name: 'Beloved', mark: '❤️', labels: ['❤️', '😍', '🥰', '❤‍🔥'] },
  { id: 'thumbs-up', name: 'Thumbs Up', mark: '👍', labels: ['👍'] },
  // 😁 is Telegram's "haha" reaction.
  { id: 'laugh', name: 'Comedian', mark: '😂', labels: ['😂', '🤣', '😁', '😆', '😹'] },
  { id: 'clap', name: 'Applause', mark: '👏', labels: ['👏'] },
  { id: 'party', name: 'Party Starter', mark: '🎉', labels: ['🎉'] },
  { id: 'star-struck', name: 'Starry-Eyed', mark: '🤩', labels: ['🤩'] },
  { id: 'writing', name: 'Wordsmith', mark: '✍️', labels: ['✍️'] },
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

/** "😂 🤣 😁" (the first few labels), for rules and reasons. */
function reactionList(labels: string[]): string {
  return labels.length > 4 ? `${labels.slice(0, 4).join(' ')} …` : labels.join(' ');
}

/** Short marks only: up to 4 characters as you'd count them (emoji count as one). */
export function validMark(mark: unknown): mark is string {
  if (typeof mark !== 'string' || !mark.trim() || mark.length > 24) return false;
  const seg = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(mark.trim())].length : [...mark.trim()].length;
  return seg <= 4;
}

/** Reaction labels: 1–24 of them, each 1–24 characters, no duplicates. */
export function validLabels(labels: unknown): labels is string[] {
  if (!Array.isArray(labels) || labels.length < 1 || labels.length > 24) return false;
  const seen = new Set<string>();
  for (const l of labels) {
    if (typeof l !== 'string' || !l.trim() || l.length > 24) return false;
    const key = normalize(l.trim());
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

/** The default face per tier: Crowd Pleaser shows the milestone (100, 200, 500, 1K); others their emoji. */
function defaultFaces(d: Default, tiers: number[]): MedalFace[] {
  return tiers.map((t) => ({ mark: d.id === 'crowd-pleaser' ? milestone(t) : d.mark, image: null }));
}

function ruleFor(d: Default, tiers: number[]): string {
  const first = fmt(tiers[0]!);
  switch (d.kind) {
    case 'best-post':
      return `One post reached ${first} ${UNIT[d.metric!][1]}.${tierTail(tiers)}`;
    case 'total':
      return `Your posts add up to ${first} ${UNIT[d.metric!][1]}.${tierTail(tiers)}`;
    case 'reaction':
      return `${reactionList(d.labels!)} reactions add up to ${first} across your posts.${tierTail(tiers)}`;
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
    const labels = d.kind === 'reaction' && validLabels(o.labels) ? o.labels.map((l) => l.trim()) : d.labels;
    const def = { ...d, labels };
    // Each tier uses its own face if set, else the face of the tier below, else the default.
    const set = [...(o.faces ?? [])];
    if (!set[0] && o.image) set[0] = { image: o.image };
    const base = defaultFaces(def, tiers);
    const faces: MedalFace[] = [];
    tiers.forEach((_, i) => {
      const f = set[i];
      const custom: MedalFace | null = f?.image ? { mark: base[i]!.mark, image: f.image } : f && validMark(f.emoji) ? { mark: f.emoji.trim(), image: null } : null;
      const inherited = i > 0 && set.slice(0, i).some(Boolean) ? faces[i - 1]! : base[i]!;
      faces.push(custom ?? inherited);
    });
    return { ...def, name, tiers, faces, mark: faces[0]!.mark, image: faces[0]!.image, rule: ruleFor(def, tiers), enabled: o.enabled !== false };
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
export function milestone(n: number): string {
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
    // The coin shows the face of the tier reached (×1 before it's earned).
    const face = def.faces[Math.max(tier, 1) - 1]!;
    return {
      id: def.id,
      name: def.name,
      rule: def.rule,
      mark: face.mark,
      image: face.image,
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
    const unit = labels ? `${reactionList(def.labels!)} reactions` : UNIT[def.metric!][1];
    awards.push(
      award(
        def,
        total,
        {
          earnedOn: crossing ? dayOf(crossing) : null,
          because: crossing ? (labels ? `${fmt(total)} ${reactionList(def.labels!)} reactions across your posts.` : `Your posts have ${fmt(total)} ${unit} in all.`) : null,
          evidence: crossing ? { postIds: [crossing.id] } : {},
        },
        unit,
      ),
    );
  }

  return awards;
}
