import { buildDashboard, generateDemoData } from '@emberly/core';
import { ImageResponse } from 'next/og';
import { C, OG_SIZE, OgBrand, OgGrid } from '@/server/og';

export const alt = 'Tally: streaks, stats and reactions for your Telegram channel';
export const size = OG_SIZE;
export const contentType = 'image/png';

// A fixed date keeps the card the same on every build, like the landing page.
const SAMPLE_NOW = '2026-10-29T16:00:00Z';

/** The card shown when the home page is shared: the pitch over a sample activity grid. */
export default function Image() {
  const demo = generateDemoData(SAMPLE_NOW, 'UTC');
  const { grid } = buildDashboard({ posts: demo.posts, channels: [demo.channel], schedule: demo.schedule, now: SAMPLE_NOW });
  return new ImageResponse(
    (
      <div style={{ ...OG_SIZE, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: C.bg, color: C.ink, padding: '72px 72px 56px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ fontSize: 68, fontWeight: 700, letterSpacing: -2, lineHeight: 1.05 }}>Every post gets a square.</div>
          <div style={{ fontSize: 32, color: C.ink2 }}>Streaks, stats and reactions for your Telegram channel.</div>
        </div>
        <OgGrid grid={grid} weeks={40} cell={17} />
        <OgBrand />
      </div>
    ),
    OG_SIZE,
  );
}
