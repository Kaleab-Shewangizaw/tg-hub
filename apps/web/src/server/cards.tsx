import 'server-only';
import { readFileSync } from 'node:fs';
import { ImageResponse } from 'next/og';
import path from 'node:path';
import { emojiSrc } from '@/components/ReactionEmoji';
import type { DashboardModel } from '@emberly/core';
import type { PublicProfile } from './profile';
import { clip, compact, OgAvatar } from './og';
import { defaultProfileColor, isProfileColor, profileColorHex } from '@/components/profileColors';
import { buildRecap, hourLabel, MONTHS, type Recap, type RecapCell } from './recap';

/**
 * Downloadable recap cards: a person's year as pictures made to be posted,
 * with no screenshot needed. Each card is one idea in one bold colour, big
 * type and Tally's squares: the year as a story (9:16), a square (1:1), and
 * topic cards (4:5). Charts only appear when there's enough to chart; a
 * small year gets big single facts instead. Drawn with next/og, Geist type
 * and the 3D emoji the site uses.
 */

const FEED = { width: 1080, height: 1350 } as const;

/** Every card, in the order the recap shows them. */
export const CARD_KINDS = {
  story: { width: 1080, height: 1920, label: 'The year' },
  grid: { ...FEED, label: 'Days posted' },
  bestday: { ...FEED, label: 'Biggest day' },
  months: { ...FEED, label: 'Month by month' },
  rhythm: { ...FEED, label: 'When you post' },
  reactions: { ...FEED, label: 'Reactions' },
  channels: { ...FEED, label: 'Your channels' },
  medals: { ...FEED, label: 'Medals' },
  top: { ...FEED, label: 'Top post' },
  square: { width: 1080, height: 1080, label: 'Square' },
  /** Not part of the recap: the profile itself, as a picture to share any time. */
  profile: { ...FEED, label: 'Profile card' },
} as const;

export type CardKind = keyof typeof CARD_KINDS;

export const isCardKind = (k: string): k is CardKind => Object.hasOwn(CARD_KINDS, k);

const publicFile = (...parts: string[]) => readFileSync(path.join(process.cwd(), 'public', ...parts));

let fontCache: { name: string; data: Buffer; weight: 400 | 600 | 900; style: 'normal' }[] | null = null;

/** Geist in three weights (public/fonts, OFL), read once. */
export function cardFonts() {
  fontCache ??= ([
    ['Regular', 400],
    ['SemiBold', 600],
    ['Black', 900],
  ] as const).map(([file, weight]) => ({ name: 'Geist', data: publicFile('fonts', `Geist-${file}.ttf`), weight, style: 'normal' as const }));
  return fontCache;
}

/** A bundled 3D emoji as a data URI, or null when the set doesn't have it. */
const emojiCache = new Map<string, string | null>();

function emojiData(label: string): string | null {
  if (!emojiCache.has(label)) emojiCache.set(label, readEmoji(label));
  return emojiCache.get(label)!;
}

function readEmoji(label: string): string | null {
  const src = emojiSrc(label);
  if (!src) return null;
  try {
    return `data:image/png;base64,${publicFile(...src.split('/').filter(Boolean)).toString('base64')}`;
  } catch {
    return null;
  }
}

