import { ImageResponse } from 'next/og';
import { connection } from 'next/server';
import { loadChannelPage } from '@/server/channelPage';
import { C, clip, compact, OG_SIZE, OgAvatar, OgBrand, OgGrid, OgStat } from '@/server/og';

export const alt = 'Telegram channel on Tally';
export const size = OG_SIZE;
export const contentType = 'image/png';

/** The card shown when a channel link is shared, like a GitHub repository card. */
export default async function Image({ params }: { params: Promise<{ ref: string }> }) {
  await connection();
  const { ref } = await params;
  const c = loadChannelPage(decodeURIComponent(ref), null);

  if (!c) {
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

  const stats = [
    { value: compact(c.totals.posts), label: 'posts' },
    ...(c.memberCount != null ? [{ value: compact(c.memberCount), label: 'subscribers' }] : []),
    { value: compact(c.totals.reactions), label: 'reactions' },
    ...(c.totals.views != null ? [{ value: compact(c.totals.views), label: 'views' }] : []),
    { value: compact(c.stars), label: c.stars === 1 ? 'star' : 'stars' },
  ].slice(0, 4);

  return new ImageResponse(
    (
      <div style={{ ...OG_SIZE, display: 'flex', flexDirection: 'column', background: C.bg, color: C.ink, padding: '64px 72px 52px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 32, color: C.ink2 }}>
          <OgAvatar name={c.owner.name} seed={c.owner.handle} src={c.owner.avatarUrl} size={52} />
          <div style={{ display: 'flex', color: '#7eb0ff' }}>{c.owner.handle}</div>
          <div style={{ display: 'flex', color: C.ink3 }}>/</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 28, marginTop: 18 }}>
          {c.photoUrl ? <OgAvatar name={c.title} seed={c.id} src={c.photoUrl} size={104} /> : null}
          <div style={{ display: 'flex', fontSize: 72, fontWeight: 800, letterSpacing: -1.5, lineHeight: 1.05 }}>{clip(c.title, c.photoUrl ? 24 : 30)}</div>
        </div>
        <div style={{ display: 'flex', fontSize: 30, color: C.ink2, marginTop: 12 }}>{c.handle ? `t.me/${c.handle}` : 'Private Telegram channel'}</div>

        <div style={{ display: 'flex', gap: 64, marginTop: 40 }}>
          {stats.map((s) => (
            <OgStat key={s.label} value={s.value} label={s.label} />
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 'auto' }}>
          <OgGrid grid={c.dashboard.grid} weeks={30} cell={14} />
          <OgBrand />
        </div>
      </div>
    ),
    OG_SIZE,
  );
}
