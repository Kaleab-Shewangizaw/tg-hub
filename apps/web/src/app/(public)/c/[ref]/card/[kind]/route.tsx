import { ImageResponse } from 'next/og';
import { parseYear } from '@/components/YearList';
import { currentUser } from '@/server/auth';
import { CARD_KINDS, CARD_VIEWS, cardFonts, isCardKind } from '@/server/cards';
import { loadChannelPage } from '@/server/channelPage';
import { buildRecap } from '@/server/recap';

/**
 * A channel's recap card as a PNG: /c/<ref>/card/story?year=2026. Add
 * &download=1 to save it as a file instead of showing it. Same visibility as
 * the channel page.
 */
export async function GET(request: Request, { params }: RouteContext<'/c/[ref]/card/[kind]'>) {
  const { ref, kind } = await params;
  if (!isCardKind(kind)) return new Response(`Unknown card: ${kind}`, { status: 404 });
  const url = new URL(request.url);
  const viewer = await currentUser();
  const c = loadChannelPage(decodeURIComponent(ref), viewer, new Date(), parseYear(url.searchParams.get('year')));
  if (!c) return new Response('Not found', { status: 404 });

  const year = c.dashboard.grid.year ?? Number(c.dashboard.today.slice(0, 4));
  const recap = buildRecap(c.dashboard, year);
  const { width, height } = CARD_KINDS[kind];
  const Card = CARD_VIEWS[kind];
  const file = `tally-${(c.handle ?? 'channel').toLowerCase()}-${year}-${kind}.png`;

  return new ImageResponse(<Card c={c} r={recap} />, {
    width,
    height,
    fonts: cardFonts(),
    headers: {
      'Cache-Control': 'private, max-age=300',
      ...(url.searchParams.has('download') ? { 'Content-Disposition': `attachment; filename="${file}"` } : {}),
    },
  });
}