function Emoji({ label, size }: { label: string; size: number }) {
  const data = emojiData(label);
  if (!data) return <div style={{ display: 'flex', fontSize: size * 0.8, width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>{label}</div>;
  // eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og, not the browser
  return <img src={data} width={size} height={size} alt="" />;
}

const fmt = (n: number) => n.toLocaleString('en-US');
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

/** Whose year a card shows: a person across their channels. The cards need only this much. */
export interface CardSubject {
  id: string;
  title: string;
  photoUrl: string | null;
  /** Under the title: "@handle". */
  byline: string;
  /** The page the card points back to: /u/handle. */
  path: string;
  dashboard: DashboardModel;
  /** Their own channels that everyone can see (hidden ones never go on a card). */
  channels: { id: string; title: string; handle: string | null; photoUrl: string | null; memberCount: number | null; posts: number; stars: number }[];
  /** What the profile card shows besides the activity. */
  profile: { bio: string | null; followers: number; following: number; stars: number };
  /** The profile card's colour, when the person picked one. */
  color?: string;
}

export function profileSubject(p: PublicProfile): CardSubject {
  return {
    id: p.handle,
    title: p.name,
    photoUrl: p.avatarUrl,
    byline: `@${p.handle}`,
    path: `/u/${p.handle}`,
    dashboard: p.dashboard,
    channels: p.channels.filter((c) => !c.contributor && !c.hidden),
    profile: { bio: p.bio, followers: p.followers, following: p.following, stars: p.stars },
  };
}

/** One card's colours: a bold background and the ink that reads on it. */
interface Theme {
  bg: string;
  ink: string;
  /** Secondary text. */
  sub: string;
  /** Panels and tracks: the ink, faintly. */
  wash: string;
  /** Grid levels 0–4 on this background. */
  levels: [string, string, string, string, string];
}

const onDark = (ink: string, sub: string, bg: string): Theme => ({ bg, ink, sub, wash: 'rgba(255,255,255,0.14)', levels: ['rgba(255,255,255,0.16)', 'rgba(255,255,255,0.42)', 'rgba(255,255,255,0.62)', 'rgba(255,255,255,0.82)', '#ffffff'] });
const onLight = (ink: string, sub: string, bg: string, rgb: string): Theme => ({
  bg,
  ink,
  sub,
  wash: `rgba(${rgb},0.08)`,
  levels: [`rgba(${rgb},0.1)`, `rgba(${rgb},0.35)`, `rgba(${rgb},0.55)`, `rgba(${rgb},0.75)`, ink],
});

const THEMES = {
  blue: onDark('#ffffff', 'rgba(255,255,255,0.78)', '#2f6bff'),
  sun: onLight('#1a1400', 'rgba(26,20,0,0.66)', '#ffd43b', '26,20,0'),
  mint: onLight('#062b1d', 'rgba(6,43,29,0.66)', '#3ee6a0', '6,43,29'),
  lilac: onLight('#1c1040', 'rgba(28,16,64,0.66)', '#b9a6ff', '28,16,64'),
  coral: onDark('#ffffff', 'rgba(255,255,255,0.85)', '#ff6b4a'),
  pink: onDark('#ffffff', 'rgba(255,255,255,0.85)', '#ff4f8b'),
  cream: onLight('#141414', 'rgba(20,20,20,0.62)', '#fff4d6', '20,20,20'),
  paper: onLight('#111111', 'rgba(17,17,17,0.6)', '#f4f2ec', '17,17,17'),
  violet: onDark('#ffffff', 'rgba(255,255,255,0.8)', '#6d4dff'),
} satisfies Record<string, Theme>;

/** Tally's squares, big and faint, tumbling out of a corner. */
function Squares({ t, width }: { t: Theme; width: number }) {
  const sq = (x: number, y: number, size: number, rot: number, alpha: number) => (
    <div style={{ position: 'absolute', left: x, top: y, width: size, height: size, borderRadius: size * 0.22, background: t.ink, opacity: alpha, transform: `rotate(${rot}deg)` }} />
  );
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width, height: width, display: 'flex' }}>
      {sq(width - 250, -70, 300, 14, 0.07)}
      {sq(width - 330, 210, 120, -8, 0.06)}
      {sq(width - 120, 260, 70, 22, 0.08)}
    </div>
  );
}

function Brand({ t, size = 30 }: { t: Theme; size?: number }) {
  const box = size * 1.3;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: size * 0.4, color: t.ink, fontSize: size, fontWeight: 900, letterSpacing: -0.5 }}>
      <div style={{ width: box, height: box, borderRadius: box * 0.27, background: t.ink, display: 'flex', position: 'relative' }}>
        <div style={{ position: 'absolute', left: box * 0.53, top: box * 0.53, width: box * 0.26, height: box * 0.26, borderRadius: box * 0.07, background: t.bg }} />
      </div>
      Tally
    </div>
  );
}

