import { ImageResponse } from 'next/og';
import { connection } from 'next/server';
import { loadPublicProfile } from '@/server/profile';
import { C, clip, compact, OG_SIZE, OgAvatar, OgBrand, OgGrid, OgStat } from '@/server/og';

export const alt = 'Creator profile on Tally';
export const size = OG_SIZE;
export const contentType = 'image/png';

/**
 * The card shown when someone shares a profile link (like GitHub's): picture,
 * name, @handle, bio, a few numbers and the last half-year of activity.
 * Private or missing profiles get a plain Tally card, so nothing leaks.
 */
export default async function Image({ params }: { params: Promise<{ handle: string }> }) {
  await connection();
  const { handle } = await params;
  const p = loadPublicProfile(decodeURIComponent(handle), null);

  if (!p) {
    return new ImageResponse(
      (
        <div style={{ ...OG_SIZE, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: 24, background: C.bg, color: C.ink, fontSize: 48, fontWeight: 700 }}>
          <OgBrand />
          Your posting rhythm, tracked
        </div>
      ),
      OG_SIZE,
    );
  }

  const d = p.dashboard;
  const unit = d.streaks.unit === 'week' ? 'week' : 'day';
  return new ImageResponse(
    (
      <div style={{ ...OG_SIZE, display: 'flex', flexDirection: 'column', background: C.bg, color: C.ink, padding: '64px 72px 52px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 44 }}>
          <OgAvatar name={p.name} seed={p.handle} src={p.avatarUrl} size={190} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 66, fontWeight: 800, letterSpacing: -1.5, lineHeight: 1.05 }}>{clip(p.name, 28)}</div>
            <div style={{ fontSize: 32, color: C.ink2 }}>{`@${p.handle}`}</div>
            {p.bio ? <div style={{ fontSize: 28, color: C.ink2, marginTop: 10, lineHeight: 1.35 }}>{clip(p.bio, 110)}</div> : null}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 64, marginTop: 44 }}>
          <OgStat value={compact(d.totals.posts)} label="posts" />
          <OgStat value={String(d.streaks.best)} label={`best streak (${unit}s)`} />
          <OgStat value={compact(p.followers)} label={p.followers === 1 ? 'follower' : 'followers'} />
          <OgStat value={String(p.channels.length)} label={p.channels.length === 1 ? 'channel' : 'channels'} />
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 'auto' }}>
          <OgGrid grid={d.grid} weeks={30} cell={14} />
          <OgBrand />
        </div>
      </div>
    ),
    OG_SIZE,
  );
}
