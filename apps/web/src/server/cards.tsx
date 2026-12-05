import 'server-only';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { emojiSrc } from '@/components/ReactionEmoji';
import type { ChannelPage } from './channelPage';
import { config } from './config';
import { C, clip, compact, OgAvatar } from './og';
import { hourLabel, type Recap, type RecapCell } from './recap';

/**
 * Downloadable recap cards: a channel's year as a picture made to be posted,
 * with no screenshot needed. Story (9:16, for Telegram and Instagram
 * stories), square (1:1) and the top post (4:5). Drawn with next/og in the
 * site's dark look, Geist type and the 3D reaction emoji the site uses.
 */

export const CARD_KINDS = {
  story: { width: 1080, height: 1920, label: 'Story' },
  square: { width: 1080, height: 1080, label: 'Square' },
  top: { width: 1080, height: 1350, label: 'Top post' },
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
function emojiData(label: string): string | null {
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
const host = () => new URL(config.appUrl).host;

/** The page the card points back to: tally.kalx.dev/c/handle. */
function channelLink(c: ChannelPage): string {
  return `${host()}/c/${c.handle ?? c.id}`;
}

/** Near-black with a blue glow in two corners. */
function Backdrop({ width, height }: { width: number; height: number }) {
  const layer = { position: 'absolute', left: 0, top: 0, width, height, display: 'flex' } as const;
  return (
    <div style={layer}>
      <div style={{ ...layer, backgroundImage: 'radial-gradient(circle at 92% 2%, rgba(59,130,246,0.40) 0%, rgba(59,130,246,0.10) 22%, rgba(59,130,246,0) 42%)' }} />
      <div style={{ ...layer, backgroundImage: 'radial-gradient(circle at 0% 100%, rgba(106,166,255,0.16) 0%, rgba(106,166,255,0) 38%)' }} />
    </div>
  );
}

function Brand({ size = 30 }: { size?: number }) {
  const box = size * 1.3;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: size * 0.4, color: C.ink, fontSize: size, fontWeight: 600 }}>
      <div style={{ width: box, height: box, borderRadius: box * 0.27, background: C.accent, display: 'flex', position: 'relative' }}>
        <div style={{ position: 'absolute', left: box * 0.53, top: box * 0.53, width: box * 0.26, height: box * 0.26, borderRadius: box * 0.07, background: '#fff' }} />
      </div>
      Tally
    </div>
  );
}

function Header({ c, avatar }: { c: ChannelPage; avatar: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: avatar * 0.28 }}>
        <OgAvatar name={c.title} seed={c.id} src={c.photoUrl} size={avatar} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', fontSize: avatar * 0.46, fontWeight: 600, color: C.ink }}>{clip(c.title, 26)}</div>
          <div style={{ display: 'flex', fontSize: avatar * 0.32, color: C.ink3 }}>{c.handle ? `@${c.handle}` : `by ${c.owner.name}`}</div>
        </div>
      </div>
      <Brand size={avatar * 0.36} />
    </div>
  );
}

function Footer({ c, size = 28 }: { c: ChannelPage; size?: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: size, color: C.ink3 }}>
      <div style={{ display: 'flex' }}>{channelLink(c)}</div>
      <div style={{ display: 'flex' }}>Every post gets a square.</div>
    </div>
  );
}

/** The year, white fading into the accent. */
function BigYear({ year, size }: { year: number; size: number }) {
  return (
    <div style={{ display: 'flex', fontSize: size, fontWeight: 900, letterSpacing: -size * 0.04, lineHeight: 0.9, backgroundImage: 'linear-gradient(100deg, #ffffff 10%, #9cc3ff 55%, #3b82f6 100%)', backgroundClip: 'text', color: 'transparent' }}>
      {String(year)}
    </div>
  );
}

function Eyebrow({ text, size = 28 }: { text: string; size?: number }) {
  return <div style={{ display: 'flex', fontSize: size, fontWeight: 600, letterSpacing: size * 0.2, color: '#7eb0ff' }}>{text.toUpperCase()}</div>;
}