/** Background, squares, who it is on top, the link at the bottom, the card's content between. */
function Shell({ c, t, width, height, pad = 80, children }: { c: CardSubject; t: Theme; width: number; height: number; pad?: number; children: React.ReactNode }) {
  return (
    <div style={{ width, height, display: 'flex', position: 'relative', background: t.bg, color: t.ink, fontFamily: 'Geist' }}>
      <Squares t={t} width={width} />
      <div style={{ display: 'flex', flexDirection: 'column', width, height, padding: pad }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <OgAvatar name={c.title} seed={c.id} src={c.photoUrl} size={72} />
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', fontSize: 34, fontWeight: 600 }}>{clip(c.title, 24)}</div>
              <div style={{ display: 'flex', fontSize: 26, color: t.sub }}>{c.byline}</div>
            </div>
          </div>
          <Brand t={t} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>{children}</div>
        <div style={{ display: 'flex', fontSize: 30, fontWeight: 900, color: t.sub }}>{c.byline}</div>
      </div>
    </div>
  );
}

function Eyebrow({ t, text, size = 30 }: { t: Theme; text: string; size?: number }) {
  return <div style={{ display: 'flex', fontSize: size, fontWeight: 900, letterSpacing: size * 0.16, color: t.sub }}>{text.toUpperCase()}</div>;
}

function Big({ text, size, mt = 0 }: { text: string; size: number; mt?: number }) {
  return <div style={{ display: 'flex', fontSize: size, fontWeight: 900, letterSpacing: -size * 0.045, lineHeight: 0.92, marginTop: mt }}>{text}</div>;
}

function Line({ t, text, size = 44, mt = 16 }: { t: Theme; text: string; size?: number; mt?: number }) {
  return <div style={{ display: 'flex', fontSize: size, fontWeight: 600, color: t.sub, marginTop: mt, lineHeight: 1.2 }}>{text}</div>;
}

/** The year's grid, its cells as large as fit in `width`. */
function YearGrid({ t, weeks, width }: { t: Theme; weeks: RecapCell[][]; width: number }) {
  const gap = 4;
  const cell = Math.floor((width + gap) / weeks.length) - gap;
  return (
    <div style={{ display: 'flex', gap }}>
      {weeks.map((col, i) => (
        <div key={i} style={{ display: 'flex', flexDirection: 'column', gap }}>
          {col.map((d) => (
            <div key={d.date} style={{ width: cell, height: cell, borderRadius: Math.max(2, cell / 3.5), background: d.state === 'future' ? 'transparent' : t.levels[d.level], opacity: d.state === 'untracked' ? 0.6 : 1 }} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Panel({ t, children, padding = 36, grow = false }: { t: Theme; children: React.ReactNode; padding?: number; grow?: boolean }) {
  return <div style={{ display: 'flex', flexDirection: 'column', padding, borderRadius: 36, background: t.wash, ...(grow ? { flex: 1 } : {}) }}>{children}</div>;
}

interface Tile {
  emoji: string;
  value: string;
  label: string;
}

/** The headline numbers, best first, skipping the ones a person doesn't have. */
function tilesFor(r: Recap): Tile[] {
  const out: Tile[] = [];
  out.push({ emoji: '🔥', value: fmt(r.longestRun), label: `${plural(r.longestRun, 'day')} in a row` });
  if (r.reactions > 0) out.push({ emoji: '❤', value: compact(r.reactions), label: plural(r.reactions, 'reaction') });
  if (r.views != null) out.push({ emoji: '👀', value: compact(r.views), label: plural(r.views, 'view') });
  if (r.medals.length) out.push({ emoji: '🏆', value: fmt(r.medals.length), label: `${plural(r.medals.length, 'medal')} earned` });
  out.push({ emoji: '⚡', value: fmt(r.activeDays), label: `${plural(r.activeDays, 'day')} posted` });
  if (r.bestDay && r.bestDay.posts > 1) out.push({ emoji: '🎉', value: fmt(r.bestDay.posts), label: 'posts in one day' });
  return out;
}

function TileView({ t, tile, size }: { t: Theme; tile: Tile; size: number }) {
  return (
    <Panel t={t} padding={size * 0.5} grow>
      <Emoji label={tile.emoji} size={size} />
      <div style={{ display: 'flex', fontSize: size * 1.15, fontWeight: 900, marginTop: size * 0.3, letterSpacing: -2 }}>{tile.value}</div>
      <div style={{ display: 'flex', fontSize: size * 0.46, fontWeight: 600, color: t.sub, marginTop: 4 }}>{tile.label}</div>
    </Panel>
  );
}

const yearTag = (r: Recap) => (r.partial ? `My ${r.year} so far` : `My ${r.year} on Telegram`);
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function StoryCard({ c, r }: { c: CardSubject; r: Recap }) {
  const t = THEMES.blue;
  const { width, height } = CARD_KINDS.story;
  const tiles = tilesFor(r).slice(0, 4);
  return (
    <Shell c={c} t={t} width={width} height={height}>
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 130 }}>
        <Eyebrow t={t} text={r.partial ? 'My year so far' : 'My year on Telegram'} />
        <Big text={String(r.year)} size={330} mt={10} />
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 26, marginTop: 50 }}>
        <Big text={fmt(r.posts)} size={170} />
        <div style={{ display: 'flex', fontSize: 52, fontWeight: 600, color: t.sub }}>{`${plural(r.posts, 'post')} on ${fmt(r.activeDays)} ${plural(r.activeDays, 'day')}`}</div>
      </div>
      <div style={{ display: 'flex', marginTop: 50 }}>
        <Panel t={t} padding={34} grow>
          <YearGrid t={t} weeks={r.weeks} width={width - 2 * 80 - 2 * 34} />
        </Panel>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 24, marginTop: 24 }}>
        {[tiles.slice(0, 2), tiles.slice(2, 4)].map((row, i) => (
          <div key={i} style={{ display: 'flex', gap: 24 }}>
            {row.map((tile) => (
              <TileView key={tile.label} t={t} tile={tile} size={70} />
            ))}
          </div>
        ))}
      </div>
    </Shell>
  );
}

export function SquareCard({ c, r }: { c: CardSubject; r: Recap }) {
  const t = THEMES.blue;
  const { width, height } = CARD_KINDS.square;
  const tiles = tilesFor(r).slice(0, 3);
  return (
    <Shell c={c} t={t} width={width} height={height} pad={64}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 50 }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <Eyebrow t={t} text={yearTag(r)} size={24} />
          <Big text={String(r.year)} size={200} mt={6} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', paddingBottom: 6 }}>
          <Big text={fmt(r.posts)} size={110} />
          <div style={{ display: 'flex', fontSize: 32, fontWeight: 600, color: t.sub }}>{plural(r.posts, 'post')}</div>
        </div>
      </div>
      <div style={{ display: 'flex', marginTop: 34 }}>
        <Panel t={t} padding={26} grow>
          <YearGrid t={t} weeks={r.weeks} width={width - 2 * 64 - 2 * 26} />
        </Panel>
      </div>
      <div style={{ display: 'flex', gap: 18, marginTop: 18, marginBottom: 24 }}>
        {tiles.map((tile) => (
          <TileView key={tile.label} t={t} tile={tile} size={48} />
        ))}
      </div>
    </Shell>
  );
}

/** A 4:5 card about one idea: eyebrow and headline up top, the idea below. */
function Topic({ c, t, eyebrow, title, titleSize = 120, sub, children }: { c: CardSubject; t: Theme; eyebrow: string; title: string; titleSize?: number; sub?: string; children?: React.ReactNode }) {
  return (
    <Shell c={c} t={t} width={FEED.width} height={FEED.height}>
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 90 }}>
        <Eyebrow t={t} text={eyebrow} />
        <Big text={title} size={titleSize} mt={18} />
        {sub ? <Line t={t} text={sub} /> : null}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1, paddingTop: 40, paddingBottom: 30 }}>{children}</div>
    </Shell>
  );
}

