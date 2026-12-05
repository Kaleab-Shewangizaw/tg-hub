import 'server-only';
import type { ActivityGrid } from '@emberly/core';
import { hueFor } from '@/components/Avatar';
import { readImage } from './uploads';

/**
 * Building blocks for link-preview images (Open Graph cards), drawn with
 * next/og. Same dark look as the site: near-black, one blue accent, the
 * activity grid. Only flexbox and inline styles are available here.
 */

export const OG_SIZE = { width: 1200, height: 630 };

export const C = {
  bg: '#0b0b0c',
  surface: '#111113',
  line: '#1f1f23',
  ink: '#ededef',
  ink2: '#a1a1a9',
  ink3: '#6c6c75',
  accent: '#3b82f6',
  levels: ['#19191c', '#13284d', '#1d4386', '#2f6fe0', '#6aa6ff'],
};

/** An uploaded image as a data URI the renderer can draw (PNG and JPEG only). */
function imageData(url: string | null): string | null {
  const m = url?.match(/^\/media\/(avatars|medals|channels)\/([^/]+)$/);
  if (!m) return null;
  const img = readImage(m[1]!, m[2]!);
  if (!img || (img.mime !== 'image/png' && img.mime !== 'image/jpeg')) return null;
  return `data:${img.mime};base64,${img.body.toString('base64')}`;
}

/** A round picture, or the initial on the creator's colour like the site's avatars. */
export function OgAvatar({ name, seed, src, size, ring = `4px solid ${C.line}` }: { name: string; seed: string; src: string | null; size: number; ring?: string }) {
  const data = imageData(src);
  if (data) {
    // eslint-disable-next-line @next/next/no-img-element -- rendered to PNG by next/og, not the browser
    return <img src={data} width={size} height={size} style={{ borderRadius: size, objectFit: 'cover', border: ring }} alt="" />;
  }
  const h = hueFor(seed);
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: size,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: `hsl(${h}, 18%, 20%)`,
        color: `hsl(${h}, 60%, 82%)`,
        fontSize: size * 0.42,
        fontWeight: 700,
        border: ring,
      }}
    >
      {name.trim()[0]?.toUpperCase() ?? '·'}
    </div>
  );
}

/** The last `weeks` columns of an activity grid. */
export function OgGrid({ grid, weeks, cell }: { grid: ActivityGrid; weeks: number; cell: number }) {
  const cols = grid.weeks.slice(-weeks);
  const gap = Math.max(2, Math.round(cell / 4));
  return (
    <div style={{ display: 'flex', gap }}>
      {cols.map((col, c) => (
        <div key={c} style={{ display: 'flex', flexDirection: 'column', gap }}>
          {col.map((d, r) => (
            <div
              key={r}
              style={{
                width: cell,
                height: cell,
                borderRadius: Math.max(2, cell / 4),
                background: d.state === 'future' ? 'transparent' : d.state === 'untracked' ? '#141416' : C.levels[d.level],
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** The Tally mark and name, bottom corner of every card. */
export function OgBrand() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: C.ink2, fontSize: 26, fontWeight: 600 }}>
      <div style={{ width: 34, height: 34, borderRadius: 9, background: C.accent, display: 'flex', position: 'relative' }}>
        <div style={{ position: 'absolute', left: 18, top: 18, width: 9, height: 9, borderRadius: 2.5, background: '#fff' }} />
      </div>
      Tally
    </div>
  );
}

export function OgStat({ value, label }: { value: string; label: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <div style={{ fontSize: 40, fontWeight: 700, color: C.ink }}>{value}</div>
      <div style={{ fontSize: 22, color: C.ink3 }}>{label}</div>
    </div>
  );
}

export const compact = (n: number) => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}K` : n.toLocaleString('en-US'));

/** Shorten text for a fixed-size card, on a word boundary. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6)).trimEnd()}…`;
}