/** The year's grid, its cells as large as fit in `width`. */
function YearGrid({ weeks, width }: { weeks: RecapCell[][]; width: number }) {
  const gap = 3;
  const cell = Math.floor((width + gap) / weeks.length) - gap;
  return (
    <div style={{ display: 'flex', gap }}>
      {weeks.map((col, i) => (
        <div key={i} style={{ display: 'flex', flexDirection: 'column', gap }}>
          {col.map((d) => (
            <div
              key={d.date}
              style={{
                width: cell,
                height: cell,
                borderRadius: Math.max(2, cell / 4),
                background: d.state === 'future' ? 'rgba(255,255,255,0.025)' : d.state === 'untracked' ? '#141416' : C.levels[d.level],
                boxShadow: d.level === 4 && d.state === 'tracked' ? '0 0 10px rgba(106,166,255,0.55)' : 'none',
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function Panel({ children, padding = 36, grow = false }: { children: React.ReactNode; padding?: number; grow?: boolean }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', padding, borderRadius: 32, background: 'rgba(17,17,19,0.82)', border: `2px solid ${C.line}`, ...(grow ? { flex: 1 } : {}) }}>
      {children}
    </div>
  );
}

interface Tile {
  emoji: string;
  value: string;
  label: string;
}

/** The headline numbers, best first, skipping the ones a channel doesn't have. */
function tilesFor(r: Recap): Tile[] {
  const out: Tile[] = [];
  out.push({ emoji: '🔥', value: fmt(r.longestRun), label: `${plural(r.longestRun, 'day')} in a row` });
  out.push({ emoji: '❤', value: compact(r.reactions), label: plural(r.reactions, 'reaction') });
  if (r.views != null) out.push({ emoji: '👀', value: compact(r.views), label: plural(r.views, 'view') });
  if (r.medals.length) out.push({ emoji: '🏆', value: fmt(r.medals.length), label: `${plural(r.medals.length, 'medal')} earned` });
  out.push({ emoji: '⚡', value: fmt(r.activeDays), label: `${plural(r.activeDays, 'day')} posted` });
  const fav = r.topReactions.find((x) => emojiSrc(x.label));
  if (fav) out.push({ emoji: fav.label, value: compact(fav.count), label: 'favourite reaction' });
  return out;
}

function TileView({ t, size }: { t: Tile; size: number }) {
  return (
    <Panel padding={size * 0.5} grow>
      <Emoji label={t.emoji} size={size} />
      <div style={{ display: 'flex', fontSize: size * 1.05, fontWeight: 900, color: C.ink, marginTop: size * 0.3, letterSpacing: -1.5 }}>{t.value}</div>
      <div style={{ display: 'flex', fontSize: size * 0.46, color: C.ink2, marginTop: 4 }}>{t.label}</div>
    </Panel>
  );
}

/** "Mostly on Tuesdays, around 9 PM · October was the busiest month" */
function rhythm(r: Recap): string[] {
  const out: string[] = [];
  if (r.busiestWeekday && r.peakHour) out.push(`Mostly ${r.busiestWeekday.label}, around ${hourLabel(r.peakHour.hour)}`);
  if (r.busiestMonth) out.push(`${r.busiestMonth.label} was the busiest month · ${fmt(r.busiestMonth.posts)} ${plural(r.busiestMonth.posts, 'post')}`);
  return out;
}

const yearTag = (r: Recap) => (r.partial ? 'My year so far' : 'My year on Telegram');

export function StoryCard({ c, r }: { c: ChannelPage; r: Recap }) {
  const { width, height } = CARD_KINDS.story;
  const tiles = tilesFor(r).slice(0, 4);
  return (
    <div style={{ width, height, display: 'flex', position: 'relative', background: C.bg, color: C.ink, fontFamily: 'Geist' }}>
      <Backdrop width={width} height={height} />
      <div style={{ display: 'flex', flexDirection: 'column', width, height, padding: '84px 72px 72px' }}>
        <Header c={c} avatar={92} />

        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 120 }}>
          <Eyebrow text={yearTag(r)} />
          <BigYear year={r.year} size={300} />
        </div>

        <div style={{ display: 'flex', alignItems: 'baseline', gap: 24, marginTop: 36 }}>
          <div style={{ display: 'flex', fontSize: 150, fontWeight: 900, letterSpacing: -5, lineHeight: 1 }}>{fmt(r.posts)}</div>
          <div style={{ display: 'flex', fontSize: 44, color: C.ink2 }}>{`${plural(r.posts, 'post')} on ${fmt(r.activeDays)} ${plural(r.activeDays, 'day')}`}</div>
        </div>

        <div style={{ display: 'flex', marginTop: 48 }}>
          <Panel padding={34} grow>
            <YearGrid weeks={r.weeks} width={width - 2 * 72 - 2 * 34 - 4} />
          </Panel>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 24, marginTop: 24 }}>
          <div style={{ display: 'flex', gap: 24 }}>
            {tiles.slice(0, 2).map((t) => (
              <TileView key={t.label} t={t} size={64} />
            ))}
          </div>
          <div style={{ display: 'flex', gap: 24 }}>
            {tiles.slice(2, 4).map((t) => (
              <TileView key={t.label} t={t} size={64} />
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 40, fontSize: 34, color: C.ink2 }}>
          {rhythm(r).map((line) => (
            <div key={line} style={{ display: 'flex' }}>
              {line}
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', marginTop: 'auto' }}>
          <div style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
            <Footer c={c} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function SquareCard({ c, r }: { c: ChannelPage; r: Recap }) {
  const { width, height } = CARD_KINDS.square;
  const tiles = tilesFor(r).slice(0, 3);
  return (
    <div style={{ width, height, display: 'flex', position: 'relative', background: C.bg, color: C.ink, fontFamily: 'Geist' }}>
      <Backdrop width={width} height={height} />
      <div style={{ display: 'flex', flexDirection: 'column', width, height, padding: '64px 64px 56px' }}>
        <Header c={c} avatar={72} />

        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 56 }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <Eyebrow text={yearTag(r)} size={24} />
            <BigYear year={r.year} size={190} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', paddingBottom: 8 }}>
            <div style={{ display: 'flex', fontSize: 104, fontWeight: 900, letterSpacing: -3, lineHeight: 1 }}>{fmt(r.posts)}</div>
            <div style={{ display: 'flex', fontSize: 32, color: C.ink2 }}>{`${plural(r.posts, 'post')} · ${fmt(r.activeDays)} ${plural(r.activeDays, 'day')}`}</div>
          </div>
        </div>

        <div style={{ display: 'flex', marginTop: 40 }}>
          <Panel padding={28} grow>
            <YearGrid weeks={r.weeks} width={width - 2 * 64 - 2 * 28 - 4} />
          </Panel>
        </div>

        <div style={{ display: 'flex', gap: 20, marginTop: 20 }}>
          {tiles.map((t) => (
            <TileView key={t.label} t={t} size={50} />
          ))}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', width: '100%', marginTop: 'auto' }}>
          <Footer c={c} size={24} />
        </div>
      </div>
    </div>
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

const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function TopPostCard({ c, r }: { c: ChannelPage; r: Recap }) {
  const { width, height } = CARD_KINDS.top;
  const p = r.topPost;
  const text = p?.preview ? clip(p.preview.replace(/\s+/g, ' ').trim(), 190) : p ? (KIND_LABEL[p.kind] ?? 'A post') : 'No reactions yet';
  const textSize = text.length > 130 ? 48 : text.length > 70 ? 58 : 76;
  const breakdown = (p?.breakdown ?? []).filter((x) => x.count > 0).slice(0, 4);
  const share = p && r.reactions > 0 ? Math.round((p.reactions / r.reactions) * 100) : null;
  return (
    <div style={{ width, height, display: 'flex', position: 'relative', background: C.bg, color: C.ink, fontFamily: 'Geist' }}>
      <Backdrop width={width} height={height} />
      <div style={{ display: 'flex', flexDirection: 'column', width, height, padding: '72px 72px 60px' }}>
        <Header c={c} avatar={80} />

        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1, paddingBottom: 24 }}>
          <Eyebrow text={`Top post of ${r.year}`} />
          <div style={{ display: 'flex', fontSize: 34, color: C.ink3, marginTop: 10 }}>{p ? `Posted ${longDate(p.date)}` : `${r.year} hasn't had a reaction yet`}</div>

          <div style={{ display: 'flex', marginTop: 36 }}>
            <Panel padding={56} grow>
              <div style={{ display: 'flex', fontSize: 120, fontWeight: 900, lineHeight: 0.6, color: C.accent, height: 60 }}>“</div>
              <div style={{ display: 'flex', fontSize: textSize, fontWeight: 600, lineHeight: 1.2, letterSpacing: -0.5, color: C.ink }}>{text}</div>
            </Panel>
          </div>

          {p ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 52 }}>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', fontSize: 132, fontWeight: 900, letterSpacing: -4, lineHeight: 1 }}>{compact(p.reactions)}</div>
                <div style={{ display: 'flex', fontSize: 36, color: C.ink2 }}>{p.views != null ? `reactions · ${compact(p.views)} views` : plural(p.reactions, 'reaction')}</div>
              </div>
              <div style={{ display: 'flex', gap: 22 }}>
                {breakdown.map((x) => (
                  <div key={x.label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                    <Emoji label={x.label} size={88} />
                    <div style={{ display: 'flex', fontSize: 30, fontWeight: 600, color: C.ink2 }}>{compact(x.count)}</div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {share != null && r.posts > 1 ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: 40, fontSize: 32, color: C.ink2 }}>
              <Emoji label="🔥" size={44} />
              <div style={{ display: 'flex' }}>{`${share}% of all ${fmt(r.reactions)} reactions this year, across ${fmt(r.posts)} posts`}</div>
            </div>
          ) : null}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
          <Footer c={c} size={26} />
        </div>
      </div>
    </div>
  );
}

export const CARD_VIEWS: Record<CardKind, (props: { c: ChannelPage; r: Recap }) => React.ReactElement> = {
  story: StoryCard,
  square: SquareCard,
  top: TopPostCard,
};