function Stat({ t, value, label }: { t: Theme; value: string; label: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
      <Big text={value} size={84} />
      <div style={{ display: 'flex', fontSize: 30, fontWeight: 600, color: t.sub, marginTop: 6 }}>{label}</div>
    </div>
  );
}

export function GridCard({ c, r }: { c: CardSubject; r: Recap }) {
  const t = THEMES.sun;
  const half = Math.ceil(r.weeks.length / 2);
  return (
    <Topic c={c} t={t} eyebrow={`${r.year} in squares`} title={fmt(r.activeDays)} titleSize={200} sub={`${plural(r.activeDays, 'day')} with a post`}>
      <Panel t={t} padding={34}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          {[r.weeks.slice(0, half), r.weeks.slice(half)].map((weeks, i) => (
            <YearGrid key={i} t={t} weeks={weeks} width={Math.min(FEED.width - 2 * 80 - 2 * 34, weeks.length * 24)} />
          ))}
        </div>
      </Panel>
      <div style={{ display: 'flex', gap: 24, marginTop: 34 }}>
        <Stat t={t} value={fmt(r.posts)} label={plural(r.posts, 'post')} />
        <Stat t={t} value={fmt(r.longestRun)} label={`${plural(r.longestRun, 'day')} in a row`} />
      </div>
    </Topic>
  );
}

export function BestDayCard({ c, r }: { c: CardSubject; r: Recap }) {
  const t = THEMES.coral;
  const b = r.bestDay!;
  // A big share says the most; for a busy year, how far above a usual day it was.
  const share = Math.round((b.posts / Math.max(1, r.posts)) * 100);
  const usual = r.posts / Math.max(1, r.activeDays);
  const big = share >= 15 ? { value: `${share}%`, label: `of everything you posted in ${r.year}` } : { value: `${(b.posts / usual).toFixed(1).replace(/\.0$/, '')}×`, label: 'what you post on a usual day' };
  return (
    <Topic c={c} t={t} eyebrow="Your biggest day" title={shortDate(b.date)} titleSize={250} sub={`${fmt(b.posts)} posts in a single day`}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 40 }}>
        <Emoji label="🔥" size={230} />
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <Big text={big.value} size={140} />
          <div style={{ display: 'flex', fontSize: 36, fontWeight: 600, color: t.sub, marginTop: 8, maxWidth: 520 }}>{big.label}</div>
        </div>
      </div>
    </Topic>
  );
}

const MONTH_SHORT = MONTHS.map((m) => m.slice(0, 3));
const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Bars in the card's ink; the tallest solid, the rest faint. */
function Bars({ t, values, labels, height, gap, showValues = true }: { t: Theme; values: number[]; labels: string[]; height: number; gap: number; showValues?: boolean }) {
  const max = Math.max(1, ...values);
  const top = values.indexOf(Math.max(...values));
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap, width: '100%' }}>
      {values.map((v, i) => (
        <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, gap: 10 }}>
          {showValues ? <div style={{ display: 'flex', fontSize: 28, fontWeight: 900, color: i === top ? t.ink : t.sub }}>{v ? compact(v) : ''}</div> : null}
          <div style={{ width: '100%', height: Math.max(8, Math.round((v / max) * height)), borderRadius: 12, background: i === top ? t.ink : t.levels[v ? 2 : 0] }} />
          {labels[i] ? <div style={{ display: 'flex', fontSize: 24, fontWeight: 600, color: i === top ? t.ink : t.sub }}>{labels[i]}</div> : <div style={{ display: 'flex', height: 29 }} />}
        </div>
      ))}
    </div>
  );
}

export function MonthsCard({ c, r }: { c: CardSubject; r: Recap }) {
  const t = THEMES.mint;
  const m = r.busiestMonth!;
  return (
    <Topic c={c} t={t} eyebrow={`${r.year} month by month`} title={m.label} titleSize={190} sub={`was your month: ${fmt(m.posts)} ${plural(m.posts, 'post')}`}>
      <Bars t={t} values={r.monthly} labels={MONTH_SHORT} height={430} gap={14} />
    </Topic>
  );
}

export function RhythmCard({ c, r }: { c: CardSubject; r: Recap }) {
  const t = THEMES.lilac;
  const day = r.busiestWeekday!;
  const hour = r.peakHour;
  return (
    <Topic c={c} t={t} eyebrow="When you post" title={day.label} titleSize={day.label.length > 9 ? 150 : 180} sub={hour ? `usually around ${hourLabel(hour.hour)}` : undefined}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 50 }}>
        <Bars t={t} values={r.weekdays} labels={WEEKDAY_SHORT} height={220} gap={20} />
        <Bars t={t} values={r.hours} labels={r.hours.map((_, h) => (h % 6 === 0 ? hourLabel(h).replace(' ', '') : ''))} height={150} gap={6} showValues={false} />
      </div>
    </Topic>
  );
}

export function ReactionsCard({ c, r }: { c: CardSubject; r: Recap }) {
  const t = THEMES.pink;
  const [first, ...rest] = r.topReactions;
  return (
    <Topic c={c} t={t} eyebrow={`Reactions in ${r.year}`} title={compact(r.reactions)} titleSize={230} sub={`${plural(r.reactions, 'reaction')}. The favourite:`}>
      {first ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 40 }}>
            <Emoji label={first.label} size={240} />
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <Big text={compact(first.count)} size={150} />
              <div style={{ display: 'flex', fontSize: 34, fontWeight: 600, color: t.sub, marginTop: 6 }}>{`${Math.round((first.count / Math.max(1, r.reactions)) * 100)}% of them`}</div>
            </div>
          </div>
          {rest.length ? (
            <div style={{ display: 'flex', gap: 18 }}>
              {rest.slice(0, 5).map((x) => (
                <div key={x.label} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 22px 12px 14px', borderRadius: 999, background: t.wash }}>
                  <Emoji label={x.label} size={56} />
                  <div style={{ display: 'flex', fontSize: 32, fontWeight: 900 }}>{compact(x.count)}</div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </Topic>
  );
}

const METALS = [
  { hi: '#dce8ff', base: '#7fa3e0', lo: '#3e5f9c', pill: '#2f6fe0', ink: '#ffffff' },
  { hi: '#ffd8b0', base: '#c9813f', lo: '#7d441a', pill: '#b8692c', ink: '#ffffff' },
  { hi: '#ffffff', base: '#cdd3dc', lo: '#858d9a', pill: '#8b94a3', ink: '#ffffff' },
  { hi: '#fff5c4', base: '#ebb533', lo: '#a2690a', pill: '#d79e17', ink: '#1a1200' },
];

/** A medal coin: metal for the tier, the mark on its face, ×2–×4 for higher tiers. */
function Coin({ mark, tier, size }: { mark: string; tier: number; size: number }) {
  const m = METALS[Math.min(Math.max(tier, 1), 4) - 1]!;
  const face = size * 0.78;
  const text = /^[0-9★+K]+$/.test(mark);
  return (
    <div style={{ display: 'flex', position: 'relative', width: size, height: size }}>
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: size * 0.05, width: size, height: size, borderRadius: size, background: m.lo }} />
      <div style={{ display: 'flex', position: 'absolute', left: 0, top: 0, width: size, height: size, borderRadius: size, alignItems: 'center', justifyContent: 'center', backgroundImage: `linear-gradient(150deg, ${m.hi}, ${m.base} 45%, ${m.lo})` }}>
        <div style={{ display: 'flex', width: face, height: face, borderRadius: face, alignItems: 'center', justifyContent: 'center', backgroundImage: `radial-gradient(circle at 38% 30%, ${m.hi}, ${m.base} 55%, ${m.lo})`, border: `3px solid ${m.lo}` }}>
          {text ? <div style={{ display: 'flex', fontSize: face * (mark.length > 2 ? 0.34 : 0.44), fontWeight: 900, color: m.lo, letterSpacing: -1 }}>{mark}</div> : <Emoji label={mark} size={face * 0.58} />}
        </div>
      </div>
      {tier > 1 ? (
        <div style={{ display: 'flex', position: 'absolute', right: -size * 0.04, bottom: -size * 0.02, padding: `${size * 0.03}px ${size * 0.08}px`, borderRadius: size, background: m.pill, color: m.ink, fontSize: size * 0.15, fontWeight: 900 }}>{`×${tier}`}</div>
      ) : null}
    </div>
  );
}

export function MedalsCard({ c, r }: { c: CardSubject; r: Recap }) {
  const t = THEMES.cream;
  const medals = earnedMedals(c);
  const shown = medals.slice(0, 9);
  const size = shown.length > 6 ? 130 : shown.length > 3 ? 160 : 210;
  const fresh = new Set(r.medals.map((m) => m.name)).size;
  return (
    <Topic c={c} t={t} eyebrow="Medals" title={fmt(medals.length)} titleSize={190} sub={fresh === medals.length ? `${plural(medals.length, 'medal')}, every one earned in ${r.year}` : `${plural(medals.length, 'medal')} earned${fresh ? `, ${fresh} new in ${r.year}` : ''}`}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '28px 24px' }}>
        {shown.map((m) => (
          <div key={m.id} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: 280 }}>
            <Coin mark={m.mark} tier={m.tier} size={size} />
            <div style={{ display: 'flex', fontSize: 30, fontWeight: 900 }}>{m.name}</div>
          </div>
        ))}
      </div>
    </Topic>
  );
}

const KIND_LABEL: Record<string, string> = {
  photo: 'A photo',
  video: 'A video',
  audio: 'A track',
  voice: 'A voice message',
  document: 'A file',
  sticker: 'A sticker',
  poll: 'A poll',
};

export function TopPostCard({ c, r }: { c: CardSubject; r: Recap }) {
  const t = THEMES.paper;
  const p = r.topPost!;
  const text = p.preview ? clip(p.preview.replace(/\s+/g, ' ').trim(), 170) : (KIND_LABEL[p.kind] ?? 'A post');
  const textSize = text.length > 120 ? 54 : text.length > 60 ? 66 : 90;
  const breakdown = p.breakdown.filter((x) => x.count > 0).slice(0, 4);
  return (
    <Topic c={c} t={t} eyebrow={`Top post of ${r.year}`} title={compact(p.reactions)} titleSize={180} sub={`${plural(p.reactions, 'reaction')}${p.views != null ? ` · ${compact(p.views)} views` : ''} · ${longDate(p.date)}`}>
      <div style={{ display: 'flex', flexDirection: 'column', padding: '44px 50px', borderRadius: 36, background: '#2f6bff', color: '#ffffff' }}>
        <div style={{ display: 'flex', fontSize: 130, fontWeight: 900, lineHeight: 0.6, height: 56, opacity: 0.6 }}>“</div>
        <div style={{ display: 'flex', fontSize: textSize, fontWeight: 900, lineHeight: 1.1, letterSpacing: -1 }}>{text}</div>
      </div>
      {breakdown.length ? (
        <div style={{ display: 'flex', gap: 18, marginTop: 30 }}>
          {breakdown.map((x) => (
            <div key={x.label} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 22px 12px 14px', borderRadius: 999, background: t.wash }}>
              <Emoji label={x.label} size={60} />
              <div style={{ display: 'flex', fontSize: 34, fontWeight: 900 }}>{compact(x.count)}</div>
            </div>
          ))}
        </div>
      ) : null}
    </Topic>
  );
}

/** Their channels with this year's numbers, the best (most reactions, then posts) first. */
function channelRows(c: CardSubject, r: Recap) {
  const year = new Map(r.byChannel.map((x) => [x.channelId, x]));
  return c.channels
    .map((ch) => ({ ...ch, posts: year.get(ch.id)?.posts ?? 0, reactions: year.get(ch.id)?.reactions ?? 0 }))
    .sort((a, b) => b.reactions - a.reactions || b.posts - a.posts);
}

export function ChannelsCard({ c, r }: { c: CardSubject; r: Recap }) {
  const t = THEMES.violet;
  const rows = channelRows(c, r).filter((x) => x.posts > 0).slice(0, 4);
  const best = rows[0]!;
  return (
    <Topic c={c} t={t} eyebrow={`Your channels in ${r.year}`} title={clip(best.title, 16)} titleSize={best.title.length > 10 ? 110 : 140} sub="led the way">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {rows.map((ch, i) => {
          const top = i === 0;
          return (
            <div key={ch.id} style={{ display: 'flex', alignItems: 'center', gap: 26, padding: top ? '30px 34px' : '22px 30px', borderRadius: 32, background: top ? '#ffffff' : t.wash, color: top ? '#1b1140' : t.ink }}>
              <OgAvatar name={ch.title} seed={ch.id} src={ch.photoUrl} size={top ? 110 : 80} />
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                {top ? <div style={{ display: 'flex', fontSize: 22, fontWeight: 900, letterSpacing: 4, color: '#6d4dff' }}>TOP CHANNEL</div> : null}
                <div style={{ display: 'flex', fontSize: top ? 44 : 36, fontWeight: 900, letterSpacing: -0.5 }}>{clip(ch.title, top ? 20 : 24)}</div>
                <div style={{ display: 'flex', fontSize: 26, fontWeight: 600, opacity: 0.7 }}>{`${fmt(ch.posts)} ${plural(ch.posts, 'post')}${ch.reactions ? ` · ${compact(ch.reactions)} ${plural(ch.reactions, 'reaction')}` : ''}`}</div>
              </div>
              {top ? <Emoji label="🏆" size={96} /> : null}
            </div>
          );
        })}
      </div>
    </Topic>
  );
}

/**
 * The profile as a picture: who they are, their numbers, the last year of
 * activity, medals and channels. Made to share any time, like a screenshot of
 * the page but laid out for a phone screen.
 */
/** `hex` mixed toward white by `white`, or toward black by `black`. */
function mix(hex: string, white: number, black = 0): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(v + (255 - v) * white - v * black);
  return `rgb(${ch(n >> 16)}, ${ch((n >> 8) & 255)}, ${ch(n & 255)})`;
}

function TelegramMark({ size }: { size: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: size, height: size, borderRadius: 999, background: '#ffffff' }}>
      <svg width={size * 0.6} height={size * 0.6} viewBox="0 0 24 24">
        <path d="M21.5 4.2 2.9 11.4c-1.3.5-1.3 1.2-.2 1.5l4.8 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.4l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.6c.3-1.3-.5-1.9-1.4-1.6zM9.6 14.1l8.6-7.9c.4-.3-.1-.5-.6-.2L7.9 13l-.3 4.3z" fill="#229ED9" />
      </svg>
    </div>
  );
}

/**
 * A person's page as one picture: who they are, and their last twelve months
 * of posting, the grid split in two rows so its squares are big enough to read.
 */
export function ProfileCard({ c }: { c: CardSubject; r: Recap }) {
  const bg = profileColorHex(isProfileColor(c.color) ? c.color : defaultProfileColor(c.id));
  const t = onDark('#ffffff', 'rgba(255,255,255,0.82)', bg);
  const d = c.dashboard;
  // The grid in tints of the person's colour, deepest at the top level.
  const levels = [mix(bg, 0.9), mix(bg, 0.6), mix(bg, 0.34), mix(bg, 0.08), mix(bg, 0, 0.22)];
  const muted = mix(bg, 0.45, 0.35);
  const links = c.channels.filter((ch) => ch.handle).slice(0, 3);
  const pad = 80;
  const panelPad = 36;
  const inner = FEED.width - 2 * pad - 2 * panelPad;
  const half = Math.ceil(d.grid.weeks.length / 2);
  const gap = 6;
  const cell = Math.floor((inner + gap) / half) - gap;
  const step = cell + gap;
  const rows = [d.grid.weeks.slice(0, half), d.grid.weeks.slice(half)];
  const month = (iso: string) => MONTH_SHORT[Number(iso.slice(5, 7)) - 1]!;
  const stats = [
    { value: compact(c.profile.followers), label: plural(c.profile.followers, 'follower') },
    { value: compact(c.profile.stars), label: plural(c.profile.stars, 'star') },
    { value: fmt(d.streaks.best), label: `${d.streaks.unit} streak` },
  ];
  return (
    <div style={{ width: FEED.width, height: FEED.height, display: 'flex', position: 'relative', background: t.bg, color: t.ink, fontFamily: 'Geist' }}>
      <Squares t={t} width={FEED.width} />
      <div style={{ display: 'flex', flexDirection: 'column', width: FEED.width, height: FEED.height, padding: pad }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
            <div style={{ display: 'flex', padding: 5, borderRadius: 999, background: 'rgba(255,255,255,0.9)' }}>
              <OgAvatar name={c.title} seed={c.id} src={c.photoUrl} size={96} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ display: 'flex', fontSize: 44, fontWeight: 900, letterSpacing: -1 }}>{clip(c.title, 20)}</div>
              <div style={{ display: 'flex', fontSize: 30, fontWeight: 600, color: t.sub }}>{c.byline}</div>
            </div>
          </div>
          <Brand t={t} />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'space-between', marginTop: 44 }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <Big text={fmt(d.grid.totals.posts)} size={links.length ? 112 : 140} />
            <Line t={t} text={`${plural(d.grid.totals.posts, 'post')} in the last 12 months`} size={40} mt={14} />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 22, padding: panelPad, borderRadius: 44, background: '#ffffff', boxShadow: '0 24px 60px rgba(30,10,120,0.25)' }}>
            {rows.map((weeks, ri) => (
              <div key={ri} style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', position: 'relative', height: 30, marginBottom: 10 }}>
                  {weeks.map((col, i) => {
                    const first = col[0];
                    const starts = first && (Number(first.date.slice(8, 10)) <= 7 || i === 0) && i < weeks.length - 2;
                    return starts ? (
                      <div key={i} style={{ position: 'absolute', left: i * step, top: 0, display: 'flex', fontSize: 22, fontWeight: 700, color: muted }}>
                        {month(first.date)}
                      </div>
                    ) : null;
                  })}
                </div>
                <div style={{ display: 'flex', gap }}>
                  {weeks.map((col, i) => (
                    <div key={i} style={{ display: 'flex', flexDirection: 'column', gap }}>
                      {col.map((g) => (
                        <div key={g.date} style={{ width: cell, height: cell, borderRadius: cell / 3.6, background: g.state === 'future' ? 'transparent' : levels[g.level], opacity: g.state === 'untracked' ? 0.6 : 1 }} />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, fontSize: 20, fontWeight: 600, color: muted }}>
              <span style={{ marginRight: 4 }}>Less</span>
              {levels.map((l) => (
                <div key={l} style={{ width: 20, height: 20, borderRadius: 6, background: l }} />
              ))}
              <span style={{ marginLeft: 4 }}>More</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
            <div style={{ display: 'flex', gap: 56 }}>
              {stats.map((x) => (
                <div key={x.label} style={{ display: 'flex', flexDirection: 'column' }}>
                  <div style={{ display: 'flex', fontSize: 56, fontWeight: 900, letterSpacing: -1.5, lineHeight: 1 }}>{x.value}</div>
                  <div style={{ display: 'flex', fontSize: 26, fontWeight: 600, color: t.sub, marginTop: 6 }}>{x.label}</div>
                </div>
              ))}
            </div>
            {/* Where to find them: their public channels on Telegram. */}
            {links.length ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                {links.map((ch) => (
                  <div key={ch.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 22px 10px 12px', borderRadius: 999, background: 'rgba(255,255,255,0.16)', fontSize: 26, fontWeight: 700 }}>
                    <TelegramMark size={32} />
                    {`t.me/${ch.handle}`}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Earned medals, best tier first. */
const earnedMedals = (c: CardSubject) => c.dashboard.medals.filter((m) => m.earned).sort((a, b) => b.tier - a.tier);

/**
 * Cards worth offering for this year. Charts need something to chart: the
 * month and weekday cards wait for a dozen posts across a few months; a
 * small year gets its biggest day instead.
 */
export function availableCards(c: CardSubject, r: Recap): CardKind[] {
  if (r.posts === 0) return [];
  const charts = r.posts >= 12;
  return (Object.keys(CARD_KINDS) as CardKind[]).filter((k) => {
    if (k === 'bestday') return (r.bestDay?.posts ?? 0) > 1;
    if (k === 'months') return charts && r.activeMonths >= 3 && r.busiestMonth != null;
    if (k === 'rhythm') return charts && r.busiestWeekday != null;
    if (k === 'reactions') return r.reactions >= 5 && r.topReactions.length > 0;
    if (k === 'top') return r.topPost != null;
    if (k === 'medals') return earnedMedals(c).length > 0;
    if (k === 'channels') return channelRows(c, r).filter((x) => x.posts > 0).length >= 2;
    if (k === 'profile') return false;
    return true;
  });
}

export const CARD_VIEWS: Record<CardKind, (props: { c: CardSubject; r: Recap }) => React.ReactElement> = {
  story: StoryCard,
  grid: GridCard,
  bestday: BestDayCard,
  months: MonthsCard,
  rhythm: RhythmCard,
  reactions: ReactionsCard,
  medals: MedalsCard,
  top: TopPostCard,
  channels: ChannelsCard,
  square: SquareCard,
  profile: ProfileCard,
};

/** The year a subject's dashboard covers: its ?year=, else the current one. */
export const recapYear = (d: DashboardModel) => d.grid.year ?? Number(d.today.slice(0, 4));

/** One card as a PNG; `download` saves it as a file instead of showing it. */
/**
 * Rendered cards, kept until the numbers behind them change (or for a day):
 * the key carries a fingerprint of the data, so a new post makes new cards.
 */
const pngCache = new Map<string, { at: number; png: ArrayBuffer }>();
const PNG_TTL = 24 * 60 * 60_000;
const PNG_MAX = 400;

function fingerprint(c: CardSubject): string {
  const d = c.dashboard;
  return [d.today, d.totals.posts, d.totals.reactions, d.grid.totals.posts, d.medals.filter((m) => m.earned).length, d.streaks.best, c.profile.followers, c.profile.stars, c.title, c.photoUrl ?? '', c.channels.map((ch) => `${ch.id}${ch.handle ?? ''}${ch.photoUrl ?? ''}`).join(',')].join('|');
}

/** A card as PNG bytes, drawn once and then served from memory. */
export async function renderCard(subject: CardSubject, kind: CardKind): Promise<ArrayBuffer> {
  const year = recapYear(subject.dashboard);
  const key = `${subject.id}:${kind}:${year}:${kind === 'profile' ? (subject.color ?? '') : ''}:${fingerprint(subject)}`;
  const now = Date.now();
  const hit = pngCache.get(key);
  if (hit && now - hit.at < PNG_TTL) return hit.png;
  const Card = CARD_VIEWS[kind];
  const { width, height } = CARD_KINDS[kind];
  const png = await new ImageResponse(<Card c={subject} r={buildRecap(subject.dashboard, year)} />, { width, height, fonts: cardFonts() }).arrayBuffer();
  pngCache.set(key, { at: now, png });
  // Oldest first: drop stale ones and anything past the cap.
  for (const [k, v] of pngCache) if (pngCache.size > PNG_MAX || now - v.at > PNG_TTL) pngCache.delete(k);
  return png;
}

/**
 * Draws a person's recap cards in the background, one at a time, so they're
 * ready by the time the story opens. Skips any already drawn.
 */
export function warmCards(subject: CardSubject, kinds: CardKind[]) {
  const key = `${subject.id}:${fingerprint(subject)}`;
  if (warming.has(key)) return;
  warming.add(key);
  void (async () => {
    try {
      for (const k of kinds) {
        await renderCard(subject, k);
        // Let requests that came in meanwhile go first.
        await new Promise((r) => setImmediate(r));
      }
    } catch (e) {
      console.error('[tally] warming recap cards failed', e);
    } finally {
      warming.delete(key);
    }
  })();
}
const warming = new Set<string>();

export async function cardResponse(subject: CardSubject, kind: string, download: boolean): Promise<Response> {
  if (!isCardKind(kind)) return new Response(`Unknown card: ${kind}`, { status: 404 });
  const year = recapYear(subject.dashboard);
  const who = subject.path.split('/').pop()!.toLowerCase();
  const file = kind === 'profile' ? `tally-${who}.png` : `tally-${who}-${year}-${kind}.png`;
  const hit = { png: await renderCard(subject, kind) };
  return new Response(hit.png, {
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'private, max-age=300',
      ...(download ? { 'Content-Disposition': `attachment; filename="${file}"` } : {}),
    },
  });
}
